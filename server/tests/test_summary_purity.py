"""BAC-17 R-23: the summary rules are plain code; only `endpoint.py` talks to the network."""

from pathlib import Path

from test_embedding_purity import FORBIDDEN, imported_roots

APP = Path(__file__).resolve().parents[1] / "app"


def test_summary_modules_import_no_io_except_the_endpoint():
    modules = sorted((APP / "summary").glob("*.py"))
    assert {p.name for p in modules} >= {
        "endpoint.py",
        "language.py",
        "limits.py",
        "mapping.py",
        "mock_output.py",
        "prompt.py",
        "segment.py",
        "validate.py",
    }
    for path in modules:
        if path.name == "endpoint.py":
            continue
        assert not imported_roots(path) & FORBIDDEN, path.name
        text = path.read_text(encoding="utf-8")
        for layer in ("..repo", "..jobs", "..db", "..api", "..services"):
            assert f"from {layer}" not in text, (path.name, layer)


def test_only_the_endpoint_imports_requests():
    users = [
        p.relative_to(APP).as_posix()
        for p in APP.rglob("*.py")
        if "requests" in imported_roots(p) or "import requests" in p.read_text(encoding="utf-8")
    ]
    assert [u for u in users if u.startswith("summary/")] == ["summary/endpoint.py"]
