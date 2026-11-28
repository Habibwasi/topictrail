from types import SimpleNamespace
from typing import Annotated

import pytest
from fastapi import Body, Depends, FastAPI
from fastapi.testclient import TestClient

from app import auth, problems


def _protected_client() -> TestClient:
    app = FastAPI()
    problems.install(app)

    @app.post("/protected")
    def protected(
        identity: Annotated[auth.FirebaseIdentity, Depends(auth.require_firebase_identity)],
        body: Annotated[dict, Body()],
    ):
        # A client-supplied uid is deliberately ignored.
        return {"uid": identity.uid, "issuer": identity.issuer, "body_uid": body.get("uid")}

    return TestClient(app)


def test_protected_route_uses_verified_identity_not_request_body(monkeypatch):
    calls = []

    def verify(token):
        calls.append(token)
        return {"uid": "verified-user", "iss": "https://securetoken.google.com/project"}

    monkeypatch.setattr(auth, "verify_firebase_id_token", verify)
    client = _protected_client()

    response = client.post(
        "/protected",
        headers={"Authorization": "Bearer firebase-token"},
        json={"uid": "attacker-selected-user"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "uid": "verified-user",
        "issuer": "https://securetoken.google.com/project",
        "body_uid": "attacker-selected-user",
    }
    client.post("/protected", headers={"Authorization": "Bearer firebase-token"}, json={})
    assert calls == ["firebase-token", "firebase-token"]


def test_protected_route_requires_bearer_token(monkeypatch):
    monkeypatch.setattr(auth, "verify_firebase_id_token", lambda token: pytest.fail("called"))

    response = _protected_client().post("/protected", json={"uid": "unverified"})

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_invalid_sdk_token_is_401(monkeypatch):
    def reject(token):
        raise auth.InvalidFirebaseToken

    monkeypatch.setattr(auth, "verify_firebase_id_token", reject)

    response = _protected_client().post(
        "/protected", headers={"Authorization": "Bearer invalid"}, json={}
    )

    assert response.status_code == 401


def test_missing_project_configuration_fails_closed(monkeypatch):
    monkeypatch.delenv("FIREBASE_PROJECT_ID", raising=False)

    with pytest.raises(auth.FirebaseAuthUnavailable):
        auth.verify_firebase_id_token("token")


def test_verifier_uses_admin_sdk_project_and_revocation_check(monkeypatch):
    monkeypatch.setenv("FIREBASE_PROJECT_ID", "expected-project")
    auth._firebase_app.cache_clear()
    fake_app = SimpleNamespace(project_id="expected-project")
    initialize_calls = []
    verify_calls = []

    def initialize_app(*, options, name):
        initialize_calls.append((options, name))
        return fake_app

    def verify_id_token(token, *, app, check_revoked, clock_skew_seconds):
        verify_calls.append((token, app, check_revoked, clock_skew_seconds))
        return {"uid": "verified-user", "iss": "https://securetoken.google.com/expected-project"}

    import firebase_admin.auth

    monkeypatch.setattr(firebase_admin, "initialize_app", initialize_app)
    monkeypatch.setattr(firebase_admin.auth, "verify_id_token", verify_id_token)

    try:
        claims = auth.verify_firebase_id_token("signed-token")
    finally:
        auth._firebase_app.cache_clear()

    assert claims["uid"] == "verified-user"
    assert initialize_calls == [
        ({"projectId": "expected-project", "httpTimeout": 10}, "topictrail-api-auth")
    ]
    assert verify_calls == [("signed-token", fake_app, True, 10)]


def test_admin_sdk_token_rejection_becomes_authentication_failure(monkeypatch):
    import firebase_admin
    from firebase_admin import auth as firebase_auth

    monkeypatch.setenv("FIREBASE_PROJECT_ID", "expected-project")
    auth._firebase_app.cache_clear()
    fake_app = SimpleNamespace(project_id="expected-project")
    monkeypatch.setattr(firebase_admin, "initialize_app", lambda **kwargs: fake_app)

    def reject_token(token, **kwargs):
        raise firebase_auth.InvalidIdTokenError("invalid token")

    monkeypatch.setattr(firebase_auth, "verify_id_token", reject_token)
    try:
        with pytest.raises(auth.InvalidFirebaseToken):
            auth.verify_firebase_id_token("malformed-token")
    finally:
        auth._firebase_app.cache_clear()


def _sdk_error(name: str) -> Exception:
    from firebase_admin import auth as firebase_auth

    if name == "UserNotFoundError":
        return firebase_auth.UserNotFoundError("no user")
    if name == "UserDisabledError":
        return firebase_auth.UserDisabledError("disabled")
    if name == "RevokedIdTokenError":
        return firebase_auth.RevokedIdTokenError("revoked")
    return firebase_auth.InvalidIdTokenError("invalid token")


@pytest.mark.parametrize(
    ("sdk_error", "expected"),
    [
        # BAC-42 R-17: after step (a) the Firebase user is gone, so `check_revoked` fails here.
        ("UserNotFoundError", "FirebaseAccountGone"),
        ("UserDisabledError", "InvalidFirebaseToken"),
        ("RevokedIdTokenError", "InvalidFirebaseToken"),
        ("InvalidIdTokenError", "InvalidFirebaseToken"),
    ],
)
def test_disabled_or_deleted_account_becomes_authentication_failure(
    monkeypatch, sdk_error, expected
):
    import firebase_admin
    from firebase_admin import auth as firebase_auth

    monkeypatch.setenv("FIREBASE_PROJECT_ID", "expected-project")
    auth._firebase_app.cache_clear()
    fake_app = SimpleNamespace(project_id="expected-project")
    monkeypatch.setattr(firebase_admin, "initialize_app", lambda **kwargs: fake_app)

    def reject(token, **kwargs):
        raise _sdk_error(sdk_error)

    monkeypatch.setattr(firebase_auth, "verify_id_token", reject)
    try:
        with pytest.raises(auth.InvalidFirebaseToken) as raised:
            auth.verify_firebase_id_token("signed-token")
        assert type(raised.value).__name__ == expected
    finally:
        auth._firebase_app.cache_clear()


@pytest.mark.parametrize(
    ("error", "code"),
    [
        (auth.FirebaseAccountGone, "ACCOUNT_DELETED"),
        (auth.InvalidFirebaseToken, "UNAUTHENTICATED"),
    ],
)
def test_deleted_firebase_account_has_its_own_problem_code(monkeypatch, error, code):
    """BAC-42 R-17: clients can tell a deleted account from a rejected token."""

    def reject(token):
        raise error

    monkeypatch.setattr(auth, "verify_firebase_id_token", reject)
    response = _protected_client().post(
        "/protected", headers={"Authorization": "Bearer signed"}, json={}
    )
    assert response.status_code == 401
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == code


def test_admin_sdk_outage_is_not_misclassified_as_bad_credentials(monkeypatch):
    import firebase_admin
    from firebase_admin import auth as firebase_auth
    from firebase_admin.exceptions import FirebaseError

    monkeypatch.setenv("FIREBASE_PROJECT_ID", "expected-project")
    auth._firebase_app.cache_clear()
    fake_app = SimpleNamespace(project_id="expected-project")
    monkeypatch.setattr(firebase_admin, "initialize_app", lambda **kwargs: fake_app)

    def raise_service_error(token, **kwargs):
        raise FirebaseError("unavailable", "service unavailable")

    monkeypatch.setattr(firebase_auth, "verify_id_token", raise_service_error)
    try:
        with pytest.raises(auth.FirebaseAuthUnavailable):
            auth.verify_firebase_id_token("signed-token")
    finally:
        auth._firebase_app.cache_clear()


def test_missing_project_configuration_returns_service_unavailable(monkeypatch):
    monkeypatch.delenv("FIREBASE_PROJECT_ID", raising=False)

    response = _protected_client().post(
        "/protected", headers={"Authorization": "Bearer signed"}, json={}
    )

    assert response.status_code == 503


def test_verified_identity_requires_uid_and_issuer(monkeypatch):
    monkeypatch.setattr(auth, "verify_firebase_id_token", lambda token: {"uid": "user"})

    response = _protected_client().post(
        "/protected", headers={"Authorization": "Bearer signed"}, json={}
    )

    assert response.status_code == 401


def test_auth_failures_return_problem_json(monkeypatch):
    response = _protected_client().post("/protected", json={})
    assert response.status_code == 401
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "UNAUTHENTICATED"
    assert response.json()["status"] == 401


def test_unconfigured_auth_is_problem_json(monkeypatch):
    monkeypatch.setattr(auth, "verify_firebase_id_token", _boom_unavailable)
    response = _protected_client().post(
        "/protected", headers={"Authorization": "Bearer x"}, json={}
    )
    assert response.status_code == 503
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "UNAVAILABLE"


def _boom_unavailable(token):
    raise auth.FirebaseAuthUnavailable("no credentials")
