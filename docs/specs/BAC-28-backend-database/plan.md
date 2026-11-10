# BAC-28: implementation plan

Status: working draft. Build from the existing FastAPI starter and the current WebApp data model.

1. Define configuration and local Compose services, keeping persistent data and secrets outside tracked files.
2. Add ordered, reversible migrations and a way to apply them in development and CI.
3. Map the five entities and constraints, including encrypted-field storage types without claiming encryption exists.
4. Add integration tests against PostgreSQL for schema application, downgrade/reapply, ownership, consent uniqueness and defaults.
5. Document startup and test commands; submit a focused peer-reviewed PR. Coordinate Firebase identity and key lifecycle interfaces with dependent issues.

The schema requires key fields at insertion. The proposed verified-identity mapping and safe provisioning and deletion contract are documented in the requirements; implementing and testing those workflows belongs to dependent issues. PostgreSQL migration tests and the Compose smoke test run in CI with synthetic data.
