"""Limits and starting points (BAC-17 R-3, R-4, R-8, R-9, R-11, R-12; BAC-58 R-5.4, R-5.7).

All are starting points chosen by us (BAC-17 open questions 4 to 6); tests patch them.
"""

INPUT_BUDGET_TOKENS = 6000  # per segment call (BAC-17 R-3)
MAX_CALLS = 8  # segment calls per topic (BAC-17 R-4)
TEMPERATURE = 0.2  # BAC-17 R-11
MAX_OUTPUT_TOKENS = 2048
COPIED_RUN_WORDS = 12  # a run of this many words copied from a source is refused (R-12)
SEGMENT_SEED = 58  # k-means seed for segmentation, so reruns give the same segments
SOURCE_OVERHEAD_TOKENS = 12  # the <source id="Sn"> tags and "Title: " around each item

MAX_SECTIONS_PER_CALL = 6
MAX_SECTIONS_TOTAL = 12
HEADING_WORDS = 8
BODY_WORDS = 40
DETAIL_WORDS = 150
OVERVIEW_WORDS = 60

JOB_BUDGET_SECONDS = 270.0  # Cloud Run ends a request after 300 s (BAC-58 R-5.7)
SUMMARY_REQUEST_TIMEOUT = (
    "30 minutes"  # a pending request older than this may be queued again (R-7)
)
