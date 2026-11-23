"""The container's log config shows the app's INFO job lines (BAC-45 M3/M5, R-17).

Run in a subprocess: applying the config here would stop `topictrail` records from
reaching `caplog` in the other tests.
"""

import subprocess
import sys
from pathlib import Path

SERVER = Path(__file__).resolve().parents[1]

SCRIPT = """
import json, logging, logging.config
logging.config.dictConfig(json.load(open("logging.json")))
logging.getLogger("topictrail.jobs").info("job=sweep outcome=done found=%d queued=%d", 1, 1)
logging.getLogger("topictrail.jobs").debug("debug line")
"""


def test_job_info_lines_reach_stdout():
    out = subprocess.run(
        [sys.executable, "-c", SCRIPT], cwd=SERVER, capture_output=True, text=True, check=True
    )
    assert out.stdout.strip() == "INFO topictrail.jobs job=sweep outcome=done found=1 queued=1"


def test_the_image_starts_uvicorn_with_this_config():
    dockerfile = (SERVER / "Dockerfile").read_text("utf-8")
    assert "COPY logging.json ./" in dockerfile
    assert '"--log-config", "logging.json"' in dockerfile
