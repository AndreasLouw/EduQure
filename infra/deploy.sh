#!/usr/bin/env bash
# Build app/ with Cloud Build and deploy it to Cloud Run.
# Used by GitHub Actions and for manual deploys. Refuses to run during usage
# windows (app/scripts/deploy-guard.mjs) unless DEPLOY_GUARD_OVERRIDE=1.
#
# Required env: PROJECT_ID, LITESTREAM_BUCKET, PUBLIC_FIREBASE_API_KEY,
#               BOOTSTRAP_ADMIN_EMAILS (only read while no admin exists)
set -euo pipefail

: "${PROJECT_ID:?}"
: "${LITESTREAM_BUCKET:?}"
: "${PUBLIC_FIREBASE_API_KEY:?}"
REGION="${REGION:-africa-south1}"
SERVICE="${SERVICE:-eduqure}"
RUN_SA="eduqure-run@${PROJECT_ID}.iam.gserviceaccount.com"
HERE="$(cd "$(dirname "$0")" && pwd)"

node "$HERE/../app/scripts/deploy-guard.mjs"

# Deterministic Cloud Run URL, so ORIGIN is set in the same (single) rollout.
# adapter-node needs ORIGIN behind Cloud Run's proxy for form-action CSRF checks.
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
URL="https://${SERVICE}-${PROJECT_NUMBER}.${REGION}.run.app"

# --max-instances=1: Litestream supports exactly one writer.
# --no-cpu-throttling: Litestream replicates in the background between
#   requests; with request-based CPU it would stall until the next request.
gcloud run deploy "$SERVICE" \
	--project="$PROJECT_ID" \
	--region="$REGION" \
	--source="$HERE/../app" \
	--service-account="$RUN_SA" \
	--allow-unauthenticated \
	--execution-environment=gen2 \
	--min-instances=0 \
	--max-instances=1 \
	--no-cpu-throttling \
	--cpu=1 \
	--memory=512Mi \
	--concurrency=40 \
	--timeout=60s \
	--set-env-vars="^;^LITESTREAM_BUCKET=${LITESTREAM_BUCKET};FIREBASE_PROJECT_ID=${PROJECT_ID};PUBLIC_FIREBASE_PROJECT_ID=${PROJECT_ID};PUBLIC_FIREBASE_AUTH_DOMAIN=${PROJECT_ID}.firebaseapp.com;PUBLIC_FIREBASE_API_KEY=${PUBLIC_FIREBASE_API_KEY};BOOTSTRAP_ADMIN_EMAILS=${BOOTSTRAP_ADMIN_EMAILS:-};ORIGIN=${URL}" \
	--quiet

curl -fsS "${URL}/healthz" >/dev/null && echo "Deployed: ${URL}"
