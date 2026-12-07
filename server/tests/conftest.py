import os
import socket
import uuid
from dataclasses import dataclass, field

import psycopg
import pytest
from psycopg import sql

from app.crypto import LocalKeyEncryptionKeys

ISSUER = "https://securetoken.google.com/topictrail-test"


class RecordingKek(LocalKeyEncryptionKeys):
    """Local KEK that records which keys were created and destroyed (R-2 tests)."""

    def __init__(self, directory) -> None:
        super().__init__(directory)
        self.created: list[str] = []
        self.destroyed: list[str] = []

    def create_key(self, user_id):
        name = super().create_key(user_id)
        self.created.append(name)
        return name

    def destroy(self, key_name):
        self.destroyed.append(key_name)
        super().destroy(key_name)


class FakeFirebase:
    """Stands in for Firebase account deletion (BAC-42). `deleted` lists uids in call order;
    `keys_destroyed_before` records how many keys were destroyed when each call came, to check
    the step order. Set `fail` to make the next calls raise it."""

    def __init__(self, kek: RecordingKek) -> None:
        self._kek = kek
        self.deleted: list[str] = []
        self.keys_destroyed_before: list[int] = []
        self.fail: Exception | None = None

    def delete_user(self, uid: str) -> None:
        if self.fail is not None:
            raise self.fail
        self.deleted.append(uid)
        self.keys_destroyed_before.append(len(self._kek.destroyed))


class RecordingQueue:
    """Job queue for API tests (BAC-45 R-7, R-8). Records each `enqueue_embed` call and
    whether the item was already committed then: visible from a separate connection."""

    def __init__(self, pg) -> None:
        self.pg = pg
        self.calls: list[tuple] = []
        self.committed: list[bool] = []
        self.regroups: list = []  # BAC-57: user ids, in call order
        self.summaries: list = []  # BAC-58: (user id, topic id), in call order
        self.error: Exception | None = None

    def enqueue_embed(self, user_id, item_id) -> None:
        if self.error is not None:
            raise self.error
        with self.pg.connect() as other:
            row = other.execute(
                "SELECT 1 FROM content_items WHERE user_id = %s AND id = %s", (user_id, item_id)
            ).fetchone()
        self.calls.append((user_id, item_id))
        self.committed.append(row is not None)

    def enqueue_regroup(self, user_id) -> None:
        if self.error is not None:
            raise self.error
        self.regroups.append(user_id)

    def enqueue_summary(self, user_id, topic_id) -> None:
        if self.error is not None:
            raise self.error
        self.summaries.append((user_id, topic_id))


@dataclass
class Pg:
    url: str
    schema: str
    before_lookup: list = field(default_factory=list)

    def connect(self) -> psycopg.Connection:
        conn = psycopg.connect(self.url, autocommit=True)
        conn.execute(sql.SQL("SET search_path TO {}, public").format(sql.Identifier(self.schema)))
        return conn


@pytest.fixture
def pg():
    """A fresh schema, migrated to the latest version, dropped afterwards (synthetic data)."""
    from app.migrate import migrate

    url = os.environ.get("BAC28_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set BAC28_TEST_DATABASE_URL to a dedicated PostgreSQL test database")
    schema = "test_" + uuid.uuid4().hex
    with psycopg.connect(url, autocommit=True) as admin:
        if not admin.info.dbname.startswith("bac28_test"):
            pytest.fail("Database name must start with bac28_test")
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
    handle = Pg(url, schema)
    try:
        with handle.connect() as conn:
            migrate(conn, "up")
        yield handle
    finally:
        with psycopg.connect(url, autocommit=True) as admin:
            admin.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


@pytest.fixture
def api(pg, tmp_path, monkeypatch):
    """The real app on the test schema. A bearer token `<name>` signs in as Firebase uid
    `<name>`; `noemail-<name>` has no verified email."""
    from fastapi.testclient import TestClient

    from app import auth, config, db
    from app.jobs.runtime import get_queue
    from app.main import app

    kek = RecordingKek(tmp_path / "keys")
    firebase = FakeFirebase(kek)
    queue = RecordingQueue(pg)

    def connection():
        with pg.connect() as conn:
            yield conn

    def verify(token: str) -> dict:
        for hook in pg.before_lookup:
            hook()
        if token.startswith("noemail-"):
            return {"uid": token, "iss": ISSUER}
        return {
            "uid": token,
            "iss": ISSUER,
            "email": f"{token}@example.test",
            "email_verified": True,
        }

    monkeypatch.setattr(auth, "verify_firebase_id_token", verify)
    monkeypatch.delenv(config.SIGNUP_ALLOWLIST, raising=False)  # BAC-42 R-19: open by default
    app.dependency_overrides[db.get_conn] = connection
    app.dependency_overrides[config.get_kek] = lambda: kek
    app.dependency_overrides[config.get_firebase_accounts] = lambda: firebase
    app.dependency_overrides[get_queue] = lambda: queue
    client = TestClient(app)
    client.kek = kek
    client.queue = queue
    client.firebase = firebase
    client.pg = pg
    yield client
    app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    """Each test starts with empty per-user windows (BAC-81)."""
    from app import rate_limit

    for window in rate_limit.ALL:
        window.reset()
    yield


@pytest.fixture
def kek(tmp_path):
    return LocalKeyEncryptionKeys(tmp_path / "keys")


@pytest.fixture
def no_network(monkeypatch):
    """Fail the test if anything opens a network socket (R-15)."""

    def refuse(*args, **kwargs):
        raise AssertionError("network access attempted")

    monkeypatch.setattr(socket, "socket", refuse)
    monkeypatch.setattr(socket, "create_connection", refuse)
