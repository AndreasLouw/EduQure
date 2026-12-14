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
| `npm test` | Vitest: audit log, teachers, people, groups, sessions, registers, form parsing, time and tag helpers, guards, access rules, deploy guard |
| `npm run check:db-access` | Fails if anything outside the data layer touches the DB |
| `npm run db:generate` | Generate a migration after changing `src/lib/server/db/schema.ts` |
| `npm run deploy:guard` | Exits non-zero during usage windows |

## Structure

```
src/
  hooks.server.ts            session cookie -> teacher allowlist -> access rule; security headers
  lib/grades.ts              allowed grade range (one constant)
  lib/weekdays.ts            ISO weekday names
  lib/register-form.ts       register form field names and parsing (pure, shared with the page)
  lib/server/
    time.ts                  SAST date and time helpers
    tags.ts                  tag UID normalisation
    db/schema.ts             all tables (Drizzle)
    audit.ts                 withAudit, hash chain, verifyChain, diffChanges
    repo/sessions.ts         on-demand sessions (module functions, shared with the scan repo)
    repo/register.ts         register load and save, with access checks
    repo/                    the ONLY code that reads/writes the DB (routes use locals.repos)
    auth/                    Firebase Admin, access rules, guards, session config
  routes/
    login/                   Google sign-in + email link
    api/auth/session         ID token -> 12h httpOnly session cookie
    register                 pick a group, take a register (teachers and admins)
    admin/people             learners, tags, erasure
    admin/groups             groups, members, group teachers, weekly schedules
    admin/teachers           allowlist + roles
    admin/audit              audit log viewer + chain status
drizzle/                     migrations (0001 = audit_log triggers, hand-written; 0002 = one schedule per group per weekday)
```

## Sessions

- **Created on demand.** A `sessions` row exists only once something is written
  for that group and date: a teacher saves a register, or (#13) a tag scan maps
  to it. **A page load never writes**: the register shows a virtual session
  worked out from the schedule.
- **Times are copied** from the schedule when the row is created, so editing a
  schedule never rewrites history.
- **Ad-hoc sessions.** On a date with no schedule a teacher may enter a start
  and end time, which creates a one-off session (audit `origin: adhoc`). Devices
  never pass times.
- **SAST.** `sessions.date` is a SAST `YYYY-MM-DD` and times are SAST `HH:MM`.
  Always use `lib/server/time.ts`, never the host time zone.
- **Homework** (class groups only): a per-session "Homework checked today"
  switch, off by default. Off saves `homework_done = null` for everyone. On saves
  `true`/`false` for present learners and `null` for the rest. The switch is not
  stored: it shows on when reopening if any row has a non-null value.

Contract for the scan repo (#13), in `repo/sessions.ts`. These are plain
functions taking an executor or transaction, not methods on `repos`:

```ts
scheduledWindow(ex, groupId, date): SessionWindow | null   // null: no schedule, no group, or date's year != groups.year
findSession(ex, groupId, date): Session | undefined
ensureSessionTx(tx, actor, groupId, date, times?): { session, created }
```

`ensureSessionTx` never opens or commits a transaction. It appends its own
`session.create` audit row to the caller's transaction, only when it inserts. It
throws `RepoError` / `NotFoundError` only before writing anything, so a caller
may catch and skip one item. An existing session wins and `times` is then
ignored.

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
6. **Register routes call `requireTeacher(locals)`**, and `register.*` checks
   group access itself (other groups give a 404), so access doesn't depend on
   the route alone.
