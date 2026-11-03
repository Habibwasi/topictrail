"""Crypto-shredding: once a user's key is destroyed, their data can't be decrypted (NFR-6)."""

from uuid import uuid4

import pytest

from app.crypto import (
    CryptoError,
    KeyDestroyedError,
    destroy_user_key,
    open_user,
    provision_user,
)

pytestmark = pytest.mark.usefixtures("no_network")

FIELDS = {
    "sourceUrl": "https://www.youtube.com/watch?v={who}",
    "title": "What {who} watched",
    "text": "Notes only {who} should ever read.",
}


def _store_user(kek):
    """Provision a user and encrypt one item, as the upload endpoint will."""
    user_id = uuid4()
    key_name, wrapped = provision_user(kek, user_id)
    cipher = open_user(kek, user_id, key_name, wrapped)
    item_id = uuid4()
    rows = {
        field: cipher.encrypt_str(
            value.format(who=user_id), table="content_items", row_id=item_id, field=field
        )
        for field, value in FIELDS.items()
    }
    return {
        "user_id": user_id,
        "kms_key_name": key_name,
        "wrapped_data_key": wrapped,
        "item_id": item_id,
        "ciphertexts": rows,
    }


def _decrypt_all(kek, backup):
    cipher = open_user(kek, backup["user_id"], backup["kms_key_name"], backup["wrapped_data_key"])
    return {
        field: cipher.decrypt_str(
            value, table="content_items", row_id=backup["item_id"], field=field
        )
        for field, value in backup["ciphertexts"].items()
    }


def test_destroyed_key_makes_backup_unreadable_and_spares_others(kek):
    # A "backup": copies of the users rows and encrypted item fields, as a database
    # backup would hold them.
    backup_a = _store_user(kek)
    backup_b = _store_user(kek)

    assert _decrypt_all(kek, backup_a)["title"] == f"What {backup_a['user_id']} watched"

    destroy_user_key(kek, backup_a["kms_key_name"])

    # A's data keys can no longer be unwrapped from the backup.
    with pytest.raises(KeyDestroyedError):
        _decrypt_all(kek, backup_a)

    # No other key that still exists opens A's ciphertexts either.
    cipher_b = open_user(
        kek, backup_b["user_id"], backup_b["kms_key_name"], backup_b["wrapped_data_key"]
    )
    for field, value in backup_a["ciphertexts"].items():
        with pytest.raises(CryptoError):
            cipher_b.decrypt_str(
                value, table="content_items", row_id=backup_a["item_id"], field=field
            )

    # B is unaffected.
    assert _decrypt_all(kek, backup_b) == {
        field: value.format(who=backup_b["user_id"]) for field, value in FIELDS.items()
    }


def test_nothing_cached_after_destruction(kek):
    backup = _store_user(kek)
    _decrypt_all(kek, backup)  # opened once before destruction

    destroy_user_key(kek, backup["kms_key_name"])

    with pytest.raises(KeyDestroyedError):
        open_user(kek, backup["user_id"], backup["kms_key_name"], backup["wrapped_data_key"])
