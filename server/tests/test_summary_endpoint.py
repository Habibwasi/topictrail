"""BAC-58 R-16 to R-20 (plan step 4): the endpoint client, against a local test server."""

import json
import logging
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

from app.summary import endpoint

TOKEN = "hf_SECRET_TOKEN_VALUE"
SYSTEM = "system text"
USER = "<topic>CAPTURED-MARKER</topic>"


class Server:
    """Answers each POST with the next (status, body) and records what it got."""

    def __init__(self) -> None:
        self.replies: list[tuple[int, str]] = []
        self.got: list[tuple[str, dict, dict]] = []
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):  # noqa: N802
                length = int(self.headers["Content-Length"])
                outer.got.append(
                    (self.path, dict(self.headers), json.loads(self.rfile.read(length)))
                )
                status, body = outer.replies.pop(0) if outer.replies else (200, _ok("{}"))
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(body.encode())

            def log_message(self, *args):
                pass

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def close(self) -> None:
        self.httpd.shutdown()


def _ok(content: str) -> str:
    return json.dumps({"choices": [{"message": {"content": content}}]})


@pytest.fixture
def server():
    s = Server()
    yield s
    s.close()


def _client(url, **kw):
    return endpoint.HuggingFaceEndpoint(url, TOKEN, "org/model@rev", allow_insecure=True, **kw)


def test_request_body_has_only_the_allowed_fields(server):
    server.replies.append((200, _ok('{"overview": "x"}')))
    out = _client(server.url).complete(SYSTEM, USER, {"type": "object"}, 0.2, 100)
    assert out == '{"overview": "x"}'
    path, headers, body = server.got[0]
    assert path == "/v1/chat/completions"
    assert headers["Authorization"] == f"Bearer {TOKEN}"
    assert set(body) == {"model", "messages", "response_format", "temperature", "max_tokens"}
    assert body["messages"] == [
        {"role": "system", "content": SYSTEM},
        {"role": "user", "content": USER},
    ]
    assert body["response_format"]["json_schema"]["schema"] == {"type": "object"}
    assert (body["model"], body["temperature"], body["max_tokens"]) == ("org/model@rev", 0.2, 100)


@pytest.mark.parametrize(
    ("status", "error"),
    [
        (429, endpoint.EndpointUnavailable),
        (500, endpoint.EndpointUnavailable),
        (503, endpoint.EndpointUnavailable),
        (400, endpoint.EndpointRejected),
        (401, endpoint.EndpointRejected),
        (422, endpoint.EndpointRejected),
    ],
)
def test_statuses_map_to_the_two_errors_and_leak_nothing(server, status, error, caplog):
    body = json.dumps({"error": f"echo {USER} {TOKEN}"})
    server.replies.append((status, body))
    caplog.set_level(logging.INFO)  # production level (logging.json)
    with pytest.raises(error) as err:
        _client(server.url + "/secret-path?q=1").complete(SYSTEM, USER, {}, 0.2, 10)
    _assert_no_leak(err.value, caplog)
    assert err.value.status == status


def test_unreadable_response_is_rejected(server):
    server.replies.append((200, "not json"))
    with pytest.raises(endpoint.EndpointRejected):
        _client(server.url).complete(SYSTEM, USER, {}, 0.2, 10)


def test_timeout_and_refused_connection_are_unavailable(caplog):
    def slow(*args, **kwargs):
        import requests

        raise requests.Timeout(f"read timed out for {args[0]} body {kwargs['json']}")

    with pytest.raises(endpoint.EndpointUnavailable) as err:
        _client("http://localhost:9", post=slow).complete(SYSTEM, USER, {}, 0.2, 10)
    _assert_no_leak(err.value, caplog)
    with pytest.raises(endpoint.EndpointUnavailable) as err:
        _client("http://127.0.0.1:9", connect_timeout=0.5).complete(SYSTEM, USER, {}, 0.2, 10)
    _assert_no_leak(err.value, caplog)


def _assert_no_leak(exc, caplog):
    texts = [str(exc), repr(exc), *map(str, exc.args), caplog.text]
    assert exc.__cause__ is None and exc.__context__ is None
    for text in texts:
        for secret in (TOKEN, "CAPTURED-MARKER", "secret-path", "q=1", SYSTEM):
            assert secret not in text


@pytest.mark.parametrize(
    ("url", "insecure", "ok"),
    [
        ("https://x.eu-west-1.aws.endpoints.huggingface.cloud", False, True),
        ("http://x.endpoints.huggingface.cloud", True, False),
        ("http://localhost:8080", False, False),
        ("http://localhost:8080", True, True),
        ("http://mock-llm:8080", True, True),
        ("http://127.0.0.1:8080", True, True),
        ("ftp://localhost", True, False),
    ],
)
def test_url_rules(url, insecure, ok):
    if ok:
        endpoint.check_url(url, allow_insecure=insecure)
    else:
        with pytest.raises(ValueError):
            endpoint.check_url(url, allow_insecure=insecure)


def test_missing_token_is_refused_and_repr_hides_secrets():
    with pytest.raises(ValueError):
        endpoint.HuggingFaceEndpoint("https://x.example.com", "", "m")
    client = endpoint.HuggingFaceEndpoint("https://x.example.com/p", TOKEN, "m")
    assert TOKEN not in repr(client) and "x.example.com" not in repr(client)


def test_only_one_real_model_implementation():
    """R-16: nothing outside `endpoint.py` defines a `complete` that sends anything."""
    app = Path(__file__).resolve().parents[1] / "app"
    hits = [p for p in app.rglob("*.py") if "def complete(" in p.read_text(encoding="utf-8")]
    assert [p.name for p in hits] == ["endpoint.py"]
