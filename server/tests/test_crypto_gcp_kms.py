"""BAC-47: Cloud KMS backend, tested against an in-memory fake of the KMS client."""

import ast
from datetime import timedelta
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fake_kms import FakeKms, State, crc32c  # tests/ is on sys.path (pytest rootdir mode)
from google.api_core import exceptions as gexc
from google.auth import exceptions as auth_exc
from google.cloud import kms

from app.crypto import destroy_user_key, open_user, provision_user
from app.crypto.errors import (
    CryptoError,
    DecryptionError,
    KeyDestroyedError,
    KeyServiceUnavailableError,
    UnknownKeyError,
)
from app.crypto.gcp_kms import (
    CloudKmsKeyEncryptionKeys,
    KeyRing,
    check_user_key_name,
    parse_key_ring,
    user_key_name,
)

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
def test_check_refuses_foreign_names(name, caplog):
    # A mismatch between configuration and data, never "no such key" (R-4).
    with pytest.raises(KeyServiceUnavailableError) as info:
        check_user_key_name(parse_key_ring(RING), name)
    assert not isinstance(info.value, UnknownKeyError)
    assert "user-" not in caplog.text
    assert "user-" not in str(info.value)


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


# --- CloudKmsKeyEncryptionKeys (step 2) ---


class _Clock:
    """Fake monotonic clock; `sleep` advances it, so retries take no real time."""

    def __init__(self) -> None:
        self.now = 0.0
        self.sleeps: list[float] = []

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.now += seconds


@pytest.fixture
def fake():
    return FakeKms()


@pytest.fixture
def clock():
    return _Clock()


@pytest.fixture
def kms_kek(fake, clock, no_network):
    return CloudKmsKeyEncryptionKeys(
        fake, parse_key_ring(RING), deadline=10.0, clock=clock, sleep=clock.sleep
    )


def test_create_key_settings(kms_kek, fake):
    user_id = uuid4()
    name = kms_kek.create_key(user_id)
    assert name == f"{RING}/cryptoKeys/user-{user_id}"
    (req,) = fake.calls("create_crypto_key")
    assert req.parent == RING
    assert req.crypto_key_id == f"user-{user_id}"
    ck = req.crypto_key
    assert ck.purpose == kms.CryptoKey.CryptoKeyPurpose.ENCRYPT_DECRYPT
    assert ck.version_template.algorithm == (
        kms.CryptoKeyVersion.CryptoKeyVersionAlgorithm.GOOGLE_SYMMETRIC_ENCRYPTION
    )
    assert ck.version_template.protection_level == kms.ProtectionLevel.SOFTWARE
    assert not ck.rotation_period
    assert not ck.next_rotation_time
    assert ck.destroy_scheduled_duration == timedelta(hours=24)


def test_create_key_twice_returns_same_name(kms_kek, fake):
    user_id = uuid4()
    assert kms_kek.create_key(user_id) == kms_kek.create_key(user_id)
    assert len(fake.key_names()) == 1


def test_create_key_after_destroy_is_refused(kms_kek, fake):
    user_id = uuid4()
    kms_kek.destroy(kms_kek.create_key(user_id))
    with pytest.raises(KeyDestroyedError):
        kms_kek.create_key(user_id)
    assert len(fake.key_names()) == 1


def test_create_key_missing_ring_is_unavailable(kms_kek, fake):
    fake.fail("create_crypto_key", gexc.NotFound("KeyRing not found."))
    with pytest.raises(KeyServiceUnavailableError):
        kms_kek.create_key(uuid4())


def test_create_key_decides_from_versions_not_get(kms_kek, fake):
    user_id = uuid4()
    name = kms_kek.create_key(user_id)
    kms_kek.destroy(name)
    with pytest.raises(KeyDestroyedError):
        kms_kek.create_key(user_id)
    assert fake.calls("get_crypto_key") == []  # the role has no cryptoKeys.get (R-11)


def test_create_key_existing_but_disabled_is_unavailable_not_destroyed(kms_kek, fake):
    user_id = uuid4()
    name = kms_kek.create_key(user_id)
    fake.set_state(name, 1, State.DISABLED)
    with pytest.raises(KeyServiceUnavailableError):
        kms_kek.create_key(user_id)


def test_wrap_unwrap_round_trip_with_checksums(kms_kek, fake):
    name = kms_kek.create_key(uuid4())
    ct = kms_kek.wrap(name, b"data keys", b"ad")
    assert kms_kek.unwrap(name, ct, b"ad") == b"data keys"
    (enc,) = fake.calls("encrypt")
    assert enc.additional_authenticated_data == b"ad"
    assert enc.plaintext_crc32c == crc32c(b"data keys")
    assert enc.additional_authenticated_data_crc32c == crc32c(b"ad")
    (dec,) = fake.calls("decrypt")
    assert dec.ciphertext_crc32c == crc32c(ct)
    assert dec.additional_authenticated_data_crc32c == crc32c(b"ad")


@pytest.mark.parametrize(
    ("method", "fields"),
    [
        ("encrypt", {"ciphertext_crc32c": 1}),
        ("encrypt", {"verified_plaintext_crc32c": False}),
        ("encrypt", {"verified_additional_authenticated_data_crc32c": False}),
        ("encrypt", {"name": f"{RING}/cryptoKeys/other/cryptoKeyVersions/1"}),
        ("decrypt", {"plaintext_crc32c": 1}),
    ],
)
def test_bad_response_checksums_never_succeed(kms_kek, fake, method, fields):
    name = kms_kek.create_key(uuid4())
    ct = kms_kek.wrap(name, b"pt", b"ad")
    fake.tamper(method, **fields)
    with pytest.raises(KeyServiceUnavailableError):
        if method == "encrypt":
            kms_kek.wrap(name, b"pt", b"ad")
        else:
            kms_kek.unwrap(name, ct, b"ad")


def test_unwrap_wrong_ad_is_decryption_error(kms_kek):
    name = kms_kek.create_key(uuid4())
    ct = kms_kek.wrap(name, b"pt", b"ad")
    with pytest.raises(DecryptionError):
        kms_kek.unwrap(name, ct, b"other")


def test_unwrap_after_destroy_is_key_destroyed(kms_kek):
    name = kms_kek.create_key(uuid4())
    ct = kms_kek.wrap(name, b"pt", b"ad")
    kms_kek.destroy(name)
    with pytest.raises(KeyDestroyedError):
        kms_kek.unwrap(name, ct, b"ad")


def test_unwrap_unknown_key_is_unknown(kms_kek):
    with pytest.raises(UnknownKeyError):
        kms_kek.unwrap(user_key_name(parse_key_ring(RING), uuid4()), b"\0\0\0\1x", b"ad")


@pytest.mark.parametrize(
    "name",
    [
        f"{RING}/cryptoKeys/admin",
        # the configured ring was renamed or moved: the stored names point elsewhere
        "projects/tt-test/locations/europe-west1/keyRings/old-ring/cryptoKeys/"
        "user-12345678-1234-5678-1234-567812345678",
        # a key made by the local stand-in
        "local/keyRings/topictrail/cryptoKeys/user-12345678-1234-5678-1234-567812345678",
    ],
)
def test_foreign_key_name_is_unavailable_and_makes_no_call(kms_kek, fake, name):
    for op in (
        lambda n: kms_kek.wrap(n, b"pt", b"ad"),
        lambda n: kms_kek.unwrap(n, b"ct", b"ad"),
        kms_kek.destroy,
    ):
        with pytest.raises(KeyServiceUnavailableError):
            op(name)
    assert fake.requests == []


def test_transient_failures_are_retried(kms_kek, fake, clock):
    name = kms_kek.create_key(uuid4())
    fake.fail("encrypt", gexc.ServiceUnavailable("down"), gexc.ServiceUnavailable("down"))
    ct = kms_kek.wrap(name, b"pt", b"ad")
    assert kms_kek.unwrap(name, ct, b"ad") == b"pt"
    assert len(fake.calls("encrypt")) == 3
    assert len(clock.sleeps) == 2


@pytest.mark.parametrize(
    "exc",
    [
        gexc.ServiceUnavailable("down"),
        gexc.DeadlineExceeded("slow"),
        gexc.ResourceExhausted("quota"),
        gexc.InternalServerError("oops"),
    ],
)
def test_transient_until_deadline_is_unavailable_not_destroyed(kms_kek, fake, clock, exc):
    name = kms_kek.create_key(uuid4())
    ct = kms_kek.wrap(name, b"pt", b"ad")
    fake.fail("decrypt", *[exc] * 1000)
    with pytest.raises(KeyServiceUnavailableError):
        kms_kek.unwrap(name, ct, b"ad")
    assert clock.now <= 10.0
    assert len(fake.calls("decrypt")) > 1


@pytest.mark.parametrize(
    "exc",
    [
        gexc.PermissionDenied("no"),
        gexc.Unauthenticated("no creds"),
        auth_exc.RefreshError("token refresh failed"),
    ],
)
def test_permission_problems_are_unavailable_and_log_no_key_name(kms_kek, fake, caplog, exc):
    name = kms_kek.create_key(uuid4())
    fake.fail("encrypt", exc)
    with pytest.raises(KeyServiceUnavailableError) as info:
        kms_kek.wrap(name, b"pt", b"ad")
    assert len(fake.calls("encrypt")) == 1  # not retried
    assert "user-" not in caplog.text
    assert "user-" not in str(info.value)


def test_destroy_schedules_every_enabled_or_disabled_version(kms_kek, fake):
    name = kms_kek.create_key(uuid4())
    fake.add_version(name)
    fake.set_state(name, 1, State.DISABLED)
    kms_kek.destroy(name)
    versions = fake.list_crypto_key_versions(request={"parent": name})
    assert len(versions) == 2
    assert {v.state for v in versions} == {State.DESTROY_SCHEDULED}


def test_destroy_twice_succeeds(kms_kek, fake):
    name = kms_kek.create_key(uuid4())
    kms_kek.destroy(name)
    kms_kek.destroy(name)
    assert len(fake.calls("destroy_crypto_key_version")) == 1


def test_destroy_race_on_a_version_counts_as_done(kms_kek, fake, monkeypatch):
    # A concurrent call schedules the version between our listing and our destroy call.
    name = kms_kek.create_key(uuid4())
    real = fake.destroy_crypto_key_version

    def raced(request=None, **kw):
        real(request=request, **kw)
        raise gexc.FailedPrecondition("not in state ENABLED or DISABLED")

    monkeypatch.setattr(fake, "destroy_crypto_key_version", raced)
    kms_kek.destroy(name)
    versions = fake.list_crypto_key_versions(request={"parent": name})
    assert {v.state for v in versions} == {State.DESTROY_SCHEDULED}


def test_destroy_failed_precondition_leaving_a_version_enabled_is_unavailable(kms_kek, fake):
    # FAILED_PRECONDITION for another reason (e.g. an org policy): the key is still usable,
    # so destroy must not report success.
    name = kms_kek.create_key(uuid4())
    ct = kms_kek.wrap(name, b"pt", b"ad")
    fake.fail("destroy_crypto_key_version", gexc.FailedPrecondition("blocked by policy"))
    with pytest.raises(KeyServiceUnavailableError):
        kms_kek.destroy(name)
    assert kms_kek.unwrap(name, ct, b"ad") == b"pt"  # really still usable
    kms_kek.destroy(name)  # a retry finishes the job
    with pytest.raises(KeyDestroyedError):
        kms_kek.unwrap(name, ct, b"ad")


def test_destroy_that_answers_ok_but_changes_nothing_is_unavailable(kms_kek, fake, monkeypatch):
    name = kms_kek.create_key(uuid4())
    monkeypatch.setattr(
        fake, "destroy_crypto_key_version", lambda request=None, **kw: None
    )  # answers OK but changes nothing
    with pytest.raises(KeyServiceUnavailableError):
        kms_kek.destroy(name)


def test_destroy_unknown_key_is_unknown(kms_kek):
    with pytest.raises(UnknownKeyError):
        kms_kek.destroy(user_key_name(parse_key_ring(RING), uuid4()))


# --- BAC-29 flow through the KMS backend (R-10) ---


def test_bac29_flow_and_shredding(kms_kek):
    item_id = uuid4()
    users = []
    for _ in range(2):
        user_id = uuid4()
        key_name, wrapped = provision_user(kms_kek, user_id)
        cipher = open_user(kms_kek, user_id, key_name, wrapped)
        ct = cipher.encrypt_str("secret", table="content_items", row_id=item_id, field="title")
        users.append((user_id, key_name, wrapped, ct))

    (a_id, a_key, a_wrapped, _), (b_id, b_key, b_wrapped, b_ct) = users
    destroy_user_key(kms_kek, a_key)
    with pytest.raises(KeyDestroyedError):
        open_user(kms_kek, a_id, a_key, a_wrapped)
    cipher_b = open_user(kms_kek, b_id, b_key, b_wrapped)
    assert cipher_b.decrypt_str(b_ct, table="content_items", row_id=item_id, field="title") == (
        "secret"
    )


def test_outage_during_open_user_is_unavailable(kms_kek, fake):
    user_id = uuid4()
    key_name, wrapped = provision_user(kms_kek, user_id)
    fake.fail("decrypt", gexc.PermissionDenied("no"))
    with pytest.raises(KeyServiceUnavailableError):
        open_user(kms_kek, user_id, key_name, wrapped)


def test_errors_and_logs_carry_no_secrets(kms_kek, fake, caplog):
    name = kms_kek.create_key(uuid4())
    secret, ad = b"SECRET-PLAINTEXT", b"SECRET-AD"
    ct = kms_kek.wrap(name, secret, ad)
    cases = [
        (lambda: None, lambda: kms_kek.unwrap(name, ct, b"SECRET-OTHER-AD")),
        (
            lambda: fake.tamper("decrypt", plaintext_crc32c=1),
            lambda: kms_kek.unwrap(name, ct, ad),
        ),
        (
            lambda: fake.fail("encrypt", gexc.PermissionDenied("x")),
            lambda: kms_kek.wrap(name, secret, ad),
        ),
    ]
    messages = []
    for setup, op in cases:
        setup()
        with pytest.raises(CryptoError) as info:
            op()
        messages.append(str(info.value))
    text = " ".join(messages) + caplog.text
    for needle in ("SECRET", ct.hex()[:16], "user-"):
        assert needle not in text


def test_only_gcp_kms_module_imports_kms():
    app_dir = Path(__file__).resolve().parents[1] / "app"
    offenders = set()
    for path in app_dir.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            names = []
            if isinstance(node, ast.Import):
                names = [a.name for a in node.names]
            elif isinstance(node, ast.ImportFrom) and node.module:
                names = [node.module] + [f"{node.module}.{a.name}" for a in node.names]
            if any(n.startswith("google.cloud.kms") for n in names):
                offenders.add(path.relative_to(app_dir).as_posix())
    assert offenders == {"crypto/gcp_kms.py"}
