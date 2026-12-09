"""Request models matching `docs/design/api/openapi.yaml` (R-5, R-9, R-11, R-12).

Unknown fields are refused, as in the contract (`additionalProperties: false`). Messages from
our validators are fixed text: they never repeat the value (R-25).
"""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    field_validator,
    model_validator,
)
from pydantic.alias_generators import to_camel

from ..sync.urls import normalize_host, normalize_url, youtube_video_id

ContentType = Literal["VIDEO", "ARTICLE"]
Platform = Literal["YOUTUBE", "WEB"]
Metric = Literal["WATCH_RATIO", "DWELL", "SCROLL_DEPTH"]
NonNegative = Annotated[float, Field(ge=0, allow_inf_nan=False)]
# Stored in plaintext columns, so limited to printable ASCII (no NUL bytes).
PrintableShort = Annotated[str, Field(min_length=1, max_length=50, pattern=r"^[\x20-\x7E]+$")]

WATCH_RATIO_TOLERANCE = 1e-6


class _Model(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=False, extra="forbid", frozen=True
    )


class EngagementEventInput(_Model):
    occurred_at: AwareDatetime
    metric: Metric
    observed_value: NonNegative
    threshold_value: NonNegative
    rule_version: PrintableShort
    watched_seconds: NonNegative | None = None
    video_duration_seconds: Annotated[float, Field(gt=0, allow_inf_nan=False)] | None = None
    active_dwell_seconds: NonNegative | None = None
    scroll_depth_ratio: Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)] | None = None

    @model_validator(mode="after")
    def _watch_ratio(self) -> "EngagementEventInput":
        if self.metric != "WATCH_RATIO":
            return self
        if self.watched_seconds is None or self.video_duration_seconds is None:
            raise ValueError("WATCH_RATIO needs watchedSeconds and videoDurationSeconds")
        ratio = self.watched_seconds / self.video_duration_seconds
        if abs(self.observed_value - ratio) > WATCH_RATIO_TOLERANCE:
            raise ValueError("observedValue must equal watchedSeconds / videoDurationSeconds")
        return self


class UploadItem(_Model):
    client_item_id: UUID
    archive_generation: Annotated[StrictInt, Field(ge=0)]
    platform: Platform
    platform_item_id: Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,100}$")] | None = None
    source_url: Annotated[str, Field(min_length=1, max_length=2048)]
    # At least one non-space character: the chunker needs a title (BAC-45, PR #48 review).
    title: Annotated[str, Field(min_length=1, max_length=1000, pattern=r"\S")]
    description: Annotated[str, Field(max_length=5000)] | None = None
    content_type: ContentType
    captured_at: AwareDatetime
    events: Annotated[list[EngagementEventInput], Field(min_length=1, max_length=50)]

    @field_validator("source_url")
    @classmethod
    def _normalize(cls, value: str) -> str:
        # Normalized again on the server before exclusion checks and urlHash (R-16).
        return normalize_url(value)

    @model_validator(mode="after")
    def _youtube_id(self) -> "UploadItem":
        if self.platform == "YOUTUBE" and self.platform_item_id is None:
            raise ValueError("platformItemId is required when platform is YOUTUBE")
        # The ID is worked out from the encrypted address on read, so the two must agree
        # (BAC-88 R-3). The message names fields only, never values (R-7).
        if (
            self.platform == "YOUTUBE"
            and youtube_video_id(self.source_url) != self.platform_item_id
        ):
            raise ValueError("sourceUrl must be the YouTube watch address of platformItemId")
        return self


class UploadRequest(_Model):
    items: Annotated[list[UploadItem], Field(min_length=1, max_length=100)]


class UserSettingsUpdate(_Model):
    """Only the fields sent are changed (`model_fields_set`). `null` is refused."""

    engagement_threshold: Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)] = None  # type: ignore[assignment]
    continuation_time_sec: Annotated[StrictInt, Field(ge=0, le=3600)] = None  # type: ignore[assignment]
    excluded_sites: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=253)]], Field(max_length=500)
    ] = None  # type: ignore[assignment]
    tracking_paused: StrictBool = None  # type: ignore[assignment]

    @field_validator("excluded_sites")
    @classmethod
    def _normalize_sites(cls, sites: list[str]) -> list[str]:
        normalized: list[str] = []
        for index, site in enumerate(sites):
            try:
                host = normalize_host(site)
            except ValueError:
                raise ValueError(f"excludedSites[{index}] is not a host name") from None
            if host not in normalized:
                normalized.append(host)
        return normalized

    @model_validator(mode="after")
    def _not_empty(self) -> "UserSettingsUpdate":
        if not self.model_fields_set:
            raise ValueError("send at least one field to change")
        return self


class ConsentInput(_Model):
    consent_version: PrintableShort
    allowed_types: Annotated[list[ContentType], Field(min_length=1)]

    @field_validator("allowed_types")
    @classmethod
    def _unique(cls, types: list[str]) -> list[str]:
        if len(set(types)) != len(types):
            raise ValueError("allowedTypes must not repeat a type")
        return types


_DELETE_SHAPES = ({"ids"}, {"from", "to"}, {"all"})


class DeleteItemsRequest(_Model):
    """`POST /v1/items/delete` (BAC-43 R-1): exactly one of `ids`; `from` and `to`; `all`.

    One model instead of three `oneOf` branches, so a wrong shape gives one clear error.
    `null` is refused like a wrong type, since the `None` defaults are never validated.
    """

    ids: Annotated[list[UUID], Field(min_length=1, max_length=500)] = None  # type: ignore[assignment]
    from_: Annotated[AwareDatetime, Field(alias="from")] = None  # type: ignore[assignment]
    to: AwareDatetime = None  # type: ignore[assignment]
    all: Literal[True] = None  # type: ignore[assignment]

    @model_validator(mode="before")
    @classmethod
    def _one_shape(cls, data: object) -> object:
        if isinstance(data, dict) and set(data) not in _DELETE_SHAPES:
            raise ValueError("send exactly one of: ids; from and to; all")
        return data

    @field_validator("ids")
    @classmethod
    def _unique(cls, ids: list[UUID]) -> list[UUID]:
        if len(set(ids)) != len(ids):
            raise ValueError("ids must not repeat an ID")
        return ids

    @model_validator(mode="after")
    def _range_order(self) -> "DeleteItemsRequest":
        if self.from_ is not None and self.from_ >= self.to:
            raise ValueError("from must be earlier than to")
        return self
