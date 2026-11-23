"""The production job queue: Google Cloud Tasks (BAC-45 R-10, R-21, Decision 5).

Each job is an HTTP task that Cloud Tasks POSTs to this service's internal endpoint
(`/internal/jobs/embed-item`) with an OIDC token for our tasks service account. The body is
`{"userId", "contentItemId"}` and nothing else (R-10).

Uses the Cloud Tasks REST API through google-auth (already a dependency of firebase-admin)
instead of the `google-cloud-tasks` client, which would add a gRPC stack for one call. The
queue, the service account and the IAM bindings are created in BAC-54.
"""

import base64
import json
import os
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any
from uuid import UUID

API = "https://cloudtasks.googleapis.com/v2"
EMBED_PATH = "/internal/jobs/embed-item"
SWEEP_PATH = "/internal/jobs/sweep-embeddings"

Post = Callable[[str, dict[str, Any]], int]  # (url, JSON body) -> HTTP status


class CloudTasksError(RuntimeError):
    """Cloud Tasks refused the task. The message holds the status code only."""


@dataclass(frozen=True)
class CloudTasksSettings:
    queue: str  # projects/<project>/locations/<region>/queues/<name>
    worker_url: str  # this service's base URL, e.g. https://api-….run.app
    service_account: str  # the account Cloud Tasks signs its OIDC tokens as
    audience: str  # the token audience the endpoints accept; defaults to worker_url

    @classmethod
    def from_env(cls) -> "CloudTasksSettings":
        names = {
            "queue": "TOPICTRAIL_TASKS_QUEUE",
            "worker_url": "TOPICTRAIL_WORKER_URL",
            "service_account": "TOPICTRAIL_TASKS_SERVICE_ACCOUNT",
        }
        values = {key: os.environ.get(name, "").strip() for key, name in names.items()}
        missing = [names[key] for key, value in values.items() if not value]
        if missing:
            raise ValueError(f"TOPICTRAIL_JOB_QUEUE=cloudtasks needs {', '.join(missing)}")
        worker_url = values["worker_url"].rstrip("/")
        if not worker_url.startswith("https://"):
            raise ValueError("TOPICTRAIL_WORKER_URL must be an https:// URL")
        audience = os.environ.get("TOPICTRAIL_TASKS_AUDIENCE", "").strip() or worker_url
        return cls(values["queue"], worker_url, values["service_account"], audience)


def _default_post() -> Post:
    import google.auth
    from google.auth.transport.requests import AuthorizedSession

    credentials, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    session = AuthorizedSession(credentials)

    def post(url: str, body: dict[str, Any]) -> int:
        return session.post(url, json=body, timeout=10).status_code

    return post


class CloudTasksJobQueue:
    def __init__(self, settings: CloudTasksSettings, post: Post | None = None) -> None:
        self.settings = settings
        self._post = post

    def enqueue_embed(self, user_id: UUID, item_id: UUID) -> None:
        self._create(EMBED_PATH, {"userId": str(user_id), "contentItemId": str(item_id)})

    def _create(self, path: str, payload: dict[str, str]) -> None:
        if self._post is None:
            self._post = _default_post()
        s = self.settings
        task = {
            # No task name: Cloud Tasks would refuse a second task for the same item for about
            # an hour, and the sweep or a retried upload may legitimately queue one (R-11).
            "httpRequest": {
                "url": s.worker_url + path,
                "httpMethod": "POST",
                "headers": {"Content-Type": "application/json"},
                "body": base64.b64encode(json.dumps(payload).encode()).decode(),
                "oidcToken": {"serviceAccountEmail": s.service_account, "audience": s.audience},
            }
        }
        status = self._post(f"{API}/{s.queue}/tasks", {"task": task})
        if not 200 <= status < 300:
            raise CloudTasksError(f"Cloud Tasks answered {status}")
