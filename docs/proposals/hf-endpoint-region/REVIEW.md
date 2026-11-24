# Review: Hugging Face endpoint region and processor terms

Status: partly agreed, 2026-11-24. Not the current design until the region is agreed and the documents in `README.md` §4 are updated.

| Point (`README.md` §3) | Status |
|---|---|
| 1. Keep the managed Hugging Face endpoint, not our own Cloud Run GPU | **Agreed.** Habib on 2026-11-24; Samuel already chose it in PR #38 (2026-11-10). Option C is not adopted. |
| 2. Region AWS `eu-west-1` (Ireland) | Proposed. Needs Samuel's agreement in the pull request. |
| 3. Endpoint settings (protected, one 24 GB GPU, scale to zero, token in Secret Manager) | Proposed. |
| 4. Request content limited to titles and descriptions | Already agreed in BAC-30 (PR #29); restated here. |
| 5. No DPA for the prototype; self-testing only; named as a limitation | Proposed. |
| 6. Hugging Face billing on its own card; pause between sessions | Proposed. |
