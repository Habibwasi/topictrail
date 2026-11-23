"""The rules in app/embedding are plain code (BAC-45 R-18, R-20)."""

import ast
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"
PURE = ["chunker.py", "vectors.py", "fingerprint.py", "errors.py", "version.py"]
FORBIDDEN = {
    "psycopg",
    "psycopg_pool",
    "fastapi",
    "onnxruntime",
    "tokenizers",
    "socket",
    "urllib",
    "httpx",
    "requests",
    "huggingface_hub",
}
MODEL_LIBRARIES = {"onnxruntime", "tokenizers", "huggingface_hub"}


def imported_roots(path: Path) -> set[str]:
    roots = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Import):
            roots |= {alias.name.split(".")[0] for alias in node.names}
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            roots.add(node.module.split(".")[0])
    return roots


def test_pure_modules_import_no_io_or_model_library():
    for name in PURE:
        assert not imported_roots(APP / "embedding" / name) & FORBIDDEN, name


def test_only_the_model_module_imports_the_model_libraries():
    allowed = {APP / "embedding" / "model.py"}
    for path in APP.rglob("*.py"):
        if path not in allowed:
            assert not imported_roots(path) & MODEL_LIBRARIES, path
