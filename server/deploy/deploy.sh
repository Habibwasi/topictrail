#!/usr/bin/env bash
# BAC-54: build the API image, run the migrations, and roll out a new Cloud Run revision.
#
# Run from a clean checkout of the commit you want to deploy (normally main):
#
#   bash server/deploy/deploy.sh
#
# Order (R-9): build -> migrate job -> service -> sweep and reconciler schedules -> the
# BAC-88 check job (not scheduled). If the migrations fail, the service keeps its current
# revision.

# shellcheck source=lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

require_tools

# --- 1. A clean tree, so the image matches a commit (R-3) --------------------------------
step "Source"
if [ -n "$(git -C "$REPO_ROOT" status --porcelain -- server)" ]; then
  die "server/ has uncommitted or untracked changes; commit or stash them first"
fi
SHA="$(git -C "$REPO_ROOT" rev-parse --short=12 HEAD)"
IMAGE="$IMAGE_BASE:$SHA"
info "commit $SHA on $(git -C "$REPO_ROOT" rev-parse --abbrev-ref HEAD)"

# --- 2. Image (Cloud Build in the region; the model is fetched during the build) ---------
step "Image $IMAGE"
if exists g artifacts docker images describe "$IMAGE"; then
  info "already built"
else
  g builds submit "$SERVER_DIR" --tag="$IMAGE" --region="$REGION" --timeout=1800s
fi

# --- 3. Migrations as a Cloud Run job, before the service (R-9) --------------------------
step "Migrations"
g run jobs deploy "$MIGRATE_JOB" --image="$IMAGE" --region="$REGION" \
  --service-account="$API_SA" --set-cloudsql-instances="$SQL_CONNECTION" \
  --set-secrets="DATABASE_URL=$DB_URL_SECRET_NAME:latest" \
  --command=python --args=-m,app.migrate,up --max-retries=0 --task-timeout=600s >/dev/null
g run jobs execute "$MIGRATE_JOB" --region="$REGION" --wait ||
  die "migrations failed; the service was not changed. See: gcloud run jobs executions list --job=$MIGRATE_JOB --region=$REGION --project=$PROJECT"
info "migrations applied"

# --- 4. Service (R-4 to R-6, R-20) -------------------------------------------------------
URL="$(service_url)"
step "Service $SERVICE at $URL"
# The reconciler job (step 6) gets the same Firebase and KMS settings as the service.
key_env="FIREBASE_PROJECT_ID=$PROJECT"
key_env="$key_env|TOPICTRAIL_KEK_BACKEND=gcp-kms|TOPICTRAIL_KMS_KEY_RING=$KEY_RING_NAME"
env_vars="$key_env"
env_vars="$env_vars|TOPICTRAIL_JOB_QUEUE=cloudtasks|TOPICTRAIL_TASKS_QUEUE=$QUEUE_NAME"
env_vars="$env_vars|TOPICTRAIL_WORKER_URL=$URL|TOPICTRAIL_TASKS_SERVICE_ACCOUNT=$TASKS_SA"
# BAC-42 R-19: the sign-up allow-list holds people's emails, so it lives in Secret Manager,
# not in this public repository. Without the secret, nobody new can sign up.
secrets="DATABASE_URL=$DB_URL_SECRET_NAME:latest"
if exists g secrets describe "$SIGNUP_SECRET_NAME"; then
  g secrets add-iam-policy-binding "$SIGNUP_SECRET_NAME" --member="serviceAccount:$API_SA" \
    --role=roles/secretmanager.secretAccessor >/dev/null
  secrets="$secrets,TOPICTRAIL_SIGNUP_ALLOWLIST=$SIGNUP_SECRET_NAME:latest"
  info "sign-up allow-list from $SIGNUP_SECRET_NAME"
else
  info "secret $SIGNUP_SECRET_NAME missing or not visible to you: sign-up is closed (server/README.md, 'Who can sign up')"
fi
# BAC-80 R-3, R-4: the identity pepper. Optional until the owner creates the secret, then
# required: a failed lookup must never put production back on the development pepper.
# Usable means the secret has an enabled version. Only "not found" means not usable; any other
# lookup failure stops the deploy, so a transient error can't delay the switch past its gate (R-6).
pepper_secret=""
# stdout alone is the version name; gcloud's warnings go to stderr, which is read only on failure.
pepper_err="$(mktemp)"
if ! pepper_version="$(g secrets versions list "$PEPPER_SECRET_NAME" --filter=state:enabled --limit=1 \
  --format='value(name)' 2>"$pepper_err")"; then
  case "$(cat "$pepper_err")" in
  *NOT_FOUND*) pepper_version="" ;;
  *) die "could not read the versions of $PEPPER_SECRET_NAME (BAC-80 R-4): $(cat "$pepper_err")" ;;
  esac
fi
rm -f "$pepper_err"
# Does production already use a pepper? Only "not found" (the first deploy) means no.
pepper_live=""
if service_json="$(gcloud --project="$PROJECT" --quiet run services describe "$SERVICE" \
  --region="$REGION" --format=json 2>&1)"; then
  case "$service_json" in *TOPICTRAIL_IDENTITY_PEPPER*) pepper_live=1 ;; esac
else
  case "$service_json" in
  *"Cannot find service"*) ;;
  *) die "could not describe $SERVICE, so it is unknown whether production uses the identity pepper (BAC-80 R-4): $service_json" ;;
  esac
fi
if [ -n "$pepper_version" ]; then
  g secrets add-iam-policy-binding "$PEPPER_SECRET_NAME" --member="serviceAccount:$API_SA" \
    --role=roles/secretmanager.secretAccessor >/dev/null
  pepper_secret="TOPICTRAIL_IDENTITY_PEPPER=$PEPPER_SECRET_NAME:latest"
  secrets="$secrets,$pepper_secret"
  info "identity pepper from $PEPPER_SECRET_NAME"
elif [ -n "$pepper_live" ]; then
  die "$SERVICE uses the identity pepper, but $PEPPER_SECRET_NAME is missing or has no enabled version; not deploying (BAC-80 R-4)"
else
  info "secret $PEPPER_SECRET_NAME missing or not usable: the development pepper stays in use (server/README.md, 'Identity pepper')"
fi
g run deploy "$SERVICE" --image="$IMAGE" --region="$REGION" \
  --service-account="$API_SA" --port=8000 \
  --cpu="$CPU" --memory="$MEMORY" --cpu-boost \
  --min-instances="$MIN_INSTANCES" --max-instances="$MAX_INSTANCES" \
  --concurrency="$CONCURRENCY" --timeout="$REQUEST_TIMEOUT" \
  --set-cloudsql-instances="$SQL_CONNECTION" \
  --set-env-vars="^|^$env_vars" \
  --set-secrets="$secrets" \
  --allow-unauthenticated
# The app's own token checks guard every route (Firebase ID token on /v1, Cloud Tasks
# OIDC on /internal); Hosting can't call an IAM-protected service.

urls="$(g run services describe "$SERVICE" --region="$REGION" --format=json)"
case "$urls" in
*"$URL"*) ;;
*) die "the service doesn't answer at $URL; TOPICTRAIL_WORKER_URL is wrong. Check 'gcloud run services describe $SERVICE'" ;;
esac

# --- 5. Hourly sweep through Cloud Scheduler (R-12a) -------------------------------------
step "Scheduler job $SWEEP_JOB"
sweep_args=(--location="$REGION" --schedule="$SWEEP_SCHEDULE" --time-zone="$TIME_ZONE"
  --uri="$URL/internal/jobs/sweep-embeddings" --http-method=POST
  --oidc-service-account-email="$TASKS_SA" --oidc-token-audience="$URL")
if exists g scheduler jobs describe "$SWEEP_JOB" --location="$REGION"; then
  g scheduler jobs update http "$SWEEP_JOB" "${sweep_args[@]}" >/dev/null
  info "updated"
else
  g scheduler jobs create http "$SWEEP_JOB" "${sweep_args[@]}" >/dev/null
  info "created"
fi

# --- 6. Hourly deletion reconciler (R-12b, BAC-42 R-8) -----------------------------------
# A Cloud Run job with the new image and the service's identity, key settings and identity
# pepper (the same `pepper_secret` as the service, BAC-80 R-3). Cloud
# Scheduler starts it through the Cloud Run Admin API as the tasks account, which may run
# this one job and nothing else.
step "Reconciler job $RECONCILE_JOB"
g run jobs deploy "$RECONCILE_JOB" --image="$IMAGE" --region="$REGION" \
  --service-account="$API_SA" --set-cloudsql-instances="$SQL_CONNECTION" \
  --set-env-vars="^|^$key_env" \
  --set-secrets="DATABASE_URL=$DB_URL_SECRET_NAME:latest${pepper_secret:+,$pepper_secret}" \
  --command=python --args=-m,app.reconcile --max-retries=0 --task-timeout=600s >/dev/null
g run jobs add-iam-policy-binding "$RECONCILE_JOB" --region="$REGION" \
  --member="serviceAccount:$TASKS_SA" --role=roles/run.invoker >/dev/null
info "deployed; $TASKS_SA_NAME may run it"
reconcile_args=(--location="$REGION" --schedule="$RECONCILE_SCHEDULE" --time-zone="$TIME_ZONE"
  --uri="https://run.googleapis.com/v2/projects/$PROJECT/locations/$REGION/jobs/$RECONCILE_JOB:run"
  --http-method=POST --oauth-service-account-email="$TASKS_SA"
  --oauth-token-scope=https://www.googleapis.com/auth/cloud-platform)
if exists g scheduler jobs describe "$RECONCILE_SCHEDULER_JOB" --location="$REGION"; then
  g scheduler jobs update http "$RECONCILE_SCHEDULER_JOB" "${reconcile_args[@]}" >/dev/null
  info "schedule updated"
else
  g scheduler jobs create http "$RECONCILE_SCHEDULER_JOB" "${reconcile_args[@]}" >/dev/null
  info "schedule created"
fi

# BAC-88 R-4: the read-only count of stored video IDs. Same identity and key settings as
# the reconciler; deployed only, run by hand:
#   gcloud run jobs execute "$CHECK_VIDEO_IDS_JOB" --region="$REGION" --wait
step "Check job $CHECK_VIDEO_IDS_JOB"
g run jobs deploy "$CHECK_VIDEO_IDS_JOB" --image="$IMAGE" --region="$REGION" \
  --service-account="$API_SA" --set-cloudsql-instances="$SQL_CONNECTION" \
  --set-env-vars="^|^$key_env" \
  --set-secrets="DATABASE_URL=$DB_URL_SECRET_NAME:latest" \
  --command=python --args=-m,app.check_video_ids --max-retries=0 --task-timeout=600s >/dev/null
info "deployed; not scheduled"

# --- 7. Smoke check ----------------------------------------------------------------------
step "Health"
if command -v curl >/dev/null && curl -fsS --max-time 60 "$URL/health" >/dev/null; then
  info "$URL/health answers"
else
  info "health check didn't answer within 60 s; see the service logs"
fi
step "Deployed $SHA. Dashboard: firebase deploy --only hosting (dashboard/README.md)"
