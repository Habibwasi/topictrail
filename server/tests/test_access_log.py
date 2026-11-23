"""The access log never records query strings, headers or bodies (BAC-54 R-15).

Search text travels in the query string (`GET /v1/items?q=…`), and the access log goes to
Cloud Logging. The end-to-end test starts a real uvicorn with the container's
`logging.json` in a subprocess, so it checks the lines uvicorn itself produces.
"""

import logging
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from app.access_log import AccessFormatter

SERVER = Path(__file__).resolve().parents[1]

SERVE = """
import sys, uvicorn
from fastapi import FastAPI, Request
app = FastAPI()
@app.api_route("/v1/{rest:path}", methods=["GET", "POST"])
async def anything(rest: str, request: Request):
    await request.body()
    return {"ok": True}
uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]), log_config="logging.json")
"""


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _request(url: str, data: bytes | None = None, headers: dict[str, str] | None = None) -> None:
    req = urllib.request.Request(url, data=data, headers=headers or {})
    with urllib.request.urlopen(req, timeout=5) as resp:
        resp.read()


def _serve_and_log(requests: list[tuple[str, bytes | None, dict[str, str]]]) -> str:
    port = _free_port()
    base = f"http://127.0.0.1:{port}"
    proc = subprocess.Popen(
        [sys.executable, "-u", "-c", SERVE, str(port)],
        cwd=SERVER,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        deadline = time.monotonic() + 20
        while True:
            try:
                _request(f"{base}/v1/ready")
                break
            except (urllib.error.URLError, ConnectionError):
                if time.monotonic() > deadline or proc.poll() is not None:
                    raise AssertionError("server did not start") from None
                time.sleep(0.1)
        for path, body, headers in requests:
            _request(base + path, body, headers)
        time.sleep(0.3)  # let the last access line reach the pipe
    finally:
        proc.terminate()
        out, _ = proc.communicate(timeout=10)
    return out


def test_query_string_headers_and_body_never_reach_the_log():
    out = _serve_and_log(
        [
            ("/v1/items?q=zebrafinch+secret&limit=5", None, {"Authorization": "Bearer tok123"}),
            (
                "/v1/sync/items",
                b'{"title": "Private diary entry"}',
                {"Content-Type": "application/json"},
            ),
        ]
    )
    lines = [line for line in out.splitlines() if "/v1/items" in line or "/v1/sync" in line]
    assert lines == ["INFO:     GET /v1/items 200", "INFO:     POST /v1/sync/items 200"]
    for secret in ("zebrafinch", "secret", "limit", "?", "tok123", "Private diary", "127.0.0.1"):
        assert secret not in out


def _record(args: object) -> logging.LogRecord:
    return logging.LogRecord(
        "uvicorn.access", logging.INFO, __file__, 1, '%s - "%s %s HTTP/%s" %d', args, None
    )


def test_formatter_strips_the_query_and_the_client_address():
    fmt = AccessFormatter(use_colors=False)
    line = fmt.format(_record(("10.0.0.1:5000", "GET", "/v1/items?q=x", "1.1", 404)))
    assert line == "INFO:     GET /v1/items 404"


def test_unexpected_record_shape_logs_no_arguments():
    # If uvicorn ever changes its access call, fail closed rather than print raw arguments.
    fmt = AccessFormatter(use_colors=False)
    line = fmt.format(_record(("GET", "/v1/items?q=leak")))
    assert "leak" not in line
    assert line == "INFO:     access line in an unexpected format (not logged)"


def test_formatter_does_not_change_the_record_for_other_handlers():
    record = _record(("10.0.0.1:5000", "GET", "/v1/items?q=x", "1.1", 200))
    AccessFormatter(use_colors=False).format(record)
    assert record.args == ("10.0.0.1:5000", "GET", "/v1/items?q=x", "1.1", 200)
