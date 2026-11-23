"""The `embed_item` job: chunk one item, embed the chunks, store them encrypted (BAC-45).

R-11 idempotent: if the stored chunks already match (positions, fingerprints, model version),
nothing is written. Otherwise all of the item's chunks are replaced in one transaction that
first locks the item row, and the check is repeated under that lock, so two copies of the
job leave one set of chunks.
R-12 a missing item or user, a destroyed key, an undecryptable item or a blank title ends as
DONE (no retry); a temporary failure ends as RETRY. When the item still exists, it is marked
with the model version, so the sweep stops queuing it (PR #48 review).
R-13, R-14 the model runs outside any transaction; if the item was deleted meanwhile, the
write finds no row to lock and stores nothing.
R-17 logs carry the job name, the outcome, a fixed reason and the duration. Never IDs,
text or vectors.
"""

import enum
import logging
import time
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import UTC, datetime
from typing import Protocol
from uuid import UUID, uuid4

import numpy as np
import psycopg

from ..crypto import CryptoError, KeyEncryptionKeys, UserCipher, open_user
from ..embedding import fingerprint, vectors
from ..embedding.chunker import Chunk, chunk_item, clean
from ..embedding.errors import ModelUnavailableError
from ..repo import chunks as chunks_repo
from ..repo import items as items_repo
from ..repo import users as users_repo

log = logging.getLogger("topictrail.jobs")

TABLE = "content_chunks"
ITEMS_TABLE = "content_items"


class Outcome(enum.Enum):
    DONE = "done"  # finished, or can never succeed: don't retry
    RETRY = "retry"  # temporary failure: retry with back-off


class Embedder(Protocol):
    model_id: str
    dim: int
    centre: np.ndarray | None

    @property
    def model_version(self) -> str: ...

    def token_spans(self, text: str) -> list[tuple[int, int]]: ...

    def embed_passages(self, texts: list[str]) -> np.ndarray: ...


Connect = Callable[[], AbstractContextManager[psycopg.Connection]]


class _Done(Exception):
    """Ends the job as DONE with a fixed reason."""

    def __init__(self, reason: str) -> None:
        self.reason = reason


class _Skip(_Done):
    """Ends the job as DONE and marks the item: it can never be embedded with this version."""


def run(
    connect: Connect,
    kek: KeyEncryptionKeys,
    get_embedder: Callable[[], Embedder],
    user_id: UUID,
    item_id: UUID,
) -> Outcome:
    started = time.monotonic()
    try:
        reason = _run(connect, kek, get_embedder, user_id, item_id)
        outcome = Outcome.DONE
    except _Skip as skip:
        outcome, reason = Outcome.DONE, skip.reason
        _mark_skipped(connect, get_embedder, user_id, item_id)
    except _Done as done:
        outcome, reason = Outcome.DONE, done.reason
    except CryptoError as exc:  # destroyed or unknown key, undecryptable item: can't succeed
        outcome, reason = Outcome.DONE, type(exc).__name__
        _mark_skipped(connect, get_embedder, user_id, item_id)
    except ModelUnavailableError:
        outcome, reason = Outcome.RETRY, "model_unavailable"
    except psycopg.OperationalError:
        outcome, reason = Outcome.RETRY, "database_unavailable"
    except Exception as exc:  # unexpected: retry; Cloud Tasks caps the attempts
        outcome, reason = Outcome.RETRY, type(exc).__name__
    log.info(
        "job=embed_item outcome=%s reason=%s duration_ms=%d",
        outcome.value,
        reason,
        (time.monotonic() - started) * 1000,
    )
    return outcome


def _run(
    connect: Connect,
    kek: KeyEncryptionKeys,
    get_embedder: Callable[[], Embedder],
    user_id: UUID,
    item_id: UUID,
) -> str:
    # 1. Read (no transaction held while the model runs, R-14).
    with connect() as conn:
        user = users_repo.find_by_id(conn, user_id)
        if user is None:
            raise _Done("user_missing")
        stored_item = items_repo.find_text(conn, user_id, item_id)
        if stored_item is None:
            raise _Done("item_missing")
        stored = chunks_repo.current(conn, user_id, item_id)

    cipher = open_user(kek, user.id, user.kms_key_name, user.wrapped_data_key)
    title = cipher.decrypt_str(stored_item[0], table=ITEMS_TABLE, row_id=item_id, field="title")
    description = cipher.decrypt_str(
        stored_item[1], table=ITEMS_TABLE, row_id=item_id, field="description"
    )

    # 2. Chunk and fingerprint; stop if nothing changed.
    if not clean(title):  # the upload refuses blank titles; this covers older rows
        raise _Skip("blank_title")
    embedder = get_embedder()
    pieces = chunk_item(title or "", description, embedder.token_spans)
    wanted = [
        chunks_repo.StoredChunk(
            c.position, fingerprint.compute(cipher.mac, c.origin, c.text), embedder.model_version
        )
        for c in pieces
    ]
    if stored == wanted:
        return "unchanged"

    # 3. Embed, outside any transaction.
    matrix = embedder.embed_passages([c.text for c in pieces])
    rows = _seal(cipher, embedder, pieces, wanted, matrix)

    # 4. Lock the item and replace its chunks, unless it is gone or another copy won.
    with connect() as conn, conn.transaction():
        if not items_repo.lock_item(conn, user_id, item_id):
            raise _Done("item_deleted")
        if chunks_repo.current(conn, user_id, item_id) == wanted:
            return "unchanged"
        chunks_repo.replace(conn, user_id, item_id, rows)
    return "stored"


def _mark_skipped(
    connect: Connect, get_embedder: Callable[[], Embedder], user_id: UUID, item_id: UUID
) -> None:
    # Best effort: if this fails, the sweep queues the item again and the job ends the same way.
    try:
        version = get_embedder().model_version
        with connect() as conn, conn.transaction():
            items_repo.mark_embedding_skipped(conn, user_id, item_id, version)
    except Exception as exc:
        log.warning("job=embed_item outcome=mark_failed reason=%s", type(exc).__name__)


def _seal(
    cipher: UserCipher,
    embedder: Embedder,
    pieces: list[Chunk],
    wanted: list[chunks_repo.StoredChunk],
    matrix: np.ndarray,
) -> list[chunks_repo.ChunkRow]:
    now = datetime.now(UTC)
    rows = []
    for piece, meta, vector in zip(pieces, wanted, matrix, strict=True):
        chunk_id = uuid4()

        def seal(value: bytes, field: str, chunk_id: UUID = chunk_id) -> bytes:
            return cipher.encrypt_bytes(value, table=TABLE, row_id=chunk_id, field=field)  # type: ignore[return-value]

        rows.append(
            chunks_repo.ChunkRow(
                id=chunk_id,
                position=piece.position,
                text_origin=piece.origin,
                text=seal(piece.text.encode(), "text"),
                content_fingerprint=meta.content_fingerprint,
                embedding=seal(vectors.to_bytes(vector, embedder.dim), "embedding"),
                embedding_bin=seal(vectors.binarize(vector, embedder.centre), "embedding_bin"),
                embedding_model=embedder.model_id,
                embedding_model_version=embedder.model_version,
                embedding_dim=embedder.dim,
                embedded_at=now,
            )
        )
    return rows
