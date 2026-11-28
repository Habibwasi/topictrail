"""`content_chunks` (BAC-45). Values arrive here already encrypted."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

import psycopg


@dataclass(frozen=True)
class StoredChunk:
    """What the job compares to decide whether an item's chunks are current (R-11)."""

    position: int
    content_fingerprint: str
    embedding_model_version: str | None


@dataclass(frozen=True)
class ChunkRow:
    id: UUID
    position: int
    text_origin: str
    text: bytes
    content_fingerprint: str
    embedding: bytes
    embedding_bin: bytes
    embedding_model: str
    embedding_model_version: str
    embedding_dim: int
    embedded_at: datetime


def current(conn: psycopg.Connection, user_id: UUID, item_id: UUID) -> list[StoredChunk]:
    rows = conn.execute(
        "SELECT position, content_fingerprint, embedding_model_version FROM content_chunks "
        "WHERE user_id = %s AND content_item_id = %s ORDER BY position",
        (user_id, item_id),
    ).fetchall()
    return [StoredChunk(*row) for row in rows]


def replace(conn: psycopg.Connection, user_id: UUID, item_id: UUID, rows: list[ChunkRow]) -> None:
    """Swap all of the item's chunks for `rows`. Call inside a transaction holding the item
    lock (`items.lock_item`), so concurrent jobs can't interleave."""
    conn.execute(
        "DELETE FROM content_chunks WHERE user_id = %s AND content_item_id = %s",
        (user_id, item_id),
    )
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO content_chunks (id, user_id, content_item_id, position, text_origin, "
            "text, content_fingerprint, embedding, embedding_bin, embedding_model, "
            "embedding_model_version, embedding_dim, embedded_at) "
            "VALUES (%s, %s, %s, %s, %s::chunk_origin, %s, %s, %s, %s, %s, %s, %s, %s)",
            [
                (
                    row.id,
                    user_id,
                    item_id,
                    row.position,
                    row.text_origin,
                    row.text,
                    row.content_fingerprint,
                    row.embedding,
                    row.embedding_bin,
                    row.embedding_model,
                    row.embedding_model_version,
                    row.embedding_dim,
                    row.embedded_at,
                )
                for row in rows
            ],
        )


# --- Search (BAC-56). Every statement filters on the caller's user_id (R-15). ---


@dataclass(frozen=True)
class SearchRow:
    """A current chunk of one of the caller's candidate items; `embedding_bin` encrypted."""

    id: UUID
    item_id: UUID
    position: int
    text_origin: str
    embedding_bin: bytes


def bins_for_search(
    conn: psycopg.Connection,
    user_id: UUID,
    model_version: str,
    *,
    start: datetime | None,
    end: datetime | None,
    content_type: str | None,
    topic_id: UUID | None = None,
) -> list[SearchRow]:
    """The chunks semantic search scans (R-3, R-5): only `model_version`'s, only of items
    that pass BAC-41's filters (first capture in `[start, end)`, `content_type`), and none of
    an item the embedding job gave up on for this version."""
    where = [
        "c.user_id = %(user)s",
        "c.embedding_model_version = %(version)s",
        "i.embedding_skipped_version IS DISTINCT FROM %(version)s",
    ]
    params: dict[str, object] = {"user": user_id, "version": model_version}
    if start is not None:
        where.append("i.captured_at >= %(start)s")
        params["start"] = start
    if end is not None:
        where.append("i.captured_at < %(end)s")
        params["end"] = end
    if content_type is not None:
        where.append("i.content_type = %(type)s::content_type")
        params["type"] = content_type
    if topic_id is not None:  # BAC-57 R-23: the topic narrows the candidates before ranking
        where.append(
            "EXISTS (SELECT 1 FROM topic_memberships m WHERE m.user_id = i.user_id "
            "AND m.content_item_id = i.id AND m.topic_id = %(topic)s)"
        )
        params["topic"] = topic_id
    rows = conn.execute(
        "SELECT c.id, c.content_item_id, c.position, c.text_origin::text, c.embedding_bin "
        "FROM content_chunks c JOIN content_items i "
        "ON i.user_id = c.user_id AND i.id = c.content_item_id "
        f"WHERE {' AND '.join(where)}",  # noqa: S608 - fixed fragments, values are parameters
        params,
    ).fetchall()
    return [SearchRow(r[0], r[1], r[2], r[3], bytes(r[4])) for r in rows]


def embeddings_for(
    conn: psycopg.Connection, user_id: UUID, chunk_ids: list[UUID]
) -> dict[UUID, bytes]:
    """The encrypted float embeddings of the caller's chunks with these IDs (R-6)."""
    rows = conn.execute(
        "SELECT id, embedding FROM content_chunks WHERE user_id = %s AND id = ANY(%s)",
        (user_id, chunk_ids),
    ).fetchall()
    return {row[0]: bytes(row[1]) for row in rows}


def texts_for(conn: psycopg.Connection, user_id: UUID, chunk_ids: list[UUID]) -> dict[UUID, bytes]:
    """The encrypted texts of the caller's chunks with these IDs, for the page only (R-7)."""
    rows = conn.execute(
        "SELECT id, text FROM content_chunks WHERE user_id = %s AND id = ANY(%s)",
        (user_id, chunk_ids),
    ).fetchall()
    return {row[0]: bytes(row[1]) for row in rows}
