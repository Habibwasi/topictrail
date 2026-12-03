# BAC-84 – Require TLS on the Cloud SQL instance: validation

Companion files: `requirement.md`, `plan.md`.

| Check | How | Requirement |
|---|---|---|
| The create command requires TLS | Read `setup.sh`: `sql instances create` has `--ssl-mode=ENCRYPTED_ONLY` | R-1 |
| A re-run reports and doesn't change | Read `setup.sh`: the existing-instance branch only runs `describe` and prints; CI's shellcheck passes | R-2 |
| The README has the patch, the check and the undo | Read `server/README.md`, "Cloud SQL TLS (BAC-84)" | R-3 |
| Production requires TLS | After the owner's step: `describe` prints `ENCRYPTED_ONLY` | R-3 |
| The service and the migrate job still connect | After the owner's step: the migrate job succeeds and the dashboard lists items | R-4 |

## Done when

- This PR is merged.
- The owner's step is done and checked, with the result in `CHANGELOG.md`.
- Linear BAC-84 is closed with a link to the PR.
