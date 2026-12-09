"""BAC-33 URL rules (R-6, R-15, R-16)."""

import pytest

from app.sync.urls import is_excluded, normalize_host, normalize_url, youtube_video_id


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("HTTPS://Example.COM/a/b/?q=x#f", "https://example.com/a/b"),
        ("https://example.com/", "https://example.com/"),
        ("https://example.com", "https://example.com/"),
        ("https://example.com:443/x", "https://example.com/x"),
        ("http://example.com:8080/x", "http://example.com:8080/x"),
        ("https://user:secret@example.com/x", "https://example.com/x"),
        ("https://example.com/Case/Kept", "https://example.com/Case/Kept"),
        (
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        ),
        ("https://m.youtube.com/watch?v=abc&t=30&list=L", "https://www.youtube.com/watch?v=abc"),
        ("https://youtube.com/watch/?list=L&v=abc#t", "https://www.youtube.com/watch?v=abc"),
        ("https://www.youtube.com/results?search_query=x", "https://www.youtube.com/results"),
        ("https://bücher.example/x", "https://xn--bcher-kva.example/x"),
    ],
)
def test_normalize_url(raw: str, expected: str) -> None:
    assert normalize_url(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "ftp://example.com/x",
        "/relative/path",
        "https://",
        "https://example.com:99999/x",
        "https://www.youtube.com/watch",
        "https://www.youtube.com/watch?v=bad%20id",
    ],
)
def test_normalize_url_rejects_without_echoing_input(raw: str) -> None:
    with pytest.raises(ValueError) as error:
        normalize_url(raw)
    assert raw not in str(error.value)


def test_normalize_host() -> None:
    assert normalize_host(" MyBank.COM. ") == "mybank.com"
    assert normalize_host("bücher.example") == "xn--bcher-kva.example"


@pytest.mark.parametrize(
    "entry", ["https://mybank.com/x", "mybank.com/x", "a b.com", "", "-bad.com", "user@x.com"]
)
def test_normalize_host_rejects(entry: str) -> None:
    with pytest.raises(ValueError):
        normalize_host(entry)


@pytest.mark.parametrize(
    ("url", "excluded"),
    [
        ("https://mybank.com/x", True),
        ("https://web.mybank.com/x", True),
        ("https://notmybank.com/x", False),
        ("https://example.com/account/billing", True),
        ("https://example.com/LOGIN", True),
        ("https://example.com/wp-admin", True),
        ("https://example.com/accounting-basics", False),
        ("https://example.com/blog/login", False),
        ("https://example.com/", False),
    ],
)
def test_is_excluded(url: str, excluded: bool) -> None:
    assert is_excluded(url, ["mybank.com"]) is excluded


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/shorts/dQw4w9WgXcQ", None),
        ("https://example.com/watch?v=dQw4w9WgXcQ", None),
        ("https://www.youtube.com/watch?v=bad id", None),
    ],
)
def test_youtube_video_id_from_a_normalised_address(url: str, expected: str | None) -> None:
    """BAC-88 R-2: the ID is worked out from the stored address."""
    assert youtube_video_id(url) == expected
