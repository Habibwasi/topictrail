# BAC-27 – Dashboard skeleton: validation

## Automated checks

Run in `dashboard/`:

```sh
npm test
npm run lint
npm run build
```

The component test resolves two account requests out of order and verifies that the earlier account's result remains hidden. It also supplies an HTML-looking title and a `javascript:` URL, then checks that the title remains text and no image or unsafe link is created.

Review `dashboard/firebase.json` to confirm CSP defaults to `default-src 'none'`, limits scripts/styles to self, allows only Firebase Authentication API connections plus same-origin API calls, and has no broad Hosting rewrite. Review the browser manually with a configured Firebase project before release; provider configuration, popup behavior, response headers in deployed Hosting and live API access are not verified by local checks.
