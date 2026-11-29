"""The grouping, naming and matching rules (BAC-57 R-4, R-8 to R-11, R-14 to R-16). Pure.

Hand-built vectors: three tight clusters of ten and three scattered points, so the expected
grouping is known without the real model (R-26).
"""

import ast
import hashlib
import hmac
import importlib.util
import subprocess
import sys
import uuid
from pathlib import Path

import numpy as np
import pytest

from app.topics import bertopic, fingerprint, kmeans, matching, naming, vectors
from app.topics.grouping import build
from app.topics.version import NAME_MAX

APP = Path(__file__).resolve().parents[1] / "app"


def ids(n: int, prefix: int) -> list[uuid.UUID]:
    return [uuid.UUID(int=(prefix << 64) + i) for i in range(n)]


def clustered(seed: int = 3, outliers: int = 3):
    """Three clusters of 10 (cosine ~0.86 within, ~0 between) plus scattered points."""
    rng = np.random.default_rng(seed)
    centres = np.eye(384)[:3]
    rows, labels = [], []
    for c in range(3):
        for _ in range(10):
            rows.append(centres[c] + rng.normal(scale=0.4 / np.sqrt(384), size=384))
            labels.append(c)
    for _ in range(outliers):
        rows.append(rng.normal(size=384))
        labels.append(-1)
    matrix = np.vstack(rows)
    matrix /= np.linalg.norm(matrix, axis=1, keepdims=True)
    return ids(len(rows), 1), matrix.astype(np.float32), labels


def sets(grouping):
    return sorted((c.item_ids for c in grouping.clusters), key=min)


def truth(item_ids, labels):
    return sorted(
        (
            frozenset(i for i, lab in zip(item_ids, labels, strict=True) if lab == c)
            for c in range(3)
        ),
        key=min,
    )


# --- R-4 item vectors ---


def test_item_vector_is_the_normalised_mean_of_its_chunks():
    a, b = ids(2, 9)
    e0, e1 = np.eye(384)[0], np.eye(384)[1]
    got_ids, matrix = vectors.item_vectors([(b, e0), (a, e0), (a, e1)])
    assert got_ids == [a, b]  # sorted by ID, whatever the row order
    assert np.allclose(matrix[0][:2], [0.70710677, 0.70710677])
    assert np.allclose(matrix[1][:1], [1.0])
    assert vectors.item_vectors([])[0] == []


# --- R-8 k-means ---


def test_kmeans_finds_the_three_clusters_and_assigns_everything():
    item_ids, matrix, labels = clustered(outliers=0)
    grouping = kmeans.group(item_ids, matrix)
    assert sets(grouping) == truth(item_ids, labels)
    assert grouping.unassigned == ()
    assert all(0.0 <= s <= 1.0 for c in grouping.clusters for _, s in c.members)


def test_kmeans_k_range_follows_the_item_count():
    assert list(kmeans.k_range(10)) == [2]
    assert list(kmeans.k_range(9)) == []
    assert list(kmeans.k_range(1000))[-1] == 20


def test_kmeans_puts_too_few_items_in_one_cluster():
    item_ids, matrix, _ = clustered(outliers=0)
    grouping = kmeans.group(item_ids[:6], matrix[:6])
    assert len(grouping.clusters) == 1 and len(grouping.clusters[0].members) == 6


# --- R-9, R-16 BERTopic ---


def test_bertopic_finds_the_clusters():
    """The three clusters come out whole and unmerged. UMAP may pull a scattered point into
    its nearest cluster (seen in step 3), so a scattered point is either there or an
    outlier, never a cluster of its own."""
    item_ids, matrix, labels = clustered()
    grouping = bertopic.group(item_ids, matrix)
    found = sets(grouping)
    assert len(found) == 3
    for expected in truth(item_ids, labels):
        assert any(expected <= cluster for cluster in found)
    scattered = {i for i, lab in zip(item_ids, labels, strict=True) if lab < 0}
    assert set().union(*found) | set(grouping.unassigned) == set(item_ids)
    assert set(grouping.unassigned) <= scattered
    assert all(0.0 <= s <= 1.0 for c in grouping.clusters for _, s in c.members)


def test_a_scattered_crowd_doesnt_contaminate_the_clusters():
    """R-16: 30 random points beside the 3 clusters. Whether HDBSCAN leaves them out or
    groups them (it groups them once the vectors are centred), each true cluster stays in
    a cluster of its own with no other true cluster's items. Outliers on realistic data:
    10.5 % of the step 7 set (validation §4.2)."""
    item_ids, matrix, labels = clustered(outliers=30)
    grouping = bertopic.group(item_ids, matrix)
    label = dict(zip(item_ids, labels, strict=True))
    for expected in truth(item_ids, labels):
        (home,) = [c for c in sets(grouping) if c & expected]
        assert expected <= home
        assert {label[i] for i in home} - {-1} == {label[next(iter(expected))]}


def test_bertopic_centres_the_vectors_so_a_shared_direction_doesnt_matter():
    """R-9 (2026-11-28): a large direction common to every vector, like e5's, is removed."""
    item_ids, matrix, _ = clustered(outliers=0)
    shared = np.zeros(384, dtype=np.float32)
    shared[383] = 5.0
    shifted = matrix + shared
    shifted /= np.linalg.norm(shifted, axis=1, keepdims=True)
    centred = bertopic.centre(shifted)
    assert np.allclose(np.linalg.norm(centred, axis=1), 1.0, atol=1e-5)
    assert abs(float(centred.mean(axis=0) @ np.eye(384)[383])) < 1e-3
    assert sets(bertopic.group(item_ids, shifted)) == sets(bertopic.group(item_ids, matrix))


@pytest.mark.parametrize("algorithm", ["kmeans", "bertopic"])
def test_same_input_gives_the_same_grouping(algorithm):
    item_ids, matrix, _ = clustered()

    def run():
        if algorithm == "kmeans":
            return kmeans.group(item_ids, matrix)
        return bertopic.group(item_ids, matrix)

    assert run() == run()


def test_build_orders_clusters_and_members():
    a, b, c, d = ids(4, 5)
    grouping = build([a, b, c, d], [1, 0, 0, -1], [0.9, 0.2, 0.7, 0.0])
    assert [len(cl.members) for cl in grouping.clusters] == [2, 1]
    assert [m[0] for m in grouping.clusters[0].members] == [c, b]
    assert grouping.unassigned == (d,)


# --- R-10 names ---


def test_names_use_distinctive_terms_without_stop_words_or_numbers():
    rust = [
        "Rust borrow checker explained",
        "Rust ownership and the borrow checker",
        "Learning Rust: ownership, borrowing and lifetimes in 2024",
    ]
    bread = [
        "Sourdough bread for beginners",
        "Det bedste surdejsbrød: sourdough starter og bread",
        "How to feed a sourdough starter",
    ]
    rust_name, bread_name = naming.name_all([rust, bread])
    assert len(rust_name.split(naming.SEPARATOR)) == 3
    assert "rust" in rust_name and "borrow" in rust_name
    assert "sourdough" in bread_name
    words = {w for name in (rust_name, bread_name) for w in name.replace("·", " ").split()}
    assert not words & {"and", "the", "og", "det", "for", "how", "2024"}


def test_terms_drop_short_words_numbers_and_stop_words():
    assert naming.terms("The 3 big Kubernetes pods og ingress") == [
        "big",
        "kubernetes",
        "pods",
        "ingress",
        "big kubernetes",
        "kubernetes pods",
    ]


def test_a_long_name_is_cut_at_a_term_boundary():
    words = ["a" * 45 + s for s in ("x", "y", "z")]
    (name,) = naming.name_all([[" og ".join(words)]])
    assert len(name) <= NAME_MAX
    assert name.count(naming.SEPARATOR) == 1  # the third term didn't fit


def test_a_topic_without_terms_is_untitled():
    assert naming.name_all([["the and og"]]) == ["untitled"]


# --- R-14 matching ---


def test_matching_keeps_ids_by_overlap():
    t1, t2, t3 = ids(3, 7)
    m = ids(30, 8)
    old = {t1: frozenset(m[:10]), t2: frozenset(m[10:20]), t3: frozenset(m[20:30])}
    same = [frozenset(m[:10]), frozenset(m[10:20]), frozenset(m[20:30])]
    assert matching.match(old, same) == [t1, t2, t3]
    grown = [frozenset(m[:10]) | {uuid.uuid4()}]  # Jaccard 10/11
    assert matching.match(old, grown) == [t1]
    weak = [frozenset(m[:4]) | {uuid.uuid4() for _ in range(6)}]  # Jaccard 4/16 < 0.5
    assert matching.match(old, weak) == [None]


def test_a_split_keeps_the_id_on_the_larger_part_and_ids_are_used_once():
    t1 = ids(1, 7)[0]
    m = ids(10, 8)
    old = {t1: frozenset(m)}
    assert matching.match(old, [frozenset(m[:3]), frozenset(m[3:])]) == [None, t1]
    assert matching.match(old, [frozenset(m), frozenset(m)]) == [t1, None]


# --- R-15 fingerprint ---


def mac(data: bytes) -> bytes:
    return hmac.new(b"k", data, hashlib.sha256).digest()


def test_fingerprint_changes_with_any_input_and_ignores_order():
    a, b = ids(2, 4)
    base = {"algorithm": "bertopic", "topics_version": "t1", "model_version": "m1"}
    fp = fingerprint.compute(mac, {a: ["x"], b: ["y"]}, **base)
    assert fingerprint.compute(mac, {b: ["y"], a: ["x"]}, **base) == fp
    changed = [
        fingerprint.compute(mac, {a: ["x"]}, **base),
        fingerprint.compute(mac, {a: ["x"], b: ["z"]}, **base),
        fingerprint.compute(mac, {a: ["x"], b: ["y"]}, **{**base, "algorithm": "kmeans"}),
        fingerprint.compute(mac, {a: ["x"], b: ["y"]}, **{**base, "topics_version": "t2"}),
        fingerprint.compute(mac, {a: ["x"], b: ["y"]}, **{**base, "model_version": "m2"}),
    ]
    assert fp not in changed and len(set(changed)) == len(changed)


# --- R-9, R-9a, R-11 purity and imports ---

FORBIDDEN = {"psycopg", "psycopg_pool", "fastapi", "httpx", "requests", "socket", "urllib"}
CLUSTERING = {"bertopic", "umap", "hdbscan"}


def imported(path: Path) -> set[str]:
    roots = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Import):
            roots |= {alias.name.split(".")[0] for alias in node.names}
        elif isinstance(node, ast.ImportFrom):
            if node.level == 0 and node.module:
                roots.add(node.module.split(".")[0])
            elif node.level >= 2:  # `from ..repo import …` leaves the package
                roots.add("app." + (node.module or "").split(".")[0])
    return roots


def test_topics_package_is_pure():
    for path in (APP / "topics").glob("*.py"):
        found = imported(path)
        assert not found & FORBIDDEN, path.name
        assert not {r for r in found if r.startswith("app.")}, path.name


def test_only_the_bertopic_module_imports_the_clustering_libraries():
    for path in APP.rglob("*.py"):
        if path != APP / "topics" / "bertopic.py":
            assert not imported(path) & CLUSTERING, path


def test_pytorch_is_not_installed():
    assert importlib.util.find_spec("torch") is None
    assert importlib.util.find_spec("sentence_transformers") is None


def test_importing_the_app_loads_no_clustering_library():
    names = ("umap", "hdbscan", "bertopic", "numba", "sklearn")
    code = f"import sys, app.main; print(sorted(m for m in {names!r} if m in sys.modules))"
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
    assert out.stdout.strip() == "[]"
