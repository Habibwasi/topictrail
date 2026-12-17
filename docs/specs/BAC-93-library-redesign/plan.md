# BAC-93 – Library and Topics redesign: plan

Requirements: `requirement.md` (R-1 … R-22). Proof: `validation.md`. Design: `docs/proposals/library-redesign/`.
Spec branch `habib/library-redesign-spec`. Code in five PRs from `main` (Decision 2), each on its own branch and each with entries in `dashboard/CHANGELOG.md`, this folder's `CHANGELOG.md` and the top-level `CHANGELOG.md`.
Every step ends with `npm run lint && npm run compile && npm test && npm run build` green in `dashboard/`. No router, state library or UI kit; the only new dependencies are the two `@fontsource` packages.

## 1. Target layout

```
dashboard/src/
  preview.ts / preview.test.ts      new: previewFor, cleanTitle, PREVIEW_HOSTS, palettes, hash (R-7, R-8)
  groupByDay.ts / groupByDay.test.ts new: day groups and labels (R-13)
  Preview.tsx                       new: the six preview kinds, sizes card/thumb/tile (R-9)
  icons.tsx                         new: JSX SVG icons, all aria-hidden
  AppBar.tsx                        new: logo, nav, account menu (R-3, R-4)
  Menu.tsx / Menu.test.tsx          new: one menu-button component for More and Account (R-4, R-10)
  ItemCard.tsx                      new: grid card with More menu (R-10)
  ItemListRow.tsx                   new: list row (R-11)
  ViewToggle.tsx                    new: grid/list toggle and storage (R-12)
  FilterChips.tsx                   new: chips (R-15)
  Skeleton.tsx                      new: skeleton cards and tiles (R-16, R-18)
  TopicShelf.tsx / TopicTile.tsx    new: shelves and tiles (R-17 to R-19)
  urls.ts / urls.test.ts            isWebUrl, moved from ItemRow.tsx; ItemRow.tsx and its test are removed in PR 4
  SearchForm.tsx                    segmented mode, icon submit (R-6)
  App.tsx                           markup only: app bar, title row, chips, grid/list, groups; state logic unchanged
  TopicsPage.tsx                    shelves; topic page restyle (R-17, R-20)
  topics.ts                         loadTopicItems(..., limit = 25) (R-18)
  index.css                         tokens and component classes (R-1, R-2)
  main.tsx                          @fontsource imports (R-1)
  PrivacyPage.tsx                   markup only: section nav, intro, cards; behaviour unchanged (R-22)
```

## 2. Steps

### PR 1: foundation (R-1 to R-6), about 4 h
1. Add `@fontsource/inter` and `@fontsource/space-grotesk`; import only the Latin files for 400/500/600 and 600/700 in `main.tsx`. Record `dist` size before and after (validation M1).
2. Tokens on `:root` in `index.css`; base styles, `.visually-hidden`, `:focus-visible` ring, reduced-motion rules.
3. `icons.tsx` and `Menu.tsx`: a menu button with roving focus (arrows, Home/End, Escape returns focus, Tab and outside click close). Unit-tested on its own.
4. `AppBar.tsx`: nav buttons Library, Topics, Privacy with `aria-current`; the account menu with the email and Sign out. `App.tsx` swaps its header for it; the `h1` becomes "Your library"/"Your topics"/"Privacy settings" with the sub-line of R-5.
5. `SearchForm.tsx`: one field, icon submit, the `fieldset` of radios. Props unchanged.
6. Update the deliberate tests: `h1` names (4 lines) and the six `Mode` lines (select a radio by name instead).

### PR 2: previews and grid (R-7 to R-10, R-13 to R-16), about 6 h
1. `preview.ts` with the host-list constant, palettes and a small string hash; full unit tests first.
2. `Preview.tsx` for the six kinds at three sizes; contrast checked against the tokens.
3. `groupByDay.ts`: local-day keys, Today/Yesterday/formatted labels, "Earlier" for bad dates.
4. `ItemCard.tsx` with the More menu (from `Menu.tsx`): Open in new tab, Copy link (status "Link copied." / "Couldn't copy the link."), Delete → `onDelete(item)`. `App.tsx` passes a `focusReturn` ref so that after `ConfirmDialog` closes focus goes to the More button.
5. `FilterChips.tsx`: counts from `previewFor(item).kind`; hidden empty chips; reset to All on reload or account change.
6. `App.tsx`: grid of cards, day groups in the library, flat ranked list in search; skeleton cards while loading.
7. Update the deliberate tests: the ten Delete queries in `App.test.tsx` open "More actions for <title>" first and click the `menuitem`; the focus-return test expects the More button. `ItemRow` stays as it is for the topic page until PR 4, so `ItemRow.test.tsx` changes there.

### PR 3: list view (R-11, R-12), about 2.5 h
1. `ItemListRow.tsx`: thumb, one-line title, meta with `HH:mm` or the date, the three actions.
2. `ViewToggle.tsx` and its storage helper (try/catch, only `'grid' | 'list'`).
3. `App.tsx`: render rows or cards by the view; day groups as plain lists.

### PR 4: Topics (R-17 to R-21), about 4 h
1. `topics.ts`: optional `limit` (default 25).
2. `TopicShelf.tsx`: a per-shelf request counter like `TopicsPage.tsx` already uses; a queue that runs at most 3 shelf loads at once; Try again re-queues one shelf; everything dropped on unmount or account change.
3. `TopicTile.tsx`: link or `div` by `isWebUrl`.
4. `TopicsPage.tsx`: the heading block and sections; the topic page restyle with the card grid (`h4`, Open only) and the existing Load more.
5. Responsive pass at 360, 390 and 1280 px (R-21) and screenshots for the PR.

### PR 5: privacy page (R-22), about 3 h
1. `PrivacyPage.tsx`: wrap the page in the extension's layout (section nav and main column); move the `h1` from `App.tsx`'s title row into the page, for the loading and error states too; add the intro line.
2. Reorder the sections to the extension's order and restyle them: chips and "Consent given on" in the consent card, the bordered site list with the default pill, the date fields side by side, outline and outline-danger buttons. Handlers, requests and `ConfirmDialog`s unchanged.
3. `index.css`: the privacy classes from `extension/entrypoints/privacy/privacy.css`, scoped to `.privacy-page`, on the dashboard's tokens (add `--danger-border`); targets stay 44 px.
4. Tests: new ones for the section nav, the chips and the default pill. Every existing `PrivacyPage.test.tsx` and `App.test.tsx` test passes unchanged, except the one assertion on the old consent sentence (Decision 4).
5. Screenshots at 1280 and 390 px, beside the extension page's.

### PR 6: fixes from the manual check (R-23 to R-26), about 2 h
The manual check (validation §3, run 2026-12-16 against the deployed API) found these; each gets a test where jsdom can see it.
1. `index.css`: the search field draws the 2 px ring when its input has `:focus-visible` (R-2); `.danger-button`; the shelf dot inline in the heading; three code bars in a tile below 520 px (R-26).
2. `TopicsPage.tsx`, `TopicShelf.tsx`: focus the topic heading on open and the topic's Open topic after Back (R-23); the dot moves into the `h2`.
3. `groupByDay.ts`: `shortDate`, used by `ItemCard.tsx`, `ItemListRow.tsx` and `TopicTile.tsx` (R-24).
4. `ConfirmDialog.tsx`: the `danger` prop, set in `App.tsx` and `PrivacyPage.tsx` (R-25).
5. `App.tsx`: wait for the first auth answer before showing the sign-in screen (R-26); no count line during search (R-5).
6. Check again in the browser at 1280, 390 and 360 px.

## 3. Risks

- **Menus are easy to get wrong for keyboard users.** One shared `Menu.tsx` with its own tests, used by both menus.
- **Shelf requests on a large account.** One request of 4 items per topic, 3 at a time; listing is not rate-limited (BAC-81 R-2). If there are many topics, this is still one small request each.
- **Font weight.** Measured in M1; if the bundle grows by more than about 150 KB, drop Inter 500.
