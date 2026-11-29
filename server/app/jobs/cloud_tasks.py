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
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

API = "https://cloudtasks.googleapis.com/v2"
EMBED_PATH = "/internal/jobs/embed-item"
SWEEP_PATH = "/internal/jobs/sweep-embeddings"
REGROUP_PATH = "/internal/jobs/regroup-topics"
SUMMARY_PATH = "/internal/jobs/summarize-topic"  # BAC-58
# BAC-57 R-20a: Cloud Run ends a request after 300 s, so Cloud Tasks shouldn't wait longer.
REGROUP_DEADLINE = "300s"
ALREADY_EXISTS = 409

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
    def __init__(
        self,
        settings: CloudTasksSettings,
        post: Post | None = None,
        *,
        regroup_delay: float = 60.0,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.settings = settings
        self._post = post
        self._regroup_delay = regroup_delay
        self._clock = clock

    def enqueue_embed(self, user_id: UUID, item_id: UUID) -> None:
        self._create(EMBED_PATH, {"userId": str(user_id), "contentItemId": str(item_id)})

    def enqueue_regroup(self, user_id: UUID) -> None:
        """A named task per user and time bucket, scheduled `regroup_delay` later (BAC-57 R-13).

        Every trigger in one bucket names the same task, so Cloud Tasks refuses the copies
        (`409`, treated as queued). The task runs after its bucket has ended, so a trigger
        that arrives later names the next bucket and gets its own task.
        """
        now = self._clock()
        width = max(self._regroup_delay, 1.0)
        bucket = int(now // width)
        run_at = datetime.fromtimestamp(now + self._regroup_delay, UTC)
        self._create(
            REGROUP_PATH,
            {"userId": str(user_id)},
            name=f"regroup-{user_id}-{bucket}",
            schedule_time=run_at.isoformat().replace("+00:00", "Z"),
            deadline=REGROUP_DEADLINE,
        )

    def enqueue_summary(self, user_id: UUID, topic_id: UUID) -> None:
        """Unnamed, like embed tasks: the request marker already stops a second job
        (BAC-58 R-7), and a name would block a rebuild for about an hour. The deadline matches
        Cloud Run's 300 s request timeout (R-5.7)."""
        self._create(
            SUMMARY_PATH,
            {"userId": str(user_id), "topicId": str(topic_id)},
            deadline=REGROUP_DEADLINE,
        )

    def _create(
        self,
        path: str,
        payload: dict[str, str],
        *,
        name: str | None = None,
        schedule_time: str | None = None,
        deadline: str | None = None,
    ) -> None:
        if self._post is None:
            self._post = _default_post()
        s = self.settings
        task = {
            # Embed tasks have no name: Cloud Tasks would refuse a second task for the same item
            # for about an hour, and the sweep or a retried upload may legitimately queue one
            # (R-11). Regroup tasks are named on purpose (BAC-57 R-13).
            "httpRequest": {
                "url": s.worker_url + path,
                "httpMethod": "POST",
                "headers": {"Content-Type": "application/json"},
                "body": base64.b64encode(json.dumps(payload).encode()).decode(),
                "oidcToken": {"serviceAccountEmail": s.service_account, "audience": s.audience},
            }
        }
        if name is not None:
            task["name"] = f"{s.queue}/tasks/{name}"
        if schedule_time is not None:
            task["scheduleTime"] = schedule_time
        if deadline is not None:
            task["dispatchDeadline"] = deadline
        status = self._post(f"{API}/{s.queue}/tasks", {"task": task})
        if name is not None and status == ALREADY_EXISTS:
            return  # this bucket's regroup is already queued
        if not 200 <= status < 300:
            raise CloudTasksError(f"Cloud Tasks answered {status}")
