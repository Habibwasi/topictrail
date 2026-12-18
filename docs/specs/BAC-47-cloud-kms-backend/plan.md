# BAC-47 – Cloud KMS backend for per-user keys: plan

Requirements: `requirement.md` (R-1 … R-17). Proof: `validation.md`.
Estimate: 12 h (6 points). Each step ends with `ruff check .`, `ruff format --check .` and `pytest` green in `server/`.
Branch: `habib/bac-47-cloud-kms` (worktree `.claude/worktrees/bac-47-cloud-kms`).

## 1. Target layout

```
server/
  pyproject.toml                 # + google-cloud-kms (R-14)
  app/crypto/
    gcp_kms.py                   # new: CloudKmsKeyEncryptionKeys, name checks, error mapping (R-2–R-10, R-14, R-15)
    errors.py                    # + KeyServiceUnavailableError (R-8)
    __init__.py                  # export the new class and error
  app/config.py                  # backend choice (R-1, R-2)
  app/problems.py                # KeyServiceUnavailableError → 503 UNAVAILABLE (R-8)
  tests/
    fake_kms.py                  # in-memory fake of the KMS client calls we use
    test_crypto_gcp_kms.py       # unit tests against the fake (R-3–R-10, R-15)
    test_config_kek.py           # backend selection (R-1, R-2)
    test_crypto_gcp_kms_live.py  # opt-in, real test key ring (R-10, R-16)
  README.md                      # config, setup commands, IAM role, period, cost (R-11–R-13)
docs/proposals/bac30-privacy-notice/notice-draft.md   # deletion sentence (R-12)
docs/specs/BAC-47-cloud-kms-backend/                  # this spec
CHANGELOG.md, OVERVIEW.md
```

## 2. Steps

### Step 0 – Agree the decisions (before code)
Confirm Decisions 1–6 in `requirement.md` with Samuel and record them with the date. Decision 2 (the period) changes R-12, R-13 and the notice sentence.

### Step 1 – Fake KMS client and name checks, test first (2 h)
- `tests/fake_kms.py`: implements only the calls we use: `create_crypto_key`, `get_crypto_key`, `list_crypto_key_versions`, `destroy_crypto_key_version`, `encrypt`, `decrypt`. It raises the same `google.api_core.exceptions` types KMS raises (`AlreadyExists`, `NotFound`, `FailedPrecondition`, `InvalidArgument`, `ServiceUnavailable`) and fills the CRC32C fields. Encryption is a real Tink AEAD, so wrong associated data really fails.
- Name parsing and checks (R-2, R-4): key ring pattern, EU location, `cryptoKeys/user-<uuid>`. A name that fails the check raises `KeyServiceUnavailableError`, not `UnknownKeyError`.

### Step 2 – `CloudKmsKeyEncryptionKeys`, test first (4 h)
- `create_key` (R-3, R-5): `create_crypto_key` with a fixed `crypto_key_id` and `destroy_scheduled_duration`. On `AlreadyExists`, `get_crypto_key` and check the primary version: enabled → return the name; otherwise → `KeyDestroyedError`.
- `wrap` / `unwrap` (R-6, R-7): set `plaintext_crc32c` / `ciphertext_crc32c` and AAD checksums on the request; check `verified_*` and the response checksums with `google-crc32c`.
- Error mapping (R-7, R-8): one helper turns `google.api_core` exceptions into module errors. The client's retry with a bounded deadline (proposed: 10 s total) covers transient codes; after that comes `KeyServiceUnavailableError`.
- `destroy` (R-9): list the versions, `destroy_crypto_key_version` for each enabled or disabled one, then list again and raise `KeyServiceUnavailableError` if any version is still enabled or disabled. A `FailedPrecondition` is not trusted on its own; the second listing decides.
- Run BAC-29's `provision_user` / `open_user` / `destroy_user_key` through the fake to show the interface is a drop-in (R-10). That includes the shredding test pattern: after destroy, `open_user` raises `KeyDestroyedError` from inside Tink's `parse_encrypted`, not `InvalidWrappedKeyError`.

### Step 3 – Config and API errors, test first (1.5 h)
- `app/config.py` (R-1, R-2): `TOPICTRAIL_KEK_BACKEND` = `local` (default) | `gcp-kms`. For `gcp-kms`, `TOPICTRAIL_KMS_KEY_RING` is required, and the client is built once (`lru_cache`). A bad value raises at first use with a message that names the variable.
- `app/problems.py` (R-8): handler for `KeyServiceUnavailableError` → `503 UNAVAILABLE`. It logs the error type only.
- `app/accounts.py`: if destroying a race-loser key raises `KeyServiceUnavailableError`, log it as a possible orphaned key (same line as today's unknown-commit case) before the 503 (found in step 2).
- Check the `get_kek` docstring and `accounts.py` comments still match.

### Step 4 – One-time setup and IAM, documented (1.5 h)
In `server/README.md`, under *Encryption*:
```sh
gcloud kms keyrings create topictrail-users --location europe-west1
gcloud kms keyrings create topictrail-test  --location europe-west1   # integration tests only
gcloud iam roles create topictrailKeyUser --project $PROJECT \
  --permissions cloudkms.cryptoKeys.create,cloudkms.cryptoKeyVersions.list,cloudkms.cryptoKeyVersions.destroy,cloudkms.cryptoKeyVersions.useToEncrypt,cloudkms.cryptoKeyVersions.useToDecrypt
gcloud kms keyrings add-iam-policy-binding topictrail-users --location europe-west1 \
  --member serviceAccount:$RUN_SA --role projects/$PROJECT/roles/topictrailKeyUser
```
Plus: the environment variables, the period and what it means (R-12), the cost table (R-13), and that the local backend is still synthetic-data only.

### Step 5 – Opt-in integration test (1 h)
`tests/test_crypto_gcp_kms_live.py`, skipped unless `TOPICTRAIL_KMS_TEST_KEY_RING` is set. It runs provision → encrypt a field → open again → destroy → `open_user` raises `KeyDestroyedError`. It also checks that `destroy` twice succeeds and `create_key` after destroy raises `KeyDestroyedError`. Every key it creates is destroyed in a `finally`. It refuses a key ring whose id doesn't contain `test`.

### Step 6 – Documents (1 h)
- `notice-draft.md`: the agreed deletion sentence (Decision 6), with a review note that it holds only once BAC-42 is built and tested.
- `CHANGELOG.md` (top level), this feature's `CHANGELOG.md`, `OVERVIEW.md` to-dos (Cloud KMS adapter done; BAC-54 runs the setup).
- No class-diagram or schema change (R-17). Search the docs for "Cloud KMS adapter comes", "local KEK" and "stand-in" and update the wording that is now wrong (README, `config.py`, `crypto/__init__.py`).

### Step 7 – Manual checks against a real key ring (1 h)
Run `validation.md` section 3 in our Google Cloud project with the test key ring and record the results in `CHANGELOG.md`. If no GCP access is set up yet, this step waits for BAC-54's project and the PR says so.

## 3. Cost check (R-13)

Prices read 2026-11-15 from cloud.google.com/kms/pricing: $0.06 per active software key version a month (disabled and scheduled-for-destruction count as active; destroyed is free); $0.03 per 10,000 operations; creating keys is free.

| Item | Assumption (*proposed*) | Per month |
|---|---|---|
| Keys | 25 test users, 1 version each | 25 × $0.06 = **$1.50** |
| Operations | ~1.5 k a day per user (2 Decrypts per opened cipher: uploads every few minutes while browsing, plus BAC-45 embed jobs) → 25 × 1.5 k × 30 ≈ 1.1 M | 113 × $0.03 ≈ **$3.40** |
| Race losers and deleted test accounts | Billed until their period ends (24 h, Decision 2) | ≈ $0 |
| **Total** | | **≈ $5** |

**Measured (M10, 2026-12-17):** 3,105 KMS requests in production in the 30 days from 2026-11-17 to 2026-12-16 (UTC), 3,084 of them Decrypts, with two to three accounts in use. The busiest day, the BAC-18 test run on 2026-12-08, had 805. Even if one user had made all 805, that is about half of the assumed 1.5 k, and 25 such users every day would cost 25 × 805 × 30 ≈ 0.6 M operations, about **$1.80** a month instead of $3.40. The table above stays as the upper estimate.

What would change the numbers: a 30-day period (Decision 2), which keeps each deleted account billed for another month.

## 4. Risks

| Risk | Handling |
|---|---|
| A KMS outage is reported as "key destroyed" | Explicit mapping and the new `KeyServiceUnavailableError` (R-7, R-8); a test for each code |
| Fake and real KMS behave differently (codes, checksum fields) | The fake raises the real `google.api_core` exception types; the opt-in live test and M1–M6 cover the real service |
| BAC-42/43 change `config.py` or `problems.py` at the same time | Small, separate edits; rebase on `main` before the PR; the `destroy_user_key` interface is unchanged |
| The period is fixed per key and can't be changed later | Decided in Step 0, before any real key exists |
| Test key ring keys can't be deleted, so they pile up | Test keys are destroyed (free after 24 h); the ring is separate from production |
| No GCP project or credentials yet | Unit tests don't need them; Step 7 waits, and the PR says so |

## 5. Done means

All requirements pass the checks in `validation.md`, CI is green, the manual checks are recorded, and the README, notice draft and changelogs agree on the period.
