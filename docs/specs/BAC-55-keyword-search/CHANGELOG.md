# BAC-55 – Keyword search baseline: change log

## 2026-11-27 — Spec written

**Who:** Habib.

**Why:** BAC-55 is next in the sprint and the spec must be agreed before code. BAC-56 merged and deployed on 2026-11-24, so this issue also switches `HYBRID` (the contract's default) on, which BAC-56 left at `422`.

**What changed:** `requirement.md` (R-1 … R-19, six proposed decisions: in-memory BM25 over decrypted title and description with no stored index, title weight 2, no stemming, no URL field, no `matchedChunk` for keyword hits, `HYBRID` answers `503` when the model is down), `plan.md` (steps 0–8, about 9 h), `validation.md` (tests, manual checks M1–M5 including the production log check handed over from BAC-54 M7, empty measurement tables). Samuel reviews in the spec PR.
