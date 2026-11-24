"""The Firebase account adapter (BAC-42 R-5a, R-15). No network: the Admin SDK is replaced."""

import pytest
from firebase_admin import auth as firebase_auth
from firebase_admin import exceptions

from app import auth as auth_module
from app.firebase_accounts import AdminSdkFirebaseAccounts


@pytest.fixture
def sdk(monkeypatch, no_network):
    monkeypatch.setenv("FIREBASE_PROJECT_ID", "topictrail-test")
    monkeypatch.setattr(auth_module, "_firebase_app", lambda project_id: "app")
    calls: list[tuple[str, object]] = []
    behaviour: dict[str, Exception | None] = {"raise": None}

    def delete_user(uid, app=None):
        calls.append((uid, app))
        if behaviour["raise"] is not None:
            raise behaviour["raise"]

    monkeypatch.setattr(firebase_auth, "delete_user", delete_user)
    return calls, behaviour


def test_deletes_the_user_with_the_token_check_app(sdk) -> None:
    calls, _ = sdk
    AdminSdkFirebaseAccounts().delete_user("uid-1")
    assert calls == [("uid-1", "app")]


def test_an_account_that_is_already_gone_counts_as_deleted(sdk) -> None:
    _, behaviour = sdk
    behaviour["raise"] = firebase_auth.UserNotFoundError("no user")
    AdminSdkFirebaseAccounts().delete_user("uid-1")


def test_other_firebase_errors_are_raised(sdk) -> None:
    _, behaviour = sdk
    behaviour["raise"] = exceptions.UnavailableError("try later")
    with pytest.raises(exceptions.UnavailableError):
        AdminSdkFirebaseAccounts().delete_user("uid-1")


def test_missing_project_id_is_an_error(sdk, monkeypatch) -> None:
    monkeypatch.delenv("FIREBASE_PROJECT_ID")
    with pytest.raises(auth_module.FirebaseAuthUnavailable):
        AdminSdkFirebaseAccounts().delete_user("uid-1")
