# BAC-18 – Test plan: plan

Requirements: `requirement.md` (R-1 to R-19). Proof: `validation.md`.
Estimate: about 9 h. The report is due 2026-12-10, so steps 1 to 3 come first and the run (step 4) follows straight after.

## 1. Target layout

```
docs/specs/BAC-18-test-plan/
  requirement.md
  plan.md
  validation.md
  CHANGELOG.md
docs/testing/                                     new folder (Decision 1)
  evaluation-design.md   templates and checklist (R-1 to R-5), design argument (R-6 to R-9)
  test-cases.md          run details, test cases per area A to J, summary (R-10 to R-18)
docs/specs/BAC-65-self-evaluation/plan.md        one line in step 3 pointing to the templates (Decision 4)
docs/specs/BAC-65-self-evaluation/CHANGELOG.md   entry for that line
docs/specs/BAC-17-summarization-design/validation.md   §8 handover ticked (R-19)
CHANGELOG.md, OVERVIEW.md (new docs/testing/ row)  (R-19)
```

## 2. Steps

### Step 1 – Task script templates (1.5 h)
In `evaluation-design.md` §1: the mapping of Elsweiler and Ruthven's categories to K, S and M (R-1); one template per type with situation, cue, completion rule and what the owner records (R-2); one invented example each (R-4); the checklist (R-3). Check every number against BAC-65 R-6 to R-8 (R-5).

### Step 2 – Design argument (1.5 h)
In `evaluation-design.md` §2 to §4: own-collection design and its privacy limits with citation keys (R-6); the counterbalancing, with a count table worked out from BAC-65's mode table and the rejected before-and-after design (R-7); hot and cold (R-8); what was dropped and what a real user study would need (R-9). Written so the report's method section can take it over.

### Step 3 – Test cases (3 h)
`test-cases.md`: a run header (date, deployed revision, extension version, accounts used by role only), then one table per area A to J with the columns ID, Kind, Title, Description, Precondition, Test steps, Expected result, Actual result, Status, Checks (R-10, R-11). Boundary cases for every limit in R-12. Expected results copied from the specs with their R numbers (R-13). Destructive cases kept to controlled single-user misuse (R-14). Inputs public or invented (R-15). H and J cases name the test account (R-16).

### Step 4 – Run the test cases (2.5 h)
On the deployed system with the current extension build. All areas on the test account (Decision 3, R-16), so the run can happen before BAC-65's sessions. First capture about 15 public filler items on it so topics form. Run TC-G04 before the account is added to the summary allow-list, then add it. TC-E05 uses a second test account if there is one; TC-F09 needs an own account and waits until after BAC-65 or is `Blocker`. J runs last. Nothing is deployed until both BAC-65 sessions are done (R-17). Fill in Actual result and Status; for each `Fail` open a Linear issue with only the kind of failure (R-17). Fill in the summary table (R-18). Record the run in this folder's `CHANGELOG.md`.

### Step 5 – Documents and pull request (0.5 h)
The pointer in BAC-65 plan step 3 and its changelog entry (Decision 4); the BAC-17 §8 tick; top-level `CHANGELOG.md` and `OVERVIEW.md` (R-19). Read the diff for archive content (`validation.md` §2). Branch `habib/bac-18-test-plan`, pull request into `main`, Linear BAC-18 linked.

## 3. Risks

| Risk | Handling |
|---|---|
| No spare Google account on the sign-up allow-list | Add one to `TOPICTRAIL_SIGNUP_ALLOWLIST` (BAC-42 R-19) before step 4. If that can't be done in time, the run waits until after BAC-65; H delete-all and J are then `Blocker`, never run on an evaluation account. |
| The summary endpoint is off during the run | G summary cases are `Blocker` (R-10); topic cases still run. |
| A test captures something from the tester's normal browsing | All tests run in the test account's own Chrome profile, so the tester's normal profile and archive aren't touched. |
| Area A or B needs a fresh install (consent screen, first sign-in) | Use a separate Chrome profile with the extension loaded, signed in to the test account. |
| The run finds many failures close to the deadline | They are recorded, not fixed (R-17). The report presents them as found defects; fixes are separate issues. |
| Tests run between writing and searching the BAC-65 tasks | Everything runs on the test account, so no own archive is searched, changed or shown (BAC-65 R-3a, R-14). A `Fail` is not fixed or deployed until both BAC-65 sessions are done. |

## 4. Done means

All requirements pass the checks in `validation.md`, the test cases have been run once with results recorded, and the documents are consistent.
