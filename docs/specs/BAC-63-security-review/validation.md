# BAC-63 – Security review before the evaluation: validation

How we show the review in `requirement.md` was done. This task produces a document, so most checks are review checks on `findings.md` rather than automated tests. Every fix pull request carries its own tests.

## 1. Review checks on `findings.md`

| Check | Requirement |
|---|---|
| A STRIDE table exists for each of the nine boundaries in R-1, and every applicable threat has a mitigation with a file, test or config reference, or a finding ID | R-1, R-2 |
| The audit section lists, for the extension and the dashboard, the shipped and development-only findings separately, with an outcome for each; it says which commands were run, on which commit, and on which date | R-3 |
| Every shipped high or critical finding has the result of the bundle search ("not in the build" or "in the build, reachable via …") | R-3 |
| The `pip-audit` result and the resolved server versions are listed | R-3 |
| The endpoint table has one row per route in `server/app/main.py` and its routers (including `/health`, both internal job routes and PR #69's `GET /v1/export`), with all five columns (a)–(e) filled in | R-4 |
| The internal job routes' OIDC check and their conditional mounting are confirmed with file and line references, or a finding | R-5 |
| The extension section lists the built manifest's permissions, host permissions and content-script matches, the result of the remote-code search, and the sender checks | R-6 |
| The dashboard section has the deployed response headers and the results of the `dangerouslySetInnerHTML`, link-scheme and `localStorage` searches | R-7 |
| The deployed-configuration section has the command and outcome for each item of R-8, and contains no secret values, tokens, email addresses or captured content | R-8 |
| Every finding has an ID, an area, evidence, a severity and an outcome; no finding that meets the blocking test is "accepted risk" | R-9 |
| Every blocking finding links a merged fix pull request before BAC-65 moves to In Progress | R-10 |
| The report summary is 150–250 words and states what remains accepted | R-11 |

## 2. Automated checks

- Each fix pull request adds or changes a test that fails without the fix, where the fix is code. Its CI (lint, tests, build) passes.
- If `npm audit fix` changes only development packages, CI stays green and `npm audit --omit=dev` gives the same result as before.

## 3. Definition of done

- [ ] Spec agreed in review (decisions 1–6, open questions answered)
- [ ] `findings.md` passes every check in section 1
- [ ] Blocking findings fixed and merged
- [ ] Linear issues opened for findings that are not fixed and not accepted
- [ ] Feature and top-level `CHANGELOG.md` entries; `OVERVIEW.md` updated
