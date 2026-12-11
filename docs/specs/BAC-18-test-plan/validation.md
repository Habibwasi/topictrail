# BAC-18 – Test plan: validation

How each requirement in `requirement.md` is shown to be met. BAC-18 adds no code, so there are no new automated tests; CI still runs on the pull request.

## 1. Review of the deliverables

| # | Check | Requirement |
|---|---|---|
| V1 | `evaluation-design.md` has three templates, named Item = K, Lookup = S, Multi-item = M | R-1 |
| V2 | Each template has situation, cue, completion rule and what the owner records | R-2 |
| V3 | The checklist has every rule in R-3: no title words, no site, channel or author names, no time cue, cue from memory and not a reworded title, one task per target, a stated fact for S | R-3 |
| V4 | No example matches anything in either archive (both of us read them) | R-4 |
| V5 | Every number in the templates matches BAC-65 R-6 to R-8 and the mode table (12, 4 per type, 2 hot and 2 cold, 3 minutes) | R-5 |
| V6 | The design argument cites `elsweiler2007towards`, `bendersky2025searching` and `dumais2003stuff`, keys that exist in `References.bib` | R-6 |
| V7 | The count table in the counterbalancing section, recounted by hand from BAC-65 `plan.md` step 3, gives the same numbers; positions 1 to 9 have each mode once per row and column | R-7 |
| V8 | Hot and cold: definition matches BAC-65 R-6; only counts are reported per mode | R-8 |
| V9 | Dropped parts and the user-study list are present | R-9 |
| V10 | Every test case has all eight parts plus kind and checked requirement (count rows and empty cells) | R-10 |
| V11 | A coverage table area × kind (A to J × Positive, Negative, Destructive) has no empty cell | R-11 |
| V12 | Each limit in R-12 has a case on both sides | R-12 |
| V13 | Five expected results picked at random match their quoted spec requirement word for word | R-13 |
| V14 | No destructive case sends requests outside our own accounts or generates load | R-14 |
| V15 | No test input or actual result names a personal archive's title, URL or query | R-15 |
| V16 | Every case names the test account as precondition, directly or through "As TC-…" or "TC-… done", except TC-A04 (an account not on the list), TC-E05 and TC-J03 (second account), TC-F02 (names TC-C01's article, which is on the test account) and TC-F09 (own account, only after BAC-65); the tombstone note and the filler-item note are there | R-16 |

**Results (2026-12-09, Samuel, on `main` at `f1515ab`):**
- **Pass:** V1 to V3, V5 to V12, V14 and V15.
  - V7 was recounted by hand from BAC-65 `plan.md` step 3.
  - V10: all 65 rows have every part.
- **V16:** passes once TC-J03 and TC-F02 are in its exception list (added above). Both name their account: TC-J03 a second test account, TC-F02 TC-C01's article.
- **V13:** not met. Five cases were picked at random. TC-G05 and TC-G06 match their requirement word for word. TC-J01 cited BAC-42 R-2 and R-5, which have no message text; its message is BAC-59 R-29, now added to its Checks column. TC-E01 ("Nothing is waiting to be uploaded.") and TC-E02 ("Cannot reach TopicTrail. Will try again.") quote popup text that no requirement states. The text is only in `extension/entrypoints/popup/MainScreen.tsx`. Since 2026-12-10 both cases cite that file in their Checks column, so the quoted text can be traced. V13 stays not met: the text is still unspecified by any requirement.
- **V4:** open, because both of us have to read our archives.

## 2. Checks on the run

| # | Check | Requirement |
|---|---|---|
| V17 | `test-cases.md` header has the run date, deployed revision and extension version | R-17 |
| V18 | Every case has Actual result and Status filled in; every `Fail` links a Linear issue that names only the kind of failure | R-17 |
| V19 | The summary table's counts equal the counts of the case rows | R-18 |
| V20 | Before the pull request: read the full diff for titles, URLs, queries, topic labels and summary text from an archive; the pull request description says this was done | R-15, BAC-65 R-1 |

## 3. Documents

| # | Check | Requirement |
|---|---|---|
| V21 | BAC-18 and top-level `CHANGELOG.md` entries, `OVERVIEW.md` lists `docs/testing/` and this spec folder, BAC-17 §8 ticked, BAC-65 step 3 pointer with its changelog entry | R-19, Decision 4 |

## 4. Definition of done

- [x] Decisions in `requirement.md` confirmed (2026-12-06)
- [ ] `evaluation-design.md` and `test-cases.md` written; V1 to V16 pass
- [x] Test cases run once; V17 to V20 pass; results recorded in `CHANGELOG.md` (2026-12-09, PR #147)
- [x] V21 done
- [x] CI green on the pull request; Linear BAC-18 links it (#137 and #147)
