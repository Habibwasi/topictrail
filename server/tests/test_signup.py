"""BAC-42 R-19 (BAC-63 S-5): only allowed emails can create an account."""

import pytest
from test_sync_pg import auth, conforms, count

from app.config import SIGNUP_ALLOWLIST, signup_allowed


@pytest.mark.parametrize(
    ("backend", "allowlist", "email", "allowed"),
    [
        ("local", None, "a@example.test", True),  # Docker, CI, tests
        ("local", "", "a@example.test", True),
        ("gcp-kms", None, "a@example.test", False),  # production fails closed
        ("gcp-kms", " , ", "a@example.test", False),
        ("gcp-kms", "a@example.test", "a@example.test", True),
        ("gcp-kms", " B@Example.test ,a@example.test", "b@example.TEST", True),  # no case
        ("gcp-kms", "a@example.test", "c@example.test", False),
        ("local", "a@example.test", "c@example.test", False),  # a list applies everywhere
        ("gcp-kms", "*", "c@example.test", True),
    ],
)
def test_signup_allowed(monkeypatch, backend, allowlist, email, allowed) -> None:
    monkeypatch.setenv("TOPICTRAIL_KEK_BACKEND", backend)
    if allowlist is None:
        monkeypatch.delenv(SIGNUP_ALLOWLIST, raising=False)
    else:
        monkeypatch.setenv(SIGNUP_ALLOWLIST, allowlist)
    assert signup_allowed(email) is allowed


def test_an_email_off_the_list_gets_no_account_and_no_key(api, monkeypatch) -> None:
    monkeypatch.setenv(SIGNUP_ALLOWLIST, "someone-else@example.test")
    response = api.get("/v1/me", headers=auth("alice"))
    assert response.status_code == 401
    assert response.json()["code"] == "SIGNUP_CLOSED"
    conforms("Problem", response.json())
    assert "alice" not in response.text  # neither the uid nor the email is echoed
    assert count(api, "users") == 0
    assert api.kek.created == []


def test_deleting_an_account_that_was_never_created_creates_nothing(api, monkeypatch) -> None:
    monkeypatch.setenv(SIGNUP_ALLOWLIST, "someone-else@example.test")
    response = api.delete("/v1/account", headers=auth("alice"))
    assert response.status_code == 401
    assert response.json()["code"] == "SIGNUP_CLOSED"
    assert count(api, "users") == 0
    assert api.kek.created == []


def test_an_email_on_the_list_signs_up(api, monkeypatch) -> None:
    monkeypatch.setenv(SIGNUP_ALLOWLIST, "Alice@Example.test")
    response = api.get("/v1/me", headers=auth("alice"))
    assert response.status_code == 200
    assert response.json()["email"] == "alice@example.test"


def test_an_existing_account_keeps_working_after_the_list_changes(api, monkeypatch) -> None:
    assert api.get("/v1/me", headers=auth("alice")).status_code == 200
    monkeypatch.setenv(SIGNUP_ALLOWLIST, "someone-else@example.test")
    assert api.get("/v1/me", headers=auth("alice")).status_code == 200
    assert api.get("/v1/settings", headers=auth("alice")).status_code == 200
