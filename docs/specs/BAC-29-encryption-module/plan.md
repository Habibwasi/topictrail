# BAC-29 – Encryption module: plan

Requirements: `requirement.md` (R-1 … R-17). Proof: `validation.md`.
Estimate: 10 h. Branch from `main`: `habib/bac-29-encryption`. Small commits; each step ends with `ruff check . && ruff format --check . && pytest` green in `server/`.

## 1. Starting point

`server/` on `main` is the BAC-25 starter: FastAPI with `GET /health`, ruff, pytest, Python ≥ 3.12. The database schema is in Samuel's open PR #18; this issue does not depend on it.

## 2. Target layout

```
server/
  app/
    crypto/
      __init__.py          # public API: provision_user, open_user, destroy_user_key, UserCipher, errors
      kek.py               # KeyEncryptionKeys protocol + LocalKeyEncryptionKeys
      keyring.py           # data keys: create, wrap into one value, unwrap (versioned format)
      cipher.py            # UserCipher: encrypt/decrypt fields, url_hash, associated data
      errors.py            # DecryptionError, KeyDestroyedError, UnknownKeyError
  tests/
    test_crypto_kek.py
    test_crypto_cipher.py
    test_crypto_shredding.py
```

## 3. Steps

### Step 1 – Dependency (0.5 h)
Add `tink>=1.16` to the `pyproject.toml` dependencies; `pip install -e ".[dev]"`. Wheels exist for Windows (checked: `tink-1.16.1-cp314-win_amd64`); the first CI run confirms Linux / Python 3.12 before more code is written. Add `.keys/` to `server/.gitignore` (decision 3).

### Step 2 – KEK interface and local stand-in (2 h, test first)
- `KeyEncryptionKeys` (a `typing.Protocol`): `create_key(user_id) -> key_name`, `wrap(key_name, plaintext, associated_data) -> bytes`, `unwrap(key_name, ciphertext, associated_data) -> bytes`, `destroy(key_name)`. The same operations Cloud KMS offers (R-12).
- `LocalKeyEncryptionKeys(directory)`: one Tink AES256-GCM keyset per user in `user-<uuid>.key`; key names look like Cloud KMS names (`local/keyRings/topictrail/cryptoKeys/user-<uuid>`) and are checked against a strict pattern before mapping to a file name. `destroy` deletes the key file and leaves a `user-<uuid>.destroyed` tombstone without key material; afterwards `unwrap` raises `KeyDestroyedError` (R-11), and a destroyed user's key can't be created again.
- The local keyset file is plaintext by design (it plays the part of the KMS hardware); the module docstring and the README say it is for development only.

### Step 3 – Data keys (2 h, test first)
- `create_keyring()`: a Tink `AES256_GCM` keyset and a Tink HMAC-SHA256 MAC keyset with RAW output prefix (R-2, see Step 4).
- `wrap_keyring(kek, key_name, user_id, keyring) -> bytes`: each keyset serialized with `tink.proto_keyset_format.serialize_encrypted`, using a Tink AEAD backed by the KEK and the user id as associated data. Value = `0x01` (version) + 4-byte length + AEAD keyset + 4-byte length + MAC keyset (decision 1, R-3).
- `unwrap_keyring(...)`: the reverse; rejects unknown versions and bad lengths.
- A small adapter class implements `tink.aead.Aead` by calling `kek.wrap/unwrap`, so Tink's own encrypted-keyset functions do the wrapping.

### Step 4 – UserCipher (2 h, test first)
- `associated_data(user_id, table, row_id, field)` builds the string from decision 2 (R-8).
- `encrypt_bytes / decrypt_bytes / encrypt_str / decrypt_str`; `None` in, `None` out (R-6). Tink's `TinkError` is caught and re-raised as `DecryptionError` without details (R-9).
- `url_hash(normalized_url)` = Tink MAC `compute_mac` (R-10). Tink normally prefixes MAC output with a 5-byte key id; the RAW template makes the result exactly the 32-byte HMAC, stable across wrap/unwrap.

### Step 5 – Public API (1 h)
`app/crypto/__init__.py`:
- `provision_user(kek, user_id) -> (kms_key_name, wrapped_data_key)` (R-4).
- `open_user(kek, user_id, kms_key_name, wrapped_data_key) -> UserCipher` (R-5).
- `destroy_user_key(kek, kms_key_name)` (R-11).

No module-level cache (R-13). A comment records the rule for later issues: any cache of `UserCipher` must be cleared by `destroy_user_key`.

### Step 6 – Crypto-shredding test and edge cases (1.5 h)
`test_crypto_shredding.py` (see `validation.md`): provision two users, encrypt fields, keep copies of each `wrapped_data_key` and ciphertext as a "backup", destroy user A's key, then show A's backup can't be opened while B's still works.

### Step 7 – Docs and wrap-up (1 h)
1. `server/README.md`: a short *Encryption* section (what is encrypted, the local stand-in, `.keys/` is dev-only).
2. Confirm no class-diagram change is needed (R-17); the schema already has both columns.
3. Feature `CHANGELOG.md` and top-level `CHANGELOG.md` entries.
4. Run `validation.md` section 4 and tick the checklist; comment in PR #18 about decision 4.
5. Open a PR into `main`, link BAC-29, move it to In Review.

## 4. Risks

| Risk | Handling |
|---|---|
| Tink's MAC prefix makes `urlHash` change if the keyset is re-serialized | RAW-prefix HMAC template (Step 4); a test checks stability across wrap/unwrap. |
| No `tink` wheel for the CI Python | Checked for Windows; Step 1's CI run confirms Linux 3.12 before more code is written. |
| Decision 1 rejected (separate column wanted) | Only the value format in `keyring.py` changes; the rest of the API stays. |
| Local key files committed by mistake | `.keys/` in `.gitignore`; tests only use `tmp_path`. |
| Cloud KMS destruction is delayed (at least 24 h) | The real adapter disables the key version first (immediate) and then schedules destruction; noted for the deployment issue (R-12). *Superseded 2026-11-15 by BAC-47:* scheduling destruction already makes KMS refuse the version at once, so the backend only schedules it; the period is 24 h. |

## 5. Done means

All requirements in `requirement.md` pass the checks in `validation.md`, CI is green on the PR, and the documents are consistent.
