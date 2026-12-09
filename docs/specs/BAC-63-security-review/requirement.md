# BAC-63 – Security review before the evaluation: requirements

Linear: BAC-63 "Security review before the evaluation (threat model, dependency audit, endpoint check)". 4 h, assignee Samuel, due 30 November. Habib reviews this spec in the pull request before the review is carried out and its findings are written up.
Builds on: everything deployed by BAC-54 (Cloud Run, Cloud SQL, Cloud Tasks, Firebase Hosting, Cloud KMS from BAC-47), the endpoints of BAC-33, BAC-41, BAC-42, BAC-43 and BAC-56, the extension of BAC-26, BAC-32, BAC-8 and BAC-49, the dashboard of BAC-27, BAC-59 and BAC-60.
Runs alongside: BAC-44 export (PR #69), BAC-59 export and account deletion (PRs #77, #82) and BAC-78 (PRs #86, #87). All of them merged on 2026-11-27 and 2026-11-28, so the review reads them on `main`.
Answered since this spec was written: the per-user rate limits (Decision 4) by BAC-81 (PR #112), and the Python lock file (open question 1) by BAC-83 (PR #107).
Blocks: BAC-65 (running the evaluation on our own archives): blocking findings are fixed first.
Companion files: `plan.md` (how the review is done), `validation.md` (how we show it was done), and later `findings.md` (the result).

## 1. Goal

From the evaluation on, the deployed system holds our own real browsing history for weeks, and the report makes privacy claims about it (NFR-1 encryption, NFR-6 no third-party AI service, NFR-8 delete and export, the privacy notice). One focused review checks that the built system keeps those claims before real data goes in. It produces a list of findings, each with a fix or an accepted-risk note, and a summary the report can use.

Must never happen:
- the review changes deployed configuration, IAM or billing directly instead of through a reviewed pull request or the owner's approval;
- a secret, token, key name with project secrets, or any captured content ends up in `findings.md` or a pull request;
- a finding that could expose one user's captured content to anyone else is closed as "accepted risk".

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-63 | Scope: threat model (STRIDE or similar) over extension → API → database → background jobs → Hugging Face endpoint; dependency audit of all three projects, including the four high `npm audit` findings first noted in the BAC-27 pull request (Firebase / gRPC chain) and anything from `pip-audit`; endpoint check (verified token on every route, every query scoped to the caller's `user_id`, no captured content in logs or problem+json errors, rate limits on export and summary); extension (minimum permissions, CSP, no remote code); deployed config (CORS, Firebase authorised domains, Cloud Run ingress, IAM roles, budget alert). Done when: findings with fix or accepted risk, blocking ones fixed before the evaluation, summary usable in the report, changelog entry. |
| PRD, NFR document | NFR-1 (encryption at rest, per-user key), NFR-6 (no captured content to a third-party AI service), NFR-8 (delete, export), NFR-9 (tracking visible and pausable). |
| BAC-33 R-23 to R-25 | User ID only from the token; problem details; no captured content in logs or error bodies. |
| BAC-44 Decision 7, BAC-43 | Rate limiting left to Cloud Run or a gateway. Replaced by BAC-81's per-user limits (PR #112). |
| BAC-45, BAC-54 | Internal job routes are mounted only with Cloud Tasks and accept only an OIDC token from the tasks service account; deploy and setup scripts in `server/deploy/`. |
| BAC-47 | One KMS key per user, EU locations only, 24 h scheduled destruction. |
| BAC-32 R-21, BAC-49 R-5 | Extension permissions `storage`, `identity`, `alarms`; host permission only for the API; content scripts on `https://www.youtube.com/*` (BAC-8) and on every `http`/`https` page for articles (BAC-49, hence Chrome's "all websites" install warning); never in incognito. |
| `server/Dockerfile` | `pip install .` from `pyproject.toml` ranges, with no lock file, until BAC-83 (PR #107) installs `server/requirements.lock` with hashes. |
| Chrome Web Store policy | Manifest V3 forbids remotely hosted code. |
| Proposal `docs/proposals/hf-endpoint-region/`, BAC-46 (PR #79) | The summary endpoint is planned, not deployed; its region and processor terms. |

### What the request missed

1. **Not every boundary is in the Linear list.** The dashboard reaches the API through the Firebase Hosting rewrite, and Firebase Authentication issues the tokens everything trusts. Both are boundaries (R-1).
2. **`npm audit` mixes shipped and development-only packages.** A dev tool's ReDoS doesn't reach a user. Findings are split into shipped (bundled into the extension or dashboard) and development only, and the shipped ones are checked against the built bundle (R-3, Decision 3).
3. **The server's Python dependencies are not pinned.** `pyproject.toml` gives ranges and there is no lock file, so each image build may resolve different versions than the ones audited. The audit records the resolved versions, and the missing lock is itself a finding (R-3). Decided: BAC-83 (PR #107) adds the lock.
4. **The Hugging Face endpoint doesn't exist yet.** Its boundary is threat-modelled from the design, and the findings become requirements for BAC-58 rather than fixes now (R-1, Decision 5).
5. **Open pull requests change the attack surface.** The export endpoint (#69) is the one the rate-limit question is about. It merged on 2026-11-28, so it is reviewed on `main` (R-4).

## 3. In scope

- A threat model of the deployed design and the planned summary endpoint.
- Dependency audit of `extension/`, `dashboard/` and `server/`.
- Endpoint check of every route on `main`, including `GET /v1/export` (BAC-44, PR #69).
- Extension and dashboard client checks.
- A read-only check of the deployed Google Cloud and Firebase configuration.
- `findings.md` with every finding and its outcome, and a report summary.
- Fixes for blocking findings, each in its own small pull request.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Penetration testing against the deployed system (fuzzing, load) | Not planned; the endpoint check is a code and config review plus the existing tests |
| Fixes that are not blocking | Each gets a Linear issue or an accepted-risk note; done when time allows |
| Changes to deployed config, IAM, billing or Firebase settings | A separate pull request to `server/deploy/` or the owner's approval |
| Security of the Hugging Face endpoint itself | BAC-46 / BAC-58, using this review's requirements |
| Google's and Firebase's own infrastructure | Covered by their terms (shared-responsibility model) |

## 5. Requirements

### Threat model

- **R-1** `findings.md` has a threat model over these trust boundaries:
  - the web page and the content script;
  - the content script and the extension background;
  - the extension and the API;
  - the dashboard, the Firebase Hosting rewrite and the API;
  - Firebase Authentication;
  - the API and Cloud SQL;
  - the API and Cloud KMS;
  - Cloud Tasks and the internal job routes;
  - the API and the planned Hugging Face endpoint.

  For each boundary it lists the STRIDE threats that apply (spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege).
- **R-2** Each threat names its mitigation, pointing to a file, test or config line, or else a finding (R-9). "Not applicable" says why.

### Dependency audit

- **R-3** Audit each project:
  - **Extension and dashboard:** `npm audit` on each, split into shipped (`npm audit --omit=dev`) and development-only findings.
  - **Shipped high or critical findings:** checked against the production build, to see whether the vulnerable code is in the bundle and can be reached.
  - **Server:** `pip-audit` over the versions the server resolves today, written down because nothing pinned them when the review ran. Since BAC-83 (PR #107), CI runs `pip-audit` on `server/requirements.lock`.

  Every finding gets an outcome: upgraded, overridden, or accepted with the reason.

### Endpoint check

- **R-4** A table lists every route, including `/health` and the internal job routes, against these checks:
  - **(a) Authentication:** which dependency verifies the caller (`current_user`, `current_user_for_deletion`, OIDC), or why the route needs none.
  - **(b) User scope:** the user ID comes only from the token, and every SQL statement on user data filters by it. Check the repo functions, not only the route.
  - **(c) Errors and logs:** problem+json bodies and log lines carry no captured content (URL, title, description, chunk text, query text).
  - **(d) Input limits:** body and page size, query length.
  - **(e) Cost and abuse:** whether anything limits a caller's request rate on expensive routes (export, semantic search, upload). Max instances and concurrency count as the outer limit.
- **R-5** The internal job routes accept only a valid OIDC token with the expected audience and the tasks service account's email. The check also confirms that they aren't mounted when the job queue isn't Cloud Tasks.

### Clients

- **R-6** The extension is checked for:
  - **Permissions:** the built manifest's permissions, host permissions and content-script matches against BAC-32 R-21 and BAC-49. It lists each permission and what Chrome's install dialog says for it.
  - **No remote code:** no `eval`, `new Function` or remotely loaded scripts in the build.
  - **CSP:** the default MV3 CSP is not loosened.
  - **Messages:** the background accepts capture messages only from the extension's own content scripts and rejects other senders and incognito.
  - **Storage:** captured items stay in `chrome.storage.local`, per account. The Firebase session is kept by the Firebase SDK in the extension origin's IndexedDB, which only the extension can read (finding S-14 corrected the first wording, which put tokens in `chrome.storage.local` too).
- **R-7** The dashboard is checked for:
  - **Headers:** the Hosting headers (CSP, `nosniff`, referrer and permissions policy) are served as configured.
  - **Injection:** no `dangerouslySetInnerHTML` or other HTML injection.
  - **Links:** only safe link schemes.
  - **Storage:** tokens are kept only by the Firebase SDK, and no captured content goes into `localStorage` or the URL (BAC-60 R-8).

### Deployed configuration

- **R-8** A read-only check of the deployed project, using `gcloud` and `firebase` commands that only describe or list, covers:
  - **Cloud Run:**
    - ingress, and why `--allow-unauthenticated` is needed (Hosting and the extension call it publicly; each route checks the token itself);
    - the service account;
    - min and max instances;
    - concurrency;
    - environment variables, which must hold no secrets in plain text.
  - **IAM:** the roles of the API and tasks service accounts against what each needs.
  - **Cloud SQL:** public IP and authorised networks, SSL, backups.
  - **Cloud KMS:** key ring location, who can destroy keys.
  - **Secret Manager:** who can read the database URL.
  - **Firebase Authentication:** authorised domains.
  - **Budget:** the budget alert exists.
  - **Logs:** the Cloud Run logs of at least the last 7 days hold no captured content (open question 2: the review read 30 days, about the whole life of the deployment).

  Commands and their outcomes are recorded. Output that contains secrets or personal data is left out.

### Findings and outcome

- **R-9** Each finding in `findings.md` has:
  - an ID (`S-1`, `S-2` …);
  - the boundary or area;
  - evidence (file and line, command, or config);
  - a severity, with **blocking** meaning it could expose one user's captured content or keys to anyone else, or makes a privacy claim in the notice or report untrue;
  - an outcome: fixed (pull request), Linear issue, or accepted risk with the reason.
- **R-10** Blocking findings are fixed before BAC-65 starts, each in its own small pull request. A fix that changes a feature's behaviour also updates that feature's spec.
- **R-11** `findings.md` ends with a summary of 150 to 250 words for the report's SE Practices and Discussion chapters: what was checked, what was found, and what remains accepted.
- **R-12** Change log entries go into this folder's `CHANGELOG.md` and the top-level `CHANGELOG.md`, and `OVERVIEW.md` lists the spec folder.

## 6. Decisions to confirm in review

1. **The output is a document, not code.** `findings.md` sits in this spec folder, next to the requirement it answers. Fixes are separate pull requests, so each can be reviewed and reverted on its own.
2. **STRIDE per boundary**, in one table per boundary. It is short, and it is the method the report can cite. Attack trees would take longer and add little at this size.
3. **Only shipped dependency findings can be blocking.** Development-only findings (for example `typescript-eslint` / `minimatch`, or `node-forge` under the extension's dev runner) are fixed with a non-breaking `npm audit fix` if one exists, or else accepted. In the pre-review run on 2026-11-26, all four high findings come from `@grpc/grpc-js` under `firebase` → `@firebase/firestore`, and neither client imports Firestore. The proposed outcome is to show that grpc-js is not in the built bundles and accept the risk, instead of forcing an `overrides` entry that Firebase doesn't support.
4. **Rate limiting.**
   - **The finding:** no per-user application rate limit existed, so this is recorded as a finding with an outcome.
   - **The outcome:** fixed by BAC-81 (PR #112): per-user limits on upload, search and export, beside BAC-58's summary limits. Cloud Run's `max-instances` and `concurrency` stay the outer limit. The first proposal was accepted risk while only the two of us use the system; it was replaced because the limits were small to add.
5. **The Hugging Face boundary becomes requirements for BAC-58**, not fixes now: no captured content in its logs, a private endpoint with a token from Secret Manager, an EU region, and a DPA. Most of these are already in the proposal. The review lists the ones that are missing.
6. **Severity uses the "blocking" test from R-9.** It doesn't use a CVSS score, because the question for the evaluation is whether a privacy claim holds, not how bad a bug is in general.

## 7. Open questions

1. ~~Should the missing Python lock file be fixed now, or recorded as accepted risk for the prototype?~~ Answered: fixed now, by BAC-83 (PR #107), a `uv` lock with hashes used in the Dockerfile and in CI.
2. ~~Is a 7-day sample of Cloud Run logs enough for R-8, or should the check search the whole log retention period?~~ Answered: the review read both 7 and 30 days (about the whole life of the deployment), counting matches only; R-8 asks for at least 7 days.
