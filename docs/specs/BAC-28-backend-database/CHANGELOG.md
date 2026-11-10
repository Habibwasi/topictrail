# BAC-28 change log

## 2026-11-08: Upload receipts and integration decisions

**Who:** Samuel, with T3 / Devin.

**Why:** Review of #18 with #19: `content_items` keeps one row per URL, so one `client_item_id` on it cannot give retry safety for every capture id the API accepts; key provisioning and deletion order were undecided.

**What changed:** New `upload_receipts` table (R7) with test; proposed account-creation and deletion order recorded in `requirement.md` for the team to confirm. Not run against PostgreSQL locally (none available); CI runs the tests. The top-level `CHANGELOG.md` entry is still to be added.

## 2026-11-08 — Integration contract for review

Proposed verified issuer/subject identity mapping, a fresh internal UUID per registration and safe key provisioning and deletion coordination. Clarified that receipts, authorization and cloud key management need service implementation and tests. Prior versions are in Git history.

## 2026-11-02: Working specification

**Who:** Samuel, with Codex assistance.

**Why:** Specify the local backend foundation and its checks before implementation.

**What changed:** Draft requirements, implementation steps, validation plan and open integration points. No cloud resources or participant data.
## 2026-11-03

Added the initial PostgreSQL schema, transactional migration runner, synthetic integration tests and Compose/CI configuration. Key provisioning and verified identity mapping remain integration decisions. PostgreSQL checks do not establish access isolation.

