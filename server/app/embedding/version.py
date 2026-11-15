"""Which model and rules produced a chunk (BAC-45 R-6, R-15a). Pure, no model libraries.

The sweep (R-9) compares stored chunks against `MODEL_VERSION` without loading the model.
"""

from .chunker import CHUNKER_VERSION

MODEL_ID = "intfloat/multilingual-e5-small"
MODEL_REVISION = "614241f622f53c4eeff9890bdc4f31cfecc418b3"
CENTRE_VERSION = "centre-1"
MODEL_VERSION = f"{MODEL_REVISION[:12]}|{CENTRE_VERSION}|{CHUNKER_VERSION}"
