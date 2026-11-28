"""BAC-47 step 3: choosing the KEK backend (R-1, R-2), the 503 answer (R-8) and the
orphaned-key log when KMS is down during account creation."""

import asyncio
import contextlib
import logging
import uuid

import pytest
from fake_kms import FakeKms  # tests/ is on sys.path (pytest rootdir mode)
from fastapi.testclient import TestClient

from app import accounts, auth, config, db
from app.auth import FirebaseIdentity
from app.crypto import (
    CloudKmsKeyEncryptionKeys,
    KeyServiceUnavailableError,
    LocalKeyEncryptionKeys,
    gcp_kms,
)
from app.main import app, lifespan
from app.repo import deleted_identities, users

RING = "projects/tt-test/locations/europe-west1/keyRings/topictrail-test"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch, tmp_path):
    for var in ("TOPICTRAIL_KEK_BACKEND", "TOPICTRAIL_KMS_KEY_RING"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("TOPICTRAIL_LOCAL_KEK_DIR", str(tmp_path / "keys"))
    monkeypatch.setattr(gcp_kms, "new_client", FakeKms)
    config.clear_kek_cache()
    yield
    config.clear_kek_cache()


# --- Backend choice (R-1, R-2) ---


def test_default_backend_is_local():
    assert isinstance(config.get_kek(), LocalKeyEncryptionKeys)


def test_local_backend_can_be_named(monkeypatch):
    monkeypatch.setenv("TOPICTRAIL_KEK_BACKEND", "local")
    assert isinstance(config.get_kek(), LocalKeyEncryptionKeys)


def test_gcp_kms_backend(monkeypatch):
    monkeypatch.setenv("TOPICTRAIL_KEK_BACKEND", "gcp-kms")
    monkeypatch.setenv("TOPICTRAIL_KMS_KEY_RING", RING)
    kek = config.get_kek()
    assert isinstance(kek, CloudKmsKeyEncryptionKeys)
    assert config.get_kek() is kek  # one client per process
    assert kek.create_key(uuid.uuid4()).startswith(f"{RING}/cryptoKeys/user-")


def test_gcp_kms_without_key_ring_names_the_variable(monkeypatch):
    monkeypatch.setenv("TOPICTRAIL_KEK_BACKEND", "gcp-kms")
    with pytest.raises(config.ConfigError, match="TOPICTRAIL_KMS_KEY_RING"):
        config.get_kek()


def test_unknown_backend_is_refused_not_local(monkeypatch):
    monkeypatch.setenv("TOPICTRAIL_KEK_BACKEND", "aws")
    with pytest.raises(config.ConfigError, match="TOPICTRAIL_KEK_BACKEND"):
        config.get_kek()


def test_gcp_kms_outside_eu_is_refused(monkeypatch):
    monkeypatch.setenv("TOPICTRAIL_KEK_BACKEND", "gcp-kms")
    monkeypatch.setenv(
        "TOPICTRAIL_KMS_KEY_RING", "projects/p/locations/us-central1/keyRings/topictrail-users"
    )
    with pytest.raises(config.ConfigError, match="EU"):
        config.get_kek()


def test_startup_fails_on_bad_config(monkeypatch):
    monkeypatch.setenv("TOPICTRAIL_KEK_BACKEND", "gcp-kms")

    async def start():
        async with lifespan(app):
            pass

    with pytest.raises(config.ConfigError):
        asyncio.run(start())


# --- 503 for an unavailable key service (R-8) ---


def test_key_service_outage_is_503_problem(caplog):
    def down():
        raise KeyServiceUnavailableError("the key service is unavailable")

    app.dependency_overrides[accounts.current_user] = down
    app.dependency_overrides[db.get_conn] = lambda: None
    try:
        with caplog.at_level(logging.INFO):
            resp = TestClient(app).get("/v1/settings", headers={"Authorization": "Bearer x"})
    finally:
        app.dependency_overrides.clear()
    assert resp.status_code == 503
    assert resp.headers["content-type"].startswith("application/problem+json")
    assert resp.json()["code"] == "UNAVAILABLE"
    assert "cryptoKeys" not in resp.text
    assert "cryptoKeys" not in caplog.text


@pytest.mark.parametrize("path", ["/v1/settings", "/v1/export"])
def test_the_account_rules_reach_every_route_including_the_export(monkeypatch, caplog, path):
    """`/v1/export` resolves its user through `current_user_until_return` (BAC-44 R-11), not
    `current_user`. Both must apply `accounts.signed_in_user`, so a check there (here: a key
    service outage) reaches the export too. The outage while the export opens the key is
    in `test_export_pg.py`."""

    def down(*_args, **_kwargs):
        raise KeyServiceUnavailableError("projects/p/locations/l/keyRings/r/cryptoKeys/k")

    monkeypatch.setattr(accounts, "signed_in_user", down)
    app.dependency_overrides[auth.require_firebase_identity] = lambda: FirebaseIdentity(
        "uid", "https://securetoken.google.com/test", "a@example.com", True
    )
    app.dependency_overrides[db.get_conn] = lambda: None
    app.dependency_overrides[config.get_kek] = lambda: None
    try:
        with caplog.at_level(logging.INFO):
            resp = TestClient(app).get(path, headers={"Authorization": "Bearer x"})
    finally:
        app.dependency_overrides.clear()
    assert resp.status_code == 503
    assert resp.headers["content-type"].startswith("application/problem+json")
    assert resp.json()["code"] == "UNAVAILABLE"
    assert "cryptoKeys" not in resp.text
    assert "cryptoKeys" not in caplog.text


# --- Orphaned key logged when KMS is down during a lost race (found in step 2) ---


class _DownOnDestroy(LocalKeyEncryptionKeys):
    def destroy(self, key_name: str) -> None:
        raise KeyServiceUnavailableError("the key service is unavailable")


class _Conn:
    @contextlib.contextmanager
    def transaction(self):
        yield


def test_lost_race_with_kms_down_logs_the_orphaned_key(monkeypatch, tmp_path, caplog):
    identity = FirebaseIdentity(uid="u1", issuer="iss", email="a@example.test", email_verified=True)
    monkeypatch.setattr(users, "find_by_identity", lambda *a: None)
    monkeypatch.setattr(deleted_identities, "exists", lambda *a: False)  # not deleted (BAC-42)
    monkeypatch.setattr(deleted_identities, "lock", lambda *a: None)
    monkeypatch.setattr(users, "insert_user", lambda *a: None)  # another request won
    kek = _DownOnDestroy(tmp_path / "keys")
    with pytest.raises(KeyServiceUnavailableError):
        accounts.get_or_create_user(_Conn(), kek, identity)
    (record,) = [r for r in caplog.records if "orphaned" in r.getMessage()]
    assert "local/keyRings/topictrail/cryptoKeys/user-" in record.getMessage()
