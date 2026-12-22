# TopicTrail – Manual test cases

Written for BAC-18 (`docs/specs/BAC-18-test-plan/`, R-10 to R-18). Format from the supervisor's Testing Guide (2026-11-25): each test case has the eight parts Test case ID, Title, Description, Precondition, Test steps, Expected result, Actual result and Status (`Pass`, `Fail` or `Blocker`), and is a **positive** (valid input, works), **negative** (invalid input, clear rejection, no crash) or **destructive** test (controlled stress or misuse, then recovery). The last column names what the case checks (an FR or NFR, or a feature spec's R number); the expected results quote those specs.

Rules for the run:

- **No archive content.** Inputs are public or invented. Actual results describe behaviour (a message, a count, "the item appears"), never a title, URL or query from a personal archive (BAC-65 R-1).
- **Everything runs on the test account.** *Test account*: a spare Google account on the sign-up allow-list, in a separate Chrome profile with the extension loaded. *Own account*: an account whose archive BAC-65 uses. No case runs on an own account before both BAC-65 sessions are done. Searching or opening topics there would show the tester their own archive in the gap between writing and searching their BAC-65 tasks, and a capture or deletion could change a task's target (BAC-65 R-3a, R-14). Only TC-F09 needs an own account (TC-E05 can use a second test account instead); it waits until after BAC-65 or is marked `Blocker`.
- **Fill the test account first.** Topics need at least 10 items (BAC-57 R-6). Before area F, capture about 15 public items on the test account (Wikipedia articles and public YouTube videos), plus the items areas B and C capture.
- **J runs last.** Deleting the test account also deletes its Firebase user. The old identity is tombstoned for 24 h (BAC-42 R-9, Decision 3), which refuses the old sessions. Signing in again with the same Google account gets a new Firebase UID and so, at once, a new, empty account (BAC-42 R-11).
- **Not fixed during the run.** A `Fail` gets a Linear issue naming only the kind of failure (BAC-65 R-15). Nothing is deployed until both BAC-65 sessions are done, so BAC-65 evaluates the same system this run tested. A re-run after a fix is added as a dated note in the Actual result.
- **Summary allow-list order.** TC-G04 needs the test account *not* on `TOPICTRAIL_SUMMARY_ALLOWLIST`, TC-G02, G03, G06 and G07 need it on. Run TC-G04 first, then add the account to the list (a configuration change, no new code) and run the rest.
- **Timing.** A captured item reaches the dashboard after the extension's next sync: about 10 s after it is queued, and at the latest at the 5-minute sync (BAC-32 R-19). "Appears in the library" means after a reload within 6 minutes. After the network was off, failed syncs wait 1, 2, 4, 8 minutes and so on, so those cases open the popup, which syncs at once.

## Run

| Field | Value |
|---|---|
| Date of the run | 2026-12-08 to 2026-12-09 |
| Tester | Habib |
| Deployed API revision (Cloud Run) | `topictrail-api-00009-hzd`, the same image as `00008-vl9` (main at `fcc5320`); made 2026-12-08 only so the API reads the sign-up allow-list again after the test account was added |
| Dashboard deploy (Firebase Hosting) | live channel, deployed 2026-12-03 22:59 |
| Extension version and build | 0.0.0, production build (npm run build) of main at `3570e37`, built 2026-12-08 |
| Chrome version, operating system | Chrome 158.0.8127.107, Windows 11 |
| Summary endpoint running: yes or no | no (summary cases TC-G02, G03, G06, G07 run later) |
| Test account on the sign-up allow-list: yes or no | yes (added 2026-12-08). TC-E05 and TC-J03 used a second test account, not an own account (R-16) |
| Test account added to the summary allow-list after TC-G04: time | not added: no summary endpoint is set up, so summaries are off for every account; TC-G02, G03, G06, G07 run later |
| Both BAC-65 sessions done before this run: yes or no (if no, TC-F09 is `Blocker`, and TC-E05 too unless a second test account is used) | no: Habib's done 2026-12-08, Samuel's not yet |

---

## A. Sign-in and consent

| ID | Kind | Title | Description | Precondition | Test steps | Expected result | Actual result | Status | Checks |
|---|---|---|---|---|---|---|---|---|---|
| TC-A01 | Positive | First sign-in and consent | A new user signs in and gives consent | Test account profile; extension freshly loaded, never signed in | 1. Open the popup. 2. Click "Sign in with Google" and sign in. 3. On the consent screen, tick "Videos" and "Articles and web pages", then click "Agree". | Step 1 shows only the sign-in screen. After step 2 the popup shows the account's email, a "Sign out" button and the consent screen. After step 3 the main screen shows "Tracking is paused" (the server starts every user paused). | As expected. | Pass | BAC-32 R-1, R-17; NFR-5 |
| TC-A02 | Positive | Session survives a restart | The user stays signed in | TC-A01 done | 1. Close Chrome completely. 2. Open it and open the popup. | The popup shows the same email and the main screen; no sign-in asked. | As expected. | Pass | BAC-32 R-3 |
| TC-A03 | Negative | Nothing captured without consent | Capture needs explicit opt-in | Test account profile, signed in, consent not given (or withdrawn) | 1. Watch 60 s of any public YouTube video of 2 to 5 minutes. 2. Read a long Wikipedia article for 60 s, scrolling to the middle. 3. Open the dashboard library. | Neither item appears in the library. The popup offers consent and has no tracking switch. | As expected. | Pass | NFR-5; BAC-8 R-1; BAC-49 R-1 |
| TC-A04 | Negative | Account not on the sign-up allow-list | An unknown account is refused | A Google account not on `TOPICTRAIL_SIGNUP_ALLOWLIST`, and the list is not `*` | 1. Sign in with that account in the popup. | The popup says the Google account isn't allowed yet (`SIGNUP_CLOSED`) and shows the user as signed out. No account is created. | As expected. | Pass | BAC-42 R-19; BAC-32 R-10 |
| TC-A05 | Destructive | Sign-in window closed halfway | The user abandons sign-in | Test account profile, signed out | 1. Click "Sign in with Google". 2. Close Google's window without choosing an account. 3. Click "Sign in with Google" again and finish. | After step 2 the popup is on the sign-in screen, at most with "Sign-in did not work. Please try again."; nothing hangs. Step 3 signs in normally. | As expected. | Pass | BAC-32 R-2 |

## B. Video capture

Default rule: the video counts when the share watched is at least 10 % **and** at least `min(5 s, length)` was watched (BAC-7 R-3, BAC-8 R-7). Times are watched time with the tab visible, not wall-clock time with seeking.

| ID | Kind | Title | Description | Precondition | Test steps | Expected result | Actual result | Status | Checks |
|---|---|---|---|---|---|---|---|---|---|
| TC-B01 | Positive | Watched video is captured | Normal capture of a watch page | Test account, consent given, tracking on, default rule | 1. Open a public YouTube video of 3 to 5 minutes. 2. Watch 60 s without seeking. 3. Open another site. 4. Reload the dashboard library. | One item of type Video with the video's title and today's date. "Open source" opens the video's `youtube.com/watch?v=` page. | As expected. | Pass | FR-1, FR-2, FR-3; BAC-8 R-10 |
| TC-B02 | Positive (boundary) | Just under and just over 10 % | Both sides of the share threshold | As TC-B01; a video of exactly 3:00 (180 s, so 10 % = 18 s) | 1. Watch 14 s, then close the tab. 2. On another 3:00 video, watch 24 s, then close the tab. 3. Reload the library. | The first video does not appear; the second does. | As expected. | Pass | FR-2; BAC-7 R-3 |
| TC-B03 | Positive (boundary) | Short video: the 5-second checkpoint | For a 30 s Short, 10 % is 3 s but 5 s are needed | As TC-B01 | 1. Open a YouTube Short of about 30 s; watch 3 s, then scroll to the next Short. 2. Open another Short; watch 8 s, then leave. 3. Reload the library. | The first Short does not appear; the second does, as a Video with a `watch?v=` link. | As expected. | Pass | BAC-7 R-3; BAC-8 R-4, R-10 |
| TC-B04 | Negative | Seeking doesn't count | Skipped time isn't watched time | As TC-B01; a video of about 10 minutes (600 s; 10 % = 60 s) | 1. Start the video, at once drag the playhead near the end, let it play about 15 s to the end. 2. Reload the library. | The video does not appear (about 15 s watched of 600 s). | As expected. | Pass | BAC-7 R-1; BAC-8 R-5 |
| TC-B05 | Negative | Background tab doesn't count | Only visible playback counts | As TC-B01; a 3 to 5 minute video | 1. Start the video, then switch to another tab for 90 s while it keeps playing. 2. Close the video's tab without returning to it. 3. Reload the library. | The video does not appear. | As expected. | Pass | BAC-8 R-5 |
| TC-B06 | Negative | Live streams are never captured | Live content is out of scope | As TC-B01 | 1. Open a live stream (the player shows "Live"). 2. Watch 2 minutes. 3. Reload the library. | Nothing appears. | As expected. | Pass | BAC-7 R-5; BAC-8 R-8 |
| TC-B07 | Negative | Other YouTube pages aren't observed | Only watch pages and Shorts | As TC-B01 | 1. Spend 2 minutes on the YouTube home page and a search results page, letting hover previews play. 2. Reload the library. | Nothing appears. | As expected. | Pass | BAC-8 R-4 |
| TC-B08 | Destructive | Replaying one video many times | Repeated watching must not duplicate | As TC-B01; a video of 1 to 2 minutes | 1. Watch it to the end. 2. Replay it to the end twice. 3. Reload the page and watch it again. 4. Reload the library. | Exactly one item for that video. | As expected. | Pass | BAC-7 R-2; BAC-8 R-10; BAC-33 R-17 |
| TC-B09 | Destructive | Signing out during a measurement | Capture stops at once on sign-out | As TC-B01; a 3 to 5 minute video | 1. Start the video. 2. After about 5 s, sign out in the popup. 3. Keep watching to 60 s. 4. Sign in again and reload the library. | The video does not appear. | As expected. | Pass | BAC-32 R-5; BAC-8 R-1 |
| TC-B10 | Destructive | Switching videos before one qualifies | An unqualified video is dropped | As TC-B01; two 5-minute videos | 1. Watch the first for 10 s (3 %). 2. Click the second (same tab) and watch it 60 s. 3. Reload the library. | Only the second video appears. | As expected. | Pass | BAC-8 R-9 |

## C. Article capture

Rule: at least 30 s of active dwell (tab visible, window focused, input in the last 30 s) **and** a scroll depth of at least 25 % (BAC-7 R-6 to R-8).

| ID | Kind | Title | Description | Precondition | Test steps | Expected result | Actual result | Status | Checks |
|---|---|---|---|---|---|---|---|---|---|
| TC-C01 | Positive | Read article is captured | Normal article capture | Test account, consent for articles, tracking on | 1. Open a long public Wikipedia article. 2. Read it for 60 s, scrolling slowly to about the middle. 3. Close the tab. 4. Reload the library. | One item of type Article with the article's title; "Open source" opens the page without query or fragment. | As expected. | Pass | FR-1, FR-2, FR-3; BAC-49 R-12, R-13 |
| TC-C02 | Positive (boundary) | Too short a visit | Under 30 s of active dwell | As TC-C01 | 1. Open another long Wikipedia article, scroll to the middle within 10 s, keep scrolling for about 20 s in all, then close the tab. 2. Reload the library. | The article does not appear. | As expected. | Pass | FR-2; BAC-7 R-8 |
| TC-C03 | Positive (boundary) | Not scrolled far enough | Under 25 % depth | As TC-C01; an article at least 10 screens long | 1. Stay 90 s moving the mouse and scrolling only within the first screen. 2. Close the tab. 3. Reload the library. | The article does not appear. | As expected. | Pass | FR-2; BAC-7 R-7, R-8 |
| TC-C04 | Positive (boundary) | Idle time adds no dwell | Dwell stops 30 s after the last input | As TC-C01 | 1. Open a long article and scroll to the middle within 10 s. 2. Leave mouse and keyboard untouched for 2 minutes with the tab in front. 3. Close the tab. 4. Reload the library. | The article appears: the scrolling plus the 30 s after the last input give more than 30 s of active dwell (BAC-7 R-6, R-8). The rest of the 2 minutes adds nothing. | Captured. Scrolled to the middle of a long public news article, then no mouse or keyboard input for 2 minutes with the tab in front; the article appeared in the library. The expected result is wrong, not the extension: BAC-7 R-6 counts the 30 s after each input as active, so the scrolling plus 30 s already passes 30 s of active dwell. With this rule, an idle tab cannot keep a page below 30 s once it has had input; it only stops adding time after 30 s. Corrected 2026-12-18 (BAC-91): the expected result said the article would not appear, which contradicts BAC-7 R-6; the steps are unchanged. `extension/lib/webpage/engagementProbe.test.ts` replays them with the deployed rule: the page qualifies 23 s after the last scroll, with 37 s of active dwell after the 2 minutes. The status stays Fail until the case is run again by hand. | Fail | FR-2; BAC-7 R-6, R-8 |
| TC-C05 | Negative | Search result pages are never captured | Searches aren't articles | As TC-C01 | 1. Search Google for any word; stay 60 s on the results, scrolling. 2. Do the same on Bing. 3. Reload the library. | Nothing appears. | As expected. | Pass | BAC-49 R-3 |
| TC-C06 | Negative | Sign-in pages are never captured | Path rule (`login`, `account`, …) | As TC-C01 | 1. Open `https://github.com/login`; stay 60 s, moving the mouse and scrolling. 2. Reload the library. | Nothing appears. | As expected. | Pass | BAC-8 R-2; BAC-49 R-2 |
| TC-C07 | Negative | Incognito is never captured | Private windows stay private | As TC-C01 | 1. Open an incognito window and read a long article for 60 s, scrolling to the middle. 2. Reload the library in a normal window. | Nothing appears; the extension isn't available in incognito. | As expected. | Pass | BAC-49 R-5 |
| TC-C08 | Destructive | Reloading and revisiting one article | Repeated reading must not duplicate | As TC-C01 | 1. Read one long article as in TC-C01. 2. Reload it and read it again 45 s. 3. Open it from history and read it again 45 s. 4. Reload the library. | One item for that article. | As expected. | Pass | BAC-49 R-10; BAC-33 R-17 |

## D. Privacy controls in the extension

| ID | Kind | Title | Description | Precondition | Test steps | Expected result | Actual result | Status | Checks |
|---|---|---|---|---|---|---|---|---|---|
| TC-D01 | Positive | Pause and resume | Pausing stops capture at once | Test account, tracking on | 1. In the popup, turn tracking off. 2. Watch 60 s of a 3-minute video. 3. Turn tracking on. 4. Reload the library. | After step 1 the popup reads "Tracking is paused" and the toolbar badge shows tracking off; the video does not appear. After step 3 the popup reads "Tracking is on". | As expected. | Pass | NFR-8, NFR-9; BAC-48 R-4, R-5 |
| TC-D02 | Positive | Exclude the current site | One-click exclusion from the popup | Test account, tracking on | 1. Open `https://en.wikipedia.org`. 2. In the popup, click "Don't capture en.wikipedia.org". 3. Read a long Wikipedia article 60 s, scrolling to the middle. 4. Open Privacy settings, then the dashboard's Privacy page. 5. Remove the site again. | After step 2 the popup confirms the exclusion with no dialog. The article does not appear in the library. Both privacy pages list `en.wikipedia.org` (the dashboard after the next sync). Step 5 removes it. | As expected. | Pass | NFR-8; BAC-48 R-10, R-11 |
| TC-D03 | Positive (boundary) | Video rule limits | Settings range 10 to 100 % in steps of 5, 5 to 120 s | Test account; Privacy settings, "When a video counts" | 1. Enter 5 % and save. 2. Enter 12 % and save. 3. Enter 105 % and save. 4. Enter 10 % and 4 s and save. 5. Enter 10 % and 121 s and save. 6. Enter 100 % and 120 s and save. 7. Click "Back to defaults". | Steps 1 to 3: "Choose 10 to 100 %, in steps of 5." and nothing saved. Steps 4 and 5: "Choose 5 to 120 seconds." and nothing saved. Step 6 saves. Step 7 shows 10 % and 5 s. | As expected. | Pass | BAC-48 R-15 |
| TC-D04 | Positive | A stricter video rule applies | A raised rule changes what counts | Test account; rule set to 50 % and 5 s | 1. Watch 60 s of a 3:00 video (33 %). 2. Watch 100 s of another 3:00 video (56 %). 3. Reload the library. 4. Click "Back to defaults". | Only the second video appears. | As expected. | Pass | FR-10 (per user); BAC-48 R-16, R-17 |
| TC-D05 | Negative | Invalid site entry | The add-site field refuses non-hosts | Test account; Privacy settings, "Excluded sites" | 1. Add `hello world`. 2. Add `ftp://example.com`. 3. Add `https://example.com/page?x=1`. 4. Remove `example.com`. | Steps 1 and 2 are refused with a message (step 1: "Enter a site like example.com.") and nothing is added. Step 3 adds `example.com`. | As expected. | Pass | BAC-48 R-9 |
| TC-D06 | Positive | Reminder interval | Periodic reminders can be set | Test account, tracking on | 1. In Privacy settings, "Reminders", choose "Every day". 2. Close and reopen the page. 3. Set it back to "Every week". | The choice is kept after reopening. The section says how to allow notifications if none appear. | As expected. | Pass | NFR-9; BAC-48 R-24, R-27 |
| TC-D07 | Destructive | Pause while offline | Pausing works without network | Test account, tracking on | 1. Turn off the computer's network. 2. Turn tracking off in the popup. 3. Watch 60 s of a 3-minute video. 4. Turn the network on and wait 6 minutes. 5. Reload the library. 6. Turn tracking on. | Step 2 shows "Tracking is paused" at once, offline. The video never appears. | As expected. | Pass | BAC-48 R-5 |
| TC-D08 | Destructive | Excluding a site with an item already waiting | Queued items from a newly excluded site are dropped | Test account, tracking on | 1. Turn off the network. 2. Read a long article on any public site that isn't excluded for 60 s, scrolling to the middle; the popup shows one item waiting. 3. Click "Don't capture" for that host. 4. Turn the network on and wait 6 minutes. 5. Reload the library. 6. Remove the exclusion. | After step 3 the waiting item is gone from the popup. The article never appears in the library. | As expected. | Pass | BAC-48 R-11, R-12 |

## E. Upload and sync

| ID | Kind | Title | Description | Precondition | Test steps | Expected result | Actual result | Status | Checks |
|---|---|---|---|---|---|---|---|---|---|
| TC-E01 | Positive | Item uploads shortly after capture | Normal sync | Test account, tracking on | 1. Capture a video as in TC-B01. 2. Open the popup after 30 s. 3. Reload the library. | The popup says "Nothing is waiting to be uploaded."; the item is in the library. | As expected. | Pass | BAC-32 R-12, R-19; `extension/entrypoints/popup/MainScreen.tsx` (text) |
| TC-E02 | Destructive | Capture while offline, then reconnect | Queue survives a network outage | Test account, tracking on | 1. Turn off the network. 2. Capture a video as in TC-B01. 3. Open the popup. 4. Turn the network on and open the popup again (this syncs at once instead of waiting out the backoff), until it shows "Nothing is waiting to be uploaded." 5. Reload the library. | Step 3 shows one item waiting and "Cannot reach TopicTrail. Will try again." (or similar). After step 4 the item is in the library, once. | As expected. | Pass | BAC-32 R-14; `extension/entrypoints/popup/MainScreen.tsx` (text) |
| TC-E03 | Destructive | Browser closed with items waiting | Queue survives a restart | Test account, tracking on | 1. Turn off the network. 2. Capture a video. 3. Close Chrome. 4. Turn the network on and open Chrome. 5. Reload the library after 1 minute. | The item is in the library, once. | As expected. | Pass | BAC-32 R-19 |
| TC-E04 | Negative | Exclusion made in the dashboard stops a waiting item | The server's list also applies to the queue | Test account, tracking on; a phone or second computer | 1. Turn off the network on the extension's computer. 2. Read a long article on a site that isn't excluded for 60 s, scrolling to the middle. 3. On the phone, open the dashboard, sign in with the same account and add the article's host on the Privacy page. 4. Turn the network on and open the popup (this syncs at once instead of waiting out the backoff), until it shows "Nothing is waiting to be uploaded." 5. Reload the library. 6. Remove the exclusion. | The article never appears. | As expected. | Pass | BAC-48 R-13 |
| TC-E05 | Positive | Switching accounts keeps items apart | Items upload only to the account that captured them | Test account and a second account usable in the same profile: a second test account, or an own account only after both BAC-65 sessions; otherwise `Blocker` | 1. Turn off the network; capture a video on the second account. 2. Sign out while still offline. 3. Turn the network on and sign in with the test account. 4. Choose "Keep them" in the warning, then wait 6 minutes. 5. Check the test account's library. 6. Switch back to the second account, check its library, and delete the video. | Step 3 shows "Switch account?" with the other email and one item waiting. The video is never in the test account's library; it appears in the second account's library after step 6. | The "Switch account?" warning appeared and "Keep them" was chosen. The video never appeared in the test account's library (as expected) and also not in the second account's library after switching back to it: the kept item was not uploaded. | Fail | BAC-32 R-6, R-7 |

## F. Dashboard library and search

| ID | Kind | Title | Description | Precondition | Test steps | Expected result | Actual result | Status | Checks |
|---|---|---|---|---|---|---|---|---|---|
| TC-F01 | Positive | Library list | Items are listed newest first | Test account with the items from B and C and the filler items | 1. Open the dashboard and sign in. | "Loading your items…", then the items newest first, each with title, platform and date, "Open source" and "Delete". | As expected. | Pass | FR-3; BAC-41 |
| TC-F02 | Positive | Find an item by a title word, in all three modes | Each mode finds an obvious match | The article from TC-C01 is older than 10 minutes | 1. Choose Keyword, search one distinctive word of its title. 2. Same in Semantic. 3. Same in Hybrid. | The article is on the first page in all three modes. Semantic and Hybrid show a snippet under its title. | As expected. | Pass | FR-5, FR-6 (known-item); BAC-60 R-3, R-4 |
| TC-F03 | Positive | Find an item by meaning | Semantic matching without the title's words | As TC-F02 | 1. Choose Semantic; search a short description of the article's subject that uses none of its title's words. | The article is on the first page. | As expected. | Pass | FR-5 |
| TC-F04 | Negative | No match | Clear message, no error | Test account | 1. Choose Keyword; search `zqxv wkpj`. | "No matching items. Recently captured items may not be searchable yet." | As expected. | Pass | BAC-60 R-7 |
| TC-F05 | Negative (boundary) | Blank and too long search text | 1 to 500 characters | Test account | 1. Type only spaces and press Enter. 2. Paste a 600-character text into the field. 3. Press Enter. | Step 1 sends no search and shows the library list. In step 2 the field stops at 500 characters; step 3 searches with those 500 and gives results or the no-match message, no error. | As expected. | Pass | BAC-60 R-1; BAC-56 R-1 |
| TC-F06 | Negative | Markup and SQL-like text | Odd input is plain text | Test account | 1. Search `<b>bold</b> ' OR 1=1 --` in each mode. | A normal result or the no-match message in each mode; nothing is rendered as markup; no error. | As expected. | Pass | BAC-60 R-4; BAC-55 R-13 |
| TC-F07 | Destructive | Many searches in a row | Repeated submits don't break the page | Test account | 1. Press Enter in the search field 10 times quickly. 2. Switch modes and search again, 5 times quickly. | While a search runs, "Searching…" shows and the button is disabled. The page ends with one result list for the last search, or with the search rate-limit message ("Too many requests", BAC-81) when the quick submits pass that limit: the limit working, not an error; no other error. | Works; while a search runs the button is disabled. Many quick submits in Semantic get the rate-limit message ("Too many requests"), which is the rate limit working, not an error. Note (2026-12-09, on review): the expected result was amended after the run to count the search rate-limit message as no error (BAC-81 R-2); the run itself is unchanged. | Pass | BAC-60 R-5; BAC-81 R-2 |
| TC-F08 | Destructive | Delete from the search results | The result list stays consistent | Test account; an item captured by this run is in a search result | 1. Click its "Delete", then confirm. | The confirmation names the item. After it, the search runs again and the item is gone; "Item deleted." shows. | As expected. | Pass | BAC-60 R-10; BAC-59 R-9 |
| TC-F09 | Negative | Keyword or Hybrid on a very large archive | Above 2 000 items these modes refuse | An own account with more than 2 000 items, only after both BAC-65 sessions (otherwise, or if neither has that many, `Blocker`) | 1. Search in Keyword. | "Too many items for Hybrid or Keyword search. Choose Semantic." Semantic still works. | No account has more than 2 000 items. | Blocker | BAC-55 R-20; BAC-65 changelog 2026-12-02 |

## G. Topics and summaries

| ID | Kind | Title | Description | Precondition | Test steps | Expected result | Actual result | Status | Checks |
|---|---|---|---|---|---|---|---|---|---|
| TC-G01 | Positive | Topics view | Items are grouped into topics | Test account with at least 10 items (BAC-57 R-6) | 1. Click "Topics". 2. Open the first topic. 3. Click "Back to topics", then "Library". | A list of topics, largest first, each with its number of items. The topic page shows its name, "N items" and the items. The buttons go back. | As expected. | Pass | FR-4; BAC-61 R-1 to R-6 |
| TC-G02 | Positive | Generate a summary | A structured summary with sources | Test account, added to the summary allow-list after TC-G04; endpoint running; a topic without a summary | 1. Open the topic. 2. Click "Generate summary". 3. Wait. 4. Click one source link. | "No summary yet for this topic." before step 2; then "Generating the summary… this can take a few minutes." Then an overview with headed sections, the machine-generated notice, "Written" with the date and time, and "Sources for this summary". The source opens the original page or video. | Summary endpoint not running; runs later. | Blocker | FR-7, FR-9; BAC-61 R-7 to R-12 |
| TC-G03 | Positive | Expand a summary | Short by default, detail on request | TC-G02 done | 1. Click "Expand". | The sections get longer; the sources and notice stay. | Summary endpoint not running; runs later. | Blocker | FR-8; BAC-61 R-8 |
| TC-G04 | Negative | Summaries for an account not allowed | Summaries only for the team's own self-testing | Test account with a topic, not yet on the summary allow-list (run before TC-G02) | 1. Open a topic. | "Summaries are not switched on for this account." and no "Generate summary" button (the summary request is refused with `403 SUMMARIES_DISABLED`). No summary is made. | As expected. | Pass | BAC-58 R-8; AGENTS.md (no DPA) |
| TC-G05 | Negative | No topics yet | An empty account explains itself | Test account with no items (after TC-H05) | 1. Click "Topics". | "No topics yet. Topics appear once enough items have been captured and grouped; this can take a few minutes." | As expected. | Pass | BAC-61 R-3 |
| TC-G06 | Destructive (boundary) | Summary rate limit | At most 10 summary requests an hour | As TC-G02, with no summary requests in the last hour | 1. Click "Generate summary" (or "Refresh summary"), then reload the page. 2. Repeat until 11 requests have been sent. | Requests 1 to 10 are accepted. A later request gets "Too many requests. Try again in a minute.": request 11 if one instance served them all; the limit is counted per instance and up to 2 run, so at the latest request 21. Record which request was refused. Only one summary job runs for the topic. | Summary endpoint not running; runs later. | Blocker | BAC-58 R-7, R-9; BAC-61 R-13 |
| TC-G07 | Destructive | Leave a topic while its summary is generating | No summary shows on the wrong topic | As TC-G02 | 1. Click "Generate summary" on topic 1. 2. At once go back and open topic 2. 3. Wait 3 minutes. | Topic 2 shows only its own summary state; no button stays disabled and no "Generating" status from topic 1 remains. | Summary endpoint not running; runs later. | Blocker | BAC-61 R-16 |

## H. Deleting items

| ID | Kind | Title | Description | Precondition | Test steps | Expected result | Actual result | Status | Checks |
|---|---|---|---|---|---|---|---|---|---|
| TC-H01 | Positive | Delete one item | The item is gone everywhere | Test account; an item captured in this run | 1. Click its "Delete". 2. Confirm. 3. Search for it in all three modes. | The confirmation names the item and says it can't be undone. "Item deleted."; the item is in neither the library nor any search. | As expected. | Pass | NFR-8; BAC-59 R-9; BAC-43 R-6 |
| TC-H02 | Negative | Cancel sends nothing | Confirmations can be backed out of | Test account | 1. Click "Delete" on an item; click "Cancel". 2. Click "Delete" again; press Escape. | The dialog closes each time with "Cancel" focused at first; the item stays. | As expected. | Pass | BAC-59 R-3 |
| TC-H03 | Negative (boundary) | Invalid date range | The range form checks its days | Test account | 1. Fill in only "First captured from" and submit. 2. Set "from" to tomorrow and "to" to today and submit. 3. Set both to a day before the account existed and confirm. | Step 1: "Choose both days." Step 2: "The first day must not be after the last day." Nothing sent in steps 1 and 2. Step 3: "No items were first captured in that range." | As expected; the no-items message for a range before the account existed shows at the top of the page. | Pass | BAC-59 R-10; BAC-43 R-1, R-4 |
| TC-H04 | Positive (boundary) | Delete a one-day range | "to" is inclusive | Test account with items captured today | 1. Set "from" and "to" both to today. 2. Confirm. | "Deleted N items." with N the number of today's items; the library no longer shows them. | As expected. | Pass | NFR-8; BAC-59 R-10; BAC-43 R-4 |
| TC-H05 | Destructive | Delete all data | Everything goes, only after typing DELETE | Test account with a few items | 1. Click "Delete all data". 2. Type `delete`. 3. Replace it with `DELETE` and confirm. 4. Open the library and Topics. | The delete button stays disabled at step 2 and enables at step 3. Then "Deleted N items."; the library shows "No captured items yet." and Topics shows no topics. The confirmation says copies stay in backups for up to 7 days. | Deleting works as expected, but the confirmation does not say that copies stay in backups for up to 7 days. The note was added in code on 2026-12-04 (BAC-59 R-32), after the dashboard's last deploy (2026-12-03 22:59). | Fail | NFR-8; BAC-59 R-11, R-32 |
| TC-H06 | Destructive | Delete the same item twice | Two tabs, one item | Test account; an item captured in this run; the library open in two tabs | 1. Delete the item in tab 1. 2. Without reloading, delete it in tab 2. | Tab 2: "This item was already deleted."; no error. | As expected. | Pass | BAC-59 R-9; BAC-43 R-6 |

## I. Export

| ID | Kind | Title | Description | Precondition | Test steps | Expected result | Actual result | Status | Checks |
|---|---|---|---|---|---|---|---|---|---|
| TC-I01 | Positive | Export my data | The user gets all their data | Test account with a few items | 1. On Privacy, click "Export my data". 2. Open the downloaded file in a text editor. | "Preparing your export…", then "Your export was saved to your downloads. …". The file is `topictrail-export-YYYY-MM-DD.json`, valid JSON, and holds the items with their titles and URLs readable. | As expected. | Pass | NFR-6, NFR-8; BAC-44 R-1, R-10 |
| TC-I02 | Negative | Export with consent withdrawn | Export doesn't depend on consent | Test account; consent withdrawn on Privacy ("Withdraw consent") | 1. Click "Export my data". | The export works as in TC-I01. | As expected. | Pass | BAC-44 R-3 |
| TC-I03 | Positive (boundary) | Export of an empty account | No items still gives a valid file | Test account after TC-H05 | 1. Click "Export my data". | A valid JSON file with an empty item list. | As expected. | Pass | BAC-44 R-9 |
| TC-I04 | Destructive | Repeated export clicks | One export at a time | Test account | 1. Click "Export my data" 5 times quickly. | One download; the button is unavailable while the export is prepared; no error. | As expected. | Pass | BAC-59 (export button) |

## J. Account deletion (test account only, run last)

| ID | Kind | Title | Description | Precondition | Test steps | Expected result | Actual result | Status | Checks |
|---|---|---|---|---|---|---|---|---|---|
| TC-J01 | Positive | Delete my account | The account and its key are destroyed | Test account; all other test-account cases done | 1. On Privacy, click "Delete my account" and confirm. | "Deleting your account…", then "Your account was deleted." and the dashboard signs out. | As expected. | Pass | NFR-6; BAC-42 R-2, R-5; BAC-59 R-29 |
| TC-J02 | Negative | The deleted account can't be used | Old sessions are refused | TC-J01 done; the extension in the test profile still signed in | 1. In the extension popup, wait for or trigger a sync (reopen the popup). 2. In the dashboard, sign in again with the same Google account. | Step 1: the extension shows the session as ended and uploads nothing. Step 2 creates a new, empty account at once (a new Firebase UID): the library is empty and none of the deleted items comes back. | The extension signed out at once (session ended, nothing uploaded). Signing in again on the dashboard gave a new, empty account; none of the deleted items came back. | Pass | BAC-42 R-9, R-11, R-13, R-17 |
| TC-J03 | Destructive | Double-click on account deletion | A repeated request is harmless | A second test account, if available (otherwise `Blocker`) | 1. Click "Delete my account", confirm, and click the confirm button again at once. | One deletion; the same "Your account was deleted." message; no error. | As expected. | Pass | BAC-42 R-7 |

---

## Coverage

| Area | Positive | Negative | Destructive | Boundary cases |
|---|---|---|---|---|
| A. Sign-in and consent | A01, A02 | A03, A04 | A05 | |
| B. Video capture | B01, B02, B03 | B04, B05, B06, B07 | B08, B09, B10 | B02 (10 %), B03 (5 s) |
| C. Article capture | C01, C02, C03 | C04, C05, C06, C07 | C08 | C02 (30 s), C03 (25 %) |
| D. Privacy controls | D01, D02, D03, D04, D06 | D05 | D07, D08 | D03 (10–100 %, 5–120 s) |
| E. Upload and sync | E01, E05 | E04 | E02, E03 | |
| F. Library and search | F01, F02, F03 | F04, F05, F06, F09 | F07, F08 | F05 (1–500 characters), F09 (2 000 items) |
| G. Topics and summaries | G01, G02, G03 | G04, G05 | G06, G07 | G06 (10 an hour) |
| H. Deleting items | H01, H04 | H02, H03 | H05, H06 | H03 (from after to), H04 (one day) |
| I. Export | I01, I03 | I02 | I04 | I03 (no items) |
| J. Account deletion | J01 | J02 | J03 | |

## Summary of the run

| Area | Cases | Pass | Fail | Blocker |
|---|---|---|---|---|
| A. Sign-in and consent | 5 | 5 | 0 | 0 |
| B. Video capture | 10 | 10 | 0 | 0 |
| C. Article capture | 8 | 7 | 1 | 0 |
| D. Privacy controls | 8 | 8 | 0 | 0 |
| E. Upload and sync | 5 | 4 | 1 | 0 |
| F. Library and search | 9 | 8 | 0 | 1 |
| G. Topics and summaries | 7 | 3 | 0 | 4 |
| H. Deleting items | 6 | 5 | 1 | 0 |
| I. Export | 4 | 4 | 0 | 0 |
| J. Account deletion | 3 | 3 | 0 | 0 |
| **Total** | **65** | **57** | **3** | **5** |

Failures (kind only, with their Linear issues):

| Case | Kind of failure | Linear issue |
|---|---|---|
| TC-C04 | Test case error: the expected result contradicts BAC-7 R-6 (the 30 s after an input count as active). Not a defect in the extension. Expected result corrected 2026-12-18; the manual re-run is still to do. | BAC-91 |
| TC-E05 | An item kept for another account ("Keep them") is not uploaded when that account signs in again (BAC-32 R-6, R-7). | BAC-89 |
| TC-H05 | Deployed dashboard is older than main: the backup note in delete confirmations (BAC-59 R-32) is not deployed. | BAC-90 |
