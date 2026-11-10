"""Defaults for new users and the fixed capture rules from `openapi.yaml` (BAC-39).

`tests/test_sync_defaults.py` checks these against the API contract, so the two can't drift.
"""

DEFAULT_ENGAGEMENT_THRESHOLD = 0.1
DEFAULT_CONTINUATION_TIME_SEC = 5

# `UserSettings.excludedSites.default` in openapi.yaml.
DEFAULT_EXCLUDED_SITES: tuple[str, ...] = (
    # Email
    "mail.google.com",
    "outlook.live.com",
    "outlook.office.com",
    "outlook.office365.com",
    "mail.yahoo.com",
    "mail.proton.me",
    # Banking and payments
    "danskebank.dk",
    "nordea.dk",
    "jyskebank.dk",
    "sydbank.dk",
    "nykredit.dk",
    "lunar.app",
    "mobilepay.dk",
    "paypal.com",
    # Public services, digital post and health
    "mitid.dk",
    "borger.dk",
    "e-boks.dk",
    "mit.dk",
    "skat.dk",
    "sundhed.dk",
    # Accounts and passwords
    "accounts.google.com",
    "myaccount.google.com",
    "vault.bitwarden.com",
    "my.1password.com",
)

# "Pages never captured" in openapi.yaml: first path segments skipped on every site.
NEVER_CAPTURED_SEGMENTS = frozenset(
    {"admin", "wp-admin", "login", "signin", "account", "checkout", "settings"}
)
