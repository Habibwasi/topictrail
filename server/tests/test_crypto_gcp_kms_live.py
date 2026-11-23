"""BAC-47: opt-in integration test against a real Cloud KMS test key ring (R-16).

Skipped unless `TOPICTRAIL_KMS_TEST_KEY_RING` is set. Uses Application Default Credentials
(`gcloud auth application-default login`), and the account needs the `topictrailKeyUser`
role on the test ring (server/README.md). Refuses any ring whose id lacks "test", so it
can't create keys in the production ring. Keys can't be deleted from Cloud KMS: every key
this test creates is scheduled for destruction before the test ends (free after 24 h).
"""

import os
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from app.crypto import (
    DecryptionError,
    KeyDestroyedError,
    UnknownKeyError,
    destroy_user_key,
    gcp_kms,
    open_user,
    provision_user,
)
from app.crypto.gcp_kms import CloudKmsKeyEncryptionKeys, KeyRing, user_key_name

_ENV = "TOPICTRAIL_KMS_TEST_KEY_RING"


def test_ring_guard(value: str) -> KeyRing:
    """Parse the test ring and refuse anything that isn't clearly a test ring."""
    ring = gcp_kms.parse_key_ring(value)
    if "test" not in ring.key_ring:
        raise ValueError(f"{_ENV} must name a test key ring (its id must contain 'test')")
    return ring


test_ring_guard.__test__ = False  # a helper, not a test


@pytest.mark.parametrize(
    "value",
    [
        "projects/p/locations/europe-west1/keyRings/topictrail-users",
        "projects/p-test/locations/europe-west1/keyRings/topictrail-users",
    ],
)
def test_guard_refuses_non_test_rings(value):
    with pytest.raises(ValueError, match="test key ring"):
        test_ring_guard(value)


def test_guard_accepts_test_ring():
    ring = test_ring_guard("projects/p/locations/europe-west1/keyRings/topictrail-test")
    assert ring.key_ring == "topictrail-test"


live = pytest.mark.skipif(not os.environ.get(_ENV), reason=f"{_ENV} not set")


@pytest.fixture
def live_client():
    return gcp_kms.new_client()


@pytest.fixture
def live_kek(live_client):
    ring = test_ring_guard(os.environ[_ENV])
    kek = CloudKmsKeyEncryptionKeys(live_client, ring)
    created: list[str] = []
    original = kek.create_key

    def tracking_create(user_id):
        name = original(user_id)
        created.append(name)
        return name

    kek.create_key = tracking_create  # provision_user goes through this too
    yield kek
    for name in created:
        try:
            kek.destroy(name)
        except Exception:  # cleanup must not hide the test result
            pass


@live
def test_live_full_flow_and_shredding(live_kek, live_client):
    user_id, item_id = uuid4(), uuid4()
    key_name, wrapped = provision_user(live_kek, user_id)
    assert key_name == user_key_name(test_ring_guard(os.environ[_ENV]), user_id)

    (version,) = live_client.list_crypto_key_versions(request={"parent": key_name})
    assert version.state.name == "ENABLED"
    assert version.protection_level.name == "SOFTWARE"
    assert version.algorithm.name == "GOOGLE_SYMMETRIC_ENCRYPTION"

    cipher = open_user(live_kek, user_id, key_name, wrapped)
    ct = cipher.encrypt_str("live title", table="content_items", row_id=item_id, field="title")
    again = open_user(live_kek, user_id, key_name, wrapped)
    assert again.decrypt_str(ct, table="content_items", row_id=item_id, field="title") == (
        "live title"
    )

    destroy_user_key(live_kek, key_name)
    with pytest.raises(KeyDestroyedError):
        open_user(live_kek, user_id, key_name, wrapped)
    destroy_user_key(live_kek, key_name)  # repeat succeeds
    with pytest.raises(KeyDestroyedError):
        live_kek.create_key(user_id)  # never recreated

    (version,) = live_client.list_crypto_key_versions(request={"parent": key_name})
    assert version.state.name == "DESTROY_SCHEDULED"
    until = version.destroy_time - datetime.now(UTC)
    assert timedelta(hours=23, minutes=50) < until <= timedelta(hours=24, minutes=5)


@live
def test_live_wrong_associated_data_is_decryption_error(live_kek):
    name = live_kek.create_key(uuid4())
    ct = live_kek.wrap(name, b"data key", b"ad")
    assert live_kek.unwrap(name, ct, b"ad") == b"data key"
    with pytest.raises(DecryptionError):
        live_kek.unwrap(name, ct, b"other")


@live
def test_live_unknown_key_is_unknown(live_kek):
    name = user_key_name(test_ring_guard(os.environ[_ENV]), uuid4())
    with pytest.raises(UnknownKeyError):
        live_kek.destroy(name)
