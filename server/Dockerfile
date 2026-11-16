FROM python:3.12-slim
WORKDIR /srv/topictrail

# BAC-45 R-19: the embedding model is baked in at build time (pinned revision, SHA-256
# checked) before the code is copied, so code changes reuse this ~490 MB layer.
ENV TOPICTRAIL_MODEL_DIR=/opt/topictrail/model
COPY scripts/fetch_model.py ./scripts/
RUN python scripts/fetch_model.py "$TOPICTRAIL_MODEL_DIR"
# The service never downloads a model while running.
ENV HF_HUB_OFFLINE=1

COPY pyproject.toml ./
COPY app ./app
COPY migrations ./migrations
# The app's own loggers (`topictrail.*`) at INFO; without this only warnings reach the
# container log (BAC-45 M3/M5). Only job names, outcomes and counts are logged (R-17).
COPY logging.json ./
RUN pip install --no-cache-dir .
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--log-config", "logging.json"]
