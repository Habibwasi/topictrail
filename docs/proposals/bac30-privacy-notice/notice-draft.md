# TopicTrail privacy notice and consent text

Review draft for BAC-30, 8 November 2026. This is proposed wording, not a published notice or a statement that the described controls already work. Bracketed items require confirmation before use with participants.

## Short consent screen

**Save your browsing activity with TopicTrail**

TopicTrail can save information about pages and videos you engage with, so you can find them again. When tracking is on and you have agreed to the relevant content type, the extension may collect an item's title, address, description and engagement details. It sends permitted items to your TopicTrail account.

You can choose whether to enable tracking and which supported content types to include. [Confirm the available pause, exclusion and consent-withdrawal controls before naming their location.] Read the privacy notice for details of the information collected, where it is processed and how to exercise your rights.

[ ] I agree to the collection described in the privacy notice.

**Continue** | **Not now**

## Privacy notice

### Who is responsible and how to contact us

TopicTrail is a university project by [responsible controller and institutional affiliation to confirm]. For privacy questions or requests, contact [contact address to confirm]. [Add the university data protection contact where applicable.]

### What we collect and why

When you sign in, Firebase Authentication processes account and technical information to authenticate you. This can include your email address, identifiers, IP address and information about your browser. TopicTrail uses your verified account identity to associate information with your account.

When you install the extension, Chrome may warn that it can "Read and change all your data on all websites". This is the standard warning for an extension that is allowed to look at web pages; the extension changes nothing on websites. What it may read from a page is limited to its title, address and description, and how long you spent on it and how far you scrolled. Only a page you engaged with is captured — never its text, what you type, form values or screenshots. The extension checks excluded sites and never-captured sections before anything is kept, and Chrome does not let it run in incognito windows.

If you opt in and enable tracking, the extension observes eligible pages and videos to identify items you engage with. The collection includes their titles, addresses and descriptions, capture times, content type and engagement information such as viewing or interaction measurements; page text is not collected. [Confirm exact engagement thresholds before publication.] Certain sites are never captured: the default exclusion list covers webmail, banking and payment services, Danish public services, digital post and health sites, and account or password managers. [You can add your own excluded sites: confirm once the extension's privacy settings page (BAC-48) is built and tested.] On every site, pages whose path starts with an account or administration section (/admin, /wp-admin, /login, /signin, /account, /checkout or /settings, for example example.com/login) are never captured. The information is intended to help you find previously viewed content and assess TopicTrail as part of the project.

### Where information goes

Google provides Firebase Authentication. Google states that Firebase Authentication processes data in US data centres. [Confirm the account details actually sent by the configured sign-in flow and any other Google services enabled.] The project plans to use Google Cloud for the application and database, with an EU location for the relevant resources; the actual location and services must be verified before this is stated as fact.

Summaries are produced by a dedicated Hugging Face Inference Endpoint operated under the project's own account in the EU, on Amazon Web Services in Ireland (planned, not yet deployed). Only the titles and descriptions of your captured items are sent to the endpoint so that summaries can be produced; their addresses and engagement information are not sent, and the links back to your sources are added on our own server. Embeddings and topic grouping run on the project's own Cloud Run service and are not sent to Hugging Face. We do not yet have a data processing agreement with Hugging Face, so during the prototype summaries are produced only for the project team's own testing.

### Your choices and rights

Tracking is intended to be off until you choose to enable it. [Explain exactly how to pause tracking, exclude sites, withdraw consent, export information and request or complete deletion once those functions are implemented and tested. State what happens to queued, stored and backup data, and any delays or limitations.] [Proposed deletion sentence (BAC-47), to use once account deletion (BAC-42) is built and tested: "When you delete your account, your stored content and its backups become unreadable immediately, because the key that protects them is scheduled for destruction. The key is permanently erased within 24 hours."] When you delete single items, a date range or all your captured data but keep your account, copies of the deleted items stay in our encrypted database backups for up to 7 days, until those backups expire. When you delete your account, we keep a hashed form of your account identifier for 24 hours so that a request already on its way cannot recreate the account. It does not contain your email address, your sign-in identifier in readable form or any captured content, and it is removed after the 24 hours. [Confirm the removal schedule once the clean-up job (BAC-54) runs automatically.] You may also contact [contact address] about access, correction or deletion requests and other rights that apply to your data. [Add the applicable supervisory authority and complaint route.]

### Retention and legal basis

[Confirm the applicable legal basis for each purpose, including the relationship between research participation and extension consent.] Information is kept for [retention period or criteria], after which [deletion or anonymisation process]. [Confirm research-record, backup and provider retention before publishing.]

## Implementation and review notes

- The install-warning paragraph was added for BAC-49 Decision 8: an article content script on every http/https page triggers Chrome's "Read and change all your data on all websites" warning. Keep it in sync with `lib/webpage/page.ts` (what the script may read), `lib/webpage/engagementProbe.ts` and `browserAdapter.ts` (time and scrolling; key presses are only timed, never read) and the `incognito: "not_allowed"` manifest key. Only incognito is enforced by Chrome; the exclusions are the extension's own checks, so the notice must not say the browser enforces them. These files arrive with BAC-49 (#67), so merge this after #67.
- The consent checkbox is illustrative; align it with the actual content-type choices and accessibility behaviour. Consent, tracking and deletion claims must match tested functionality.
- The capture scope was decided in PR #11 (merged 2026-11-10): titles and descriptions only, no page text. The notice now names the exclusion categories and the never-captured first-path-segment rule agreed there; the exact default site list lives in `server/app/sync/defaults.py` and must be kept in sync with the notice wording. URLs and engagement data may reveal sensitive interests even when full text is not collected.
- The Hugging Face paragraph promises that only titles and descriptions are sent and that source links are added on our server. The summarizer (BAC-58) must keep to this: no URLs or engagement data in the prompt.
- GPU availability and cost checked 2026-11-23 (BAC-46): Google Cloud T4 $0.50/h and L4 $0.70/h, AWS T4 $0.50/h and A10G $1/h; a single L4 is about $500/month always-on, so a dev endpoint must be paused between sessions. These are deployment notes, not notice text. Hugging Face stores no request payloads and keeps logs 30 days. The endpoint region is AWS `eu-west-1` (agreed 2026-11-24, `docs/proposals/hf-endpoint-region/`). Still do not imply that all TopicTrail processing occurs in the EU: Firebase Authentication keeps account data in the US.
- Do not state that Firebase Authentication processes *only* email and user ID: Google's service documentation also lists technical data such as IP addresses and user agents. The PRD's GDPR section now says this ("Sign-in data outside the EU", added 2026-11-11).
- The deletion sentence follows BAC-47. Each user's Cloud KMS key has a 24-hour scheduled-destruction period, fixed when the key is created. KMS refuses the key from the moment destruction is scheduled. During the 24 hours only an operator with restore rights could undo it; the server has none. Keep the sentence in brackets until BAC-42 deletes accounts and the BAC-47 manual checks have shown the key is refused and then destroyed. Queued data in the extension and Firebase sign-in data are separate and still need their own wording.
- Controller identity, lawful basis, participant notices, research approvals, processor terms, transfer safeguards, locations and retention need confirmation with the responsible university/project authority.

## Sources checked

- [Firebase privacy and security](https://firebase.google.com/support/privacy/): Firebase Authentication processing location and examples of account and technical data.
- [European Data Protection Board: respect individuals' rights](https://www.edpb.europa.eu/sme/be-compliant/respect-individuals-rights_en): information to provide about recipients, retention and rights.
- Linear BAC-30 and the repository's BAC-32 and API drafts; implementations and final capture decisions remain in progress.
