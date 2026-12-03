# BAC-84 – Require TLS on the Cloud SQL instance: requirements

Builds on: BAC-63 finding S-11 (`docs/specs/BAC-63-security-review/findings.md`, in PR #97), BAC-54 (the deploy scripts).
Companion files: `plan.md`, `validation.md`.

## 1. Goal

The Cloud SQL instance accepts connections without TLS (`sslMode ALLOW_UNENCRYPTED_AND_ENCRYPTED`). Today only the Cloud SQL connector can reach it: it has a public IP with no authorised networks, and the connector always encrypts. So no connection is unencrypted now. But a later authorised network or a mistaken change could allow one. Requiring TLS on the instance closes that.

## 2. Requirements

- **R-1** A new instance made by `server/deploy/setup.sh` requires TLS (`--ssl-mode=ENCRYPTED_ONLY`). Connections through the Cloud SQL connector stay allowed.
- **R-2** Re-running `setup.sh` on an existing instance reports its `sslMode` and warns when TLS isn't required. It doesn't change the instance, so running the script stays safe (BAC-54 R-22) and changes only what is missing.
- **R-3** The production instance is changed only by an Owner, with the owner's approval (BAC-63 S-11), using the command in `server/README.md`. The change can be undone with one command.
- **R-4** After the change, the API service and the migrate job still connect.

## 3. Decision

1. **The script warns and doesn't patch an existing instance** (R-2). Patching a production database from a script that is meant to create missing resources would make a re-run change production. Rejected: patching in `setup.sh`.
