"""BAC-57 step 6: `GET /v1/topics`, the `topicId` filter and `topicIds` (R-16, R-21b, R-22,
R-23). Synthetic data only; skipped without BAC28_TEST_DATABASE_URL."""

import uuid
from pathlib import Path

import pytest
import yaml
from jsonschema import Draft202012Validator
from topics_support import (
    MODEL_VERSION,
    auth,
    cluster_vectors,
    seed,
    store_chunks,
    upload,
    user_id,
)

from app.crypto import KeyServiceUnavailableError
from app.embedding.fake import FakeEmbedder
from app.jobs import regroup_topics
from app.services import search_service

API = yaml.safe_load(
    (Path(__file__).resolve().parents[2] / "docs/design/api/openapi.yaml").read_text()
)


def schema(name):
    return Draft202012Validator(
        {"$ref": f"#/components/schemas/{name}", "components": API["components"]}
    )


def regroup(api, name="alice"):
    return regroup_topics.run(
        api.pg.connect, api.kek, user_id(api, name), model_version=MODEL_VERSION, algorithm="kmeans"
    )


def get_topics(api, name="alice"):
    response = api.get("/v1/topics", headers=auth(name))
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "private, no-store"
    return response.json()["topics"]


def test_topics_are_listed_largest_first_with_decrypted_names(api):
    seed(api, "alice", per_group=10, groups=2)
    seed(api, "alice", per_group=1, groups=3)  # one more in each of 3 groups
    regroup(api)
    found = get_topics(api)
    counts = [t["itemCount"] for t in found]
    assert counts == sorted(counts, reverse=True) and sum(counts) == 23
    for topic in found:
        schema("Topic").validate(topic)
        assert topic["name"] and "·" in topic["name"]
        assert topic["isStale"] is False and topic["hasSummary"] is False
    same = [t for t in found if t["itemCount"] == counts[0]]
    assert [t["id"] for t in same] == sorted(t["id"] for t in same)  # ties by id


def test_no_topics_and_no_token(api):
    upload(api, "alice", ["one item"])
    assert get_topics(api) == []
    assert api.get("/v1/topics").status_code == 401


def test_key_service_down_is_503(api, monkeypatch):
    seed(api, "alice")
    regroup(api)
    from app.api import browse_routes

    def down(kek, user):
        raise KeyServiceUnavailableError("down")

    monkeypatch.setattr(browse_routes, "open_cipher", down)
    response = api.get("/v1/topics", headers=auth("alice"))
    assert response.status_code == 503
    assert response.json()["code"] == "UNAVAILABLE"


def test_a_topic_that_lost_a_member_is_listed_unnamed_until_rebuilt(api):
    """R-21b: the deleted item's word is in the name before, and nowhere after."""
    seed(api, "alice", per_group=10, groups=2)
    titles = ["zqxcanary zqxcanary zqxcanary zqxcanary marathon"] + [
        f"marathon running pace part {i}" for i in range(9)
    ]
    third = upload(api, "alice", titles)
    store_chunks(api, "alice", third, cluster_vectors([2] * 10, seed=5))
    regroup(api)
    assert "zqxcanary" in api.get("/v1/topics", headers=auth("alice")).text
    victim = third[0]
    response = api.post("/v1/items/delete", headers=auth("alice"), json={"ids": [str(victim)]})
    assert response.is_success
    found = get_topics(api)
    unnamed = [t for t in found if t["name"] is None]
    assert len(unnamed) == 1 and unnamed[0]["isStale"] is True
    schema("Topic").validate(unnamed[0])
    assert "zqxcanary" not in api.get("/v1/topics", headers=auth("alice")).text
    with api.pg.connect() as conn:
        assert conn.execute("SELECT count(*) FROM topics WHERE name IS NULL").fetchone()[0] == 1
    regroup(api)
    rebuilt = get_topics(api)
    assert all(t["name"] and not t["isStale"] for t in rebuilt)
    assert "zqxcanary" not in api.get("/v1/topics", headers=auth("alice")).text


def test_a_topic_emptied_by_deletes_is_hidden(api):
    items = seed(api, "alice")
    regroup(api)
    first = get_topics(api)[0]["id"]
    members = api.get(f"/v1/items?topicId={first}&limit=100", headers=auth("alice")).json()
    ids = [i["id"] for i in members["items"]]
    api.post("/v1/items/delete", headers=auth("alice"), json={"ids": ids})
    assert first not in {t["id"] for t in get_topics(api)}
    assert len(get_topics(api)) == 2 and len(items) == 30


def test_topic_filter_lists_only_its_members_and_pages_within_it(api):
    items = seed(api, "alice")
    regroup(api)
    topic = get_topics(api)[0]
    seen, cursor = [], None
    while True:
        params = {"topicId": topic["id"], "limit": 4}
        if cursor:
            params["cursor"] = cursor
        page = api.get("/v1/items", headers=auth("alice"), params=params).json()
        seen += page["items"]
        cursor = page["nextCursor"]
        if cursor is None:
            break
    assert len(seen) == topic["itemCount"] == 10
    assert all(i["topicIds"] == [topic["id"]] for i in seen)
    label = {str(i): lab for i, lab in items}
    assert len({label[i["id"]] for i in seen}) == 1


def test_unknown_or_foreign_topic_gives_an_empty_page(api):
    seed(api, "alice")
    seed(api, "bob")
    regroup(api, "alice")
    regroup(api, "bob")
    bobs = get_topics(api, "bob")[0]["id"]
    for topic in (bobs, str(uuid.uuid4())):
        response = api.get("/v1/items", headers=auth("alice"), params={"topicId": topic})
        assert response.status_code == 200
        assert response.json() == {"items": [], "nextCursor": None}


def test_semantic_search_inside_a_topic_ranks_only_its_members(api, monkeypatch):
    seed(api, "alice")
    regroup(api)
    topic = get_topics(api)[0]

    class Query(FakeEmbedder):
        def embed_query(self, text):
            return self.embed_passages([text])[0]

    monkeypatch.setattr(search_service, "load_model", lambda: Query())
    params = {"q": "anything", "mode": "SEMANTIC", "topicId": topic["id"], "limit": 100}
    response = api.get("/v1/items", headers=auth("alice"), params=params)
    assert response.status_code == 200, response.text
    hits = response.json()["items"]
    assert len(hits) == topic["itemCount"]
    assert all(h["topicIds"] == [topic["id"]] for h in hits)


@pytest.mark.parametrize("mode", ["KEYWORD", "HYBRID"])
def test_keyword_and_hybrid_search_inside_a_topic_rank_only_its_members(api, monkeypatch, mode):
    """BAC-57 R-23 with BAC-55: every title has the word "part", so without the topic filter
    all 30 items would match."""
    seed(api, "alice")
    regroup(api)
    topic = get_topics(api)[0]

    class Query(FakeEmbedder):
        def embed_query(self, text):
            return self.embed_passages([text])[0]

    monkeypatch.setattr(search_service, "load_model", lambda: Query())
    params = {"q": "part", "mode": mode, "topicId": topic["id"], "limit": 100}
    response = api.get("/v1/items", headers=auth("alice"), params=params)
    assert response.status_code == 200, response.text
    hits = response.json()["items"]
    assert len(hits) == topic["itemCount"]
    assert all(h["topicIds"] == [topic["id"]] for h in hits)


def test_item_detail_and_outliers_carry_topic_ids(api):
    items = seed(api, "alice")
    regroup(api)
    (loose,) = upload(api, "alice", ["never embedded"])
    detail = api.get(f"/v1/items/{items[0][0]}", headers=auth("alice")).json()
    assert len(detail["topicIds"]) == 1
    schema("ContentItem").validate(detail)
    assert api.get(f"/v1/items/{loose}", headers=auth("alice")).json()["topicIds"] == []


@pytest.mark.parametrize("path", ["/v1/topics"])
def test_operation_matches_the_contract(path):
    from app.main import app

    assert API["paths"][path]["get"]["operationId"] == "listTopics"
    assert app.openapi()["paths"][path]["get"]["operationId"] == "listTopics"


def test_the_export_lists_topics_and_item_topic_ids(api):
    """R-24: topics as `Topic` objects, items with `topicIds`, `formatVersion` still 1."""
    items = seed(api, "alice")
    regroup(api)
    (loose,) = upload(api, "alice", ["never embedded"])
    response = api.get("/v1/export", headers=auth("alice"))
    assert response.status_code == 200, response.text
    export = response.json()
    schema("Export").validate(export)
    assert export["formatVersion"] == 1
    assert sorted(t["id"] for t in export["topics"]) == sorted(t["id"] for t in get_topics(api))
    assert all(t["name"] for t in export["topics"])
    by_id = {i["id"]: i for i in export["items"]}
    assert all(len(by_id[str(i)]["topicIds"]) == 1 for i, _ in items)
    assert by_id[str(loose)]["topicIds"] == []
