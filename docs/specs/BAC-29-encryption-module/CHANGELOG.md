# BAC-29 – Encryption module: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-11-15 — R-12 note: the Cloud KMS backend doesn't disable before destroying (BAC-47)

**Who:** Habib (with Claude Code), while building BAC-47.

**Why:** R-12 and the plan's risk table said the real adapter would disable the key version before scheduling destruction. BAC-47 found this unnecessary: KMS refuses a version as soon as its destruction is scheduled. It is also unwanted: disabling needs `cryptoKeyVersions.update`, which the server's least-privilege role leaves out.

**What changed:** `requirement.md` R-12 now has a dated note pointing to the BAC-47 spec, and the out-of-scope row names BAC-47 instead of "deployment issue (to be created)". `plan.md`'s risk row is marked as superseded. No code change in this module.

**Backup:** Git history.

## 2026-11-08 — Clean up interrupted local key creation

**Who:** Samuel with Codex.

**Why:** A process can stop after publishing a local key while its temporary hard link still exists.

**What changed:** Destruction removes temporary aliases even when retried. An unwrap reports a destroyed key if deletion wins before its key read. Added regression checks and clarified the request lifetime of an open cipher.

**Backup:** Git history.

---

## 2026-11-08 — Review fixes: idempotent provisioning, private key files, race-free creation

**Who:** Samuel (with T3 / Devin).

**Why:** Synthetic tests on PR #19 (head e193b46) with the real Tink code showed: provisioning could not be retried after a lost result, concurrent creation could replace a used key, and key files were created with mode 0644.

**What changed:** `LocalKeyEncryptionKeys.create_key` is idempotent, creates the file atomically without overwriting (`link`), uses mode 0600/0700 and refuses destroyed users; `requirement.md` R-4 and R-13 (an already-open cipher outlives key destruction until dropped, now stated); 6 new tests.

**Backup:** Git history.

---

## 2026-11-03 — Code written (steps 1–7)

**Who:** Written by Claude Code at Habib's request.

**Why:** Implement the plan, built on the proposed answers to decisions 1–3 while review is pending.

**What changed:**
- `server/app/crypto/`: `LocalKeyEncryptionKeys` (local Cloud KMS stand-in), wrapping of both data keysets into one versioned `wrappedDataKey` value, `UserCipher` (field encryption bound to user/table/row/field, `url_hash`), and `provision_user`, `open_user`, `destroy_user_key`.
- Tests: `test_crypto_kek.py`, `test_crypto_cipher.py`, `test_crypto_shredding.py` (31 new tests; all 37 server tests pass). `tink>=1.16` added; `.keys/` git-ignored; `server/README.md` has an *Encryption* section.
- `plan.md` step 2: the local stand-in leaves a tombstone file when a key is destroyed, so a destroyed key is told apart from an unknown one and can't be recreated.
- Still open: decisions 1–4 (decision 4 with Samuel in PR #18), CI on the PR.

**Backup:** Git history.

---

## 2026-11-03 — Spec first written

**Who:** Written by Claude Code at Habib's request.

**Why:** Spec-driven development: requirements, plan and validation before any code (BAC-29, sprint task 9).

**What changed:** New `requirement.md` (R-1 to R-17, four decisions to confirm), `plan.md` (7 steps) and `validation.md` (automated tests, including the required crypto-shredding test).

**Backup:** Git history.
