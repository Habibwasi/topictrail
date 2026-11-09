# BAC-9 webpage engagement probe

This is an isolated TypeScript proof of concept. It is not registered as a WXT entrypoint and is not part of the extension build. `browserAdapter.ts` observes trusted input events, page visibility and scroll geometry for one page. It does not read the URL, title, text or other page content, and it has no storage or network calls. Results exist only in memory and are delivered to the caller.

The default `bac7-provisional-v1` rule uses 30 seconds of active dwell, 25% maximum downward scroll depth and a 30-second idle cutoff. These values come from BAC-7 PR #12 and remain provisional. Dwell starts only after a trusted input; it accrues while visible until the idle cutoff, excludes hidden time, and resumes when the page is visible if the last trusted input is still within the idle cutoff. Short pages with no scrollable range report unknown depth and cannot qualify on scroll alone. A later document shrink does not increase the recorded depth.

The deterministic tests use synthetic time and geometry:

```sh
cd extension
npm test -- --run poc/webpage-engagement/engagementProbe.test.ts
```

No real-article validation has been performed. The required 5–10 article checks, including visible-idle and background-tab cases, remain open before any threshold decision or production integration.
