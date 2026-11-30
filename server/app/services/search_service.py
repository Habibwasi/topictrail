"""`SearchService` from the class diagram: listing and reading items (BAC-41) and search
with `q` (BAC-56).

Captured fields are decrypted here with one `UserCipher` per request, opened only when there
is a row to decrypt (BAC-41 R-11, BAC-56 R-17). Search runs every mode through `search`:
the mode only picks the ranker (BAC-56 R-11, R-12): `keyword_rank` (BAC-55), `semantic_rank`
(BAC-56), or both fused by RRF in `hybrid_rank` (BAC-55 R-10).
"""

import logging
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol
from uuid import UUID

import numpy as np
import psycopg

from .. import browse_cursor
from ..crypto import DecryptionError, UserCipher
from ..embedding import vectors
from ..embedding.errors import ModelUnavailableError
from ..problems import ApiError, validation_error
from ..repo import chunks, items, topics
from ..repo.items import ItemRow
from ..search import hamming, keyword, snippet
from ..search.rank import (
    MatchedChunk,
    RankedItem,
    ScoredChunk,
    best_per_item,
    cosine,
    fuse_rrf,
)
from .item_crypto import TABLE, PlainItem, open_item

log = logging.getLogger("topictrail.search")

CipherFactory = Callable[[], UserCipher]


# An item with its fields decrypted: the same type the export builds its items from.
BrowsedItem = PlainItem


def list_items(
    conn: psycopg.Connection,
    user_id: UUID,
    open_cipher: CipherFactory,
    *,
    cursor: str | None,
    start: datetime | None,
    end: datetime | None,
    content_type: str | None,
    limit: int,
    topic_id: UUID | None = None,
) -> tuple[list[BrowsedItem], str | None]:
    """One page of the caller's items and the cursor of the next page (R-1 to R-6).

    One query, so the page comes from one snapshot. One extra row tells whether more follow.
    """
    after = browse_cursor.decode(cursor) if cursor is not None else None
    rows = items.list_page(
        conn,
        user_id,
        after=after,
        start=start,
        end=end,
        content_type=content_type,
        limit=limit + 1,
        topic_id=topic_id,
    )
    next_cursor = None
    if len(rows) > limit:
        rows = rows[:limit]
        next_cursor = browse_cursor.encode(rows[-1].captured_at, rows[-1].id)
    if not rows:
        return [], None
    cipher = open_cipher()
    found = topics.topic_ids_for(conn, user_id, [row.id for row in rows])
    return [_open(cipher, row, "searchItems", found.get(row.id, ())) for row in rows], next_cursor


def get_item(
    conn: psycopg.Connection, user_id: UUID, item_id: UUID, open_cipher: CipherFactory
) -> BrowsedItem:
    """The caller's item with its description; `404` before any key is opened (R-9, R-10)."""
    row = items.find_one(conn, user_id, item_id)
    if row is None:
        raise ApiError(404, "NOT_FOUND")
    found = topics.topic_ids_for(conn, user_id, [row.id])
    return _open(open_cipher(), row, "getItem", found.get(row.id, ()))


def _open(
    cipher: UserCipher, row: ItemRow, operation: str, topic_ids: Sequence[UUID] = ()
) -> BrowsedItem:
    # The same decryption as the export (BAC-44 R-15), so the field binding lives in one place.
    try:
        plain = open_item(cipher, row, topic_ids)
    except DecryptionError:
        # Decision 4: fail loudly. The item ID is ours, not captured content (R-14).
        log.error("outcome=decrypt_failed operation=%s item=%s", operation, row.id)
        raise ApiError(500, "INTERNAL") from None
    return plain


# --- Search (BAC-56) ---

MAX_RESULTS = 100  # R-9: semantic search always finds something, so the result set is capped
CHUNKS = "content_chunks"
MODEL_UNAVAILABLE = "Search is not available right now"
# BAC-55 R-20: keyword search decrypts every candidate, so it has a cap. Set from the step 6
# measurements (validation.md §4): 2 000 items take 341 ms, 2 500 take 577 ms (Decision 1).
KEYWORD_MAX_CANDIDATES = 2000
TOO_MANY_FOR_KEYWORD = (
    "Too many items for keyword search; narrow the date range or use mode=SEMANTIC"
)


class QueryEmbedder(Protocol):
    """What search needs of `E5Embedder` (or `FakeEmbedder` in tests)."""

    dim: int
    centre: np.ndarray | None

    @property
    def model_version(self) -> str: ...

    def embed_query(self, text: str) -> np.ndarray: ...


EmbedderLoader = Callable[[], QueryEmbedder]


def load_model() -> QueryEmbedder:
    """The process's model, loaded on the first semantic search if no job loaded it yet
    (R-20). Imported here, so list requests and `/health` never import ONNX Runtime."""
    try:
        from ..embedding.model import get_embedder
    except ImportError as exc:
        raise ModelUnavailableError(f"cannot import the model: {type(exc).__name__}") from None
    return get_embedder()


class RequestCipher:
    """The caller's cipher, opened on first use and at most once per request (R-17)."""

    def __init__(self, factory: CipherFactory) -> None:
        self._factory = factory
        self._cipher: UserCipher | None = None

    def __call__(self) -> UserCipher:
        if self._cipher is None:
            self._cipher = self._factory()
        return self._cipher


@dataclass(frozen=True)
class Filters:
    """BAC-41's filters; they decide the candidate items before any ranking (R-3)."""

    start: datetime | None
    end: datetime | None
    content_type: str | None
    topic_id: UUID | None = None  # BAC-57 R-23


@dataclass
class SearchContext:
    """What a ranker gets (R-12). `q` is trimmed and never logged or stored (R-16)."""

    conn: psycopg.Connection
    user_id: UUID
    cipher: Callable[[], UserCipher]
    q: str
    filters: Filters
    depth: int
    load_embedder: EmbedderLoader
    # R-6 `K`. None skips the Hamming step and scores every chunk by cosine: the reference
    # for R-22's recall measurement, never used by the API.
    candidates: int | None
    timings: dict[str, float] | None = None  # filled for `scripts/bench_search.py`


Ranker = Callable[[SearchContext], list[RankedItem]]


@dataclass(frozen=True)
class SearchHit:
    item: BrowsedItem
    score: float
    matched_chunk: MatchedChunk | None
    snippet: str | None


def _decrypt(cipher: UserCipher, chunk_id: UUID, field: str, value: bytes) -> bytes:
    try:
        return cipher.decrypt_bytes(value, table=CHUNKS, row_id=chunk_id, field=field)  # type: ignore[return-value]
    except DecryptionError:
        # As BAC-41 Decision 4: fail loudly, log no content (R-19).
        log.error("outcome=decrypt_failed operation=searchItems field=%s", field)
        raise ApiError(500, "INTERNAL") from None


def _embed(ctx: SearchContext) -> tuple[QueryEmbedder, np.ndarray]:
    """The model and the query vector. Errors name their type only, never the query (R-16)."""
    try:
        embedder = ctx.load_embedder()
        query = np.asarray(embedder.embed_query(ctx.q), dtype=np.float32)
    except ModelUnavailableError:
        log.error("outcome=model_unavailable operation=searchItems")
        raise ApiError(503, "UNAVAILABLE", MODEL_UNAVAILABLE) from None
    except Exception as exc:
        log.error("outcome=embed_failed operation=searchItems error=%s", type(exc).__name__)
        raise ApiError(500, "INTERNAL") from None
    return embedder, query


def semantic_rank(ctx: SearchContext) -> list[RankedItem]:
    """Two-step semantic ranking (R-4 to R-7).

    1. Decrypt the 1-bit copy of every current chunk of the candidate items and keep the
       `candidates` nearest by Hamming distance to the query's bits (same centre, R-4).
    2. Decrypt those chunks' float embeddings and score them by cosine with the query.
    An item scores its best chunk's cosine, and that chunk is its `matchedChunk`.
    """
    embedder, query = _embed(ctx)
    return _semantic_from(ctx, embedder, query)


def _semantic_from(
    ctx: SearchContext, embedder: QueryEmbedder, query: np.ndarray
) -> list[RankedItem]:
    """`semantic_rank` after the query is embedded, so `hybrid_rank` embeds it once."""
    query_bits = vectors.binarize(query, embedder.centre)
    started = time.perf_counter()
    rows = chunks.bins_for_search(
        ctx.conn,
        ctx.user_id,
        embedder.model_version,
        start=ctx.filters.start,
        end=ctx.filters.end,
        content_type=ctx.filters.content_type,
        topic_id=ctx.filters.topic_id,
    )
    if not rows:
        return []
    cipher = ctx.cipher()
    if ctx.candidates is None:
        chosen = rows
    else:
        by_id = {row.id: row for row in rows}
        bits = [
            hamming.BitRow(
                row.id, row.item_id, _decrypt(cipher, row.id, "embedding_bin", row.embedding_bin)
            )
            for row in rows
        ]
        chosen = [
            by_id[found.chunk_id] for found, _ in hamming.top_k(query_bits, bits, ctx.candidates)
        ]
    hamming_done = time.perf_counter()

    stored = chunks.embeddings_for(ctx.conn, ctx.user_id, [row.id for row in chosen])
    chosen = [row for row in chosen if row.id in stored]  # a chunk replaced meanwhile drops out
    if not chosen:
        return []
    matrix = np.vstack(
        [
            vectors.from_bytes(_decrypt(cipher, row.id, "embedding", stored[row.id]), embedder.dim)
            for row in chosen
        ]
    )
    scores = cosine(query, matrix)
    ranked = best_per_item(
        ScoredChunk(row.item_id, float(score), MatchedChunk(row.id, row.position, row.text_origin))
        for row, score in zip(chosen, scores, strict=True)
    )
    if ctx.timings is not None:
        ctx.timings["hamming_ms"] = (hamming_done - started) * 1000
        ctx.timings["cosine_ms"] = (time.perf_counter() - hamming_done) * 1000
    return ranked[: ctx.depth]


def _item_text(cipher: UserCipher, item_id: UUID, field: str, value: bytes | None) -> str | None:
    try:
        return cipher.decrypt_str(value, table=TABLE, row_id=item_id, field=field)
    except DecryptionError:
        # BAC-41 Decision 4: fail loudly. Operation and field only, no content (BAC-55 R-13).
        log.error("outcome=decrypt_failed operation=searchItems field=%s", field)
        raise ApiError(500, "INTERNAL") from None


def keyword_rank(ctx: SearchContext) -> list[RankedItem]:
    """BM25 over the decrypted title and description of the candidate items (BAC-55 R-4 to
    R-7, R-20).

    Counts the candidates first and answers the fixed `422` above `KEYWORD_MAX_CANDIDATES`
    before any text is read. Then reads the texts in batches; each row is decrypted, counted
    and dropped, so only per-item term counts outlive their batch. Never loads the model.
    """
    query_terms = keyword.terms(ctx.q)
    if not query_terms:
        return []
    f = ctx.filters
    started = time.perf_counter()
    count = items.count_for_search(
        ctx.conn,
        ctx.user_id,
        start=f.start,
        end=f.end,
        content_type=f.content_type,
        topic_id=f.topic_id,
    )
    if count > KEYWORD_MAX_CANDIDATES:
        raise validation_error(("query", "mode"), TOO_MANY_FOR_KEYWORD)
    if count == 0:
        return []
    wanted = set(query_terms)
    cipher = ctx.cipher()
    docs = []
    for batch in items.texts_for_search(
        ctx.conn,
        ctx.user_id,
        start=f.start,
        end=f.end,
        content_type=f.content_type,
        topic_id=f.topic_id,
    ):
        # Items stored between the count and these reads are not decrypted past the cap,
        # so the R-20 memory bound holds (R-20.5).
        room = KEYWORD_MAX_CANDIDATES - len(docs)
        for item_id, title, description in batch[:room]:
            docs.append(
                keyword.make_doc(
                    item_id,
                    wanted,
                    _item_text(cipher, item_id, "title", title) or "",
                    _item_text(cipher, item_id, "description", description),
                )
            )
        if len(docs) >= KEYWORD_MAX_CANDIDATES:
            break
    counted = time.perf_counter()
    ranked = keyword.bm25(query_terms, docs, depth=ctx.depth)
    if ctx.timings is not None:
        ctx.timings["fetch_decrypt_ms"] = (counted - started) * 1000
        ctx.timings["rank_ms"] = (time.perf_counter() - counted) * 1000
    return ranked


def hybrid_rank(ctx: SearchContext) -> list[RankedItem]:
    """RRF of keyword and semantic ranking (BAC-55 R-10, BAC-56 R-13).

    The query is embedded first: if the model can't load, this is `503` before any item
    text is read, and a cold start's model load isn't paid after the keyword pass. The
    keyword cap's `422` (R-20) comes after it, so `503` wins.
    """
    started = time.perf_counter()
    embedder, query = _embed(ctx)
    if ctx.timings is not None:
        ctx.timings["embed_ms"] = (time.perf_counter() - started) * 1000
    by_keyword = keyword_rank(ctx)
    by_meaning = _semantic_from(ctx, embedder, query)
    return fuse_rrf([by_keyword, by_meaning])[: ctx.depth]


# BAC-56 R-11: the mode only picks the ranker.
RANKERS: dict[str, Ranker] = {
    "KEYWORD": keyword_rank,
    "SEMANTIC": semantic_rank,
    "HYBRID": hybrid_rank,
}


def search(
    conn: psycopg.Connection,
    user_id: UUID,
    open_cipher: CipherFactory,
    load_embedder: EmbedderLoader,
    *,
    q: str,
    mode: str,
    cursor: str | None,
    start: datetime | None,
    end: datetime | None,
    content_type: str | None,
    limit: int,
    candidates: int | None,
    timings: dict[str, float] | None = None,
    topic_id: UUID | None = None,
) -> tuple[list[SearchHit], str | None]:
    """One page of the caller's items ranked for `q` by `mode`, and the next page's cursor.

    Every mode gets the same candidates (R-3), depth (`MAX_RESULTS`), paging and response
    (R-11), so FR-5 compares rankings only. Each page re-runs the search (R-9).
    """
    ranker = RANKERS[mode]  # `Mode` validation lets only the three names through
    offset = browse_cursor.decode_search(cursor) if cursor is not None else 0
    cipher = RequestCipher(open_cipher)
    ctx = SearchContext(
        conn,
        user_id,
        cipher,
        q,
        Filters(start, end, content_type, topic_id),
        MAX_RESULTS,
        load_embedder,
        candidates,
        timings,
    )
    ranked = ranker(ctx)[:MAX_RESULTS]
    page = ranked[offset : offset + limit]
    if not page:
        return [], None
    following = offset + limit
    next_cursor = browse_cursor.encode_search(following) if following < len(ranked) else None
    return _hits(ctx, page), next_cursor


def _hits(ctx: SearchContext, page: list[RankedItem]) -> list[SearchHit]:
    """Item fields and snippets for the page only (R-7)."""
    rows = items.find_by_ids(ctx.conn, ctx.user_id, [entry.item_id for entry in page])
    matched = [entry.matched_chunk.chunk_id for entry in page if entry.matched_chunk]
    texts = chunks.texts_for(ctx.conn, ctx.user_id, matched) if matched else {}
    found = topics.topic_ids_for(ctx.conn, ctx.user_id, list(rows))
    cipher = ctx.cipher()
    hits = []
    for entry in page:
        row = rows.get(entry.item_id)
        if row is None:  # deleted since it was ranked
            continue
        text = None
        chunk = entry.matched_chunk
        if chunk is not None and chunk.chunk_id in texts:
            plain = _decrypt(cipher, chunk.chunk_id, "text", texts[chunk.chunk_id])
            text = snippet.cut(plain.decode())
        else:
            chunk = None
        item = _open(cipher, row, "searchItems", found.get(row.id, ()))
        hits.append(SearchHit(item, entry.score, chunk, text))
    return hits
