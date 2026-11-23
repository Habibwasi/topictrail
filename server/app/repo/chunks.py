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
