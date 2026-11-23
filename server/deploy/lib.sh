# BAC-54: helpers shared by setup.sh and deploy.sh. Bash 3.2 compatible (macOS).
# shellcheck shell=bash
# The names defined here are used by the scripts that source this file.
# shellcheck disable=SC2034

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_DIR="$(dirname "$DEPLOY_DIR")"
REPO_ROOT="$(dirname "$SERVER_DIR")"

# Don't set MSYS_NO_PATHCONV here: gcloud's own Git Bash wrapper needs path conversion to
# find its Python files. None of our arguments start with "/", so Git Bash leaves them alone.

# shellcheck source=env
. "$DEPLOY_DIR/env"

API_SA="$API_SA_NAME@$PROJECT.iam.gserviceaccount.com"
TASKS_SA="$TASKS_SA_NAME@$PROJECT.iam.gserviceaccount.com"
SQL_CONNECTION="$PROJECT:$REGION:$SQL_INSTANCE"
KEY_RING_NAME="projects/$PROJECT/locations/$REGION/keyRings/$KEY_RING"
QUEUE_NAME="projects/$PROJECT/locations/$REGION/queues/$QUEUE"
IMAGE_BASE="$REGION-docker.pkg.dev/$PROJECT/$REPO/api"

step() { printf '\n== %s\n' "$*"; }
info() { printf '   %s\n' "$*"; }
die() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

# Every gcloud call targets the configured project and never prompts. On Windows gcloud
# ends its lines with CRLF; the "\r" would end up inside values such as the project number.
# pipefail keeps gcloud's exit status.
g() { gcloud --project="$PROJECT" --quiet "$@" | tr -d '\r'; }

# True if the command succeeds; its output is discarded. Used for "create unless it exists".
exists() { "$@" >/dev/null 2>&1; }

require_tools() {
  command -v gcloud >/dev/null || die "gcloud is not installed (https://cloud.google.com/sdk/docs/install)"
  command -v git >/dev/null || die "git is not installed"
  local account
  account="$(gcloud config get-value account 2>/dev/null | tr -d '\r' || true)"
  [ -n "$account" ] || die "gcloud is not signed in: run 'gcloud auth login'"
  info "gcloud account: $account, project: $PROJECT, region: $REGION"
}

project_number() { g projects describe "$PROJECT" --format='value(projectNumber)'; }

# Cloud Run's deterministic URL: https://<service>-<project number>.<region>.run.app
service_url() { printf 'https://%s-%s.%s.run.app' "$SERVICE" "$(project_number)" "$REGION"; }
