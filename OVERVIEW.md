# TopicTrail – Folder Overview

The project changed architecture partway through. The files are split so the two designs are never mixed up.

## Old design vs. new design

| | **Old** — `Old - Electron app + local storage/` | **New** — `New - Web app + server storage/` |
|---|---|---|
| Dashboard / UI | **Electron desktop app** the user installs | **Web app** in the browser (`WebApp` class) |
| Where data is stored | **On the device**: `chrome.storage.local` (CSV/JSON), "data never leaves the device" | **On the server**: PostgreSQL, synced over HTTPS |
| Extension → dashboard link | Service worker → `storage.local` → **native messaging** (local socket) → Electron | `SyncClient` → **HTTPS** → `SyncService` |
| Search & summaries | Planned to run locally on the user's machine | Server-side background jobs with **self-hosted** AI models |
| Login | None (single local user) | **OAuth 2.0**; a token on every request |
| Privacy approach | Data stays local | Per-user encryption, deleting the account destroys the key, data minimization, pause / exclude / delete / export |
| GDPR role | Limited controller exposure | Team is the **data controller**; hosting provider is a processor (DPA, EU region) |

**Why it changed:** embeddings, semantic search and summaries need more computing power than a browser or desktop app reliably has. A web app also avoids asking users to install a separate desktop program. See `CHANGELOG.md`.

## What's in each folder

### `Old - Electron app + local storage/`
- `Diagrams/`: original class diagram (+ .html/.pdf), simplified class diagram, CRC cards, package diagram, flowchart (.json/.pdf). All of them describe the Electron + local-storage design.
- `Documents/`: `PRD (Reviewed).pdf` and `ToS Feasibility.pdf`, exports that still use the local-first wording.
- `Documents/Before 2026-10-28 edit/`: the original PRD, NFR, requirements spreadsheet and ToS files, saved before they were updated to the server design.

### `New - Web app + server storage/`
- `TopicTrail Class Diagram explainer.html`: a plain-language walkthrough of the v3 class diagram.
- `Diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`: **the current class diagram.**
- `Diagrams/TopicTrail_ClassDiagram_WebApp_v2.drawio`: the detailed web-app diagram. It also contains a note listing what was removed or replaced from the Electron version.
- `Diagrams/TopicTrail_CRC_Cards_WebApp.drawio`: CRC cards for every class in the v3 diagram.
- `Diagrams/TopicTrail_Data_Schema_WebApp.drawio`: the PostgreSQL data schema for the server design. It replaces `TopicTrail_Data_Schema_BAC-14.png` (Electron design).
- `Diagrams/Earlier drafts/`: v1/v2 of the simplified web-app diagram + preview image, v3 as it was before it was aligned with the data schema, and two earlier versions of the data schema: before `user_keys` was split out, and with `user_keys` before per-user KMS keys replaced it (all 2026-10-29).
- `Documents/TopicTrail Tech Stack Options.docx`: the tech stack comparison and, at the end, **the decision: stack B, Google Cloud serverless + Python** (2026-10-29), with reasons, rejected options (incl. Rust and Supabase) and accepted drawbacks.
- `Documents/Earlier drafts/`: earlier versions of the Tech Stack Options document, the PRD and the other requirement files.
- `Proposals/`: suggestions that are **not** the current design. `BAC14_V2 (Samuel, 2026-10-29)/` is Samuel's Supabase-based schema revision; its `REVIEW.md` lists which ideas were adopted into the current design and which weren't.
- The other documents updated to the server design are kept at the top level: the PRD, the non-functional requirements, the FR/NFR spreadsheet and ToS Feasibility (.odt).

### Top level: shared by both designs
Project proposal, Agile biweekly report, functional requirements, user stories, research themes 1/3/5. These don't depend on where the data is stored.

## Still to do
- Re-export `PRD (Reviewed).pdf` and `ToS Feasibility.pdf` from the new documents.
- Confirm the stack decision with Samuel (the Agile plan lists it as a joint task). His BAC-14 V2 proposal assumed Supabase; see `Proposals/BAC14_V2 (Samuel, 2026-10-29)/REVIEW.md`.
- Decide: titles only, or also description and page text? The PRD's ToS section says titles and metadata only; the schema and the PRD's *Considerations* allow page text.
- Ask the supervisor about Google Cloud education credits; otherwise start the $300 / 90-day trial only when deploying for user testing.
- Try one Cloud Run L4 GPU deployment early to confirm GPU quota.
- Mention in the PRD's GDPR section that Firebase Authentication keeps account data (email, user ID) in the US.
