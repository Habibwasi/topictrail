# BAC-84 – Require TLS on the Cloud SQL instance: plan

Companion files: `requirement.md`, `validation.md`.

### Step 1 – Script and README (code PR, stacked on this spec)
`setup.sh` adds `--ssl-mode=ENCRYPTED_ONLY` to `sql instances create` (R-1). For an existing instance it reads `settings.ipConfiguration.sslMode` and prints it, or prints a warning that names the README section (R-2). `server/README.md` gets "Cloud SQL TLS (BAC-84)" with the patch, the check and the undo (R-3). Changelog entries.

### Step 2 – Production (owner's approval)
An Owner runs the patch from the README, then the describe command, the migrate job and a dashboard check (R-3, R-4). The result goes in this folder's `CHANGELOG.md`, and Linear BAC-84 is closed.

## Risks

| Risk | Handling |
|---|---|
| A tool connects without the connector (for example `psql` over the public IP) | There are no authorised networks, so none can connect today. After the change such a tool needs TLS, which is what R-1 asks for. |
| The patch fails or breaks connections | Undo with `--ssl-mode=ALLOW_UNENCRYPTED_AND_ENCRYPTED` (README) and record the failure. |
