"""The embedding model: intfloat/multilingual-e5-small on ONNX Runtime (BAC-45 R-6, R-18, R-19).

The only module that imports the model libraries. It owns everything model-specific:
the files, the tokenizer, e5's `passage: `/`query: ` prefixes, mean pooling, normalising and
the centre vector for the 1-bit copy. Files are read from `TOPICTRAIL_MODEL_DIR`, which the
Docker image fills at build time (`scripts/fetch_model.py`); nothing is downloaded at run time.
"""

import os
import threading
from importlib.resources import files
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

from . import vectors
from .errors import ModelUnavailableError
from .version import CENTRE_VERSION, MODEL_ID, MODEL_REVISION, MODEL_VERSION

MODEL_FILES = ("onnx/model.onnx", "onnx/tokenizer.json")
DIM = 384
MAX_TOKENS = 512
_PAD_ID = 1  # XLM-R <pad>


__all__ = [
    "CENTRE_VERSION",
    "MODEL_ID",
    "MODEL_REVISION",
    "E5Embedder",
    "ModelUnavailableError",
    "get_embedder",
    "load_centre",
]


def load_centre() -> np.ndarray:
    data = files("app.embedding").joinpath("e5_centre.f32").read_bytes()
    return vectors.from_bytes(data, DIM)


class E5Embedder:
    model_id = MODEL_ID
    dim = DIM

    def __init__(
        self, directory: Path, threads: int | None = None, *, with_centre: bool = True
    ) -> None:
        try:
            options = ort.SessionOptions()
            if threads:
                options.intra_op_num_threads = threads
            self._session = ort.InferenceSession(
                str(directory / MODEL_FILES[0]), options, providers=["CPUExecutionProvider"]
            )
            self._tokenizer = Tokenizer.from_file(str(directory / MODEL_FILES[1]))
            # A second copy for measuring and splitting text: it must see the whole text, so
            # it never truncates. Settings live on the object, so two copies stay thread-safe.
            self._span_tokenizer = Tokenizer.from_file(str(directory / MODEL_FILES[1]))
        except Exception as exc:  # file missing or corrupt; the message has no captured text
            raise ModelUnavailableError(
                f"cannot load the embedding model: {type(exc).__name__}"
            ) from None
        self._tokenizer.no_padding()
        self._tokenizer.enable_truncation(MAX_TOKENS)
        self._span_tokenizer.no_padding()
        self._span_tokenizer.no_truncation()
        self._inputs = {i.name for i in self._session.get_inputs()}
        # `scripts/compute_centre.py` builds the centre itself, so it can skip loading it.
        self.centre = load_centre() if with_centre else None

    model_version = MODEL_VERSION

    def token_spans(self, text: str) -> list[tuple[int, int]]:
        encoding = self._span_tokenizer.encode(text, add_special_tokens=False)
        return [span for span in encoding.offsets if span[1] > span[0]]

    def embed_passages(self, texts: list[str]) -> np.ndarray:
        """One L2-normalised vector per text, shape (len(texts), 384)."""
        # Strip: the ONNX tokenizer.json turns trailing whitespace into an extra "▁" token that
        # the reference (transformers) tokenizer drops (BAC-45 step 1). Chunks are clean anyway.
        return self._embed(["passage: " + t.strip() for t in texts])

    def embed_query(self, text: str) -> np.ndarray:
        """For BAC-56: e5 needs the `query: ` prefix on search text."""
        return self._embed(["query: " + text.strip()])[0]

    def _embed(self, texts: list[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, DIM), dtype=np.float32)
        ids = [e.ids for e in self._tokenizer.encode_batch(texts)]
        width = max(len(x) for x in ids)
        input_ids = np.full((len(ids), width), _PAD_ID, dtype=np.int64)
        mask = np.zeros((len(ids), width), dtype=np.int64)
        for row, x in enumerate(ids):
            input_ids[row, : len(x)] = x
            mask[row, : len(x)] = 1
        feed = {"input_ids": input_ids, "attention_mask": mask}
        if "token_type_ids" in self._inputs:
            feed["token_type_ids"] = np.zeros_like(input_ids)
        hidden = self._session.run(None, feed)[0]
        weights = mask[..., None].astype(np.float32)
        pooled = (hidden * weights).sum(axis=1) / weights.sum(axis=1)
        return (pooled / np.linalg.norm(pooled, axis=1, keepdims=True)).astype(np.float32)


_lock = threading.Lock()
_embedder: E5Embedder | None = None


def get_embedder() -> E5Embedder:
    """The process's embedder, loaded once, on first use (R-23 as changed by BAC-56 R-20):
    by the first embedding job or the first semantic search. List requests, `/health` and
    other routes never call this."""
    global _embedder
    with _lock:
        if _embedder is None:
            directory = os.environ.get("TOPICTRAIL_MODEL_DIR")
            if not directory:
                raise ModelUnavailableError("TOPICTRAIL_MODEL_DIR is not set")
            threads = int(os.environ.get("TOPICTRAIL_MODEL_THREADS", "0")) or None
            _embedder = E5Embedder(Path(directory), threads)
        return _embedder
