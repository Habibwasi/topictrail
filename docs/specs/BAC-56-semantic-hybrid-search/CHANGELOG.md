# BAC-56 – Semantic and hybrid search: change log

## 2026-11-23 — Spec first written

**Who:** Samuel. Habib reviews in the spec pull request; decisions 1 and 2 and the ranker interface (R-12) need his agreement, since they set what BAC-55 plugs into.

**Why:** BAC-45 stores encrypted chunk embeddings, and FR-5 asks for keyword, semantic and combined search compared against each other. Keyword search (BAC-55) hasn't started, so the spec has to say how semantic search ships alone and what `HYBRID` does meanwhile. Spec-driven: agreed before code.

**What changed:** New `requirement.md` (R-1 to R-23; 6 proposed decisions: `KEYWORD` and `HYBRID` answer `422` until BAC-55 while RRF fusion is built now, a search without `mode` is `422` until then, the model loads lazily on the first search (changes BAC-45 R-23), two-step search with `K` = 200 to be settled by measurement, RRF with `k` = 60, no diagram or schema change), `plan.md` (steps 0–8, about 12 h, code stacked on BAC-41), `validation.md` (pure, PostgreSQL, API and privacy tests; manual checks M1–M5; tables for the FR-5 evaluation and the recall/latency measurement).
