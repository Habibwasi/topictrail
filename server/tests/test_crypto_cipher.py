import hashlib
import hmac
import re
from pathlib import Path
from uuid import uuid4

import pytest
import tink
from tink import secret_key_access
from tink.proto import aes_gcm_pb2, hmac_pb2, tink_pb2

from app.crypto import (
    DecryptionError,
    InvalidWrappedKeyError,
    open_user,
    provision_user,
)
from app.crypto.keyring import unwrap_keyring

pytestmark = pytest.mark.usefixtures("no_network")

ITEM = "content_items"


def _raw_keys(kek, user_id, key_name, wrapped):
    keyring = unwrap_keyring(kek, key_name, user_id, wrapped)

    def first_key(handle):
        data = tink.proto_keyset_format.serialize(handle, secret_key_access.TOKEN)
        return tink_pb2.Keyset.FromString(data).key[0].key_data.value

    aes = aes_gcm_pb2.AesGcmKey.FromString(first_key(keyring.aead_keyset)).key_value
    mac = hmac_pb2.HmacKey.FromString(first_key(keyring.mac_keyset)).key_value
    return aes, mac


@pytest.fixture
def user(kek):
    user_id = uuid4()
    key_name, wrapped = provision_user(kek, user_id)
    return user_id, key_name, wrapped


@pytest.fixture
def cipher(kek, user):
    return open_user(kek, *user)


def test_provision_returns_wrapped_keys_without_raw_key_bytes(kek, user):
    user_id, key_name, wrapped = user
    assert key_name.endswith(f"user-{user_id}")
    assert isinstance(wrapped, bytes) and wrapped
    aes, mac = _raw_keys(kek, user_id, key_name, wrapped)
    assert len(aes) == 32 and len(mac) == 32
    assert aes not in wrapped and mac not in wrapped


@pytest.mark.parametrize(
    "value",
    [
        "Intro to topic models",
        "https://www.youtube.com/watch?v=abc",
        "",
        "x" * 200_000,
        "Ünïcødé ✓ 日本",
    ],
)
def test_round_trip(cipher, value):
    row = uuid4()
    encrypted = cipher.encrypt_str(value, table=ITEM, row_id=row, field="title")
    assert isinstance(encrypted, bytes)
    assert cipher.decrypt_str(encrypted, table=ITEM, row_id=row, field="title") == value


def test_bytes_round_trip(cipher):
    row = uuid4()
    data = bytes(range(256))
    encrypted = cipher.encrypt_bytes(data, table="content_chunks", row_id=row, field="embedding")
    assert (
        cipher.decrypt_bytes(encrypted, table="content_chunks", row_id=row, field="embedding")
        == data
    )


def test_none_passes_through(cipher):
    row = uuid4()
    assert cipher.encrypt_str(None, table=ITEM, row_id=row, field="text") is None
    assert cipher.decrypt_str(None, table=ITEM, row_id=row, field="text") is None


def test_same_value_encrypts_differently(cipher):
    row = uuid4()
    a = cipher.encrypt_str("same", table=ITEM, row_id=row, field="title")
    b = cipher.encrypt_str("same", table=ITEM, row_id=row, field="title")
    assert a != b


@pytest.mark.parametrize(
    "change",
    [
        {"row_id": uuid4()},
        {"field": "text"},
        {"table": "summaries"},
    ],
)
def test_wrong_context_fails(cipher, change):
    ctx = {"table": ITEM, "row_id": uuid4(), "field": "title"}
    encrypted = cipher.encrypt_str("secret title", **ctx)
    with pytest.raises(DecryptionError):
        cipher.decrypt_str(encrypted, **(ctx | change))


def test_other_users_cipher_fails(kek, cipher):
    other = open_user(kek, *_provision(kek))
    ctx = {"table": ITEM, "row_id": uuid4(), "field": "title"}
    encrypted = cipher.encrypt_str("secret title", **ctx)
    with pytest.raises(DecryptionError):
        other.decrypt_str(encrypted, **ctx)


def test_wrong_user_id_with_right_key_fails(kek, user):
    user_id, key_name, wrapped = user
    with pytest.raises(DecryptionError):
        open_user(kek, uuid4(), key_name, wrapped)


def test_changed_ciphertext_fails(cipher):
    ctx = {"table": ITEM, "row_id": uuid4(), "field": "title"}
    encrypted = bytearray(cipher.encrypt_str("secret title", **ctx))
    encrypted[-1] ^= 0x01
    with pytest.raises(DecryptionError):
        cipher.decrypt_str(bytes(encrypted), **ctx)


def test_error_message_reveals_nothing(kek, user, cipher):
    user_id, key_name, wrapped = user
    aes, mac = _raw_keys(kek, user_id, key_name, wrapped)
    ctx = {"table": ITEM, "row_id": uuid4(), "field": "title"}
    encrypted = cipher.encrypt_str("very secret title", **ctx)
    with pytest.raises(DecryptionError) as info:
        cipher.decrypt_str(encrypted, **(ctx | {"field": "text"}))
    message = str(info.value)
    assert "very secret title" not in message
    assert aes.hex() not in message and mac.hex() not in message
    assert info.value.__cause__ is None and info.value.__suppress_context__


def test_url_hash_is_plain_hmac_sha256(kek, user, cipher):
    user_id, key_name, wrapped = user
    _, mac = _raw_keys(kek, user_id, key_name, wrapped)
    url = "https://www.youtube.com/watch?v=abc"
    digest = cipher.url_hash(url)
    assert len(digest) == 32
    assert digest == hmac.new(mac, url.encode(), hashlib.sha256).digest()


def test_url_hash_stable_after_reopening(kek, user, cipher):
    url = "https://example.com/article"
    assert open_user(kek, *user).url_hash(url) == cipher.url_hash(url)


def test_url_hash_differs_between_users(kek, cipher):
    other = open_user(kek, *_provision(kek))
    url = "https://example.com/article"
    assert cipher.url_hash(url) != other.url_hash(url)


def test_wrapped_value_format(kek, user):
    user_id, key_name, wrapped = user
    assert wrapped[0] == 0x01
    for bad in (b"", b"\x02" + wrapped[1:], wrapped[:-1], wrapped + b"\x00", wrapped[:3]):
        with pytest.raises(InvalidWrappedKeyError):
            open_user(kek, user_id, key_name, bad)


def test_context_names_cannot_contain_separator(cipher):
    with pytest.raises(ValueError):
        cipher.encrypt_str("x", table="a|b", row_id=uuid4(), field="title")
    with pytest.raises(ValueError):
        cipher.encrypt_str("x", table=ITEM, row_id=uuid4(), field="")


def test_module_uses_tink_for_all_cryptography():
    source = "\n".join(
        p.read_text(encoding="utf-8")
        for p in (Path(__file__).parents[1] / "app" / "crypto").glob("*.py")
    )
    assert not re.search(r"^\s*(import|from)\s+(cryptography|hashlib|hmac|Crypto)\b", source, re.M)


def _provision(kek):
    user_id = uuid4()
    return (user_id, *provision_user(kek, user_id))
