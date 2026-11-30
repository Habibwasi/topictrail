"""The model client (BAC-58 R-16 to R-20, R-22; BAC-17 R-11, R-15).

`HuggingFaceEndpoint` is the only implementation that sends anything out of the server. It
posts to the OpenAI-compatible chat route of our own protected Hugging Face endpoint (TGI and
vLLM both serve it). There is no fallback to any other provider.

Nothing raised or logged here carries the request body, the response body, the URL's path or
query, or the token: errors hold the HTTP status and the elapsed time only, and are raised
outside any `except` block, so the `requests` exception (which may hold the URL and body) is
neither chained nor kept as context.
"""

import json
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Protocol
from urllib.parse import urlsplit

from . import mock_output

CHAT_PATH = "/v1/chat/completions"
CONNECT_TIMEOUT = 10.0
READ_TIMEOUT = 120.0
INSECURE_HOSTS = frozenset({"localhost", "127.0.0.1", "mock-llm"})


class EndpointError(Exception):
    def __init__(self, status: int | None, elapsed_ms: int) -> None:
        super().__init__(f"status={status} elapsed_ms={elapsed_ms}")
        self.status = status
        self.elapsed_ms = elapsed_ms


class EndpointUnavailable(EndpointError):
    """`429`, `5xx`, timeout, connection error: worth retrying later (cold start)."""


class EndpointRejected(EndpointError):
    """Any other `4xx`, or a response we can't read: retrying won't help."""


class SummaryModel(Protocol):
    name: str  # model id and revision, for `modelVersion`

    def complete(
        self, system: str, user: str, schema: dict, temperature: float, max_tokens: int
    ) -> str: ...


def check_url(url: str, *, allow_insecure: bool) -> None:
    """`https` only, except `http` to a local mock when explicitly allowed (R-18)."""
    parts = urlsplit(url)
    if parts.scheme == "https" and parts.hostname:
        return
    if parts.scheme == "http" and allow_insecure and parts.hostname in INSECURE_HOSTS:
        return
    raise ValueError("the summary endpoint URL must use https")


def request_body(
    model: str, system: str, user: str, schema: dict, temperature: float, max_tokens: int
) -> dict[str, Any]:
    """Exactly the fields R-20 allows."""
    return {
        "model": model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": "summary", "schema": schema, "strict": True},
        },
        "temperature": temperature,
        "max_tokens": max_tokens,
    }


Post = Callable[..., Any]  # requests.post-compatible


class HuggingFaceEndpoint:
    def __init__(
        self,
        url: str,
        token: str,
        model: str,
        *,
        allow_insecure: bool = False,
        post: Post | None = None,
        connect_timeout: float = CONNECT_TIMEOUT,
        read_timeout: float = READ_TIMEOUT,
    ) -> None:
        check_url(url, allow_insecure=allow_insecure)
        if not token:
            raise ValueError("the summary endpoint token is missing")
        self._url = url.rstrip("/") + CHAT_PATH
        self._token = token
        self.name = model
        self._post = post
        self._timeouts = (connect_timeout, read_timeout)

    def __repr__(self) -> str:  # never show the token or the URL
        return f"HuggingFaceEndpoint(model={self.name!r})"

    def complete(
        self, system: str, user: str, schema: dict, temperature: float, max_tokens: int
    ) -> str:
        import requests

        post = self._post or requests.post
        body = request_body(self.name, system, user, schema, temperature, max_tokens)
        started = time.monotonic()

        def elapsed() -> int:
            return int((time.monotonic() - started) * 1000)

        response = None
        try:
            response = post(
                self._url,
                json=body,
                headers={"Authorization": f"Bearer {self._token}"},
                timeout=self._timeouts,
            )
        except Exception:  # timeout, refused connection, TLS: all mean "try later"
            pass
        # Raised outside the `except` blocks, so no original exception is kept as context.
        if response is None:
            raise EndpointUnavailable(None, elapsed())
        status = int(response.status_code)
        if status == 429 or status >= 500:
            raise EndpointUnavailable(status, elapsed())
        if status >= 400:
            raise EndpointRejected(status, elapsed())
        content = None
        try:
            content = response.json()["choices"][0]["message"]["content"]
        except Exception:
            pass
        if not isinstance(content, str):
            raise EndpointRejected(status, elapsed())
        return content


@dataclass
class Call:
    system: str
    user: str
    schema: dict
    temperature: float
    max_tokens: int

    @property
    def body(self) -> dict[str, Any]:
        """The body `HuggingFaceEndpoint` would send for this call (R-20 payload test)."""
        return request_body(
            FakeModel.name, self.system, self.user, self.schema, self.temperature, self.max_tokens
        )

    def text(self) -> str:
        return json.dumps(self.body, ensure_ascii=False)


@dataclass
class FakeModel:
    """For tests (R-22): records every call and answers with `mock_output.build` unless a
    scripted reply says otherwise. A reply is a string (returned) or an exception (raised).
    `during` runs before each answer, so a test can change the database mid-call."""

    name = "fake/model@test"
    calls: list[Call] = field(default_factory=list)
    replies: list[str | Exception] = field(default_factory=list)
    during: Callable[[Call], None] | None = None

    def complete(
        self, system: str, user: str, schema: dict, temperature: float, max_tokens: int
    ) -> str:
        call = Call(system, user, schema, temperature, max_tokens)
        self.calls.append(call)
        if self.during is not None:
            self.during(call)
        if self.replies:
            reply = self.replies.pop(0)
            if isinstance(reply, Exception):
                raise reply
            return reply
        return mock_output.build(system, user)
