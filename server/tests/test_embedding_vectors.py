"""Embedding storage formats and the chunk fingerprint (BAC-45 R-15, R-16)."""

import hashlib
import hmac
import struct

import numpy as np
import pytest

from app.embedding import fingerprint, vectors


def test_float32_little_endian_round_trip():
    vec = np.linspace(-1, 1, 384, dtype=np.float32)
    data = vectors.to_bytes(vec, 384)
    assert len(data) == 1536
    assert data[:4] == struct.pack("<f", -1.0)
    assert np.array_equal(vectors.from_bytes(data, 384), vec)


@pytest.mark.parametrize("bad", [np.zeros(383), np.zeros(385), np.zeros((2, 192))])
def test_wrong_dimension_is_refused(bad):
    with pytest.raises(ValueError):
        vectors.to_bytes(bad, 384)


def test_non_finite_values_are_refused():
    vec = np.zeros(384)
    vec[3] = np.nan
    with pytest.raises(ValueError):
        vectors.to_bytes(vec, 384)


def test_from_bytes_checks_the_length():
    with pytest.raises(ValueError):
        vectors.from_bytes(b"\0" * 1535, 384)


def test_binarize_sets_a_bit_for_values_above_zero_msb_first():
    vec = np.zeros(384, dtype=np.float32)
    vec[:8] = [0.5, -0.1, 0.0, 2.0, -3, 1, 1, -1]
    bits = vectors.binarize(vec)
    assert len(bits) == 48
    assert bits[0] == 0b10010110
    assert bits[1:] == b"\0" * 47


def test_binarize_subtracts_the_centre_first():
    vec = np.full(384, 0.2, dtype=np.float32)
    centre = np.full(384, 0.1, dtype=np.float32)
    centre[0] = 0.3  # 0.2 - 0.3 < 0: bit 0 cleared
    bits = vectors.binarize(vec, centre)
    assert bits[0] == 0b01111111
    assert bits[1:] == b"\xff" * 47


def test_binarize_needs_a_multiple_of_eight_and_a_matching_centre():
    with pytest.raises(ValueError):
        vectors.binarize(np.zeros(383))
    with pytest.raises(ValueError):
        vectors.binarize(np.zeros(384), np.zeros(256, dtype=np.float32))


def keyed(key: bytes):
    return lambda data: hmac.new(key, data, hashlib.sha256).digest()


def test_fingerprint_is_keyed_and_not_a_plain_hash():
    text = "Rust ownership explained"
    value = fingerprint.compute(keyed(b"alice"), "TITLE", text)
    assert len(value) == 64
    assert value != hashlib.sha256(text.encode()).hexdigest()
    assert value != fingerprint.compute(keyed(b"bob"), "TITLE", text)


def test_fingerprint_depends_on_origin_and_text():
    mac = keyed(b"alice")
    assert fingerprint.compute(mac, "TITLE", "a") == fingerprint.compute(mac, "TITLE", "a")
    assert fingerprint.compute(mac, "TITLE", "a") != fingerprint.compute(mac, "DESCRIPTION", "a")
    assert fingerprint.compute(mac, "TITLE", "a") != fingerprint.compute(mac, "TITLE", "b")
