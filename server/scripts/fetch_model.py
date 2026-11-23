"""Download the embedding model's files at image build time (BAC-45 R-19).

    python scripts/fetch_model.py /opt/topictrail/model

Fetches the pinned revision of intfloat/multilingual-e5-small from the Hugging Face Hub and
checks each file's SHA-256, so the build fails rather than ship different bytes. Runs only
in `docker build`; the running service never downloads anything (`HF_HUB_OFFLINE=1`).

Standalone on purpose (standard library only, no `app` import), so the Dockerfile can run
it before copying the code and the ~470 MB layer stays cached across code changes.
`tests/test_fetch_model.py` checks the constants against `app/embedding/`.
"""

import hashlib
import sys
import urllib.request
from pathlib import Path

MODEL_ID = "intfloat/multilingual-e5-small"
MODEL_REVISION = "614241f622f53c4eeff9890bdc4f31cfecc418b3"
# SHA-256 and size of each file at that revision (as published by the Hub, 2026-11-15).
FILES = {
    "onnx/model.onnx": (
        "ca456c06b3a9505ddfd9131408916dd79290368331e7d76bb621f1cba6bc8665",
        470268510,
    ),
    "onnx/tokenizer.json": (
        "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
        17082730,
    ),
}


def fetch(name: str, target: Path) -> None:
    sha256, size = FILES[name]
    url = f"https://huggingface.co/{MODEL_ID}/resolve/{MODEL_REVISION}/{name}"
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".part")
    digest = hashlib.sha256()
    with urllib.request.urlopen(url, timeout=60) as response, partial.open("wb") as out:
        while block := response.read(1 << 20):
            digest.update(block)
            out.write(block)
    if partial.stat().st_size != size or digest.hexdigest() != sha256:
        partial.unlink()
        raise SystemExit(f"{name}: size or SHA-256 does not match the pinned revision")
    partial.replace(target)
    print(f"{name}: {size} bytes, sha256 ok")


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: fetch_model.py <target directory>")
    directory = Path(sys.argv[1])
    for name in FILES:
        fetch(name, directory / name)


if __name__ == "__main__":
    main()
