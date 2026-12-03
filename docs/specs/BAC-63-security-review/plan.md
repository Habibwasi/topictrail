# BAC-63 – Security review before the evaluation: plan

How the review in `requirement.md` is carried out. About 4 h, plus the fixes for blocking findings. Every step records its evidence in `findings.md`, and that file goes into one pull request after this spec is agreed.

## Steps

| # | Step | Requirement | Time |
|---|---|---|---|
| 1 | Fix the commit under review: `main` at the time of review (it includes `GET /v1/export`, merged in PR #69), written at the top of `findings.md`. | R-4 | 5 min |
| 2 | **Dependency audit.** Run `npm ci` and then `npm audit --json` and `npm audit --omit=dev --json` in `extension/` and `dashboard/`. Build both (`npm run build`) and search the output for each shipped high or critical package (for example `grep -r "grpc" .output/ dist/`). Run `pip-audit` on `server/` in a clean virtual environment, then `pip freeze` for the resolved versions. Apply the non-breaking `npm audit fix` in its own pull request if it changes only development packages. | R-3 | 40 min |
| 3 | **Endpoint table.** List the routes from `server/app/main.py` and each router. For each route, follow the dependency (`current_user`, `current_user_for_deletion`, OIDC in `jobs/`) and the repo functions it calls; check each SQL statement for `user_id = %s` taken from the token. Search for `logger.` and `problem(` calls that format item fields. Read the size limits from the request models. | R-4, R-5 | 60 min |
| 4 | **Clients.** Build the extension and read `.output/chrome-mv3/manifest.json`. Search the build for `eval(`, `new Function` and `http` script URLs. Read the background's sender checks. For the dashboard, `curl -I` the deployed Hosting URL to check the headers, and search `src/` for `dangerouslySetInnerHTML`, `href=` and `localStorage`. | R-6, R-7 | 30 min |
| 5 | **Deployed configuration**, read-only, with the project's configured `gcloud` account: `gcloud run services describe`, `gcloud projects get-iam-policy` filtered to the two service accounts, `gcloud sql instances describe`, `gcloud kms keys list` and the key ring IAM policy, `gcloud secrets get-iam-policy`, `gcloud billing budgets list`, and the Firebase authorised domains. Read 7 days of Cloud Run logs with `gcloud logging read` and search them for URL and title patterns without saving the matches. Write only the settings and outcomes to `findings.md`, never values. | R-8 | 45 min |
| 6 | **Threat model.** Fill one STRIDE table per boundary, with each threat pointing to a mitigation found in steps 2–5 or to a finding. | R-1, R-2 | 40 min |
| 7 | **Findings and outcomes.** Number the findings, rate each with the blocking test, and give each an outcome. Open a Linear issue for each finding that is not fixed and not accepted. Open one pull request per blocking fix. | R-9, R-10 | 20 min |
| 8 | **Report summary** and change logs; add the folder to `OVERVIEW.md`. | R-11, R-12 | 20 min |

## Tools

- `npm audit`; `pip-audit` (installed in a virtual environment outside the repo, not added as a dependency).
- `gcloud` and `firebase` CLIs with describe and list commands only.
- No new dependency in any project unless a fix needs one, and then only in its fix pull request.

## Risks

| Risk | What we do |
|---|---|
| A blocking finding needs a larger change than fits before BAC-65 | Raise it with the owner. The evaluation waits, or starts with the affected feature switched off. |
| A `gcloud` command prints secrets or personal data | Only the needed field goes into `findings.md`, and raw output stays out of the repo. |
| Open pull requests change while the review runs | The commit under review is recorded (step 1), and a later change to a route gets its own check in its pull request. |
