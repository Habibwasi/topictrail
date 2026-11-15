# BAC-45 – Chunking and CPU embeddings background job: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-11-15 — Steps 2–3: migration, pure functions, chunker fixes from the real tokenizer

**Who:** Habib (with Claude Code).

**Why:** Build steps 2 and 3. The e5 tokenizer behaves differently from the whitespace tokenizer the first tests used.

**What changed:**
- Migration `003_content_chunks` with tests (columns, the all-or-none check over the **six** embedding columns, owner-paired FK, cascade, downgrade). R-1 said "five" columns; corrected. The PostgreSQL tests run only in CI (no local PostgreSQL or Docker on this laptop).
- `app/embedding/chunker.py`, `vectors.py`, `fingerprint.py` and their tests; `UserCipher.mac` for the keyed fingerprint.
- **Found:** e5's tokenizer (SentencePiece) puts the space at the start of the next token (`▁owner` spans " owner"), so token spans have no gaps. The first word-boundary rule looked for gaps and would never have found one, and the overlap could start a window inside a word. Fixed: a boundary is a token whose successor starts with a space, and the overlap starts at the next word start (so it is at most 32 tokens). A new test uses SentencePiece-style spans. R-4 and `validation.md` updated.
- The title limit is 500 tokens, not 512, to leave room for the `passage: ` prefix and special tokens (R-4).
- Local run: ruff clean; pytest 161 passed, 35 skipped (PostgreSQL), and 2 failed in `test_crypto_kek.py`. Those 2 check POSIX file modes, which Windows doesn't have; they pass in CI on Linux and aren't touched here.

**Backup:** Git history.

## 2026-11-15 — Decisions agreed

**Who:** Habib (decided), with Claude Code.

**Why:** The spec needs its decisions settled before code is written.

**What changed:** `requirement.md` §6 is now "Decisions (agreed 2026-11-15)". Decisions 1–5 were taken as proposed: multilingual-e5-small, ONNX Runtime instead of PyTorch, a sweep instead of an outbox, the worker in the API service, and the Cloud Tasks adapter built now and tested with fakes. Decision 6 (`textOrigin` on `ContentChunk`) wasn't asked and stands as proposed until the PR review. Step 1's measurements can still revise decisions 1 and 2. `validation.md`: the first definition-of-done item is ticked.

**Backup:** Git history.

## 2026-11-15 — Spec first written

**Who:** Habib (with Claude Code).

**Why:** BAC-45 is the first background job, and it is what topics (BAC-57), semantic search (BAC-56) and, through them, summaries depend on. The spec is agreed before the code (AGENTS.md).

**What changed:** New `requirement.md` with R-1 to R-26, eight points the request missed and six decisions to confirm (model, runtime, sweep instead of outbox, worker in the API service, Cloud Tasks adapter now, `textOrigin` in the class diagram). New `plan.md` with steps 0–9, about 17 h. New `validation.md` with automated tests per requirement, manual checks M1–M8 and empty measurement tables for the model comparison and throughput.

**Backup:** Git history.
