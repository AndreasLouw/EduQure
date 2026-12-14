# EduQure v2 infrastructure (Phase 0)

Everything runs in one GCP project in **africa-south1 (Johannesburg)**, so
learner data stays in South Africa.

| Piece | What | Cost at our usage |
|---|---|---|
| Cloud Run `eduqure` | SvelteKit app + SQLite, 0 to 1 instance | ~R0–R30/month |
| Cloud Storage `<project>-litestream` | Continuous SQLite replica (Litestream) | cents |
| Artifact Registry `eduqure` | Container images (newest 5 kept) | cents |
| Firebase Authentication | Google sign-in + email links | free |
| Budget alert | 50/90/100% of the monthly budget | free |

## 1. Run the setup script

Needs `gcloud` signed in as a project owner and a billing account.

```bash
gcloud billing accounts list          # pick the billing account id
PROJECT_ID=eduqure-prod \
BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX \
GITHUB_REPO=AndreasLouw/EduQure \
BUDGET=100ZAR \
  ./infra/setup-gcp.sh
```

`BUDGET`'s currency must match the billing account's currency. The script is
safe to re-run. At the end it prints the GitHub Actions variables to add.

What it locks down:
- The runtime service account can read/write **only** the Litestream bucket,
  plus Firebase Auth admin (to issue session cookies).
- The deploy service account can deploy, but its storage access is limited to
  the Cloud Build source bucket: **it cannot read the learner database**.
- GitHub Actions authenticates through Workload Identity Federation, limited
  to this repository. There are no service account keys.
- The bucket has public access prevention, versioning and 30-day soft delete.

## 2. Firebase Authentication (manual, about 5 minutes)

1. Go to <https://console.firebase.google.com>, choose **Add project**, and
   pick the **existing** GCP project.
   Decline Google Analytics.
2. **Build → Authentication → Get started → Sign-in method**:
   - Enable **Google**.
   - Enable **Email/Password**, then turn on **Email link (passwordless sign-in)**.
     Leave plain password sign-in off.
3. **Authentication → Settings → Authorized domains**: add the Cloud Run
   domain `eduqure-<project-number>.africa-south1.run.app` (and later any
   custom domain).
4. **Project settings → General → Your apps → Web app (</>)**: register an app
   called `eduqure`. Copy its `apiKey`. It is a public identifier, not a
   secret, and is restricted by the authorized domains above.
5. Optional: **Authentication → Templates** lets you set the sender name and
   wording of the sign-in email.

## 3. GitHub repository settings

Settings → Secrets and variables → Actions → **Variables**:

| Variable | Value |
|---|---|
| `GCP_PROJECT_ID`, `GCP_REGION`, `GCP_WIF_PROVIDER`, `GCP_DEPLOY_SA`, `LITESTREAM_BUCKET` | printed by the setup script |
| `PUBLIC_FIREBASE_API_KEY` | from step 2.4 |
| `BOOTSTRAP_ADMIN_EMAILS` | your email, used once to create the first admin |

Settings → Environments → create **production**, and add yourself as a
required reviewer so every deploy needs a click.

## 4. Deploy

Actions → **v2 app** → *Run workflow*, with **deploy** ticked. Or locally:

```bash
PROJECT_ID=eduqure-prod LITESTREAM_BUCKET=eduqure-prod-litestream \
PUBLIC_FIREBASE_API_KEY=... BOOTSTRAP_ADMIN_EMAILS=you@example.com \
  ./infra/deploy.sh
```

The deploy guard refuses to deploy during weekday 06:30–09:00 and Thursday
16:00–20:00 (SAST). During a rollout the old and new revisions briefly
overlap, and with a single SQLite writer, changes made in that gap can be
lost. The usage windows are set in `app/scripts/deploy-guard.mjs`.

## Operating notes

- **Restore / point-in-time recovery:**
  `litestream restore -o restored.db -timestamp 2026-11-25T08:00:00Z gs://<bucket>/eduqure.db`
  (`gcloud auth application-default login` first).
- **Why `--no-cpu-throttling`:** Litestream copies changes in the
  background. With request-based CPU it would freeze between requests. The
  instance shuts down after about 15 idle minutes, so this costs very little.
- **Why `--max-instances=1`:** SQLite with Litestream allows exactly one writer.
