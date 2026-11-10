import socket

import pytest

from app.crypto import LocalKeyEncryptionKeys


@pytest.fixture
def kek(tmp_path):
    return LocalKeyEncryptionKeys(tmp_path / "keys")


@pytest.fixture
def no_network(monkeypatch):
    """Fail the test if anything opens a network socket (R-15)."""

    def refuse(*args, **kwargs):
        raise AssertionError("network access attempted")

    monkeypatch.setattr(socket, "socket", refuse)
    monkeypatch.setattr(socket, "create_connection", refuse)
