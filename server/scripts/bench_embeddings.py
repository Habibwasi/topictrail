"""Throughput of the embed job's own work on this CPU (BAC-45 R-26, plan step 9).

    TOPICTRAIL_MODEL_DIR=<folder> python scripts/bench_embeddings.py [--items 200] [--threads N]

Per item it does what `embed_item` does between reading and writing: decrypt the title and
description, chunk, fingerprint, embed and encrypt the chunks. The two database round trips
are left out (measure them in Docker, manual check M1). Items are synthetic: English and
Danish titles with descriptions of 0–1,500 characters, deterministic (seed 45).
"""

import argparse
import os
import platform
import random
import statistics
import sys
import tempfile
import time
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.crypto import LocalKeyEncryptionKeys, open_user, provision_user  # noqa: E402
from app.embedding import fingerprint  # noqa: E402
from app.embedding.chunker import chunk_item  # noqa: E402
from app.embedding.model import E5Embedder  # noqa: E402
from app.jobs.embed_item import _seal  # noqa: E402
from app.repo.chunks import StoredChunk  # noqa: E402

WORDS = (
    "rust ownership borrow checker sourdough starter kubernetes networking revolution "
    "regression climate tipping react hooks marathon training index black hole jazz harmony "
    "insulation privacy transformer chess opening garden bayesian empire electric sleep "
    "rugbrød grundlov vindmøller cykel vikinger pension fodbold bolig kunstig intelligens "
    "studieteknik klimaplan maskinlæring sundhed søvn energi folkeskole demokrati"
).split()


def items(n: int, rnd: random.Random) -> list[tuple[str, str | None]]:
    result = []
    for _ in range(n):
        title = " ".join(rnd.choice(WORDS) for _ in range(rnd.randint(4, 12))).capitalize()
        length = rnd.choice([0, 200, 600, 1500])
        words: list[str] = []
        while sum(len(w) + 1 for w in words) < length:
            words.append(rnd.choice(WORDS) + ("." if rnd.random() < 0.08 else ""))
        result.append((title, " ".join(words) or None))
    return result


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--items", type=int, default=200)
    parser.add_argument("--threads", type=int, default=0)
    args = parser.parse_args()

    embedder = E5Embedder(Path(os.environ["TOPICTRAIL_MODEL_DIR"]), args.threads or None)
    with tempfile.TemporaryDirectory() as keys:
        kek = LocalKeyEncryptionKeys(keys)
        user_id = uuid.uuid4()
        key_name, wrapped = provision_user(kek, user_id)
        cipher = open_user(kek, user_id, key_name, wrapped)
        rnd = random.Random(45)
        stored = []
        for title, description in items(args.items, rnd):
            item_id = uuid.uuid4()
            enc = [
                cipher.encrypt_str(value, table="content_items", row_id=item_id, field=field)
                for value, field in ((title, "title"), (description, "description"))
            ]
            stored.append((item_id, enc))

        embedder.embed_passages(["warm-up"])
        per_item, chunk_counts = [], []
        started = time.perf_counter()
        for item_id, (title_ct, description_ct) in stored:
            t0 = time.perf_counter()
            title = cipher.decrypt_str(
                title_ct, table="content_items", row_id=item_id, field="title"
            )
            description = cipher.decrypt_str(
                description_ct, table="content_items", row_id=item_id, field="description"
            )
            pieces = chunk_item(title, description, embedder.token_spans)
            wanted = [
                StoredChunk(
                    c.position,
                    fingerprint.compute(cipher.mac, c.origin, c.text),
                    embedder.model_version,
                )
                for c in pieces
            ]
            matrix = embedder.embed_passages([c.text for c in pieces])
            _seal(cipher, embedder, pieces, wanted, matrix)
            per_item.append(time.perf_counter() - t0)
            chunk_counts.append(len(pieces))
        elapsed = time.perf_counter() - started

    print(f"machine: {platform.processor() or platform.machine()}, {os.cpu_count()} logical CPUs")
    print(f"threads: {args.threads or 'all'}; items: {args.items}")
    print(f"chunks per item: mean {statistics.mean(chunk_counts):.2f}, max {max(chunk_counts)}")
    print(f"throughput: {args.items / elapsed * 60:.0f} items/min")
    median = statistics.median(per_item) * 1000
    p95 = statistics.quantiles(per_item, n=20)[18] * 1000
    print(f"per item: median {median:.0f} ms, p95 {p95:.0f} ms")


if __name__ == "__main__":
    main()
