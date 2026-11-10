"""BAC-33 per-item upload rules (R-15, R-19, R-27) and defaults against the contract (R-3)."""

import ast
from pathlib import Path

import pytest
import yaml

from app.sync import defaults
from app.sync.checks import engagement_score, rejection_reason

ALLOWED = dict(
    item_generation=3,
    content_type="VIDEO",
    normalized_url="https://www.youtube.com/watch?v=abc",
    server_generation=3,
    allowed_types=["VIDEO"],
    excluded_sites=["mail.google.com"],
)


def test_stale_generation_wins_over_other_reasons() -> None:
    reason = rejection_reason(**{**ALLOWED, "item_generation": 2, "content_type": "ARTICLE"})
    assert reason == "STALE_GENERATION"


def test_content_type_not_allowed() -> None:
    assert rejection_reason(**{**ALLOWED, "content_type": "ARTICLE"}) == "CONTENT_TYPE_NOT_ALLOWED"


def test_site_excluded() -> None:
    url = "https://mail.google.com/mail/u/0"
    assert rejection_reason(**{**ALLOWED, "normalized_url": url}) == "SITE_EXCLUDED"


def test_allowed_item_has_no_reason() -> None:
    assert rejection_reason(**ALLOWED) is None


@pytest.mark.parametrize(
    ("content_type", "events", "score"),
    [
        ("VIDEO", [("WATCH_RATIO", 0.25), ("WATCH_RATIO", 0.4)], 0.4),
        ("ARTICLE", [("SCROLL_DEPTH", 0.7), ("DWELL", 30.0)], 0.7),
        ("ARTICLE", [("DWELL", 30.0)], 0.0),
        ("VIDEO", [("SCROLL_DEPTH", 0.9)], 0.0),
    ],
)
def test_engagement_score(content_type: str, events: list, score: float) -> None:
    assert engagement_score(content_type, events) == score


def test_defaults_match_the_api_contract() -> None:
    api = yaml.safe_load(
        (Path(__file__).resolve().parents[2] / "docs/design/api/openapi.yaml").read_text("utf-8")
    )
    settings = api["components"]["schemas"]["UserSettings"]["properties"]
    assert list(defaults.DEFAULT_EXCLUDED_SITES) == settings["excludedSites"]["default"]
    # The default of 5 comes from BAC-39 (PR #11); compare once the contract has it.
    continuation = settings["continuationTimeSec"].get("default", 5)
    assert defaults.DEFAULT_CONTINUATION_TIME_SEC == continuation
    assert len(defaults.DEFAULT_EXCLUDED_SITES) == 24


def test_sync_rules_import_no_database_or_http() -> None:
    folder = Path(__file__).resolve().parents[1] / "app/sync"
    for path in folder.glob("*.py"):
        for node in ast.walk(ast.parse(path.read_text("utf-8"))):
            if isinstance(node, ast.Import | ast.ImportFrom):
                names = [a.name for a in node.names] if isinstance(node, ast.Import) else []
                names.append(getattr(node, "module", None) or "")
                for name in names:
                    assert not name.startswith(("psycopg", "fastapi", "starlette")), path.name
