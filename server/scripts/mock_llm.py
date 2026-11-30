"""A mock of our Hugging Face endpoint for Docker and manual tests (BAC-58 R-21).

Serves the OpenAI-compatible `POST /v1/chat/completions` with the standard library only. Its
answer comes from `app.summary.mock_output`, the same builder the tests' `FakeModel` uses, so
every answer passes the server's checks. It never logs a request body.

    python scripts/mock_llm.py [--host 0.0.0.0] [--port 8080]

`MOCK_LLM_MODE` changes the answers so the retry paths can be tried by hand:
- `invalid`: content that isn't JSON (the job retries once, then fails);
- `cold`: `503` for the first `MOCK_LLM_COLD_CALLS` calls (default 2), as while waking up;
- `error`: `500` for every call.
"""

import argparse
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.summary import mock_output  # noqa: E402

PATH = "/v1/chat/completions"


def make_handler(mode: str, cold_calls: int) -> type[BaseHTTPRequestHandler]:
    lock = threading.Lock()
    calls = {"n": 0}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:  # noqa: N802
            if self.path != PATH:
                self._send(404, {"error": "not found"})
                return
            length = int(self.headers.get("Content-Length") or 0)
            try:
                body = json.loads(self.rfile.read(length))
                messages = {m["role"]: m["content"] for m in body["messages"]}
                system, user = messages["system"], messages["user"]
            except (ValueError, KeyError, TypeError):
                self._send(400, {"error": "bad request"})
                return
            with lock:
                calls["n"] += 1
                n = calls["n"]
            if mode == "error":
                self._send(500, {"error": "mock error"})
            elif mode == "cold" and n <= cold_calls:
                self._send(503, {"error": "mock endpoint is waking up"})
            else:
                content = "not json" if mode == "invalid" else mock_output.build(system, user)
                self._send(
                    200, {"choices": [{"message": {"role": "assistant", "content": content}}]}
                )

        def _send(self, status: int, payload: dict) -> None:
            data = json.dumps(payload).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, format: str, *args: object) -> None:  # noqa: A002
            pass  # no request lines: they would be harmless, but keep the rule simple

    return Handler


def serve(host: str, port: int, mode: str, cold_calls: int) -> ThreadingHTTPServer:
    return ThreadingHTTPServer((host, port), make_handler(mode, cold_calls))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    mode = os.environ.get("MOCK_LLM_MODE", "valid")
    cold = int(os.environ.get("MOCK_LLM_COLD_CALLS", "2"))
    server = serve(args.host, args.port, mode, cold)
    print(f"mock-llm on {args.host}:{args.port} mode={mode}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
