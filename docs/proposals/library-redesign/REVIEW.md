# Review: Library and Topics redesign

Status: design approved by Habib on 2026-12-15. Turned into the spec `docs/specs/BAC-93-library-redesign/`, which Samuel reviews before any code is written. `README.md` is the handoff as written; where the spec differs, the spec wins.

| Point (`README.md`) | Status |
|---|---|
| §1 A (card grid), B (list view), C (topic shelves) | Adopted as R-3 to R-21. B's sidebar, Unread, Favourites, the topic tag, the price, the topic search and the topic descriptions are not built (as §1 says). |
| §2 Constraints | Adopted. Two corrections: Privacy stays a nav button as in image C, not in the account menu (spec Decision 1). The test changes are more than the `h1` (spec "What the handoff missed" 1 to 4). |
| §3 Tokens, §4 previews | Adopted (R-1, R-7 to R-9). Added: an unparsable URL gives an empty host and "?" (R-7). |
| §5 Library | Adopted (R-5, R-10 to R-16). Added: "Your latest 50 links" when the page is full (R-5); a message when copying fails (R-10); an "Earlier" group for a bad date (R-13). Changed: the list rows' actions sit at 70 %, not 35 %, and at full strength on touch screens, for WCAG 1.4.11 contrast (R-11, decided 2026-12-16). |
| §6 Topics | Adopted (R-17 to R-20). |
| §7 Responsive and accessibility | Adopted (R-2, R-21). |
| §8 Options P, T, B and library paging | Not in v1. Each needs its own spec; P and T need a proposal or a schema change first. |
| §10 Four PRs | Adopted (spec Decision 2); BAC-93 updated to four PRs on 2026-12-15. Samuel can still ask for one in review. |
| Not in the handoff | Added on 2026-12-16: the privacy page takes the extension's privacy settings look (spec R-22, PR 5). |
