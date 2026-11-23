"""The build-time model download matches the model the code expects (BAC-45 R-19)."""

import importlib.util
from pathlib import Path

from app.embedding import model, version

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "fetch_model.py"


def load_script():
    spec = importlib.util.spec_from_file_location("fetch_model", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_script_pins_the_same_model_and_files_as_the_code():
    script = load_script()
    assert script.MODEL_ID == version.MODEL_ID
    assert script.MODEL_REVISION == version.MODEL_REVISION
    assert set(script.FILES) == set(model.MODEL_FILES)
    for sha256, size in script.FILES.values():
        assert len(sha256) == 64 and size > 0
