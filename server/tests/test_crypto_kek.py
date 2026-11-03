from uuid import uuid4

import pytest

from app.crypto import DecryptionError, KeyDestroyedError, UnknownKeyError

pytestmark = pytest.mark.usefixtures("no_network")


def test_each_user_gets_own_key(kek, tmp_path):
    a = kek.create_key(uuid4())
    b = kek.create_key(uuid4())
    assert a != b
    assert len(list((tmp_path / "keys").glob("*.key"))) == 2


def test_wrap_unwrap_round_trip(kek):
    name = kek.create_key(uuid4())
    wrapped = kek.wrap(name, b"secret", b"ad")
    assert wrapped != b"secret"
    assert kek.unwrap(name, wrapped, b"ad") == b"secret"


def test_unwrap_with_other_users_key_fails(kek):
    a = kek.create_key(uuid4())
    b = kek.create_key(uuid4())
    wrapped = kek.wrap(a, b"secret", b"ad")
    with pytest.raises(DecryptionError):
        kek.unwrap(b, wrapped, b"ad")


def test_unwrap_with_wrong_associated_data_fails(kek):
    name = kek.create_key(uuid4())
    wrapped = kek.wrap(name, b"secret", b"ad")
    with pytest.raises(DecryptionError):
        kek.unwrap(name, wrapped, b"other")


def test_destroy_removes_key_and_blocks_unwrap(kek, tmp_path):
    name = kek.create_key(uuid4())
    wrapped = kek.wrap(name, b"secret", b"ad")
    kek.destroy(name)
    assert list((tmp_path / "keys").glob("*.key")) == []
    with pytest.raises(KeyDestroyedError):
        kek.unwrap(name, wrapped, b"ad")
    kek.destroy(name)  # destroying twice is harmless


def test_destroyed_key_cannot_be_recreated(kek):
    user = uuid4()
    kek.destroy(kek.create_key(user))
    with pytest.raises(ValueError):
        kek.create_key(user)


def test_unknown_and_malformed_key_names(kek):
    with pytest.raises(UnknownKeyError):
        kek.wrap(f"local/keyRings/topictrail/cryptoKeys/user-{uuid4()}", b"x", b"")
    with pytest.raises(UnknownKeyError):
        kek.wrap("local/keyRings/topictrail/cryptoKeys/../../etc", b"x", b"")
    with pytest.raises(UnknownKeyError):
        kek.destroy("projects/p/locations/eu/keyRings/r/cryptoKeys/k")
