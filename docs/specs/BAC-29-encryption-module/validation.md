# BAC-29 – Encryption module: validation

How to prove each requirement in `requirement.md`. All proof is automated; there is no UI.

## 1. Commands (in `server/`, same as CI)

```sh
ruff check .
ruff format --check .
pytest
```

All three must pass (R-16). Tests are written **before** the code they cover (`plan.md` steps 2–4).

## 2. Automated tests

### `tests/test_crypto_kek.py` (local KEK stand-in)

| Test | Requirement |
|---|---|
| `create_key` for two users gives two different key names and two key files | R-1 |
| `wrap` then `unwrap` with the same key name and associated data returns the plaintext | R-12 |
| `unwrap` with another user's key name fails | R-1, R-9 |
| After `destroy`, `unwrap` raises `KeyDestroyedError` and the key file is gone | R-11 |
| Destruction and a retried destruction both remove any temporary hard link left by interrupted creation | R-11 |
| Destruction during concurrent creation removes unpublished temporary keys and the racing caller is refused | R-4, R-11 |
| If destruction removes the key between the first tombstone check and the read, `unwrap` raises `KeyDestroyedError` | R-12 |
| Nothing opens a network socket (a fixture patches `socket.socket` to raise) | R-15 |

### `tests/test_crypto_cipher.py`

| Test | Requirement |
|---|---|
| `provision_user` returns a key name and non-empty `bytes`; the bytes contain neither the raw AES key nor the raw HMAC key | R-3, R-4 |
| `open_user` with the provisioned values round-trips a title, a URL, an empty string, 200 000 characters of text and non-ASCII text | R-5, R-6 |
| `encrypt_str(None)` and `decrypt_str(None)` return `None` | R-6 |
| Encrypting the same title twice gives different ciphertexts | R-7 |
| Decrypting with a different row id, field name, table or user id raises `DecryptionError` | R-8, R-9 |
| Decrypting with another user's cipher raises `DecryptionError` | R-9 |
| Flipping one byte of a ciphertext raises `DecryptionError` | R-9 |
| The `DecryptionError` message contains neither the plaintext nor key bytes | R-9 |
| `url_hash` is 32 bytes and equals `hmac.new(raw_key, url, sha256).digest()` computed from the unwrapped keyset | R-10 |
| `url_hash` of the same URL is equal after re-opening the user (stable across unwrap) | R-10 |
| Two users get different `url_hash` values for the same URL | R-10 |
| The wrapped value starts with version byte `0x01`; an unknown version or a truncated value is rejected | R-3 |
| `app/crypto/` uses Tink for all cryptography (no `cryptography` package; `hashlib`/`hmac` only in tests) | R-14 |

### `tests/test_crypto_shredding.py` (the required test)

| Test | Requirement |
|---|---|
| Provision users A and B; encrypt each one's title, URL and text; copy every `wrapped_data_key` and ciphertext into a "backup". Destroy A's key. Then `open_user` for A from the backup raises `KeyDestroyedError`, none of A's backup ciphertexts can be decrypted, and B's backup still decrypts to the original values. | R-11, NFR-6 |
| After A's key is destroyed, a new `open_user` call for A fails even though A was opened before (nothing cached) | R-13 |

## 3. Review checks

| Check | Requirement |
|---|---|
| `git grep -n -E "print|logging" server/app/crypto` shows no logging of plaintext or keys | R-3, R-9 |
| `.keys/` is in `server/.gitignore`; `git status` shows no key files after running tests | R-3 |
| Class diagram unchanged; `wrappedDataKey`, `kmsKeyName` and `urlHash` appear only in the schema | R-17 |

## 4. Definition of done

- [ ] Decisions 1–4 in `requirement.md` section 6 confirmed (decision 4 agreed with Samuel in PR #18)
- [x] All tests in section 2 written and passing
- [x] Review checks in section 3 done
- [x] `server/README.md` has the *Encryption* section
- [x] Feature and top-level `CHANGELOG.md` entries written
- [ ] CI green on the PR; BAC-29 linked and moved to In Review
