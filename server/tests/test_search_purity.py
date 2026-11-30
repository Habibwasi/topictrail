"""BAC-56 R-18, R-20: the ranking helpers are plain code, and only the model module loads
the model libraries (the BAC-45 check in test_embedding_purity.py covers the second for all
of `app/`, search included)."""

from pathlib import Path

from test_embedding_purity import FORBIDDEN, MODEL_LIBRARIES, imported_roots

APP = Path(__file__).resolve().parents[1] / "app"


def test_search_helpers_import_no_io_or_model_library() -> None:
    modules = sorted((APP / "search").glob("*.py"))
    assert {p.name for p in modules} >= {
        "__init__.py",
        "hamming.py",
        "keyword.py",
        "rank.py",
        "snippet.py",
    }
    for path in modules:
        assert not imported_roots(path) & FORBIDDEN, path.name


def test_search_service_does_not_import_the_model_at_module_level() -> None:
    """`load_model` imports it inside the function, so list requests never load it."""
    import ast

    source = (APP / "services" / "search_service.py").read_text(encoding="utf-8")
    top_level = {
        node.module
        for node in ast.parse(source).body
        if isinstance(node, ast.ImportFrom) and node.module
    }
    assert "embedding.model" not in top_level
    assert not imported_roots(APP / "services" / "search_service.py") & MODEL_LIBRARIES
