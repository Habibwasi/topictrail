# TopicTrail – notes for coding agents

TopicTrail is a BSc Software Engineering bachelor project by Habib Ahmed Wasi and Samuel Osei Adjabeng (supervisor: Amir Ghomashi). It is a Chrome extension that passively captures YouTube videos and web pages the user engaged with, plus a web dashboard to browse them by topic, search them and read summaries.

## Read first
1. `OVERVIEW.md`: the two designs (old Electron vs. current web app + server), what each folder holds, and the open to-dos.
2. The top entries of `CHANGELOG.md`: what changed recently and why.
3. For the current design: `docs/design/` (class diagram v3, data schema, CRC cards) and the *Decision* section at the end of `docs/design/TopicTrail Tech Stack Options.docx`.

`docs/archive/` is history (the old Electron design and earlier drafts). Don't edit it or design from it. `docs/proposals/` holds suggestions that are not the current design; each has a `REVIEW.md` saying what was adopted. To propose a change, add a folder there (or open a pull request) instead of sending files outside the repo.

## Repository layout
- `docs/`: all project documents (see `OVERVIEW.md` for what each subfolder holds).
- `extension/`: the Chrome extension (WXT + React + TypeScript).
- `dashboard/`: the web dashboard (React + Vite, Firebase Hosting).
- `server/`: the API and background jobs (Python FastAPI on Cloud Run).

Code lives only in the three code folders; documents live only in `docs/`. Each code folder's README lists its commands. CI (`.github/workflows/ci.yml`) runs lint, tests and build for all three on every pull request; run the same checks locally before opening one.

## Decided stack (2026-10-29; model hosting changed 2026-11-10, its region 2026-11-24)
Stack B: WXT + React + TypeScript extension, React + Vite dashboard on Firebase Hosting, Python FastAPI on Cloud Run (EU region), Firebase Authentication, Cloud SQL PostgreSQL, Cloud KMS + Tink with one KMS key per user, Cloud Tasks, CPU embeddings, an open-weight LLM on a managed Hugging Face Inference Endpoint on AWS in the EU (Ireland, `eu-west-1`), operated under our own account (planned, not yet deployed), and BERTopic for topic grouping (k-means as baseline). NFR-6 keeps its intent: never send captured content to a third-party AI service. The model runs on a managed Hugging Face inference endpoint operated under our own account, not as a self-hosted GPU container. Hugging Face endpoints on Google Cloud run only in the US, so the endpoint runs on AWS in Ireland to keep captured text in the EU. There is no Hugging Face DPA for the prototype, so summaries run only for the team's own self-testing (`docs/proposals/hf-endpoint-region/`).

## Rules
- **Class diagram vs. data schema:** the class diagram decides which concepts exist; the schema decides how they are stored. A schema change that adds a concept also goes into the class diagram. Storage-only details (`embeddingBin`, `urlHash`, `clientItemId`, `wrappedDataKey`, `kmsKeyName`, `isStale`) stay in the schema only.
- **Keep documents consistent.** When a design decision changes, update every place that states it (PRD, NFR document, FR/NFR spreadsheet, ToS Feasibility, tech stack doc, diagrams). Search all files for the old wording.
- **Changelog:** every change to a document or diagram gets an entry at the top of `CHANGELOG.md` with **Who**, **Why**, **What changed** and, if any, **Backup**. Use absolute dates (YYYY-MM-DD). Update `OVERVIEW.md` when files move or to-dos change. The top-level `CHANGELOG.md` covers the whole repo; changes to a feature's spec or code also get an entry in that feature's own `CHANGELOG.md` (see Specs).
- **Specs:** we work spec-driven. Each issue gets a folder `docs/specs/<issue>-<name>/` with `requirement.md` (what and why, numbered requirements), `plan.md` (how, in steps) and `validation.md` (how each requirement is proven), written and agreed before the code, plus its own `CHANGELOG.md`. Keep the three files consistent: a requirement change updates the plan and validation too.
- **Old versions:** Git history keeps every committed version, so new `Earlier drafts/` copies are optional. Keep the existing ones.
- **Word, Excel and ODT files can't be merged.** Before editing one: pull, and tell the other person which file you're editing. Commit and push right after. Close the file in Word before pulling.
- **Report changes come with screenshots.** A commit that changes the report (`docs/report/`) also rebuilds `main.pdf` and adds a PNG of each changed page to `docs/report/review-screenshots/` (named `YYYY-MM-DD-<what>.png`, e.g. with `pdftoppm -f N -l N -r 110 -png -singlefile`). Name it in the `CHANGELOG.md` entry and show it in the pull request. If the change does not alter how the page looks (for example a link), say so instead of adding a copy.
- Reading `.docx` without Word: unzip it and read `word/document.xml`. `.drawio` files are plain XML.

## Working together
- **Never push to `main`.** Every change goes through a branch and a pull request:
  1. `git checkout main` and `git pull`, so you start from the latest version.
  2. Create a branch named after who and what, e.g. `habib/api-spec` or `samuel/encryption-module`.
  3. Commit there with messages that say what changed and why, then push the branch.
  4. Open a pull request into `main` (`gh pr create`) that says what changed and why. The other person reads it before it is merged.
  5. After merging, delete the branch, then `git checkout main` and `git pull` again.
- Keep pull requests small and focused, and put the `CHANGELOG.md` entry in the same pull request as the change it describes.
- Leave files you didn't intend to change out of the commit; don't commit someone else's unfinished work.
- Current sprint plan: Section 2 of the latest `docs/agile-reports/Formal_Agile_Biweekly_Student_Report_*.docx`. Tasks are tracked in Linear (team *Bachelor Project*, issues `BAC-…`).
- **Who owns a task is its Linear assignee**, not the area it's in: Habib and Samuel both work across the extension, dashboard and server. Check the assignee before saying who builds something; if an issue's description names a different person, the assignee wins.
