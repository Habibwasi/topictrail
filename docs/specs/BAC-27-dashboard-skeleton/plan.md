# BAC-27 – Dashboard skeleton: plan

1. Add Firebase's browser SDK and initialize Auth only when public web app configuration is present.
2. Implement Google popup sign-in, session observation, sign-out and bearer-token item loading.
3. Validate the item-page shape and render titles as React text; accept only web protocols for links.
4. Add Firebase Hosting security headers. Leave `/v1` without an invented Cloud Run rewrite while no service name, region or implemented endpoint is available; avoid a catch-all rewrite that returns HTML to API requests.
5. Add regression coverage for account switching, plain-text rendering and unsafe link schemes. Document the missing API routing prerequisite.
