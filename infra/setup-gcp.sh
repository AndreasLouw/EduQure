#!/usr/bin/env bash
# Phase 0: one-off GCP setup for EduQure v2. Safe to re-run (skips what exists).
#
# Creates: project (optional), APIs, Artifact Registry repo, Litestream bucket,
# runtime + deploy service accounts with least privilege, GitHub Actions
# Workload Identity Federation, and a monthly budget alert.
#
# Usage:
#   PROJECT_ID=eduqure-prod BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX \
#   GITHUB_REPO=AndreasLouw/EduQure BUDGET=100ZAR ./infra/setup-gcp.sh
#
# BUDGET's currency must match the billing account's currency (e.g. 6USD).
#
# Afterwards, do the manual Firebase steps in infra/README.md.
set -euo pipefail

: "${PROJECT_ID:?set PROJECT_ID}"
: "${BILLING_ACCOUNT:?set BILLING_ACCOUNT (gcloud billing accounts list)}"
: "${GITHUB_REPO:?set GITHUB_REPO, e.g. owner/repo}"
REGION="${REGION:-africa-south1}"
BUDGET="${BUDGET:-100ZAR}"
BUCKET="${BUCKET:-${PROJECT_ID}-litestream}"
SERVICE="${SERVICE:-eduqure}"
RUN_SA="eduqure-run@${PROJECT_ID}.iam.gserviceaccount.com"
DEPLOY_SA="eduqure-deploy@${PROJECT_ID}.iam.gserviceaccount.com"
G="gcloud --project=${PROJECT_ID} --quiet"

step() { printf '\n==> %s\n' "$*"; }

step "Project ${PROJECT_ID}"
if ! gcloud projects describe "$PROJECT_ID" >/dev/null 2>&1; then
	gcloud projects create "$PROJECT_ID" --name="EduQure"
fi
gcloud billing projects link "$PROJECT_ID" --billing-account="$BILLING_ACCOUNT" >/dev/null
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"

step "Enable APIs"
$G services enable \
	run.googleapis.com \
	artifactregistry.googleapis.com \
	cloudbuild.googleapis.com \
	storage.googleapis.com \
	iam.googleapis.com \
	iamcredentials.googleapis.com \
	sts.googleapis.com \
	identitytoolkit.googleapis.com \
	firebase.googleapis.com \
	billingbudgets.googleapis.com \
	cloudscheduler.googleapis.com

step "Artifact Registry repo (container images)"
$G artifacts repositories describe "$SERVICE" --location="$REGION" >/dev/null 2>&1 ||
	$G artifacts repositories create "$SERVICE" --repository-format=docker --location="$REGION" \
		--description="EduQure images"
# Keep image storage (the only steady cost) small: delete all but the newest 5 images
cat >/tmp/eduqure-ar-cleanup.json <<'JSON'
[{"name":"keep-recent","action":{"type":"Keep"},"mostRecentVersions":{"keepCount":5}},
 {"name":"delete-rest","action":{"type":"Delete"},"condition":{"tagState":"ANY"}}]
JSON
$G artifacts repositories set-cleanup-policies "$SERVICE" --location="$REGION" \
	--policy=/tmp/eduqure-ar-cleanup.json --no-dry-run >/dev/null

step "Litestream bucket gs://${BUCKET} (in ${REGION}: data stays in South Africa)"
gcloud storage buckets describe "gs://${BUCKET}" --project="$PROJECT_ID" >/dev/null 2>&1 ||
	gcloud storage buckets create "gs://${BUCKET}" --project="$PROJECT_ID" --location="$REGION" \
		--uniform-bucket-level-access --public-access-prevention
# Object versioning + 30-day soft delete protect the replica from accidental deletion
gcloud storage buckets update "gs://${BUCKET}" --versioning --soft-delete-duration=30d >/dev/null

step "Service accounts"
$G iam service-accounts describe "$RUN_SA" >/dev/null 2>&1 ||
	$G iam service-accounts create eduqure-run --display-name="EduQure Cloud Run runtime"
$G iam service-accounts describe "$DEPLOY_SA" >/dev/null 2>&1 ||
	$G iam service-accounts create eduqure-deploy --display-name="EduQure GitHub deploy"

# Runtime: read/write ONLY the Litestream bucket, and use Firebase Auth admin
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET}" \
	--member="serviceAccount:${RUN_SA}" --role="roles/storage.objectUser" >/dev/null
$G projects add-iam-policy-binding "$PROJECT_ID" \
	--member="serviceAccount:${RUN_SA}" --role="roles/firebaseauth.admin" --condition=None >/dev/null

# Deploy: build from source and roll out Cloud Run, acting as the runtime SA
for role in roles/run.admin roles/cloudbuild.builds.editor roles/artifactregistry.writer \
	roles/serviceusage.serviceUsageConsumer; do
	$G projects add-iam-policy-binding "$PROJECT_ID" \
		--member="serviceAccount:${DEPLOY_SA}" --role="$role" --condition=None >/dev/null
done
# Source uploads go to the Cloud Build bucket. Scope storage access to that
# bucket only, so the deploy identity can NOT read the learner database.
$G projects add-iam-policy-binding "$PROJECT_ID" \
	--member="serviceAccount:${DEPLOY_SA}" --role="roles/storage.admin" \
	--condition="title=cloudbuild-source-only,expression=resource.name.startsWith(\"projects/_/buckets/${PROJECT_ID}_cloudbuild\")" >/dev/null
$G iam service-accounts add-iam-policy-binding "$RUN_SA" \
	--member="serviceAccount:${DEPLOY_SA}" --role="roles/iam.serviceAccountUser" >/dev/null
# Cloud Build's default SA builds the image from source
$G projects add-iam-policy-binding "$PROJECT_ID" \
	--member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
	--role="roles/run.builder" --condition=None >/dev/null 2>&1 || true

step "Workload Identity Federation for GitHub Actions (no long-lived keys)"
POOL=github
PROVIDER=github
$G iam workload-identity-pools describe "$POOL" --location=global >/dev/null 2>&1 ||
	$G iam workload-identity-pools create "$POOL" --location=global --display-name="GitHub Actions"
$G iam workload-identity-pools providers describe "$PROVIDER" --location=global \
	--workload-identity-pool="$POOL" >/dev/null 2>&1 ||
	$G iam workload-identity-pools providers create-oidc "$PROVIDER" --location=global \
		--workload-identity-pool="$POOL" --issuer-uri="https://token.actions.githubusercontent.com" \
		--attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
		--attribute-condition="assertion.repository == '${GITHUB_REPO}'"
$G iam service-accounts add-iam-policy-binding "$DEPLOY_SA" \
	--role="roles/iam.workloadIdentityUser" \
	--member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/attribute.repository/${GITHUB_REPO}" >/dev/null

step "Budget alert (${BUDGET}/month; alerts at 50/90/100%)"
if ! gcloud billing budgets list --billing-account="$BILLING_ACCOUNT" --format='value(displayName)' |
	grep -qx "EduQure ${PROJECT_ID}"; then
	gcloud billing budgets create --billing-account="$BILLING_ACCOUNT" \
		--display-name="EduQure ${PROJECT_ID}" \
		--budget-amount="${BUDGET}" \
		--filter-projects="projects/${PROJECT_ID}" \
		--threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0
fi

cat <<EOF

Done. Add these to the GitHub repo (Settings > Secrets and variables > Actions > Variables):
  GCP_PROJECT_ID           = ${PROJECT_ID}
  GCP_REGION               = ${REGION}
  GCP_WIF_PROVIDER         = projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/providers/${PROVIDER}
  GCP_DEPLOY_SA            = ${DEPLOY_SA}
  LITESTREAM_BUCKET        = ${BUCKET}

Next: the Firebase steps in infra/README.md, then the first deploy (infra/deploy.sh).
EOF
