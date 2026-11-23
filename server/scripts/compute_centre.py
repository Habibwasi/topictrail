"""Compute `app/embedding/e5_centre.f32`, the centre vector for the 1-bit copy (BAC-45 R-15a).

The centre is the mean e5 passage embedding of a fixed set of synthetic texts (no captured
data). Run once per model or centre version, then commit the file and raise CENTRE_VERSION:

    TOPICTRAIL_MODEL_DIR=... python scripts/compute_centre.py
"""

import os
import random
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.embedding import model, vectors  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "app" / "embedding" / "e5_centre.f32"

TOPICS = [
    # English
    "Rust ownership",
    "sourdough bread",
    "Kubernetes networking",
    "the French Revolution",
    "linear regression",
    "climate tipping points",
    "React hooks",
    "marathon training",
    "PostgreSQL indexes",
    "black holes",
    "jazz harmony",
    "home insulation",
    "data privacy",
    "transformer models",
    "chess openings",
    "urban gardening",
    "Bayesian statistics",
    "the Roman Empire",
    "electric cars",
    "sleep science",
    "photosynthesis",
    "game theory",
    "stock market basics",
    "watercolour painting",
    "Japanese grammar",
    "volcanoes",
    # Danish
    "rugbrød",
    "dansk grundlov",
    "vindmøller",
    "cykelpendling",
    "vikingetiden",
    "pensionsopsparing",
    "fodboldtaktik",
    "boligpriser",
    "kunstig intelligens",
    "studieteknik",
    "klimaplan",
    "H.C. Andersen",
    "maskinlæring",
    "sundhed og søvn",
    "elbiler",
    "programmering i Python",
    "nordisk mad",
    "demokrati",
    "energipriser",
    "folkeskolen",
]
TEMPLATES = [
    "{t} explained",
    "A beginner's guide to {t}",
    "Why {t} matters",
    "How {t} really works",
    "The history of {t}",
    "{t} in 15 minutes",
    "Common mistakes with {t}",
    "{t} forklaret",
    "En guide til {t}",
    "Sådan virker {t}",
    "Historien om {t}",
    "In this video we look at {t} from first principles and compare common approaches.",
    "I denne video ser vi nærmere på {t} og sammenligner forskellige tilgange.",
]


def texts() -> list[str]:
    rnd = random.Random(15)
    return [rnd.choice(TEMPLATES).format(t=topic) for topic in TOPICS for _ in range(8)]


def main() -> None:
    directory = Path(os.environ["TOPICTRAIL_MODEL_DIR"])
    embedder = model.E5Embedder(directory, with_centre=False)
    batch = texts()
    vecs = np.vstack([embedder.embed_passages(batch[i : i + 16]) for i in range(0, len(batch), 16)])
    centre = vecs.mean(axis=0)
    OUT.write_bytes(vectors.to_bytes(centre, model.DIM))
    print(f"{len(batch)} texts; centre norm {np.linalg.norm(centre):.3f}; wrote {OUT.name}")


if __name__ == "__main__":
    main()
