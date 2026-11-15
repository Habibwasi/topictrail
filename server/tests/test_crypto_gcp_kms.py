"""BAC-47: Cloud KMS backend, tested against an in-memory fake of the KMS client."""

from uuid import UUID, uuid4

import pytest
from fake_kms import FakeKms  # tests/ is on sys.path (pytest rootdir import mode)
from google.api_core import exceptions as gexc

from app.crypto.errors import UnknownKeyError
from app.crypto.gcp_kms import KeyRing, check_user_key_name, parse_key_ring, user_key_name

RING = "projects/tt-test/locations/europe-west1/keyRings/topictrail-test"


# --- Key ring names (R-2) ---


@pytest.mark.parametrize(
    "location", ["europe-west1", "europe-north1", "europe-west10", "europe", "eur4", "eur5"]
)
def test_eu_locations_are_accepted(location):
    ring = parse_key_ring(f"projects/p-1/locations/{location}/keyRings/r_1-a")
    assert ring == KeyRing("p-1", location, "r_1-a")
    assert ring.name == f"projects/p-1/locations/{location}/keyRings/r_1-a"


@pytest.mark.parametrize("location", ["us-central1", "global", "us", "asia", "nam4", "eu", ""])
def test_non_eu_locations_are_refused(location):
    with pytest.raises(ValueError, match="EU"):
        parse_key_ring(f"projects/p/locations/{location}/keyRings/r")


@pytest.mark.parametrize(
    "value",
    [
        "",
        "topictrail-users",
        "projects/p/locations/europe-west1",
        "projects/p/locations/europe-west1/keyRings/",
        "projects/p/locations/europe-west1/keyRings/r/cryptoKeys/k",
        " projects/p/locations/europe-west1/keyRings/r",
        "projects/p/locations/europe-west1/keyRings/r/",
    ],
)
def test_malformed_key_rings_are_refused(value):
    with pytest.raises(ValueError, match="TOPICTRAIL_KMS_KEY_RING"):
        parse_key_ring(value)


# --- Key names (R-3, R-4) ---


def test_user_key_name_holds_only_the_user_uuid():
    ring = parse_key_ring(RING)
    user_id = UUID("12345678-1234-5678-1234-567812345678")
    assert user_key_name(ring, user_id) == (
        f"{RING}/cryptoKeys/user-12345678-1234-5678-1234-567812345678"
    )


def test_check_accepts_own_user_keys():
    ring = parse_key_ring(RING)
    user_id = uuid4()
    assert check_user_key_name(ring, user_key_name(ring, user_id)) == user_id


@pytest.mark.parametrize(
    "name",
    [
        "",
        "local/keyRings/topictrail/cryptoKeys/user-12345678-1234-5678-1234-567812345678",
        # another ring, another project, another location
        "projects/tt-test/locations/europe-west1/keyRings/other/cryptoKeys/"
        "user-12345678-1234-5678-1234-567812345678",
        "projects/other/locations/europe-west1/keyRings/topictrail-test/cryptoKeys/"
        "user-12345678-1234-5678-1234-567812345678",
        "projects/tt-test/locations/europe-west4/keyRings/topictrail-test/cryptoKeys/"
        "user-12345678-1234-5678-1234-567812345678",
        # not a user key, a version, or a malformed UUID
        f"{RING}/cryptoKeys/admin",
        f"{RING}/cryptoKeys/user-12345678-1234-5678-1234-567812345678/cryptoKeyVersions/1",
        f"{RING}/cryptoKeys/user-12345678123456781234567812345678",
        f"{RING}/cryptoKeys/user-12345678-1234-5678-1234-56781234567Z",
        f"{RING}/cryptoKeys/user-12345678-1234-5678-1234-567812345678 ",
    ],
)
def test_check_refuses_foreign_names(name):
    with pytest.raises(UnknownKeyError):
        check_user_key_name(parse_key_ring(RING), name)


# --- The fake behaves like Cloud KMS where our code depends on it ---


def _key(fake: FakeKms, key_id: str = "user-1") -> str:
    return fake.create_crypto_key(
        request={"parent": RING, "crypto_key_id": key_id, "crypto_key": {"purpose": 1}}
    ).name


def test_fake_round_trip_binds_aad():
    fake = FakeKms()
    name = _key(fake)
    ct = fake.encrypt(
        request={"name": name, "plaintext": b"pt", "additional_authenticated_data": b"ad"}
    ).ciphertext
    out = fake.decrypt(
        request={"name": name, "ciphertext": ct, "additional_authenticated_data": b"ad"}
    )
    assert out.plaintext == b"pt"
    with pytest.raises(gexc.InvalidArgument):
        fake.decrypt(
            request={"name": name, "ciphertext": ct, "additional_authenticated_data": b"x"}
        )


def test_fake_create_twice_is_already_exists():
    fake = FakeKms()
    _key(fake)
    with pytest.raises(gexc.AlreadyExists):
        _key(fake)


def test_fake_unknown_key_is_not_found():
    fake = FakeKms()
    with pytest.raises(gexc.NotFound):
        fake.encrypt(request={"name": f"{RING}/cryptoKeys/nope", "plaintext": b"pt"})


def test_fake_scheduled_version_refuses_use_and_second_destroy():
    fake = FakeKms()
    name = _key(fake)
    ct = fake.encrypt(request={"name": name, "plaintext": b"pt"}).ciphertext
    fake.destroy_crypto_key_version(request={"name": f"{name}/cryptoKeyVersions/1"})
    with pytest.raises(gexc.FailedPrecondition):
        fake.decrypt(request={"name": name, "ciphertext": ct})
    with pytest.raises(gexc.FailedPrecondition):
        fake.encrypt(request={"name": name, "plaintext": b"pt"})
    with pytest.raises(gexc.FailedPrecondition):
        fake.destroy_crypto_key_version(request={"name": f"{name}/cryptoKeyVersions/1"})
    assert fake.get_crypto_key(request={"name": name}).primary.state.name == "DESTROY_SCHEDULED"


def test_fake_injected_failures_come_first():
    fake = FakeKms()
    name = _key(fake)
    fake.fail("encrypt", gexc.ServiceUnavailable("down"))
    with pytest.raises(gexc.ServiceUnavailable):
        fake.encrypt(request={"name": name, "plaintext": b"pt"})
    assert fake.encrypt(request={"name": name, "plaintext": b"pt"}).ciphertext
