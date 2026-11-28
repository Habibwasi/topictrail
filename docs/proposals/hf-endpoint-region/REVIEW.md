# Review: Hugging Face endpoint region and processor terms

Status: agreed except point 6, 2026-11-24 (Samuel's approval of PR #72). Points 1–5 are the current design since 2026-11-27: the documents in `README.md` §4 were updated. BAC-46 findings: `BAC-46-findings.md`.

| Point (`README.md` §3) | Status |
|---|---|
| 1. Keep the managed Hugging Face endpoint, not our own Cloud Run GPU | **Agreed.** Habib on 2026-11-24; Samuel already chose it in PR #38 (2026-11-10). Option C is not adopted. |
| 2. Region AWS `eu-west-1` (Ireland) | **Agreed.** Samuel in the PR #72 review, 2026-11-24. |
| 3. Endpoint settings (protected, one 24 GB GPU, scale to zero, token in Secret Manager) | **Agreed.** Samuel in the PR #72 review. |
| 4. Request content limited to titles and descriptions | Already agreed in BAC-30 (PR #29); restated here. |
| 5. No DPA for the prototype; self-testing only; named as a limitation | **Agreed**, with both conditions: summaries only for the team's own self-testing until a DPA is in place, and the privacy notice and the report name the region and the missing DPA. Samuel in the PR #72 review. |
| 6. Hugging Face billing on its own card; pause between sessions | Proposed. |
