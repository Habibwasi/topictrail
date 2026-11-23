# BAC-29 – Encryption module: requirements

Linear: BAC-29 (sprint task 9, 10 h, assignee Habib). Blocks BAC-33 (sync endpoints), which blocks BAC-34 (end-of-sprint demo).
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

A server-side Python module in `server/` that encrypts each user's captured content with that user's own key (envelope encryption with Google Tink), computes `urlHash` for duplicate detection, and makes a user's data permanently unreadable once their key is destroyed (crypto-shredding). A test proves the last point, which answers the review comment that the crypto-shredding design was never verified (NFR-6).

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-29 | Per-user envelope encryption with Tink; a local stand-in for Cloud KMS; encrypts source URL, title and text; `urlHash` = HMAC of the normalized URL; required key-destruction test. |
| Data schema (`TopicTrail_Data_Schema_WebApp.drawio`) | `users.wrappedDataKey` (data key, wrapped by the user's KMS key) and `users.kmsKeyName`; encrypted fields are AES-GCM, stored as `bytea`; `urlHash = HMAC(user key, normalized URL)`, unique per user; deleting the account destroys the KMS key so backups holding `wrappedDataKey` become unreadable. Chunk text and embeddings are also encrypted. |
| Class diagram v3 / CRC cards | `ContentItem` and `ContentChunk` "are stored encrypted with a per-user key"; `PrivacyService.deleteAccount()` destroys the key. |
| `docs/design/api/openapi.yaml` | `DELETE /account` schedules destruction of the user's Cloud KMS key and answers `202` because destruction completes later. URL normalization rules for `urlHash`. |
| Samuel's PR #18 (BAC-28, open) | `users.wrapped_data_key bytea NOT NULL`, `users.kms_key_name text NOT NULL`, `content_items.url_hash bytea NOT NULL`, encrypted columns as `bytea`. The PR asks how account creation coordinates with BAC-29 key provisioning. |
| Tech stack decision | Cloud KMS + Tink, one KMS key per user, EU region. |

## 3. In scope

- An interface for the per-user key-encryption key (KEK), with a **local** implementation for development and tests.
- Provisioning a new user's keys; wrapping and unwrapping the data key.
- Encrypting and decrypting fields (`bytes` and `str`), and computing `urlHash`.
- Destroying a user's key, and the crypto-shredding test.
- Unit tests run by the existing server CI.

## 4. Out of scope (other issues)

| Not here | Where it belongs |
|---|---|
| Writing to or reading from PostgreSQL; creating the `users` row | BAC-28 (schema), BAC-31 / BAC-33 (account creation, uploads) |
| URL normalization itself | BAC-33 (the module takes an already-normalized URL) |
| The real Cloud KMS adapter and its IAM setup | BAC-47 (`docs/specs/BAC-47-cloud-kms-backend/`). The interface is shaped so it fits (R-12). |
| `DELETE /account` endpoint | Privacy endpoints issue (later) |
| Encrypting chunks and embeddings in practice | Embedding / search issue (uses the same `encrypt_bytes`) |

## 5. Requirements

### Keys

- **R-1** Every user has their own KEK, identified by a key name (stored as `users.kmsKeyName`). No two users share a KEK.
- **R-2** Every user has their own data keys, created at provisioning: an AES-256-GCM key (for fields) and an HMAC-SHA256 key (for `urlHash`).
- **R-3** The data keys are only ever stored wrapped (encrypted by the user's KEK) as one `bytes` value (`users.wrappedDataKey`). The module never writes the plaintext data keys to disk, logs or exception messages.
- **R-4** `provision_user(user_id)` creates the KEK and the data keys and returns `(kms_key_name, wrapped_data_key)`, ready for the `users` row. It touches no database. It is safe to retry for the same user (after a lost result or from two racing requests): the KEK is created once and never replaced, each call generates fresh data keys, and the caller keeps the wrapped keys of the call whose row insert wins. A destroyed user is refused. The local stand-in writes key files with mode 0600 in a 0700 directory.
- **R-5** Given `(kms_key_name, wrapped_data_key)`, the module unwraps the data keys and returns a per-user handle (`UserCipher`) used for all operations below.

### Fields

- **R-6** `UserCipher.encrypt_str` / `encrypt_bytes` return ciphertext `bytes`; `decrypt_str` / `decrypt_bytes` return the original value. Empty strings work. `None` is passed through for optional fields (`text`).
- **R-7** Encrypting the same value twice gives different ciphertexts (random nonce).
- **R-8** Every ciphertext is bound to its context: user id, table, row id and field name (Tink associated data). Decrypting with any other context fails. This stops a ciphertext from being copied into another user's row, another row or another field.
- **R-9** Decryption with the wrong user's key, a changed ciphertext or the wrong context raises one module-specific error (`DecryptionError`) that contains no plaintext or key material.

### `urlHash`

- **R-10** `UserCipher.url_hash(normalized_url)` returns the HMAC-SHA256 of the UTF-8 URL under the user's HMAC key: 32 bytes, the same for the same user and URL, different for different users.

### Crypto-shredding

- **R-11** `destroy_user_key(kms_key_name)` destroys the user's KEK. Afterwards, unwrapping that user's `wrapped_data_key` fails, so none of their ciphertexts (including copies in backups) can be decrypted, while other users are unaffected.
- **R-12** The KEK interface only uses operations Cloud KMS offers: create a key, encrypt/decrypt (wrap/unwrap), destroy. Cloud KMS destruction is scheduled, not instant, so `destroy_user_key` counts as done once the key can no longer unwrap. (Updated 2026-11-15 by BAC-47: the Cloud KMS backend doesn't disable the version first. KMS already refuses a version as soon as its destruction is scheduled, and disabling would need `cryptoKeyVersions.update`, which the server's role deliberately lacks. See `docs/specs/BAC-47-cloud-kms-backend/`.)
- **R-13** The module keeps no unwrapped data keys after a call returns (no cache in this issue). Any cache added later must be cleared by `destroy_user_key`; the plan records this rule. A `UserCipher` the caller already holds keeps working until the caller drops it, because the unwrapped data keys are in its memory: destruction guarantees that data at rest and backups can no longer be opened, not that a live request is interrupted. Callers must not keep a cipher beyond one request (decision to confirm with the team if a stricter guarantee is wanted).

### Quality

- **R-14** Uses Google Tink (`tink` on PyPI) for AEAD and MAC; no hand-written cryptography.
- **R-15** No network access in tests; the local KEK implementation needs no Google Cloud account.
- **R-16** `ruff check`, `ruff format --check` and `pytest` pass in `server/` (CI).
- **R-17** Storage-only details stay out of the class diagram (`wrappedDataKey`, `kmsKeyName`, `urlHash`, per `AGENTS.md`); no new class is added to it.

## 6. Decisions to confirm

1. **One wrapped value for two keys.** The schema has one `wrappedDataKey` column, but Tink keeps AEAD and MAC keys in separate keysets. Proposal: store both in one versioned value (version byte + two length-prefixed encrypted keysets). Alternative: a second column (`wrappedHashKey`), which changes the schema and PR #18.
2. **Associated data format** (R-8): `topictrail/v1|<userId>|<table>|<rowId>|<field>`. Using the row id means BAC-33 creates the item id before encrypting (it already generates UUIDs on the server).
3. **Local KEK storage:** the local stand-in keeps one Tink AEAD keyset per user in a directory (default `server/.keys/`, git-ignored); "destroy" deletes the file. Tests use a temporary directory.
4. **Coordination with PR #18:** `provision_user` returns both mandatory `users` columns, so account creation (BAC-31/33) calls it before inserting the `users` row. To be agreed with Samuel in PR #18.
