# BAC-61 – Dashboard topics view and topic summary: plan

Requirements: `requirement.md` (R-1 … R-19). Proof: `validation.md`.
Estimate: 8 h. Spec branch `samuel/bac-61-topics-view-spec` from `main`; code branch `samuel/bac-61-topics-view` from `main`. Steps 1 to 4 need nothing from BAC-57 or BAC-58 (they run on mocked `fetch`); the manual checks need BAC-57 code (M1 to M4) and BAC-58 code (M5 to M9).
Each step ends with `npm run lint && npm run compile && npm test` green in `dashboard/`. No router, state library or UI kit.

## 1. Target layout

```
dashboard/src/
  ItemRow.tsx          new: one item row (title, optional snippet, platform and date, Open source,
                       optional Delete); moved out of App.tsx; owns isWebUrl (R-6, R-14)
  topics.ts            new: listTopics(idToken), loadTopicItems(idToken, topicId, cursor?),
                       isTopicList guard (R-2, R-6)
  topics.test.ts       new
  summary.ts           new: getSummary, requestSummary, expandSummary, isSummary guard,
                       startPolling(...) with POLL_INTERVAL_MS, POLL_TIMEOUT_MS (R-7 to R-13)
  summary.test.ts      new
  TopicsPage.tsx       new: the list, the topic page, loading/empty/error states (R-1 to R-6)
  SummaryPanel.tsx     new: summary text, labels, sources, Expand, Generate/Refresh (R-7 to R-13)
  TopicsPage.test.tsx  new
  SummaryPanel.test.tsx new
  App.tsx              View gains 'topics'; Topics button; renders <TopicsPage key={user.uid} />;
                       library and search rows use <ItemRow>
  App.test.tsx         + Topics button and account switch cases
  api.ts               messageFor unchanged; summary and topics messages live in a small
                       helper next to the callers (step 2)
  index.css            topic row, badge, notice and source list styles
dashboard/README.md    Topics section
dashboard/CHANGELOG.md entry
```

## 2. Steps

1. **`ItemRow.tsx` (0.5 h).** Move the `<li>` body from `App.tsx` (title element, `matchedChunk.snippet`, platform and date line, the `Open source` link, the `Delete` button) into `ItemRow({ item, titleLevel, onDelete?, deleteDisabled? })`. `titleLevel` is `'h2' | 'h3'` (the `ItemTitle` logic in `App.tsx`). The Delete button renders only when `onDelete` is given. Move `isWebUrl` into it (exported, used by `SummaryPanel` too) and give the link `rel="noopener noreferrer"` (it has `noreferrer` today). No behaviour change: `App.test.tsx` and the search tests pass unchanged (R-14, Decision 9).
2. **`topics.ts` and `summary.ts` (2 h).**
   - `listTopics` → `apiRequest(token, '/topics', { guard: isTopicList })`; the guard checks each field of R-2, with `name` string or `null`.
   - `loadTopicItems` builds `new URLSearchParams({ topicId, limit: '25' })` plus `cursor`, calls `apiRequest(token, `/items?${params}`, { guard: isSearchPage })` (R-6).
   - `getSummary`, `requestSummary` (`POST`, no guard: `202` has no body), `expandSummary` (`POST`, guard) with paths built with `encodeURIComponent(topicId)`. `isSummary` checks R-9: strings, `sections[]` with string `heading` and `body` and optional string-array `sourceIds`, non-empty `sources[]` with the `SourceLink` fields, string `generatedAt`, boolean `isStale`; extra fields ignored.
   - `topicsMessage(error)` and `summaryMessage(error)`: map by `ApiError.status` and `code` as R-3 and R-13 say, falling back on `messageFor`. They never read `title` or `detail` (`ApiError` doesn't keep them).
   - `startPolling({ getToken, topicId, baseline, onSuccess, onTimeout, onError, intervalMs = POLL_INTERVAL_MS, timeoutMs = POLL_TIMEOUT_MS })` returns `stop()`. After the `202`, it waits `intervalMs`, then calls `getSummary` with a fresh token; when that answers it checks `stopped` and the deadline, then either finishes or schedules the next wait with `setTimeout`. A `404` continues; a valid summary with `generatedAt !== baseline` calls `onSuccess` and stops; any other `ApiError` calls `onError`; passing the deadline calls `onTimeout`. `stop()` sets `stopped`, clears the timer, and a late answer is dropped. One timer and one in-flight request at most (R-12). Tests use fake timers.
3. **`TopicsPage.tsx` (2 h).**
   - Prop `{ user }`; `App` owns the header. State: `topics`, `loading`, `message`, `selected: Topic | null`; counters `request` and `account` refs as `App.tsx` uses them. `useEffect` loads the list on mount (the view is mounted fresh each open, R-1). Rows are `<button>`s labelled "Open topic <name>" in a `<ul aria-busy>`.
   - Row text per R-2; `Updating…` for `null`; badges as spans. Empty and error states per R-3.
   - Topic page (`selected` set): heading, count, stale notice, "Back to topics" (clears `selected`, reloads the list), the items part (`items`, `nextCursor`, `itemsLoading`, `itemsMessage`; Load more drops duplicates by `id`; `422` on Load more sets `nextCursor` to null) with `<ItemRow>` without `onDelete`, and `<SummaryPanel>` (step 4). Items and summary load in separate effects keyed by `selected.id`, each with its own counter.
4. **`SummaryPanel.tsx` (2 h).**
   - Props `{ user, topicId, topicStale }`; mounted with `key={topicId}` so a topic change resets everything and unmounts polling.
   - State: `summary`, `expanded` (a `Summary` or null), `phase: 'loading' | 'none' | 'shown' | 'disabled' | 'error'`, `generating`, `expanding`, `message`. Refs: `stopPolling`, `request` counter. `useEffect` cleanup calls `stopPolling.current?.()` and bumps the counter (R-12 d, R-16).
   - Load: `getSummary`; `404` → `none`; `403` (non-consent) → `disabled`; guard failure and others → `error` with `summaryMessage`.
   - Render: the fixed notice (R-10), "Written …" via `new Date(generatedAt)` (invalid → "Written at an unknown time"), stale notice, overview, sections (`h3`, body in a `<p>`, plus the section's own source list when `sourceIds` exists), the "Sources" list (`<SourceList>` inside the file: title text, link when `isWebUrl`, `target="_blank" rel="noopener noreferrer"`, "at m:ss" text from `sourceTimestampSec`). `expanded ?? summary` is what is shown.
   - Buttons: Expand ↔ Show short version, Generate or Refresh. Expand calls `expandSummary`, checks the counter, sets `expanded`. Generate calls `requestSummary`, then `startPolling` with the shown `generatedAt` as baseline; callbacks check the counter, set `summary`, clear `expanded`, clear `generating`. `generating` is set before the `await`, so a double click can't send two `POST`s.
5. **App wiring (0.5 h).** `type View = 'library' | 'privacy' | 'topics'`. A "Topics" button beside Privacy; the Library button returns from either view. The account reset already sets `view` to `'library'`; `TopicsPage` is keyed by `user.uid`. Opening Topics ends a shown search like Privacy does (`openPrivacy` logic shared as `leaveLibrary`). The header `h1` reads "Topics" in that view.
6. **Docs (1 h).** README: how the views work, that summaries need an allow-listed account (BAC-17 R-18), the interval and timeout, local run against the local stack with BAC-58's fake endpoint. Dashboard `CHANGELOG.md`, top-level `CHANGELOG.md`, `validation.md` §4 results. A test that fails if `dangerouslySetInnerHTML` appears in `dashboard/src/**/*.tsx` (R-14) goes into step 1's commit with `hostingConfig.test.ts`'s pattern of reading files.

## 3. Risks

| Risk | Handling |
|---|---|
| BAC-58's shapes differ from `openapi.yaml` (it says "may still change") | The guard is the only place that knows the shape; changes stay in `summary.ts`. Spec updated in the PR that fixes BAC-58's spec (requirement §7) |
| BAC-58 never adds `sourceIds` | Decision 1 fallback already works; the issue's per-section links then stay summary-level, said in the README and the demo notes |
| A cold endpoint takes longer than 5 minutes | The timeout message says to try again; raise `POLL_TIMEOUT_MS` in one constant |
| A failed job looks like a timeout (no job status in the contract) | The message makes no claim about the cause; if BAC-58 adds a status, R-12 gets an error branch |
| Extracting `ItemRow` changes library or search behaviour | Step 1 is a pure move; existing `App.test.tsx` cases are the proof before any new code |
| `Topic.name` is `[string, 'null']` only once BAC-57's `openapi.yaml` edit merges | The guard accepts both already |
| The topic list is stale after a delete | Always reloaded on open (R-1); no Delete on topic rows (Decision 3) |

## 4. Open questions

None blocking. The ten decisions in `requirement.md` §6 are proposals; Habib confirms them in the pull request.
