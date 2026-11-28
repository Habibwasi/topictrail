"""The API's service account can delete Firebase users (BAC-63 S-1).

`DELETE /v1/account` calls `firebase_admin.auth.delete_user`, which needs
`firebaseauth.users.delete`. Firebase Authentication Viewer, the role the account had before,
only holds `firebaseauth.users.get`, so in production the deletion stopped at its first step.
These checks read `server/deploy/setup.sh` and `env`; nothing is run against Google Cloud.
"""

import re
from pathlib import Path

DEPLOY = Path(__file__).resolve().parents[1] / "deploy"
SETUP = (DEPLOY / "setup.sh").read_text()
ENV = (DEPLOY / "env").read_text()

DELETE_PERMISSION = "firebaseauth.users.delete"


def _env_value(name: str) -> str:
    match = re.search(rf"^{name}=(\S+)", ENV, re.MULTILINE)
    assert match, f"{name} is not set in deploy/env"
    return match.group(1)


def test_a_custom_role_with_only_the_delete_permission_is_created():
    role = _env_value("AUTH_DELETE_ROLE")
    create = re.search(
        r'g iam roles create "\$AUTH_DELETE_ROLE".*?--permissions=(\S+)', SETUP, re.DOTALL
    )
    assert create, "setup.sh does not create the role"
    assert create.group(1).split(",") == [DELETE_PERMISSION]
    assert role != _env_value("KEY_ROLE")


def test_the_api_service_account_is_bound_to_that_role_on_the_project():
    binding = re.search(
        r'g projects add-iam-policy-binding "\$PROJECT" --member="serviceAccount:\$API_SA" \\\n'
        r'\s+--role="projects/\$PROJECT/roles/\$AUTH_DELETE_ROLE"',
        SETUP,
    )
    assert binding, "setup.sh does not grant the role to the API service account"


def test_the_admin_role_is_not_used():
    assert "firebaseauth.admin" not in SETUP
