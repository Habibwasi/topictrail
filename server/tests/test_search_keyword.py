"""BAC-55 pure keyword functions: terms and BM25 (R-3 to R-6, R-20). No database or network."""

import math
import uuid

import pytest

from app.search import keyword
from app.search.keyword import Doc, bm25, make_doc, terms

ID = {n: uuid.UUID(int=n) for n in range(1, 20)}


def idf(n: int, df: int) -> float:
    return math.log(1 + (n - df + 0.5) / (df + 0.5))


def part(tf: int, length: int, avg: float, k1: float = 1.2, b: float = 0.75) -> float:
    return tf * (k1 + 1) / (tf + k1 * (1 - b + b * length / avg))


# --- terms (R-3) ---


def test_terms_fold_case_and_accents_and_drop_one_letter_words() -> None:
    assert terms("Café CRÈME, s'il vous plaît!") == ["cafe", "creme", "il", "vous", "plait"]


def test_terms_keep_danish_letters_that_do_not_decompose() -> None:
    # å decomposes to a + ring and loses the ring; æ and ø have no decomposition; ß casefolds.
    assert terms("Århus og Ærø, Straße") == ["arhus", "og", "ærø", "strasse"]


def test_terms_split_on_punctuation_and_keep_single_digits() -> None:
    assert terms("GPT-4 vs. C++ in 2024") == ["gpt", "4", "vs", "in", "2024"]
    assert terms("don't e-mail") == ["don", "mail"]
    assert terms("snake_case") == ["snake", "case"]


def test_terms_of_punctuation_only_or_nothing_are_empty() -> None:
    assert terms("?!") == []
    assert terms("") == []
    assert terms(None) == []


def test_terms_fold_decomposed_input_like_composed() -> None:
    assert terms("café Måne") == terms("café Måne") == ["cafe", "mane"]


def test_terms_apply_nfkc() -> None:
    assert terms("ＬＬＭ") == ["llm"]  # fullwidth letters


def test_terms_are_symmetric_for_query_and_item() -> None:
    title = "Émile's RÉSUMÉ tips"
    assert terms(title.upper()) == terms(title.lower()) == ["emile", "resume", "tips"]


def test_terms_do_no_stemming() -> None:
    # Word forms are matched at ranking time (BAC-99), not by changing the terms.
    assert terms("LLMs") == ["llms"]


# --- word forms (BAC-99 R-1 to R-4) ---


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("story", "stories"),
        ("animate", "animation"),
        ("perceptron", "perceptrons"),
        ("network", "networks"),
        ("vindmølle", "vindmøller"),
        ("rust", "rusty"),
    ],
)
def test_same_word_matches_forms_both_ways(a: str, b: str) -> None:  # T1
    assert keyword.same_word(a, b)
    assert keyword.same_word(b, a)


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("story", "story"),  # equal terms are an exact match, not a form
        ("anime", "animation"),  # lengths differ by 4
        ("run", "running"),  # under four letters
        ("1920", "19200"),  # digits
        ("rust", "trust"),  # not a prefix
        ("data", "dato"),  # differ inside the stem
    ],
)
def test_same_word_rejects_non_forms(a: str, b: str) -> None:  # T2
    assert not keyword.same_word(a, b)
    assert not keyword.same_word(b, a)


def test_make_doc_counts_a_form_at_half_weight() -> None:  # T3
    doc = make_doc(ID[1], {"story"}, "Better stories", "One story and more stories")
    # title form 2 × 0.5, description exact 1 and form 0.5
    assert doc == Doc(ID[1], {"story": 1 + 1 + 0.5}, 2 * 2 + 5)


def test_an_exact_match_is_not_also_counted_as_a_form() -> None:  # T3
    doc = make_doc(ID[1], {"story", "stories"}, "stories", None)
    assert doc.counts == {"stories": 2}


def test_bm25_ranks_a_form_below_the_exact_term() -> None:  # T4
    query = terms("perceptron")
    docs = [
        make_doc(ID[1], set(query), "Perceptrons explained", None),
        make_doc(ID[2], set(query), "Perceptron explained", None),
        make_doc(ID[3], set(query), "Something else", None),
    ]
    ranked = bm25(query, docs)
    assert [r.item_id for r in ranked] == [ID[2], ID[1]]


# --- part words (BAC-100 R-1 to R-4) ---


@pytest.mark.parametrize(
    ("query_term", "term"),
    [
        ("wasi", "habibwasi"),  # a name joined to another word
        ("habib", "habibwasi"),
        ("vindmølle", "havvindmølleparker"),  # inside a compound
        ("loven", "persondataloven"),
        ("rust", "trust"),  # a known false match, ranked low
    ],
)
def test_part_of_finds_a_query_term_inside_a_longer_term(query_term: str, term: str) -> None:  # T1
    assert keyword.part_of(query_term, term)


@pytest.mark.parametrize(
    ("query_term", "term"),
    [
        ("wasi", "wasi"),  # equal terms are an exact match
        ("habibwasi", "wasi"),  # only the query term inside the item term, not the reverse
        ("was", "habibwasi"),  # under four letters
        ("2026", "x2026"),  # digits
        ("wasi", "habib"),  # not inside
    ],
)
def test_part_of_rejects_other_pairs(query_term: str, term: str) -> None:  # T2
    assert not keyword.part_of(query_term, term)


def test_terms_keep_a_joined_name_as_one_term() -> None:  # T1: the match is at ranking time
    assert terms("Habibwasi/topictrail") == ["habibwasi", "topictrail"]


def test_make_doc_counts_a_part_word_at_a_quarter() -> None:  # T3
    doc = make_doc(ID[1], {"wasi"}, "Habibwasi/topictrail", "Code by Habib Wasi and habibwasi")
    # title part 2 × 0.25, description exact 1 and part 0.25
    assert doc == Doc(ID[1], {"wasi": 0.5 + 1 + 0.25}, 2 * 2 + 6)


def test_a_form_is_not_also_counted_as_a_part_word() -> None:  # T3
    # `stories` is a form of `story` (half) and holds `tori` (a part): it counts once, as a form.
    doc = make_doc(ID[1], {"story", "tori"}, "stories", None)
    assert doc.counts == {"story": 1}


def test_one_term_can_hold_two_query_terms() -> None:  # T3
    doc = make_doc(ID[1], {"persondata", "loven"}, "Persondataloven", None)
    assert doc.counts == {"persondata": 0.5, "loven": 0.5}


def test_bm25_ranks_a_part_word_below_a_form_and_the_exact_term() -> None:  # T4
    query = terms("wasi")
    docs = [
        make_doc(ID[1], set(query), "Habibwasi notes", None),
        make_doc(ID[2], set(query), "Wasi notes", None),
        make_doc(ID[3], set(query), "Wasis notes", None),
        make_doc(ID[4], set(query), "Something else", None),
    ]
    ranked = bm25(query, docs)
    assert [r.item_id for r in ranked] == [ID[2], ID[3], ID[1]]


# --- exact matches first (BAC-101 R-1 to R-3) ---


def test_make_doc_marks_query_terms_held_only_inexactly() -> None:  # T1
    doc = make_doc(ID[1], {"story", "wasi", "rust"}, "Better stories by Habibwasi", "Rust")
    assert doc.inexact == {"story", "wasi"}
    both = make_doc(ID[2], {"story"}, "Story", "more stories")
    assert both.inexact == frozenset()  # the exact word is there too


def test_a_short_item_with_many_forms_ranks_below_a_long_item_with_the_exact_word() -> None:
    # T2: the deployed `story` case: "storage" five times in a short item against one "Story"
    # in a long one. Plain BM25 with half weight put the short item first.
    query = terms("story")
    filler = " ".join(f"w{n}" for n in range(60))
    docs = [
        make_doc(ID[1], set(query), "Google One storage", "storage storage storage storage"),
        make_doc(ID[2], set(query), "An Anime Story", filler),
        make_doc(ID[3], set(query), "Something else", None),
    ]
    ranked = bm25(query, docs)
    assert [r.item_id for r in ranked] == [ID[2], ID[1]]


def test_every_exact_match_ranks_above_every_inexact_one_for_one_word() -> None:  # T2
    query = terms("animate")
    docs = [
        make_doc(ID[1], set(query), "Moho Animation Software", "animation animation"),
        # Two-letter filler: one-letter words are not terms, so they would add no length.
        make_doc(ID[2], set(query), "Adobe Animate Guide", " ".join(["xx"] * 80)),
        make_doc(ID[3], set(query), "animated animator", None),
        make_doc(ID[4], set(query), "animate", "animate"),
    ]
    ranked = bm25(query, docs)
    assert [r.item_id for r in ranked][:2] == [ID[4], ID[2]]
    assert {r.item_id for r in ranked[2:]} == {ID[1], ID[3]}


def test_inexact_scores_keep_their_order_and_margin() -> None:  # T3
    query = ["story"]
    docs = [
        Doc(ID[1], {"story": 2}, 4),
        Doc(ID[2], {"story": 4}, 4, frozenset({"story"})),
        Doc(ID[3], {"story": 1}, 4, frozenset({"story"})),
    ]
    by_id = {r.item_id: r.score for r in bm25(query, docs)}
    assert by_id[ID[2]] == pytest.approx(keyword.EXACT_MARGIN * by_id[ID[1]], abs=1e-6)
    assert by_id[ID[1]] > by_id[ID[2]] > by_id[ID[3]]


def test_inexact_scores_already_below_are_not_raised() -> None:  # T3
    query = ["story"]
    plain = [Doc(ID[1], {"story": 8}, 4), Doc(ID[2], {"story": 0.5}, 40, frozenset({"story"}))]
    as_exact = [Doc(ID[1], {"story": 8}, 4), Doc(ID[2], {"story": 0.5}, 40)]
    assert bm25(query, plain) == bm25(query, as_exact)


def test_other_query_terms_are_not_scaled() -> None:  # T3
    query = ["story", "anime"]
    docs = [
        Doc(ID[1], {"story": 1, "anime": 2}, 6),
        Doc(ID[2], {"story": 4, "anime": 2}, 6, frozenset({"story"})),
    ]
    scaled = {r.item_id: r.score for r in bm25(query, docs)}
    anime = {r.item_id: r.score for r in bm25(["anime"], docs)}
    as_exact = [docs[0], Doc(ID[2], {"story": 4, "anime": 2}, 6)]
    unscaled = {r.item_id: r.score for r in bm25(query, as_exact)}
    # Item 1 holds both words exactly, so its score is unchanged.
    assert scaled[ID[1]] == unscaled[ID[1]]
    # Item 2 keeps its whole `anime` share; only its `story` share shrinks, to the margin of
    # item 1's `story` share.
    story_1 = scaled[ID[1]] - anime[ID[1]]
    assert scaled[ID[2]] == pytest.approx(anime[ID[2]] + keyword.EXACT_MARGIN * story_1, abs=3e-6)
    assert scaled[ID[2]] < unscaled[ID[2]]


# --- make_doc (R-4, R-20) ---


def test_make_doc_counts_query_terms_only_with_title_weight_two() -> None:
    doc = make_doc(ID[1], {"rust", "borrow"}, "Rust ownership", "Rust borrow checker and rust")
    assert doc == Doc(ID[1], {"rust": 2 + 2, "borrow": 1}, 2 * 2 + 5)


def test_make_doc_with_missing_description_counts_it_as_empty() -> None:
    assert make_doc(ID[1], {"rust"}, "Rust", None) == Doc(ID[1], {"rust": 2}, 2)


def test_make_doc_keeps_no_text() -> None:
    doc = make_doc(ID[1], {"rust"}, "Secret title words", "secret description")
    assert set(vars(doc)) == {"item_id", "counts", "length", "inexact"}
    assert doc.counts == {}
    assert doc.inexact == frozenset()  # query terms only, never item text (BAC-101 R-4)


# --- bm25 (R-4 to R-6) ---


def test_bm25_one_term_matches_hand_computed_scores() -> None:
    docs = [Doc(ID[1], {"rust": 2}, 4), Doc(ID[2], {"rust": 1}, 10), Doc(ID[3], {}, 6)]
    avg = (4 + 10 + 6) / 3
    expected_1 = idf(3, 2) * part(2, 4, avg)
    expected_2 = idf(3, 2) * part(1, 10, avg)
    ranked = bm25(["rust"], docs)
    assert [r.item_id for r in ranked] == [ID[1], ID[2]]
    assert ranked[0].score == pytest.approx(expected_1, abs=1e-6)
    assert ranked[1].score == pytest.approx(expected_2, abs=1e-6)
    assert all(r.matched_chunk is None for r in ranked)


def test_bm25_two_terms_add_up() -> None:
    docs = [
        Doc(ID[1], {"rust": 2, "borrow": 1}, 8),
        Doc(ID[2], {"borrow": 2}, 4),
        Doc(ID[3], {}, 12),
    ]
    avg = 8.0
    expected_1 = idf(3, 1) * part(2, 8, avg) + idf(3, 2) * part(1, 8, avg)
    expected_2 = idf(3, 2) * part(2, 4, avg)
    ranked = bm25(["rust", "borrow"], docs)
    scores = {r.item_id: r.score for r in ranked}
    assert scores[ID[1]] == pytest.approx(expected_1, abs=1e-6)
    assert scores[ID[2]] == pytest.approx(expected_2, abs=1e-6)
    assert ID[3] not in scores


def test_title_hit_outscores_description_hit_of_equal_length() -> None:
    q = {"kafka"}
    in_title = make_doc(ID[1], q, "Kafka streams", "one two three")
    in_description = make_doc(ID[2], q, "Streams intro", "kafka two three")
    ranked = bm25(["kafka"], [in_title, in_description])
    assert [r.item_id for r in ranked] == [ID[1], ID[2]]
    assert ranked[0].score > ranked[1].score


def test_repeated_query_term_counts_once() -> None:
    docs = [Doc(ID[1], {"llm": 2}, 4), Doc(ID[2], {}, 4)]
    assert bm25(["llm", "llm"], docs) == bm25(["llm"], docs)


def test_statistics_come_from_the_candidate_set() -> None:
    """R-5: adding unrelated items lowers nothing but changes IDF, so the score moves."""
    base = [Doc(ID[1], {"llm": 2}, 4), Doc(ID[2], {"llm": 2}, 4)]
    more = base + [Doc(ID[n], {}, 4) for n in range(3, 9)]
    assert bm25(["llm"], base)[0].score != bm25(["llm"], more)[0].score


def test_equal_scores_order_by_item_id_and_are_rounded() -> None:
    docs = [Doc(ID[3], {"x1": 1}, 3), Doc(ID[1], {"x1": 1}, 3), Doc(ID[2], {"x1": 1}, 3)]
    ranked = bm25(["x1"], docs)
    assert [r.item_id for r in ranked] == [ID[1], ID[2], ID[3]]
    assert all(r.score == round(r.score, 6) for r in ranked)


def test_depth_cuts_the_list() -> None:
    docs = [Doc(ID[n], {"x1": n}, 5) for n in range(1, 11)]
    assert len(bm25(["x1"], docs, depth=4)) == 4


def test_no_query_terms_or_no_docs_rank_nothing() -> None:
    assert bm25([], [Doc(ID[1], {"x1": 1}, 1)]) == []
    assert bm25(["x1"], []) == []


def test_all_empty_items_do_not_divide_by_zero() -> None:
    assert bm25(["x1"], [Doc(ID[1], {}, 0), Doc(ID[2], {}, 0)]) == []


def test_parameters_are_the_proposed_defaults() -> None:
    assert (keyword.K1, keyword.B, keyword.TITLE_WEIGHT) == (1.2, 0.75, 2)
