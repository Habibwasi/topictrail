"""The input fingerprint of a regroup (R-15). Pure.

Keyed with the user's MAC key, like the chunk fingerprints, so it reveals nothing about the
items. Changes when an item, one of its chunks, the algorithm or a version changes.
"""

from collections.abc import Callable, Mapping, Sequence
from uuid import UUID


def compute(
    mac: Callable[[bytes], bytes],
    chunk_fingerprints: Mapping[UUID, Sequence[str]],
    *,
    algorithm: str,
    topics_version: str,
    model_version: str,
) -> str:
    lines = [f"topics|{topics_version}|{algorithm}|{model_version}"]
    for item_id in sorted(chunk_fingerprints):
        lines.append(f"{item_id}|{','.join(chunk_fingerprints[item_id])}")
    return mac("\n".join(lines).encode()).hex()
