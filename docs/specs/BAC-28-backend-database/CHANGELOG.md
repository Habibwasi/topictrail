# BAC-28 change log

## 2026-11-02: Working specification

**Who:** Samuel, with Codex assistance.

**Why:** Specify the local backend foundation and its checks before implementation.

**What changed:** Draft requirements, implementation steps, validation plan and open integration points. No cloud resources or participant data.
# 2026-11-03

Added the initial PostgreSQL schema, transactional migration runner, synthetic integration tests and Compose/CI configuration. Key provisioning and verified identity mapping remain integration decisions. PostgreSQL checks do not establish access isolation.
