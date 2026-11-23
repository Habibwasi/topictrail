# BAC-47 – Cloud KMS backend for per-user keys: requirements

Linear: BAC-47 (6 points, assignee Habib). Blocks BAC-54 (deploy to Google Cloud). Related: BAC-29 (encryption module), BAC-33 (sync endpoints), BAC-42 (account endpoints, key destruction).
Builds on: `docs/specs/BAC-29-encryption-module/` and `server/app/crypto/`.
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

In production, each user's key-encryption key (KEK) is a real Cloud KMS key in the EU. That key wraps the user's data keys. Today only `LocalKeyEncryptionKeys` exists. It keeps every KEK unencrypted on disk and is fit only for synthetic data. This issue adds a Cloud KMS implementation of the same `KeyEncryptionKeys` interface and chooses between the two by configuration. After this, account deletion really destroys key material, and backups really become unreadable (NFR-6).

What must never happen:
- A user's content is opened with another user's key, or with a key outside our key ring.
- A temporary KMS outage is taken to mean "key destroyed", so a live account is treated as deleted.
- The server can undo a deletion. It has no permission to restore a key version.
- Key material, plaintext data keys or captured content show up in logs or error messages.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-47 | Cloud KMS behind the same interface, chosen by config, local stays default; one EU key ring, one key per user from `provision_user`; `destroy_user_key` schedules destruction of all versions; least-privilege IAM; decide the scheduled-destruction period and the privacy wording; cost check; integration test against a real test key ring; destruction proven; README; changelogs. |
| BAC-29 spec (R-1, R-4, R-11, R-12, R-15) | One KEK per user; `create_key` is idempotent and refuses a destroyed user; destruction counts as done once the key can no longer unwrap; the interface uses only create / encrypt / decrypt / destroy; tests need no network. |
| `server/app/crypto/kek.py` | The `KeyEncryptionKeys` protocol and its error contract: `KeyDestroyedError`, `UnknownKeyError`, `DecryptionError`. |
| `server/app/config.py`, `app/accounts.py` | `get_kek()` is the single place the backend is chosen. `accounts.py` destroys keys left unused after a creation race, so destruction must be cheap and safe to call. |
| `docs/design/api/openapi.yaml` `DELETE /v1/account` | Answers `202` because key destruction completes after the scheduled-destruction period. |
| Tech stack decision (2026-10-29) | Cloud KMS + Tink, one KMS key per user, EU region, Cloud Run. |
| Cloud KMS documentation (read 2026-11-15) | The scheduled-destruction period is set per key when the key is created and can't be changed later. Minimum 24 h, default 30 days, maximum 120 days. A version scheduled for destruction can't be used for encrypt or decrypt, but it can be restored until the period ends. Keys and key rings can never be deleted; their names stay forever. |
| Cloud KMS pricing (read 2026-11-15) | Software key version: $0.06 a month while active. "Disabled" and "scheduled for destruction" count as active; destroyed versions are free. Crypto operations: $0.03 per 10,000. Creating keys is free. |
| `docs/proposals/bac30-privacy-notice/notice-draft.md` | Still has a bracket for "what happens to stored and backup data, and any delays". This issue supplies that sentence. |

## 3. What the request missed

- **Transient errors versus destruction.** KMS reports a scheduled-for-destruction key as `FAILED_PRECONDITION`, an unknown key as `NOT_FOUND` and a bad ciphertext as `INVALID_ARGUMENT`. Outages (`UNAVAILABLE`, `DEADLINE_EXCEEDED`, `RESOURCE_EXHAUSTED`) must stay separate errors, or a KMS outage will look like a deleted account (R-7, R-8).
- **The server must not be able to restore.** Restoring a version during the destruction period would undo a deletion. No predefined role gives create and destroy without also giving restore, so we need a custom role (R-11).
- **Key names last forever.** A key name can never be deleted or reused, and it shows up in audit logs. So the key id holds the internal user UUID only, never an email or Firebase UID (R-3).
- **Keys outside our ring.** `kmsKeyName` comes from the database. The adapter accepts only names under the configured key ring (R-4). A name that doesn't fit means the configuration and the data disagree (a renamed ring, another project, a key from the local stand-in). It must not look like "no such key", because account deletion may skip an unknown key and would then leave the real key alive.
- **The period can't be changed later.** It is fixed when each key is created, so we have to decide it before the first real user (Decision 2).
- **Cost of race losers.** Every key `accounts.py` destroys after a lost race is billed until its period ends. With a 24 h period that cost is negligible (Section 6).
- **Latency.** `open_user` makes two KMS Decrypt calls (one per keyset) on every request that opens a cipher. That is fine for the prototype. A later cache would have to respect BAC-29 R-13 (Out of scope).
- **Integrity.** Google recommends checking CRC32C checksums on KMS encrypt and decrypt, so the adapter checks them (R-6).
- **Parallel work.** BAC-42 (key destruction in `DELETE /v1/account`) calls `destroy_user_key`, which doesn't change. BAC-42/43 may also touch `config.py`, so merge with care (plan, Risks).

## 4. In scope

- `CloudKmsKeyEncryptionKeys` in `server/app/crypto/`, implementing `KeyEncryptionKeys`.
- Choosing the backend by configuration in `app/config.py`, with `local` as the default.
- Unit tests with a fake KMS client (no network); an opt-in integration test against a real test key ring.
- One-time setup commands (key ring, custom role, binding) and the configuration, documented in `server/README.md`.
- The scheduled-destruction period, the privacy-notice sentence and the cost check, recorded.

## 5. Out of scope

| Not here | Where it belongs |
|---|---|
| Creating the production project, Cloud Run service and its service account | BAC-54 (deploy). This issue documents the commands BAC-54 runs. |
| `DELETE /v1/account` and the order of row deletion and key destruction | BAC-42 |
| Caching unwrapped keyrings to save KMS calls | Later, only if latency is measured as a problem. Must follow BAC-29 R-13. |
| Key rotation | Not planned. One version per key; rotation would add versions to destroy and bill. |
| HSM or external keys (Cloud HSM / EKM) | Not planned (Decision 3). |
| Moving data from the local stand-in to KMS | Never. Local keys hold synthetic data only. `gcp-kms` starts on a fresh or reset database: stand-in key names (`local/...`) fail R-4 under `gcp-kms`, so every request for such a user answers `503` instead of being silently skipped. |
| Reconciling orphaned keys logged by `accounts.py` | Later (an operator script). The log line gives the key name. |

## 6. Requirements

### Backend choice

- **R-1** `get_kek()` returns the local stand-in unless `TOPICTRAIL_KEK_BACKEND=gcp-kms`. Docker, CI and the tests keep working with no Google Cloud configuration or credentials. An unknown backend value, a missing or malformed key ring, or a ring outside the EU makes startup fail (`ConfigError` from the app's `lifespan`) with a message that names the variable. With `gcp-kms`, the KMS client is also created at startup, so missing credentials stop startup too. It never falls back to local without a sign.
- **R-2** The KMS backend reads its key ring from `TOPICTRAIL_KMS_KEY_RING` (`projects/<p>/locations/<l>/keyRings/<r>`) and refuses a location outside the EU. The Cloud KMS EU locations are the `europe` multi-region, the `europe-<region>` regions and the `eur<n>` dual-regions; there is no `eu` location. It uses Application Default Credentials. No credential file goes in the repository.

### Keys

- **R-3** `create_key(user_id)` creates the key `<keyRing>/cryptoKeys/user-<uuid>`: purpose `ENCRYPT_DECRYPT`, algorithm `GOOGLE_SYMMETRIC_ENCRYPTION`, protection level `SOFTWARE`, no rotation, and the agreed scheduled-destruction period (Decision 2). It returns the full resource name, which is what `users.kmsKeyName` stores. The key id contains only the internal user UUID.
- **R-4** Every operation checks that the key name is under the configured key ring and matches `cryptoKeys/user-<uuid>`. Any other name raises `KeyServiceUnavailableError` (answered `503`), is logged without the name, and makes no KMS call. It is never `UnknownKeyError`: that error means only that KMS answered `NOT_FOUND` for a well-formed name in our ring (R-7, R-9).
- **R-5** `create_key` is idempotent, as in BAC-29 R-4. If the key already exists, it returns the same name. If the key exists and no version is enabled (all scheduled for destruction or destroyed), it raises `KeyDestroyedError` and never creates a replacement.

### Wrap and unwrap

- **R-6** `wrap` and `unwrap` call KMS Encrypt and Decrypt with the associated data as `additional_authenticated_data`. They check the request and response CRC32C checksums, and a mismatch raises an error that is never treated as success.
- **R-7** Error mapping on `unwrap`: key or version scheduled for destruction or destroyed (`FAILED_PRECONDITION`) → `KeyDestroyedError`; key not found (`NOT_FOUND`) → `UnknownKeyError`; wrong ciphertext or associated data (`INVALID_ARGUMENT` on decrypt) → `DecryptionError`. KMS also answers `FAILED_PRECONDITION` for a *disabled* version. We never disable keys, so this counts as destroyed too. `INVALID_ARGUMENT` on encrypt can only mean our request checksums failed in transit, so it counts as unavailable (R-8). In `create_key`, a missing key ring (`NOT_FOUND`) and an existing key whose primary version is neither enabled nor destroyed are setup faults, so they count as unavailable too.
- **R-8** Transient KMS failures (`UNAVAILABLE`, `DEADLINE_EXCEEDED`, `RESOURCE_EXHAUSTED`, `INTERNAL`) are retried within a bounded deadline (10 s; backoff 0.1 s doubling to at most 2 s; the client library's own retries are switched off so this is the only retry). Responses that fail the R-6 checks are retried the same way. If they still fail, they raise a new `KeyServiceUnavailableError`, which the API answers as `503 UNAVAILABLE` (problem+json). They are never mapped to `KeyDestroyedError` or `UnknownKeyError`. `PERMISSION_DENIED`, `UNAUTHENTICATED` and credential errors raised before the call (`google.auth` `GoogleAuthError`, e.g. a failed token refresh) are configuration faults: logged without a key name, not retried, and answered `503`.

### Destruction

- **R-9** `destroy(key_name)` lists the key's versions and schedules destruction of every version that is enabled or disabled. Versions already scheduled or destroyed count as done, so a repeated call succeeds. `destroy` returns only after a second listing shows no version still enabled or disabled; otherwise it raises `KeyServiceUnavailableError`. A `FAILED_PRECONDITION` from `destroy_crypto_key_version` is therefore never taken as success on its own (KMS also answers it for other states and policy blocks). An unknown key raises `UnknownKeyError`.
- **R-10** From the moment `destroy` returns, `unwrap` with that key fails with `KeyDestroyedError` (KMS refuses scheduled versions). After the period ends, the key material is gone for good, including for anyone holding database backups.

### Permissions

- **R-11** The Cloud Run service account gets one custom role, bound on the key ring only, never the project. The role has exactly `cloudkms.cryptoKeys.create`, `cloudkms.cryptoKeyVersions.list`, `cloudkms.cryptoKeyVersions.destroy`, `cloudkms.cryptoKeyVersions.useToEncrypt` and `cloudkms.cryptoKeyVersions.useToDecrypt`. It never has `restore`, `update`, `setIamPolicy` or key-ring permissions. The service account is a dedicated one with no project-level roles: project roles are inherited by the ring, and the default Compute Engine service account often has Editor.

### Privacy and cost

- **R-12** The agreed period and what it means for the user are recorded in this spec, in `server/README.md` and as wording in the privacy-notice draft. The content becomes unreadable at once. The key is permanently erased after the period. During the period only an operator with restore rights (not the app) could recover it.
- **R-13** Cost check, recorded in `plan.md` and the changelog. At 25 test users, about 1.5 k KMS operations a day per user: about $1.50 a month for keys and $3.40 a month for operations. Updated if the number of users changes by an order of magnitude.

### Code and quality

- **R-14** All `google-cloud-kms` calls sit in one module (`app/crypto/gcp_kms.py`). The KMS client is passed into the constructor, so tests use a fake. Nothing else in `app/` imports Google Cloud KMS.
- **R-15** No plaintext data keys, ciphertexts or associated data in logs or exception messages. Key names may appear only in the existing orphaned-key log line.
- **R-16** BAC-29's unit tests are unchanged and still pass against the local backend; the new unit tests need no network (BAC-29 R-15). The integration test runs only when `TOPICTRAIL_KMS_TEST_KEY_RING` is set, and it uses a dedicated test key ring, never the production one.
- **R-17** No change to the class diagram or data schema: `kmsKeyName` and `wrappedDataKey` are already storage-only details (AGENTS.md). `ruff check`, `ruff format --check` and `pytest` pass in `server/`.

## 7. Decisions

Decisions 1 and 2 were agreed by Habib on 2026-11-15. Decisions 3–6 are proposed defaults, still to be confirmed by Samuel in the spec PR.

1. **Agreed 2026-11-15. Call KMS with `google-cloud-kms` directly**, not through Tink's `GcpKmsClient`. We need the client anyway for create, list and destroy. Using it directly gives us the gRPC status codes for R-7/R-8 and the CRC32C fields for R-6. Tink still does all data-key encryption. Alternative: Tink's `gcpkms` integration for wrap/unwrap, which hides the status codes.
2. **Agreed 2026-11-15. Scheduled-destruction period: 24 hours (the KMS minimum).** The data is unreadable as soon as destruction is scheduled. The period only lets an operator undo a mistake, and the app can't restore anyway (R-11). A short period matches "erasure without undue delay" and keeps the privacy promise simple ("permanently erased within 24 hours"). It also makes the cost of race losers negligible. Alternative: 30 days (the KMS default), which gives a month to recover from a bug that destroys the wrong key, at the cost of a weaker deletion promise. The period is fixed per key at creation, so this has to be decided before the first real user.
3. **Protection level `SOFTWARE`.** $0.06 per key per month. HSM costs much more per key, and for a prototype with self-testing users it adds nothing that NFR-6 needs.
4. **Region: the Cloud Run region** (`europe-west1` unless BAC-54 picks another EU region). Keeping the key ring and the service together keeps latency low and keeps everything in the EU.
5. **Key ring setup is manual (gcloud commands in the README), not done by app code.** The app only creates keys inside an existing ring, so it never needs key-ring permissions. BAC-54 may later turn the commands into a script.
6. **Privacy-notice sentence** (goes into the bracket in `notice-draft.md`): "When you delete your account, your stored content and its backups become unreadable immediately, because the key that protects them is scheduled for destruction. The key is permanently erased within 24 hours." (Wording follows Decision 2.)
