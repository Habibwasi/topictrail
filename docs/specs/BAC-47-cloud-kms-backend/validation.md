# BAC-47 – Cloud KMS backend for per-user keys: validation

How each requirement in `requirement.md` is proven. Unit tests run against an in-memory fake of the KMS client and need no network. Only the opt-in live test and the manual checks can prove behaviour against the real service: the error codes, the checksums, IAM, and that destruction really blocks unwrapping.

## 1. Commands (same as CI)

```sh
cd server
pip install -e ".[dev]"
ruff check .
ruff format --check .
pytest
```

Opt-in live test (test key ring only, credentials via `gcloud auth application-default login`):

```sh
TOPICTRAIL_KMS_TEST_KEY_RING=projects/<p>/locations/europe-west1/keyRings/topictrail-test pytest tests/test_crypto_gcp_kms_live.py
```

## 2. Automated tests

### `tests/test_config_kek.py`

| Test | Requirement |
|---|---|
| No `TOPICTRAIL_KEK_BACKEND` set → `get_kek()` is `LocalKeyEncryptionKeys` | R-1 |
| `TOPICTRAIL_KEK_BACKEND=gcp-kms` without `TOPICTRAIL_KMS_KEY_RING` → error naming the variable | R-1 |
| `TOPICTRAIL_KEK_BACKEND=aws` → error, not a silent fallback to local | R-1 |
| Backend chosen as `gcp-kms` with a key ring in `us-central1` → startup error | R-2 |

### `tests/test_crypto_gcp_kms.py`, key ring and key names (step 1)

| Test | Requirement |
|---|---|
| `europe-west1`, `europe-north1`, `europe-west10`, `europe`, `eur4`, `eur5` → accepted | R-2 |
| `us-central1`, `global`, `us`, `asia`, `nam4`, `eu`, empty → refused, message says EU | R-2 |
| Malformed rings (bare id, missing `keyRings/<r>`, a key name, leading space, trailing slash) → refused, message names `TOPICTRAIL_KMS_KEY_RING` | R-2 |
| `user_key_name(ring, u)` → `<ring>/cryptoKeys/user-<u>` | R-3 |
| `check_user_key_name` accepts own user keys; refuses a local name, another ring/project/location, `cryptoKeys/admin`, a version name, a UUID without dashes or with a bad character, trailing space → `KeyServiceUnavailableError` (never `UnknownKeyError`), no key name in the log or message | R-4, R-15 |
| The fake: AAD is bound; second create → `AlreadyExists`; unknown key → `NotFound`; a scheduled version refuses encrypt, decrypt and a second destroy (`FailedPrecondition`); injected failures come first | (test fidelity) |

### `tests/test_crypto_gcp_kms.py` (fake KMS client)

| Test | Requirement |
|---|---|
| `create_key(u)` → name `<ring>/cryptoKeys/user-<u>`; the fake recorded `SOFTWARE`, `GOOGLE_SYMMETRIC_ENCRYPTION`, no rotation and a 24 h `destroy_scheduled_duration` | R-3 |
| Name contains no email or Firebase UID (only the UUID passed in) | R-3 |
| `wrap`, `unwrap` and `destroy` with `cryptoKeys/admin`, a name in a renamed ring, or a local stand-in name → `KeyServiceUnavailableError`, and the fake got no call | R-4 |
| `create_key(u)` twice → same name, one key in the fake | R-5 |
| `create_key(u)` after `destroy` → `KeyDestroyedError`, no new key, decided by listing versions (no `get_crypto_key` call) | R-5, R-11 |
| `create_key(u)` when the existing key's only version is disabled → `KeyServiceUnavailableError`, not `KeyDestroyedError` | R-5 |
| `create_key` when the ring is missing (`NotFound` on create) → `KeyServiceUnavailableError` | R-7 |
| `wrap` then `unwrap` with the same AD → plaintext; the request carried AAD and CRC32C values | R-6 |
| Fake returns a wrong `ciphertext_crc32c`, `verified_plaintext_crc32c=False`, `verified_additional_authenticated_data_crc32c=False`, a version name of another key, or a wrong `plaintext_crc32c` on decrypt → retried, then `KeyServiceUnavailableError`, never a result | R-6, R-8 |
| `unwrap` with different AD → `DecryptionError` (fake raises `InvalidArgument`) | R-7 |
| `unwrap` after `destroy` → `KeyDestroyedError` (fake raises `FailedPrecondition`) | R-7, R-10 |
| `unwrap` with a well-formed name that doesn't exist → `UnknownKeyError` (`NotFound`) | R-7 |
| `ServiceUnavailable` twice then success → result (retried) | R-8 |
| `ServiceUnavailable` until the deadline → `KeyServiceUnavailableError`, not `KeyDestroyedError` | R-8 |
| `DeadlineExceeded`, `ResourceExhausted`, `InternalServerError` → `KeyServiceUnavailableError` | R-8 |
| `PermissionDenied`, `Unauthenticated` or `google.auth` `RefreshError` → `KeyServiceUnavailableError` after one call (not retried); neither the log line nor the message has a key name | R-8, R-15 |
| A KMS outage (`PermissionDenied` on decrypt) during `open_user` → `KeyServiceUnavailableError` propagates through Tink's keyset parsing, not `InvalidWrappedKeyError` | R-8 |
| `destroy` when another call schedules the version first (`FailedPrecondition`) and the version really is scheduled → succeeds | R-9 |
| `destroy` gets `FailedPrecondition` but the version stays enabled → `KeyServiceUnavailableError`; the key still unwraps; a retry schedules it | R-9 |
| `destroy_crypto_key_version` answers OK but changes nothing → `KeyServiceUnavailableError` | R-9 |
| `destroy` on a key with versions 1 (enabled) and 2 (disabled) → both scheduled for destruction | R-9 |
| `destroy` twice → second call succeeds, no error | R-9 |
| `destroy` on an unknown key → `UnknownKeyError` | R-9 |
| BAC-29 flow through the fake: `provision_user` → `open_user` → encrypt/decrypt a field → `destroy_user_key` → `open_user` raises `KeyDestroyedError` (not `InvalidWrappedKeyError`); another user still opens | R-10 |
| Error messages and `caplog` text from every failing test above contain no plaintext, ciphertext or AD bytes | R-15 |
| No module in `app/` other than `app/crypto/gcp_kms.py` imports `google.cloud.kms` (AST scan) | R-14 |

### `tests/test_config_kek.py`, API answer and account creation (step 3)

| Test | Requirement |
|---|---|
| `gcp-kms` with a valid ring → `CloudKmsKeyEncryptionKeys`, the same object on every call (one client per process) | R-1 |
| App startup (`lifespan`) with `gcp-kms` and no ring → `ConfigError`, so the server doesn't start | R-1 |
| A route whose user dependency raises `KeyServiceUnavailableError` → `503`, `application/problem+json`, `code: UNAVAILABLE`, no key name in the body or the log | R-8, R-15 |
| First sign-in loses the race and KMS is down while the unused key is destroyed → `KeyServiceUnavailableError` (503), and one "possible orphaned key" log line naming the key | R-8 |

### Existing tests

| Test | Requirement |
|---|---|
| `test_crypto_cipher.py`, `test_crypto_kek.py`, `test_crypto_shredding.py`, `test_sync_pg.py` pass unchanged on the local backend | R-16 |

### `tests/test_crypto_gcp_kms_live.py` (opt-in, skipped in CI)

| Test | Requirement |
|---|---|
| Always run: the guard refuses `topictrail-users` (also in a project called `p-test`) and accepts `topictrail-test` | R-16 |
| Skipped when `TOPICTRAIL_KMS_TEST_KEY_RING` is unset; every key a test creates is destroyed when the test ends | R-16 |
| Real ring: provision → the key has one `ENABLED`, `SOFTWARE`, `GOOGLE_SYMMETRIC_ENCRYPTION` version → `open_user` → field round trip → `destroy_user_key` → `open_user` raises `KeyDestroyedError`; `destroy` again succeeds; `create_key` again raises `KeyDestroyedError`; the version is `DESTROY_SCHEDULED` with `destroy_time` 24 h ahead (± 10 min) | R-3, R-5, R-6, R-9, R-10, R-12 |
| Real ring: wrong associated data → `DecryptionError` (real `INVALID_ARGUMENT`) | R-7 |
| Real ring: `destroy` on a well-formed key name that doesn't exist → `UnknownKeyError` (real `NOT_FOUND` with the role bound on the ring only) | R-7, R-9 |

## 3. Manual checks (our Google Cloud project, test key ring, `europe-west1`)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Run the setup commands from `server/README.md` for the test ring and the custom role; `gcloud iam roles describe topictrailKeyUser` | Exactly the five permissions in R-11, no `restore`, `update` or `setIamPolicy`; `gcloud projects get-iam-policy` shows no project-level role for the service account | R-11 |
| M2 | Run the live test with a service account that has only the custom role on the test ring | Passes | R-3–R-10, R-16 |
| M3 | `gcloud kms keys versions list` for a key the live test destroyed | State `DESTROY_SCHEDULED`; destroy time ≈ 24 h after the test | R-9, R-12 |
| M4 | As that service account, try `gcloud kms keys versions restore` on the M3 version | `PERMISSION_DENIED` (the app can't undo a deletion) | R-11 |
| M5 | As that service account, try to encrypt with a key in another ring, or create a key in the production ring when bound only on the test ring | `PERMISSION_DENIED` | R-11 |
| M6 | Start the API locally with `TOPICTRAIL_KEK_BACKEND=gcp-kms` and the test ring, do a first sign-in and an upload against the local database, then check `users.kms_key_name` | Full KMS resource name under the test ring; the item decrypts on read-back | R-1, R-3 |
| M7 | Same as M6, but with no network to KMS (e.g. a wrong `GOOGLE_CLOUD_PROJECT` quota project, or offline) | Upload answers `503 UNAVAILABLE`; the user row is unchanged; nothing about a deleted account | R-8 |
| M8 | `docker compose up` with no KMS variables | API starts on the local backend; existing flow works | R-1 |
| M9 | After 24 h: `gcloud kms keys versions list` for the M3 key | State `DESTROYED` | R-10 |
| M10 | One week after self-testing starts: KMS request count in Cloud Monitoring | Recorded, and the cost table updated if it is far from 1.5 k a day per user | R-13 |

## 4. Definition of done

- [ ] Decisions in `requirement.md` confirmed (date)
- [x] All automated tests in section 2 written and passing; real counts recorded
- [x] Live test (M2) and manual checks M1–M9 run and recorded in `CHANGELOG.md` (M10 recorded 2026-12-17)
- [x] `server/README.md` documents the config, setup commands, IAM role, period and cost
- [x] Privacy-notice draft has the deletion sentence
- [x] Feature and top-level `CHANGELOG.md` entries written; `OVERVIEW.md` to-dos updated
- [x] CI green
