# EduQure v2 app

Choir and class registers with homework checks. SvelteKit (TypeScript) with
SQLite, run on Cloud Run with Litestream backups. Infrastructure:
[`../infra/README.md`](../infra/README.md).

## Local development

Requires **Node 24.12+**.

```bash
cd app
npm ci
cp .env.example .env      # set BOOTSTRAP_ADMIN_EMAILS and DEV_AUTH_EMAIL to your email
npm run dev
```

`DEV_AUTH_EMAIL` signs you in as that allowlisted teacher without Firebase.
It only works under `npm run dev`; production builds ignore it.

> **Windows:** run Vitest from a path with an upper-case drive letter
> (`C:\...`). VS Code terminals sometimes open in `c:\...`, which makes Vitest
> load twice and fail with "failed to find the runner".

## Checks

```bash
npm run verify     # db-access rule + svelte-check + tests + build
```

| Script | What |
|---|---|
| `npm test` | Vitest: audit log, teachers, people, groups, time and tag helpers, guards, access rules, deploy guard |
| `npm run check:db-access` | Fails if anything outside the data layer touches the DB |
| `npm run db:generate` | Generate a migration after changing `src/lib/server/db/schema.ts` |
| `npm run deploy:guard` | Exits non-zero during usage windows |

## Structure

```
src/
  hooks.server.ts            session cookie -> teacher allowlist -> access rule; security headers
  lib/grades.ts              allowed grade range (one constant)
  lib/weekdays.ts            ISO weekday names
  lib/server/
    time.ts                  SAST date and time helpers
    tags.ts                  tag UID normalisation
    db/schema.ts             all tables (Drizzle)
    audit.ts                 withAudit, hash chain, verifyChain, diffChanges
    repo/                    the ONLY code that reads/writes the DB (routes use locals.repos)
    auth/                    Firebase Admin, access rules, guards, session config
  routes/
    login/                   Google sign-in + email link
    api/auth/session         ID token -> 12h httpOnly session cookie
    admin/people             learners, tags, erasure
    admin/groups             groups, members, group teachers, weekly schedules
    admin/teachers           allowlist + roles
    admin/audit              audit log viewer + chain status
drizzle/                     migrations (0001 = audit_log triggers, hand-written; 0002 = one schedule per group per weekday)
```

## Rules (POPIA safeguards)

1. **Every data change goes through `withAudit`** in a repo function, in the
   same transaction as the change. Routes never import the DB (enforced by
   `check:db-access`).
2. **The audit log is append-only and hash-chained.** DB triggers block UPDATE,
   and block DELETE of rows younger than 3 years. `verifyChain` detects
   tampering.
3. **No personal values in the audit log.** Use IDs, and pass personal fields
   to `diffChanges` so they are recorded by name only. Erasing a learner
   deletes the person, their memberships, attendance and linked scans; audit
   rows keep only the ID.
4. **Sensitive reads are logged** with `repos.audit.record`: learner history,
   exports, viewing the audit log.
5. **Admin actions call `requireAdmin(locals)`**, even though hooks already
   guard `/admin`.
