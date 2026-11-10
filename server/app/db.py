"""PostgreSQL connections for request handlers.

Connections are in autocommit mode, and every write runs inside an explicit
`with conn.transaction():` block. The block commits when it exits, so a handler builds its
response only after the commit has succeeded (R-20).
"""

from collections.abc import Iterator

import psycopg
from psycopg_pool import ConnectionPool

from .config import database_url
from .problems import ApiError

_pool: ConnectionPool | None = None


def open_pool() -> ConnectionPool | None:
    global _pool
    url = database_url()
    if _pool is None and url:
        _pool = ConnectionPool(url, min_size=1, max_size=10, kwargs={"autocommit": True}, open=True)
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


def get_conn() -> Iterator[psycopg.Connection]:
    """FastAPI dependency: one pooled connection for the request."""
    pool = open_pool()
    if pool is None:
        raise ApiError(503, "UNAVAILABLE", "Database is not configured")
    with pool.connection() as conn:
        yield conn
