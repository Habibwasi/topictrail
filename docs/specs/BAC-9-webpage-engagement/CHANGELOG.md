# BAC-9 changelog

## 2026-11-09 — Isolated engagement probe

**Who:** Samuel.

**Why:** Provide a testable implementation for the provisional webpage engagement rule without enabling real capture.

**What changed:** Added a standalone in-memory observer and deterministic tests for visible-active dwell, idle cutoff, Page Visibility, bounded downward scroll depth and configurable provisional thresholds. The observer is not connected to production capture, persistence or upload. Real-article validation remains open.

**Backup:** Git history.

## 2026-11-09

Samuel: drafted a scoped, privacy-preserving proof-of-concept proposal and identified BAC-7 as a threshold dependency. Previous versions are in Git history.
