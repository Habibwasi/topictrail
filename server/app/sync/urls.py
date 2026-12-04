"""URL and host normalization and the site-exclusion rule (R-6, R-15, R-16).

Plain functions: no database, no HTTP. Error messages never contain the input, because
URLs are captured content (NFR-6).
"""

import re
from urllib.parse import parse_qs, urlsplit, urlunsplit

from .defaults import NEVER_CAPTURED_SEGMENTS

_YOUTUBE_HOSTS = frozenset({"youtube.com", "www.youtube.com", "m.youtube.com"})
_VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{1,100}")
_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
_DEFAULT_PORTS = {"http": 80, "https": 443}


def _ascii_host(host: str) -> str:
    """Lower-case, no trailing dot, internationalized labels in their ASCII (punycode) form."""
    host = host.strip().lower().rstrip(".")
    try:
        return host.encode("idna").decode("ascii")
    except UnicodeError:
        raise ValueError("not a valid host name") from None


def normalize_host(entry: str) -> str:
    """Normalize one `excludedSites` entry, e.g. `" MyBank.COM. "` → `mybank.com`."""
    host = _ascii_host(entry)
    labels = host.split(".")
    if not host or len(host) > 253 or not all(_LABEL.fullmatch(label) for label in labels):
        raise ValueError("not a valid host name")
    return host


def normalize_url(url: str) -> str:
    """The URL as stored and hashed (openapi.yaml, *URL normalization*).

    Lower-case scheme and host, no credentials, no default port, no query or fragment, no
    trailing slash (except the root). YouTube watch URLs keep only `v` and are written as
    `https://www.youtube.com/watch?v=<id>`.
    """
    try:
        parts = urlsplit(url.strip())
        port = parts.port
    except ValueError:
        raise ValueError("sourceUrl is not a valid URL") from None
    scheme = parts.scheme.lower()
    if scheme not in _DEFAULT_PORTS or not parts.hostname:
        raise ValueError("sourceUrl must be an absolute http or https URL")
    host = _ascii_host(parts.hostname)
    path = parts.path or "/"

    if host in _YOUTUBE_HOSTS and path.rstrip("/") == "/watch":
        video_ids = parse_qs(parts.query).get("v", [])
        if not video_ids or not _VIDEO_ID.fullmatch(video_ids[0]):
            raise ValueError("YouTube watch URL needs a valid v parameter")
        return f"https://www.youtube.com/watch?v={video_ids[0]}"

    if len(path) > 1:
        path = path.rstrip("/") or "/"
    netloc = f"[{host}]" if ":" in host else host
    if port is not None and port != _DEFAULT_PORTS[scheme]:
        netloc = f"{netloc}:{port}"
    return urlunsplit((scheme, netloc, path, "", ""))


def youtube_video_id(normalized_url: str) -> str | None:
    """The `v` value of a normalised YouTube watch address, otherwise `None` (BAC-88 R-2)."""
    prefix = "https://www.youtube.com/watch?v="
    if not normalized_url.startswith(prefix):
        return None
    video_id = normalized_url[len(prefix) :]
    return video_id if _VIDEO_ID.fullmatch(video_id) else None


def is_excluded(normalized_url: str, excluded_sites: list[str] | tuple[str, ...]) -> bool:
    """True if the host is (a subdomain of) an excluded site, or the page is never captured."""
    parts = urlsplit(normalized_url)
    host = parts.hostname or ""
    if any(host == site or host.endswith("." + site) for site in excluded_sites):
        return True
    first_segment = parts.path.split("/")[1].lower() if parts.path.startswith("/") else ""
    return first_segment in NEVER_CAPTURED_SEGMENTS
