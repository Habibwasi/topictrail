"""Count stored YouTube video IDs against the encrypted addresses (BAC-88 R-4).

Run with `python -m app.check_video_ids` (needs `DATABASE_URL` and the key settings, like
the reconciler). Read-only. Prints one line of counts and never an ID, address or user
(R-7), so its output can be recorded before `platform_item_id` is removed (R-5).
"""

import logging
import os
import sys
from dataclasses import dataclass
from itertools import groupby

import psycopg

from .config import get_kek
from .crypto import KeyEncryptionKeys, open_user
from .crypto.errors import CryptoError, KeyServiceUnavailableError
from .services.item_crypto import TABLE
from .sync.urls import youtube_video_id

log = logging.getLogger("topictrail.check_video_ids")


@dataclass(frozen=True)
class VideoIdCounts:
    youtube: int = 0  # YOUTUBE items with a stored ID
    differ: int = 0  # ... whose stored ID isn't the one in the decrypted address
    web: int = 0  # WEB items with a stored value, which the API no longer returns
    failed: int = 0  # items whose address could not be decrypted

    def line(self) -> str:
        return f"youtube={self.youtube} differ={self.differ} web={self.web} failed={self.failed}"


def check(conn: psycopg.Connection, kek: KeyEncryptionKeys) -> VideoIdCounts:
    rows = conn.execute(
        "SELECT i.user_id, u.kms_key_name, u.wrapped_data_key, i.id, i.platform::text, "
        "i.platform_item_id, i.source_url FROM content_items i JOIN users u ON u.id = i.user_id "
        "WHERE i.platform_item_id IS NOT NULL ORDER BY i.user_id"
    ).fetchall()
    youtube = differ = web = failed = 0
    for (user_id, key_name, wrapped), items in groupby(rows, key=lambda r: r[:3]):
        items = list(items)
        try:
            cipher = open_user(kek, user_id, key_name, bytes(wrapped))
        except KeyServiceUnavailableError:
            raise  # an outage or missing permission is not a data problem: the job fails
        except CryptoError:
            cipher = None  # e.g. a key already destroyed; every item counts as failed
        for *_, item_id, platform, stored, source_url in items:
            if platform == "WEB":
                web += 1
                continue
            youtube += 1
            try:
                if cipher is None:
                    raise ValueError("no key")
                url = cipher.decrypt_str(
                    bytes(source_url), table=TABLE, row_id=item_id, field="source_url"
                )
            except Exception:
                failed += 1
                continue
            if youtube_video_id(url or "") != stored:
                differ += 1
    return VideoIdCounts(youtube, differ, web, failed)


def main() -> int:
    logging.basicConfig(level=logging.INFO)
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("DATABASE_URL must be set", file=sys.stderr)
        return 2
    with psycopg.connect(url, autocommit=True) as conn:
        # PostgreSQL itself refuses any write in this session.
        conn.execute("SET default_transaction_read_only = on")
        counts = check(conn, get_kek())
    print(counts.line())
    return 0


if __name__ == "__main__":
    sys.exit(main())
