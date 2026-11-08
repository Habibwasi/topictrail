import os
import stat
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

import pytest

from app.crypto import (
    DecryptionError,
    KeyDestroyedError,
    UnknownKeyError,
    destroy_user_key,
    open_user,
    provision_user,
)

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


@pytest.mark.parametrize("retry_destroy", [False, True])
def test_destroy_removes_key_alias_left_by_interrupted_creation(kek, tmp_path, retry_destroy):
    name = kek.create_key(uuid4())
    key_dir = tmp_path / "keys"
    (key_file,) = key_dir.glob("*.key")
    orphan = key_dir / f"{key_file.stem}.123.{uuid4().hex}.tmp"
    os.link(key_file, orphan)
    if retry_destroy:
        key_file.with_suffix(".destroyed").touch()
        key_file.unlink()

    kek.destroy(name)

    assert not key_file.exists()
    assert not orphan.exists()


def test_unwrap_reports_destroyed_when_deletion_wins_during_read(kek, monkeypatch):
    name = kek.create_key(uuid4())
    wrapped = kek.wrap(name, b"secret", b"ad")
    exists = Path.exists

    def destroy_after_tombstone_check(path):
        if path.suffix == ".destroyed":
            monkeypatch.setattr(Path, "exists", exists)
            kek.destroy(name)
            return False
        return exists(path)

    monkeypatch.setattr(Path, "exists", destroy_after_tombstone_check)
    with pytest.raises(KeyDestroyedError):
        kek.unwrap(name, wrapped, b"ad")


def test_destroyed_key_cannot_be_recreated(kek):
    user = uuid4()
    kek.destroy(kek.create_key(user))
    with pytest.raises(KeyDestroyedError):
        kek.create_key(user)


def test_unknown_and_malformed_key_names(kek):
    with pytest.raises(UnknownKeyError):
        kek.wrap(f"local/keyRings/topictrail/cryptoKeys/user-{uuid4()}", b"x", b"")
    with pytest.raises(UnknownKeyError):
        kek.wrap("local/keyRings/topictrail/cryptoKeys/../../etc", b"x", b"")
    with pytest.raises(UnknownKeyError):
        kek.destroy("projects/p/locations/eu/keyRings/r/cryptoKeys/k")


def test_key_files_are_private_whatever_the_umask(kek, tmp_path):
    old = os.umask(0o000)
    try:
        kek.destroy(kek.create_key(uuid4()))
        kek.create_key(uuid4())
    finally:
        os.umask(old)
    for path in (tmp_path / "keys").iterdir():
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert stat.S_IMODE((tmp_path / "keys").stat().st_mode) == 0o700


def test_create_key_is_idempotent_and_keeps_the_key(kek):
    user = uuid4()
    name = kek.create_key(user)
    wrapped = kek.wrap(name, b"secret", b"ad")
    assert kek.create_key(user) == name
    assert kek.unwrap(name, wrapped, b"ad") == b"secret"


def test_provisioning_can_be_retried_after_a_lost_result(kek):
    user = uuid4()
    provision_user(kek, user)  # the result was lost before the row was stored
    name, wrapped = provision_user(kek, user)
    assert open_user(kek, user, name, wrapped)


def test_concurrent_provisioning_never_replaces_a_used_key(kek):
    user = uuid4()
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda _: provision_user(kek, user), range(16)))
    assert len({name for name, _ in results}) == 1
    for name, wrapped in results:  # every caller's wrapped keys open, none was orphaned
        assert open_user(kek, user, name, wrapped)


def test_provisioning_a_destroyed_user_is_refused(kek):
    user = uuid4()
    name, _ = provision_user(kek, user)
    destroy_user_key(kek, name)
    with pytest.raises(KeyDestroyedError):
        provision_user(kek, user)


def test_destroy_during_create_never_leaves_a_live_key(kek, tmp_path, monkeypatch):
    user = uuid4()
    real_link = os.link

    def tombstone_then_link(src, dst):
        (tmp_path / "keys" / f"user-{user}.destroyed").touch()  # a destroy lands mid-create
        real_link(src, dst)

    monkeypatch.setattr(os, "link", tombstone_then_link)
    with pytest.raises(KeyDestroyedError):
        kek.create_key(user)
    assert list((tmp_path / "keys").glob("*.key")) == []
    assert list((tmp_path / "keys").glob("*.tmp")) == []


def test_destroy_cleans_up_temporary_file_of_racing_creator(kek, tmp_path, monkeypatch):
    user = uuid4()
    real_link = os.link

    def destroy_before_publish(source, destination):
        monkeypatch.setattr(os, "link", real_link)
        kek.destroy(kek.create_key(user))
        real_link(source, destination)

    monkeypatch.setattr(os, "link", destroy_before_publish)
    with pytest.raises(KeyDestroyedError):
        kek.create_key(user)
    assert list((tmp_path / "keys").iterdir()) == [tmp_path / "keys" / f"user-{user}.destroyed"]


def test_failed_write_leaves_no_temp_file(kek, tmp_path, monkeypatch):
    def broken(*_args, **_kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(os, "fdopen", broken)
    with pytest.raises(OSError):
        kek.create_key(uuid4())
    assert list((tmp_path / "keys").glob("*.tmp")) == []
