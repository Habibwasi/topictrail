"""`/internal/jobs/*`: the endpoints Cloud Tasks calls (BAC-45 R-12, R-22).

Mounted only when `TOPICTRAIL_JOB_QUEUE=cloudtasks`, and not part of `openapi.yaml`. Every
request needs a Google OIDC token for our tasks service account (`oidc.check`).
DONE → 204; RETRY → 503, so Cloud Tasks retries with back-off.
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Response
from pydantic import BaseModel, ConfigDict, Field

from ..problems import ApiError
from . import oidc, runtime
from .embed_item import Outcome

router = APIRouter(prefix="/internal/jobs", include_in_schema=False)


def get_verifier() -> oidc.VerifySignature:
    """Dependency so tests can replace Google's signature check."""
    return oidc.google_signature


def require_cloud_tasks(
    verify: Annotated[oidc.VerifySignature, Depends(get_verifier)],
    authorization: Annotated[str | None, Header()] = None,
) -> None:
    settings = runtime.tasks_settings()
    try:
        oidc.check(
            authorization,
            audience=settings.audience,
            service_account=settings.service_account,
            verify_signature=verify,
        )
    except oidc.Unauthenticated:
        raise ApiError(401, "UNAUTHENTICATED", "A Cloud Tasks OIDC token is required") from None
    except oidc.Forbidden:
        raise ApiError(403, "FORBIDDEN", "This caller may not run jobs") from None


class EmbedItemTask(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    user_id: UUID = Field(alias="userId")
    content_item_id: UUID = Field(alias="contentItemId")


Caller = Annotated[None, Depends(require_cloud_tasks)]


@router.post("/embed-item")
def embed_item(_: Caller, task: EmbedItemTask) -> Response:
    outcome = runtime.run_embed(task.user_id, task.content_item_id)
    return Response(status_code=204 if outcome is Outcome.DONE else 503)


class RegroupTopicsTask(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    user_id: UUID = Field(alias="userId")


@router.post("/regroup-topics")
def regroup_topics(_: Caller, task: RegroupTopicsTask) -> Response:
    """BAC-57 R-13. RETRY (also when another regroup runs in this instance, R-20a) → 503."""
    outcome = runtime.run_regroup(task.user_id)
    return Response(status_code=204 if outcome is Outcome.DONE else 503)


class SummarizeTopicTask(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    user_id: UUID = Field(alias="userId")
    topic_id: UUID = Field(alias="topicId")


@router.post("/summarize-topic")
def summarize_topic(_: Caller, task: SummarizeTopicTask) -> Response:
    """BAC-58 R-5. RETRY (endpoint waking up, another summary in this instance) → 503."""
    outcome = runtime.run_summary(task.user_id, task.topic_id)
    return Response(status_code=204 if outcome is Outcome.DONE else 503)


@router.post("/sweep-embeddings")
def sweep_embeddings(_: Caller) -> dict[str, int]:
    return {"queued": runtime.run_sweep()}
