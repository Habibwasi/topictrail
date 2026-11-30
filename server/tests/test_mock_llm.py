"""BAC-58 R-21: the mock endpoint answers like ours, and the real client accepts it."""

import importlib.util
import threading
from pathlib import Path

import pytest

from app.summary import endpoint, prompt, validate

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "mock_llm.py"
spec = importlib.util.spec_from_file_location("mock_llm", SCRIPT)
mock_llm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mock_llm)


@pytest.fixture
def start():
    servers = []

    def run(mode="valid", cold=2):
        server = mock_llm.serve("127.0.0.1", 0, mode, cold)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        servers.append(server)
        url = f"http://127.0.0.1:{server.server_address[1]}"
        return endpoint.HuggingFaceEndpoint(url, "token", "mock/model", allow_insecure=True)

    yield run
    for server in servers:
        server.shutdown()


SOURCES = [prompt.Source(f"S{n}", f"Title {n}", "Some text") for n in (1, 2, 3)]
CHECKS = {
    s.label: validate.SourceCheck(prompt.source_text(s), False, s.description) for s in SOURCES
}


def test_answers_pass_the_checks(start):
    client = start()
    raw = client.complete(
        prompt.segment_system("en", 2, 6),
        prompt.segment_user("t", SOURCES),
        prompt.segment_schema(2, 6),
        0.2,
        100,
    )
    validate.check_segment(raw, CHECKS, min_sections=2, max_sections=6)
    raw = client.complete(
        prompt.overview_system("en"),
        prompt.overview_user("t", [("h", "b")]),
        prompt.OVERVIEW_SCHEMA,
        0.2,
        100,
    )
    validate.check_overview(raw, ["Title 1"])


def test_modes(start):
    args = (prompt.segment_system("en", 1, 2), prompt.segment_user("t", SOURCES), {}, 0.2, 10)
    with pytest.raises(validate.InvalidOutput):
        validate.check_segment(
            start("invalid").complete(*args), CHECKS, min_sections=1, max_sections=2
        )
    cold = start("cold", 2)
    for _ in range(2):
        with pytest.raises(endpoint.EndpointUnavailable) as err:
            cold.complete(*args)
        assert err.value.status == 503
    cold.complete(*args)
    with pytest.raises(endpoint.EndpointUnavailable) as err:
        start("error").complete(*args)
    assert err.value.status == 500
