# BAC-28: implementation plan

Status: working draft. Build from the existing FastAPI starter and the current WebApp data model.

1. Define configuration and local Compose services, keeping persistent data and secrets outside tracked files.
2. Add ordered, reversible migrations and a way to apply them in development and CI.
3. Map the five entities and constraints, including encrypted-field storage types without claiming encryption exists.
4. Add integration tests against PostgreSQL for schema application, downgrade/reapply, ownership, consent uniqueness and defaults.
5. Document startup and test commands; submit a focused peer-reviewed PR. Coordinate Firebase identity and key lifecycle interfaces with dependent issues.

Docker and native PostgreSQL executables were not found on the current Mac on 2 November. Full runtime validation needs a working local or CI PostgreSQL environment; an embedded approximation alone is not proof of Compose integration.

A transactional version-tracking runner and synthetic PostgreSQL integration tests now accompany the SQL. The key provisioning and Firebase issuer/subject contract remains unresolved. The schema requires both key fields on user insertion, following the diagram; this provisional choice does not claim that BAC-29 already works. Avoid placeholder keys outside synthetic tests.
