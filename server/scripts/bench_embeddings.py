"""Throughput of the embed job on this CPU (BAC-45 R-26, plan step 9).

    TOPICTRAIL_MODEL_DIR=<folder> python scripts/bench_embeddings.py [--items 200] [--threads N]
    DATABASE_URL=<url> ... python scripts/bench_embeddings.py --database [--items 200]

Without `--database` it does what `embed_item` does between reading and writing: decrypt the
title and description, chunk, fingerprint, embed and encrypt the chunks; no database.
With `--database` it runs the real `embed_item.run` per item against PostgreSQL, so both
round trips (read, then lock and write) are included. It creates one synthetic user with
throw-away local keys, inserts the items, and deletes the user (and so its items and chunks)
at the end. Run it inside the api container, e.g. against the Compose database.
Items are synthetic: English and Danish titles with descriptions of 0–1,500 characters,
deterministic (seed 45).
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
from datetime import UTC, datetime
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


def report(args: argparse.Namespace, per_item: list[float], chunks: list[int], elapsed: float):
    print(f"machine: {platform.processor() or platform.machine()}, {os.cpu_count()} logical CPUs")
    mode = "full job with database" if args.database else "job's own work, no database"
    print(f"mode: {mode}; threads: {args.threads or 'all'}; items: {args.items}")
    print(f"chunks per item: mean {statistics.mean(chunks):.2f}, max {max(chunks)}")
    print(f"throughput: {args.items / elapsed * 60:.0f} items/min")
    median = statistics.median(per_item) * 1000
    p95 = statistics.quantiles(per_item, n=20)[18] * 1000
    print(f"per item: median {median:.0f} ms, p95 {p95:.0f} ms")


def with_database(args: argparse.Namespace, embedder: E5Embedder) -> None:
    """Time the real job, both database round trips included."""
    from app import db
    from app.jobs import embed_item
    from app.repo import items as items_repo
    from app.repo import users as users_repo

    pool = db.open_pool()
    if pool is None:
        sys.exit("--database needs DATABASE_URL")
    with tempfile.TemporaryDirectory() as keys:
        kek = LocalKeyEncryptionKeys(keys)
        user_id = uuid.uuid4()
        key_name, wrapped = provision_user(kek, user_id)
        cipher = open_user(kek, user_id, key_name, wrapped)
        item_ids = []
        with pool.connection() as conn, conn.transaction():
            users_repo.insert_user(
                conn, user_id, f"bench-{user_id}@example.test", "bench://topictrail",
                str(user_id), wrapped, key_name,
            )  # fmt: skip
            for n, (title, description) in enumerate(items(args.items, random.Random(45))):
                item_id = uuid.uuid4()

                def seal(value: str | None, field: str, item_id: uuid.UUID = item_id):
                    return cipher.encrypt_str(
                        value, table="content_items", row_id=item_id, field=field
                    )

                items_repo.insert_item(
                    conn,
                    user_id,
                    items_repo.NewItem(
                        id=item_id,
                        client_item_id=uuid.uuid4(),
                        platform="WEB",
                        platform_item_id=None,
                        url_hash=os.urandom(32),
                        source_url=seal(f"https://example.test/bench/{n}", "source_url"),
                        title=seal(title, "title"),
                        description=seal(description, "description"),
                        content_type="ARTICLE",
                        engagement_score=0.5,
                        captured_at=datetime.now(UTC),
                    ),
                )
                item_ids.append(item_id)
        try:
            embedder.embed_passages(["warm-up"])
            per_item, outcomes = [], []
            started = time.perf_counter()
            for item_id in item_ids:
                t0 = time.perf_counter()
                outcomes.append(
                    embed_item.run(pool.connection, kek, lambda: embedder, user_id, item_id)
                )
                per_item.append(time.perf_counter() - t0)
            elapsed = time.perf_counter() - started
            with pool.connection() as conn:
                counts = [
                    row[0]
                    for row in conn.execute(
                        "SELECT count(*) FROM content_chunks WHERE user_id = %s "
                        "GROUP BY content_item_id",
                        (user_id,),
                    )
                ]
        finally:
            with pool.connection() as conn:
                conn.execute("DELETE FROM users WHERE id = %s", (user_id,))
    if any(o is not embed_item.Outcome.DONE for o in outcomes) or len(counts) != args.items:
        sys.exit(f"not every job stored its chunks: {len(counts)} of {args.items} items")
    report(args, per_item, counts, elapsed)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--items", type=int, default=200)
    parser.add_argument("--threads", type=int, default=0)
    parser.add_argument("--database", action="store_true", help="run the real job on PostgreSQL")
    args = parser.parse_args()

    embedder = E5Embedder(Path(os.environ["TOPICTRAIL_MODEL_DIR"]), args.threads or None)
    if args.database:
        with_database(args, embedder)
        return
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

    report(args, per_item, chunk_counts, elapsed)


if __name__ == "__main__":
    main()
