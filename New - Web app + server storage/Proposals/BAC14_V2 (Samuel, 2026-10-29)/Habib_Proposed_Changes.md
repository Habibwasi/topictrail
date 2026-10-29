# Proposed alignment with Habib design

29 October 2026. Suggestions accompanying Samuel's BAC-14 V2 delivery. Habib's source files have not been edited.

The latest linked TopicTrail_ClassDiagram_Simplified_WebApp_v3 already has BrowserExtension, ConsentManager, EngagementDetector, SyncClient, ExtensionStorage, WebApp, SyncService, PrivacyService and PostgreSQL. Its queue and authenticated server flow are useful foundations. V2 therefore refines this version rather than starting again from the older Electron diagram.

| Existing component or note | Proposed revision |
| --- | --- |
| WebApp dashboard | Show it as an extension-owned dashboard tab for the MVP. A separately hosted web dashboard is an additional deployment choice, not necessary for cross-device access from installed extensions. |
| Electron, RelayHost or SocketBridge in earlier diagrams | Remove from the current architecture; preserve those diagrams as V1 alternatives. |
| SyncClient.uploadPending and removeSent | Treat as pending-upload delivery, not full bidirectional archive sync. Keep stable event IDs, bind queue to account/generation, and acknowledge only committed records. |
| SyncService.uploadItems(userId, items) | Derive identity from the verified session rather than trusting the supplied userId. Add consent, generation and duplicate checks inside one transaction. Return accepted event IDs and canonical item IDs. |
| User with email and consent fields | Use Supabase Auth for identity; store consent/settings in user_settings. Apply ownership to every retained record and same-owner foreign keys. |
| ContentItem text and engagementScore | Retain titles/metadata and explicit qualifying EngagementEvents. Avoid a second conflicting text/score source of truth; calculate any score with a documented rule. |
| Topic and its many-to-many relation | Map to topics and topic_memberships; include user ownership and creation/update timestamps. |
| Background embeddings and self-hosted summarizer | Keep as conditional processing components. Model, location, hosting and cost are not selected by the database decision. Summaries remain optional after retrieval. |
| Per-user encryption key and unreadable backups after deleteAccount | Remove the guarantee until a concrete key-management and backup-erasure mechanism is designed and tested. Supabase's standard encryption is not end-to-end encryption or automatic per-user cryptographic erasure. |
| PrivacyService.deleteItems | Add queue invalidation/generation change, cascading deletion and derived-output invalidation. Define date-range meaning explicitly. |
| Flowchart and sequences | Show capture → qualifying event → local pending queue → authenticated transactional upload → Supabase commit → acknowledgement. Add timeout/retry, paused/revoked capture, wrong account, stale generation and deletion paths. |

## Suggested requirements wording for team review

“TopicTrail shall use Supabase as the authoritative archive for signed-in cross-device access. The extension shall retain only pending uploads and necessary cached settings locally, and shall identify records as saved only after server confirmation.”

“Before passive capture and upload, TopicTrail shall obtain explicit consent that explains the cloud destination and retained fields. Users shall be able to pause capture, exclude sites, delete retained records and export their archive. Access policies shall restrict each account to its own records.”

These are proposed replacements for the earlier local-only language. They have not been inserted into the shared requirements. BAC-15 should record the direction, while BAC-12/BAC-16 should specify the interfaces and runtime acceptance tests. No task owned by Habib has been marked complete by this delivery.

## Additional schema already in BAC 14

The attached TopicTrail_Data_Schema_WebApp.drawio was also read in full on 29 October. Keep its useful consent history and PostgreSQL direction. V2 maps identity to auth.users and retains consent_records, while proposing title-only chunks and explicitly scoped optional derived output. Its bytea fields, wrappedDataKey, KMS, HMAC URL deduplication and encrypted in-memory search form a separate substantial security design; standard Supabase encryption does not implement them automatically. Decide that design explicitly before adopting those guarantees. V2 does not claim cryptographic erasure of backups. The existing file and V1 remain attached for comparison.
