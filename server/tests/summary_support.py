"""Helpers for the BAC-58 PostgreSQL tests: topics with known members. Synthetic data only."""

import json
import uuid
from datetime import UTC, datetime

from topics_support import MODEL_VERSION, cluster_vectors, store_chunks, upload, user_id

from app.crypto import open_user
from app.jobs import summarize_topic
from app.repo import users as users_repo

TOPIC_NAME = "rust · ownership"


def cipher_for(api, name):
    owner = user_id(api, name)
    with api.pg.connect() as conn:
        user = users_repo.find_by_id(conn, owner)
    return open_user(api.kek, user.id, user.kms_key_name, user.wrapped_data_key)


def make_topic(
    api,
    name: str,
    titles: list[str],
    descriptions: list[str | None] | None = None,
    *,
    topic_name: str | None = TOPIC_NAME,
    embedded: bool = True,
    requested: bool = True,
) -> tuple[uuid.UUID, list[uuid.UUID]]:
    """Upload one video per title, give them descriptions and chunks, and put them all in one
    fresh topic, scores falling in upload order. Returns (topic id, item ids)."""
    items = upload(api, name, titles)
    owner = user_id(api, name)
    cipher = cipher_for(api, name)
    if embedded:
        store_chunks(api, name, items, cluster_vectors([0] * len(items)))
    topic_id = uuid.uuid4()
    sealed_name = (
        None
        if topic_name is None
        else cipher.encrypt_str(topic_name, table="topics", row_id=topic_id, field="name")
    )
    with api.pg.connect() as conn, conn.transaction():
        for item_id, description in zip(items, descriptions or [None] * len(items), strict=True):
            if description is not None:
                conn.execute(
                    "UPDATE content_items SET description = %s WHERE id = %s",
                    (
                        cipher.encrypt_str(
                            description, table="content_items", row_id=item_id, field="description"
                        ),
                        item_id,
                    ),
                )
        conn.execute(
            "INSERT INTO topics (id, user_id, name, algorithm, algorithm_version, created_at, "
            "updated_at, summary_requested_at) VALUES (%s, %s, %s, 'kmeans', 'test', now(), "
            "now(), %s)",
            (topic_id, owner, sealed_name, datetime.now(UTC) if requested else None),
        )
        for n, item_id in enumerate(items):
            conn.execute(
                "INSERT INTO topic_memberships (user_id, topic_id, content_item_id, score, "
                "created_at) VALUES (%s, %s, %s, %s, now())",
                (owner, topic_id, item_id, 1 - n / (len(items) + 1)),
            )
    return topic_id, items


def run_job(api, name, topic_id, model, *, allowed=lambda uid: True, **kwargs):
    return summarize_topic.run(
        api.pg.connect,
        api.kek,
        model,
        user_id(api, name),
        topic_id,
        model_version=MODEL_VERSION,
        allowed=allowed,
        **kwargs,
    )


def stored(api, name, topic_id) -> dict | None:
    """The decrypted summary row, or None."""
    owner = user_id(api, name)
    with api.pg.connect() as conn:
        row = conn.execute(
            "SELECT id, overview, sections, model_version, is_stale FROM summaries "
            "WHERE user_id = %s AND topic_id = %s",
            (owner, topic_id),
        ).fetchone()
        if row is None:
            return None
        sources = conn.execute(
            "SELECT content_item_id, position, source_timestamp_sec FROM summary_sources "
            "WHERE summary_id = %s ORDER BY position",
            (row[0],),
        ).fetchall()
    cipher = cipher_for(api, name)
    return {
        "id": row[0],
        "overview": cipher.decrypt_str(row[1], table="summaries", row_id=row[0], field="overview"),
        "sections": json.loads(
            cipher.decrypt_str(row[2], table="summaries", row_id=row[0], field="sections")
        ),
        "raw": (bytes(row[1]), bytes(row[2])),
        "model_version": row[3],
        "is_stale": row[4],
        "sources": sources,
    }


def marker(api, name, topic_id):
    with api.pg.connect() as conn:
        return conn.execute(
            "SELECT summary_requested_at FROM topics WHERE user_id = %s AND id = %s",
            (user_id(api, name), topic_id),
        ).fetchone()[0]
