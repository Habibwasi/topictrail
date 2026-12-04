#!/usr/bin/env bash
# BAC-54: one-time setup of the Google Cloud resources for TopicTrail.
#
# Safe to re-run: each step creates its resource only if it doesn't exist yet (R-22).
# Creates billed resources (Cloud SQL above all). Read server/README.md "Deploying" first.
# Needs: gcloud signed in as an Owner of the project, and billing linked to it.
#
#   bash server/deploy/setup.sh

# shellcheck source=lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

require_tools

# --- 1. Billing and APIs -----------------------------------------------------------------
step "Billing and APIs"
billing="$(g billing projects describe "$PROJECT" --format='value(billingAccountName)')"
[ -n "$billing" ] || die "No billing account is linked to $PROJECT. Link one first (server/README.md)."
BILLING_ACCOUNT="${billing#billingAccounts/}"
info "billing account: $BILLING_ACCOUNT"
g services enable \
  run.googleapis.com sqladmin.googleapis.com cloudtasks.googleapis.com \
  cloudscheduler.googleapis.com cloudkms.googleapis.com secretmanager.googleapis.com \
  artifactregistry.googleapis.com cloudbuild.googleapis.com logging.googleapis.com \
  billingbudgets.googleapis.com iam.googleapis.com identitytoolkit.googleapis.com
info "APIs enabled"

# --- 2. Artifact Registry ----------------------------------------------------------------
step "Artifact Registry repository $REPO"
if exists g artifacts repositories describe "$REPO" --location="$REGION"; then
  info "exists"
else
  g artifacts repositories create "$REPO" --repository-format=docker --location="$REGION" \
    --description="TopicTrail API images (BAC-54)"
fi
policy="$(mktemp)"
trap 'rm -f "$policy"' EXIT
cat >"$policy" <<EOF
[
  {"name": "keep-recent", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": $KEEP_IMAGES}},
  {"name": "delete-older", "action": {"type": "Delete"}, "condition": {"tagState": "any"}}
]
EOF
# Without --dry-run, the policy really deletes (Keep wins over Delete).
g artifacts repositories set-cleanup-policies "$REPO" --location="$REGION" --policy="$policy" \
  >/dev/null
info "cleanup policy: keep the $KEEP_IMAGES most recent images"

# --- 3. Service accounts and project-level roles (R-4, R-12) ------------------------------
step "Service accounts"
for name in "$API_SA_NAME" "$TASKS_SA_NAME"; do
  if exists g iam service-accounts describe "$name@$PROJECT.iam.gserviceaccount.com"; then
    info "$name exists"
  else
    g iam service-accounts create "$name" --display-name="TopicTrail $name (BAC-54)"
  fi
done
# Only the two roles that can't be scoped to a single resource.
for role in roles/cloudsql.client roles/firebaseauth.viewer; do
  g projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$API_SA" --role="$role" \
    --condition=None >/dev/null
  info "$API_SA_NAME: $role"
done
# Account deletion removes the Firebase user (BAC-42 R-5a), which Firebase Authentication
# Viewer does not allow. One permission, in a custom role, instead of the broader Admin role.
if exists g iam roles describe "$AUTH_DELETE_ROLE"; then
  info "role $AUTH_DELETE_ROLE exists"
else
  g iam roles create "$AUTH_DELETE_ROLE" --title="TopicTrail Firebase user deleter" --stage=GA \
    --permissions=firebaseauth.users.delete
fi
g projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$API_SA" \
  --role="projects/$PROJECT/roles/$AUTH_DELETE_ROLE" --condition=None >/dev/null
info "$API_SA_NAME: $AUTH_DELETE_ROLE"
# The API signs Cloud Tasks OIDC tokens as the tasks account.
g iam service-accounts add-iam-policy-binding "$TASKS_SA" --member="serviceAccount:$API_SA" \
  --role=roles/iam.serviceAccountUser >/dev/null
info "$API_SA_NAME may act as $TASKS_SA_NAME"
# Cloud Build runs as the Compute Engine default account (BAC-85). The builder role covers a
# build here; Editor, which Google grants that account by default, is removed by an Owner
# (README "Project IAM (BAC-85)"), not by this script.
number="$(g projects describe "$PROJECT" --format='value(projectNumber)')"
BUILD_SA="$number-compute@developer.gserviceaccount.com"
g projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$BUILD_SA" \
  --role=roles/cloudbuild.builds.builder --condition=None >/dev/null
info "Cloud Build account: roles/cloudbuild.builds.builder"
build_roles="$(g projects get-iam-policy "$PROJECT" --flatten=bindings \
  --filter="bindings.members:serviceAccount:$BUILD_SA" --format='value(bindings.role)')"
if printf '%s\n' "$build_roles" | grep -qx roles/editor; then
  info "WARNING: the Cloud Build account still holds roles/editor." \
    "Remove it with the command in server/README.md, \"Project IAM (BAC-85)\"."
fi

# --- 4. Cloud KMS (BAC-47) ---------------------------------------------------------------
step "Cloud KMS ring $KEY_RING"
if exists g kms keyrings describe "$KEY_RING" --location="$REGION"; then
  info "ring exists"
else
  g kms keyrings create "$KEY_RING" --location="$REGION"
fi
if exists g iam roles describe "$KEY_ROLE"; then
  info "role $KEY_ROLE exists"
else
  # Exactly what the server needs: no restore, update, setIamPolicy or ring rights.
  g iam roles create "$KEY_ROLE" --title="TopicTrail per-user key user" --stage=GA \
    --permissions=cloudkms.cryptoKeys.create,cloudkms.cryptoKeyVersions.list,cloudkms.cryptoKeyVersions.destroy,cloudkms.cryptoKeyVersions.useToEncrypt,cloudkms.cryptoKeyVersions.useToDecrypt
fi
g kms keyrings add-iam-policy-binding "$KEY_RING" --location="$REGION" \
  --member="serviceAccount:$API_SA" --role="projects/$PROJECT/roles/$KEY_ROLE" >/dev/null
info "$API_SA_NAME: $KEY_ROLE on the ring only"

# --- 5. Cloud SQL and the database URL secret (R-7, R-8, R-10, R-20) ----------------------
step "Cloud SQL instance $SQL_INSTANCE (takes about 10 minutes the first time)"
if exists g sql instances describe "$SQL_INSTANCE"; then
  info "instance exists"
  # BAC-84 R-2: report an instance that still accepts plain text; changing it is the owner's step (R-3).
  ssl_mode="$(g sql instances describe "$SQL_INSTANCE" --format='value(settings.ipConfiguration.sslMode)')"
  if [ "$ssl_mode" = "ENCRYPTED_ONLY" ]; then
    info "TLS required (sslMode ENCRYPTED_ONLY)"
  else
    info "WARNING: sslMode is ${ssl_mode:-not set}, so the instance accepts connections without TLS." \
      "server/README.md (Cloud SQL TLS) says how to require it."
  fi
else
  # Enterprise edition: PostgreSQL 16 defaults to Enterprise Plus, which has no shared-core tiers.
  # Public IP with no authorised networks: reachable only through the Cloud SQL connector.
  g sql instances create "$SQL_INSTANCE" --database-version="$SQL_VERSION" --edition=ENTERPRISE \
    --tier="$SQL_TIER" --region="$REGION" --availability-type=ZONAL \
    --storage-type=SSD --storage-size=10GB --storage-auto-increase \
    --backup-start-time=02:00 --retained-backups-count="$BACKUP_COUNT" \
    --no-enable-point-in-time-recovery --deletion-protection --ssl-mode=ENCRYPTED_ONLY
fi
if exists g sql databases describe "$DB_NAME" --instance="$SQL_INSTANCE"; then
  info "database $DB_NAME exists"
else
  g sql databases create "$DB_NAME" --instance="$SQL_INSTANCE"
fi

user_exists=no
if g sql users list --instance="$SQL_INSTANCE" --format='value(name)' | grep -qx "$DB_USER"; then
  user_exists=yes
fi
if exists g secrets describe "$DB_URL_SECRET_NAME"; then
  info "secret $DB_URL_SECRET_NAME exists; user and password left as they are"
else
  [ "$user_exists" = no ] ||
    die "Database user $DB_USER exists but secret $DB_URL_SECRET_NAME doesn't. Reset the password and recreate the secret (server/README.md, 'Database password')."
  # Hex, so the URL needs no escaping. Never printed. On the command line only for the
  # duration of one gcloud call on this machine.
  password="$(openssl rand -hex 24)"
  g sql users create "$DB_USER" --instance="$SQL_INSTANCE" --password="$password" >/dev/null
  g secrets create "$DB_URL_SECRET_NAME" --replication-policy=user-managed --locations="$REGION" \
    --labels=app=topictrail >/dev/null
  printf '%s' "postgresql://$DB_USER:$password@/$DB_NAME?host=/cloudsql/$SQL_CONNECTION" |
    g secrets versions add "$DB_URL_SECRET_NAME" --data-file=- >/dev/null
  unset password
  info "user $DB_USER created; its URL is stored only in Secret Manager"
fi
g secrets add-iam-policy-binding "$DB_URL_SECRET_NAME" --member="serviceAccount:$API_SA" \
  --role=roles/secretmanager.secretAccessor >/dev/null
info "$API_SA_NAME may read $DB_URL_SECRET_NAME"

# --- 6. Cloud Tasks queue (R-11) ---------------------------------------------------------
step "Cloud Tasks queue $QUEUE"
if exists g tasks queues describe "$QUEUE" --location="$REGION"; then
  info "exists"
else
  g tasks queues create "$QUEUE" --location="$REGION" --max-attempts="$MAX_ATTEMPTS" \
    --min-backoff="$MIN_BACKOFF" --max-backoff="$MAX_BACKOFF"
fi
g tasks queues add-iam-policy-binding "$QUEUE" --location="$REGION" \
  --member="serviceAccount:$API_SA" --role=roles/cloudtasks.enqueuer >/dev/null
info "$API_SA_NAME may add tasks to $QUEUE"

# --- 7. Log exclusion: no request-log entry with a query string (R-16) ---------------------
step "Log exclusion $LOG_EXCLUSION"
if g logging sinks describe _Default --format='value(exclusions[].name)' | tr ';' '\n' |
  grep -qx "$LOG_EXCLUSION"; then
  info "exists"
else
  g logging sinks update _Default --add-exclusion="name=$LOG_EXCLUSION,filter=resource.type=\"cloud_run_revision\" AND log_id(\"run.googleapis.com/requests\") AND httpRequest.requestUrl:\"?\"" \
    >/dev/null
  info "added"
fi

# --- 8. Budget alert (R-21) --------------------------------------------------------------
step "Budget $BUDGET_NAME"
if g billing budgets list --billing-account="$BILLING_ACCOUNT" --format='value(displayName)' |
  grep -qx "$BUDGET_NAME"; then
  info "exists"
else
  currency="$(g billing accounts describe "$BILLING_ACCOUNT" --format='value(currencyCode)')"
  g billing budgets create --billing-account="$BILLING_ACCOUNT" --display-name="$BUDGET_NAME" \
    --budget-amount="$BUDGET_AMOUNT$currency" --filter-projects="projects/$PROJECT" \
    --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0 \
    >/dev/null
  info "$BUDGET_AMOUNT $currency a month; alerts at 50, 90 and 100 % to the billing account's admins"
fi

step "Setup done. Next: bash server/deploy/deploy.sh"
