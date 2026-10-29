# BAC 14 V2 data model and schema

29 October 2026. Delivered by Samuel Adjabeng. Design revision, not a deployed backend.

## Direction

V2 replaces the local JSON desktop archive with an extension dashboard and Supabase as the authoritative archive. A small local queue holds pending captures during temporary connection failures. It is not an independently editable offline archive. Uploaded records remain accessible from another signed-in device; unconfirmed records can still be lost with the original device.

Samuel approved this direction in the project discussion and authorised this delivery. He reports that Habib agrees with the extension approach and proposed Supabase. The detailed implementation choices below are proposed contracts for team alignment, not a claim that Habib has approved every field or algorithm. BAC-15 was In Review when checked on 29 October; no completed stack decision was visible in its description.

## Deliverables

- TopicTrail_Data_Schema_BAC14_V2.drawio and its white-background PNG: editable schema and preview, matching the existing green container style.
- TopicTrail_BAC14_V2.sql: PostgreSQL tables, constraints, indexes and own-row read policies. Intended for a fresh Supabase project, not an automatic migration of existing data.
- Validation_V2.json: local PostgreSQL check results and limits. validate.mjs is the reproducible synthetic validation script. To rerun, copy it into a temporary folder outside Dropbox, install @electric-sql/pglite there, then run node validate.mjs with the absolute BAC14_V2 folder path including its trailing slash as the first argument.
- Habib_Proposed_Changes.md: concrete alignment proposals against the latest linked web-app diagram.

V1 and Habib's original diagrams remain unchanged.

## Data decisions

The five core entities remain: ContentItem, EngagementEvent, ContentChunk, TopicCluster and TopicMembership. SQL uses snake_case names. Every record now has a user_id linked to Supabase Auth. Composite foreign keys prevent a child record from referencing another account's item or topic. Email and credentials are not duplicated into application tables.

UserSettings holds exclusions, pause state and an archive generation number. ConsentRecords preserves consent version, allowed types and grant/revocation timestamps, with at most one active record per account. The default is paused, and no capture is permitted without active consent. Browser-local pause and exclusions must take effect immediately; cached remote settings must never silently re-enable capture. Account-wide settings and consent checks are required on writes as well. No raw playback or scroll time series is uploaded. Retained events contain only the minimum measurements supporting the qualifying rule.

Title and metadata capture remain the MVP boundary. ContentChunk stores title text only. Its optional embedding includes model, version, dimension and generation time. The real[] representation is a provisional transport/storage representation, not a promise of indexed semantic search. Model selection, vector indexing and processing location belong in BAC-15/BAC-16. No external model provider, self-hosted model infrastructure, caption capture or persistent summary table is added by this revision.

The prototype video rule remains watched seconds / duration >= 0.1. Historical events preserve their threshold and rule version. The five-second checkpoint remains separate; 10% is not evidence of understanding. Webpage criteria and replay counting remain unresolved. SQL permits zero events per item structurally; the ingestion transaction must enforce at least one qualifying event before accepting a new item.

## Required write contract for BAC 16

The SQL deliberately grants authenticated clients only SELECT. No write endpoint is implemented here. Do not expose service-role keys or grant unrestricted client writes to bypass the following contracts.

1. Ingestion derives the owner from the verified session, checks current consent/settings, and locks the UserSettings row within a transaction. The queued envelope carries user_id, archive_generation, stable item/event UUIDs and a sanitised payload. Reject a mismatched owner or generation. Validate canonical URLs, permitted capture type and qualifying measurements. Upsert the canonical item and event atomically; return the canonical item ID and accepted event IDs only after commit. A retry with the same event ID must not duplicate it or overwrite it with a different payload.
2. The client removes only confirmed pending records. On timeout, keep the same IDs and retry with bounded backoff. Show pending/saved/failed status, cap queue size and age, and never silently discard failed captures. Queue limits are implementation settings to agree before release. Pause or logout stops uploads; bind each queued record to its original account. Revocation or exclusion purges matching pending content.
3. Item deletion and date-range deletion use the same owner lock as ingestion, increment archive_generation and cascade deletion. Stale pending envelopes from any device are rejected, not automatically assigned the new generation. Reconcile or discard them explicitly before uploading new captures. This conservative MVP approach may discard unrelated old pending records; disclose that trade-off. It prevents delayed retries from silently recreating deleted records once the endpoint is implemented.
4. Proposed clear-range semantics: delete whole items whose captured_at falls within [from, to), including dependent events/chunks/memberships. Do not describe this as deleting all activity that occurred in that period. Remove empty topics and invalidate affected derived output in the same workflow. Confirm this choice with Habib before runtime work.
5. Consent revocation increments the generation and rejects further capture uploads. Deleting existing cloud data is a separate explicit control. Account deletion removes the Auth identity and its dependent rows; it must also stop workers and clear the local account queue/cache. Backup retention and restore procedures must honour deletions rather than silently republishing removed records.

These contracts still need implementation and concurrent/retry tests. The local schema tests do not demonstrate those workflows.

## Privacy and backup alignment

Cloud storage requires an updated consent explanation: what is uploaded, why, recipients and retention. Titles, URLs and derived topics can be sensitive. Default to minimum retained metadata and necessary qualifying-event evidence. Do not claim local-only storage, end-to-end encryption or guaranteed removal from backups. Supabase encryption at rest is not a per-user cryptographic-erasure design.

Proposed operational baseline: an EU database region, least-privilege access, independently stored encrypted database backups and a tested restore procedure before participant data is used. No paid tier, provisioning, schedule or retention duration is selected here. Free-tier automatic recovery must not be assumed. The team must assign backup ownership, frequency and retention, and document the possible data-loss interval. Device recovery and independent backups solve different problems.

## Validation and remaining gates

The DDL was executed in PGlite's PostgreSQL engine with synthetic users and a test implementation of auth.uid(). Eighteen checks passed: constraints, deduplication, same-owner foreign keys, anonymous denial, own-row reads, missing identity, denied direct client deletion and cascades. This is not a hosted Supabase/JWT test. No cloud database was provisioned and no application or API was deployed.

Before implementation, Habib should record the corresponding BAC-15 decision and align BAC-12/BAC-16 and privacy requirements. Before deployment, implement the write contracts, test two-account access and concurrent retry/deletion cases against Supabase, choose retrieval processing, and test backup restoration. BAC-14 V2 completes the schema-design revision, not those runtime tasks.

## Sources

- Existing PRD, functional/non-functional requirements and BAC-14 V1 in the parent design folder.
- Habib's latest linked diagram, read from Drive on 29 October: https://drive.google.com/file/d/1I6Deees4zoEU7gZvHIqRk1wfaZw_bIzG/view
- Supabase RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase backup scope: https://supabase.com/docs/guides/platform/backups
- PostgreSQL constraints: https://www.postgresql.org/docs/current/ddl-constraints.html


## Reconciliation with the newer attached schema

BAC-14 already contains TopicTrail_Data_Schema_WebApp.drawio, downloaded and reviewed on 29 October. A read-only local reference is Shared_WebApp_Schema_Reviewed_2026-10-29.drawio in the parent folder. It adds consent_records, encrypted bytea fields with KMS-wrapped per-user keys, summaries/source links, topic derivation metadata and broader text origins. V2 preserves consent history and the topics table name. It deliberately keeps title-only capture, uses Supabase Auth, and proposes standard protected database fields instead of adopting the unverified custom-key/backup-erasure design. Persistent summaries and extra ranking metadata remain deferred. These differences are explicitly proposed for alignment; the newer shared schema is not overwritten or silently superseded as a team-approved specification.
