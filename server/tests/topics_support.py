"""Helpers for the BAC-57 PostgreSQL tests: users with items whose chunk vectors fall into
known clusters. Synthetic data only."""

import uuid
from datetime import UTC, datetime, timedelta

import numpy as np

from app.crypto import open_user
from app.embedding import fingerprint, vectors
from app.embedding.fake import FakeEmbedder
from app.repo import chunks as chunks_repo
from app.repo import users as users_repo

ISSUER = "https://securetoken.google.com/topictrail-test"
MODEL_VERSION = FakeEmbedder.model_version
WORDS = [
    ("rust", "borrow", "checker", "ownership", "lifetimes"),
    ("sourdough", "bread", "starter", "baking", "flour"),
    ("marathon", "running", "training", "interval", "pace"),
]


def auth(name: str) -> dict:
    return {"Authorization": f"Bearer {name}"}


def user_id(api, name: str) -> uuid.UUID:
    with api.pg.connect() as conn:
        return users_repo.find_by_identity(conn, ISSUER, name).id


def upload(api, name: str, titles: list[str], *, start: datetime | None = None) -> list[uuid.UUID]:
    """Consent, unpause and upload one video per title (newest last); return their IDs."""
    if api.get("/v1/consent", headers=auth(name)).json()["active"] is None:
        assert api.post(
            "/v1/consent",
            headers=auth(name),
            json={"consentVersion": "2026-10-30", "allowedTypes": ["VIDEO"]},
        ).is_success
        assert api.patch(
            "/v1/settings", headers=auth(name), json={"trackingPaused": False}
        ).is_success
    start = start or datetime(2026, 10, 1, tzinfo=UTC)
    tag = uuid.uuid4().hex[:8]
    client_ids: dict[int, uuid.UUID] = {}
    ids = []
    for offset in range(0, len(titles), 100):
        batch = []
        for i, title in enumerate(titles[offset : offset + 100], start=offset):
            at = (start + timedelta(minutes=i)).isoformat().replace("+00:00", "Z")
            batch.append(
                {
                    "clientItemId": str(client_ids.setdefault(i, uuid.uuid4())),
                    "archiveGeneration": _generation(api, name),
                    "platform": "YOUTUBE",
                    "platformItemId": f"{tag}{i:05d}",
                    "sourceUrl": f"https://www.youtube.com/watch?v={tag}{i:05d}",
                    "title": title,
                    "contentType": "VIDEO",
                    "capturedAt": at,
                    "events": [
                        {
                            "occurredAt": at,
                            "metric": "WATCH_RATIO",
                            "observedValue": 0.5,
                            "thresholdValue": 0.1,
                            "ruleVersion": "watch-ratio-v1",
                            "watchedSeconds": 300,
                            "videoDurationSeconds": 600,
                        }
                    ],
                }
            )
        response = api.post("/v1/sync/items", headers=auth(name), json={"items": batch})
        assert response.status_code == 200, response.text
    owner = user_id(api, name)
    with api.pg.connect() as conn:
        found = dict(
            conn.execute(
                "SELECT client_item_id, id FROM content_items WHERE user_id = %s", (owner,)
            ).fetchall()
        )
    for i in range(len(titles)):
        ids.append(found[client_ids[i]])
    return ids


def _generation(api, name: str) -> int:
    return api.get("/v1/settings", headers=auth(name)).json()["archiveGeneration"]


def cluster_vectors(labels: list[int], seed: int = 1) -> list[np.ndarray]:
    """One normalised vector per label: tight around one axis per label."""
    rng = np.random.default_rng(seed)
    rows = []
    for label in labels:
        v = np.eye(384)[label % 384] + rng.normal(scale=0.4 / np.sqrt(384), size=384)
        rows.append((v / np.linalg.norm(v)).astype(np.float32))
    return rows


def store_chunks(api, name: str, item_ids, vecs, *, version: str = MODEL_VERSION) -> None:
    """One TITLE chunk per item with the given vector, sealed like the embed job does."""
    owner = user_id(api, name)
    with api.pg.connect() as conn:
        user = users_repo.find_by_id(conn, owner)
        cipher = open_user(api.kek, user.id, user.kms_key_name, user.wrapped_data_key)
        with conn.transaction():
            for item_id, vec in zip(item_ids, vecs, strict=True):
                chunk_id = uuid.uuid4()

                def seal(value: bytes, field: str, chunk_id=chunk_id) -> bytes:
                    return cipher.encrypt_bytes(
                        value, table="content_chunks", row_id=chunk_id, field=field
                    )

                chunks_repo.replace(
                    conn,
                    owner,
                    item_id,
                    [
                        chunks_repo.ChunkRow(
                            id=chunk_id,
                            position=0,
                            text_origin="TITLE",
                            text=seal(b"chunk", "text"),
                            content_fingerprint=fingerprint.compute(
                                cipher.mac, "TITLE", f"{item_id}|{vec[:4].tolist()}"
                            ),
                            embedding=seal(vectors.to_bytes(vec, 384), "embedding"),
                            embedding_bin=seal(vectors.binarize(vec, None), "embedding_bin"),
                            embedding_model="fake-embedder",
                            embedding_model_version=version,
                            embedding_dim=384,
                            embedded_at=datetime.now(UTC),
                        )
                    ],
                )


def seed(api, name: str, per_group: int = 10, groups: int = 3, canary: str = "") -> list:
    """`groups` × `per_group` embedded items; returns [(item id, label)]."""
    labels = [g for g in range(groups) for _ in range(per_group)]
    titles = [
        f"{canary}{' '.join(WORDS[g][:3])} {WORDS[g][3 + i % 2]} part {i}"
        for i, g in enumerate(labels)
    ]
    ids = upload(api, name, titles)
    store_chunks(api, name, ids, cluster_vectors(labels))
    return list(zip(ids, labels, strict=True))
