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

If you opt in and enable tracking, the extension observes eligible pages and videos to identify items you engage with. The proposed initial collection includes their titles, addresses and descriptions, capture times, content type and engagement information such as viewing or interaction measurements. [Confirm final data fields, whether video descriptions are included, exact thresholds and exclusion rules before publication.] The information is intended to help you find previously viewed content and assess TopicTrail as part of the project.

### Where information goes

Google provides Firebase Authentication. Google states that Firebase Authentication processes data in US data centres. [Confirm the account details actually sent by the configured sign-in flow and any other Google services enabled.] The project plans to use Google Cloud for the application and database, with an EU location for the relevant resources; the actual location and services must be verified before this is stated as fact.

Summaries are produced by a managed Hugging Face inference endpoint on Google Cloud, operated under the project's own account (planned, not yet deployed). Only the text to be summarised is sent there, and the endpoint runs under the project's control; a Hugging Face data processing agreement, endpoint region, GPU availability and cost are still to be confirmed. Do not imply that all TopicTrail processing occurs in the EU.

### Your choices and rights

Tracking is intended to be off until you choose to enable it. [Explain exactly how to pause tracking, exclude sites, withdraw consent, export information and request or complete deletion once those functions are implemented and tested. State what happens to queued, stored and backup data, and any delays or limitations.] You may also contact [contact address] about access, correction or deletion requests and other rights that apply to your data. [Add the applicable supervisory authority and complaint route.]

### Retention and legal basis

[Confirm the applicable legal basis for each purpose, including the relationship between research participation and extension consent.] Information is kept for [retention period or criteria], after which [deletion or anonymisation process]. [Confirm research-record, backup and provider retention before publishing.]

## Implementation and review notes

- The consent checkbox is illustrative; align it with the actual content-type choices and accessibility behaviour. Consent, tracking and deletion claims must match tested functionality.
- The capture scope was decided in PR #11 (merged 2026-11-10): titles and descriptions only, no page text. #11 also asks this notice to list the excluded sites and the page rule. URLs and engagement data may reveal sensitive interests even when full text is not collected.
- Do not state that Firebase Authentication processes *only* email and user ID: Google's service documentation also lists technical data such as IP addresses and user agents. The ticket's suggested PRD sentence needs this qualification.
- Controller identity, lawful basis, participant notices, research approvals, processor terms, transfer safeguards, locations and retention need confirmation with the responsible university/project authority.

## Sources checked

- [Firebase privacy and security](https://firebase.google.com/support/privacy/): Firebase Authentication processing location and examples of account and technical data.
- [European Data Protection Board: respect individuals' rights](https://www.edpb.europa.eu/sme/be-compliant/respect-individuals-rights_en): information to provide about recipients, retention and rights.
- Linear BAC-30 and the repository's BAC-32 and API drafts; implementations and final capture decisions remain in progress.
