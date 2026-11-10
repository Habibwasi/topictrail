# BAC-7 – plan

1. Write `requirement.md` (this PR) and get Samuel's review of the proposed web values and the gate decision.
2. After agreement, BAC-8 implements R-1 to R-5 in the YouTube content script; BAC-9 implements R-6 to R-11 for web pages. Both use the rule versions named in `requirement.md` and put the rule in one pure function each (input: timings and scroll values; output: qualifies or not) so it can be unit tested without a browser.
3. BAC-8 and BAC-9 run the manual calibration in `validation.md` and report whether the values hold. A change to a value updates `requirement.md`, `validation.md` and the rule version in the same pull request.
4. BAC-11 lists which values were validated and which stay proposed.

No schema or API change is needed. `OVERVIEW.md` has no to-do for this issue.
