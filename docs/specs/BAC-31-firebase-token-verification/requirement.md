# BAC-31: Firebase token verification candidate

This draft records only the safe token-verification slice. It does not complete BAC-31.

- **R-1** A protected FastAPI route obtains identity through a server dependency that requires a Bearer token and verifies it with the Firebase Admin SDK.
- **R-2** Verification uses an explicit configured Firebase project ID, so the SDK checks the token's signature, expiry, issuer and audience for that project. Revoked tokens are rejected. Up to 10 s of clock difference between Google and the server is tolerated, so a fresh token isn't rejected as "used too early" when the server clock is slightly behind.
- **R-3** The server derives the Firebase UID and issuer from the verified SDK claims. It never treats a request-body or header UID as authenticated identity.
- **R-4** Missing configuration and verification-service failures deny access. No credentials are committed or required by tests.
- **R-5** This candidate does not create a database user. User/key provisioning, ambiguous commit recovery, deletion coordination and tenant access control remain unresolved and are excluded.
