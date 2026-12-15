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
| `npm test` | Vitest: audit log, emulator guard (`firebase.test.ts`), teachers, people, groups, sessions, registers, devices, scans and the device endpoint, reports, CSV, form parsing, time and tag helpers, guards, access rules, deploy guard |
| `npm run test:e2e` | Builds, then runs the Playwright browser tests (see below) |
| `npm run check:db-access` | Fails if anything outside the data layer touches the DB |
| `npm run db:generate` | Generate a migration after changing `src/lib/server/db/schema.ts` |
| `npm run deploy:guard` | Exits non-zero during usage windows |

## Browser end-to-end tests

Playwright drives the production build (`node build`) in a real browser and
signs in for real through the Firebase Auth emulator. There is no test-only
auth shortcut. Two projects run: `desktop` (Desktop Chrome, port 4311) and
`mobile` (Pixel 7, port 4312, only the `auth`, `register` and `reports` specs). Each has
its own server and its own SQLite file under `.e2e/`, and the tests run
`node build` without Litestream.

```bash
npx playwright install chromium   # once
npm run test:e2e                  # builds, then runs everything
```

Iterating (after `npm run build`):

```bash
npx playwright test --project=desktop tests/e2e/auth.spec.ts
npx playwright test --ui
npx playwright show-report
```

The Auth emulator (`npx firebase emulators:start --only auth --project demo-eduqure`)
starts automatically and is reused if it is already running locally. Auth only
needs no Java, and `demo-*` projects never touch real Firebase.

Seed data (`tests/e2e/seed.ts`, written through repo functions only), per
project `<p>` (`desktop` or `mobile`):

| Data | Value |
|---|---|
| Admin | `admin.<p>@example.test` (Ada Admin) |
| Teachers | `teacher.<p>@example.test` (Thandi Teacher), `teacher2.<p>@example.test` |
| Not allowlisted | `stranger.<p>@example.test` |
| E2E Class 10A | class, last year, Mon-Fri 07:30-08:15, 3 learners, `teacher` |
| E2E Senior Choir | choir, last year, Thu 16:00-17:30, 3 learners, `teacher` |
| E2E Other Class | class, last year, only `teacher2` |
| E2E Scan Choir | choir, current year, every weekday 00:00-23:59, scan learner (tag `04A1B2C3D4FF`), `teacher` |
| E2E Report Choir | choir, last year, Thu 16:00-17:30, Lerato, Pieter and Naledi, `teacher`; 3 registers (read by `reports.spec.ts` only) |
| E2E Report Class | class, last year, Mon 07:30-08:15, Lerato and Pieter; Naledi is a former member with one row (K1, homework done), `teacher`; 3 registers with homework flags |
| Learners | 13 across grades 8-12 (Lerato, Pieter and Naledi are the report learners); Ayanda has tag `04A1B2C3D401`; 3 grade-9 learners are in no group |
| Device | "E2E Reader"; its token is in the manifest |

Register dates come from last year (use `nthWeekday` in `tests/e2e/support/dates.ts`)
so they are always in the past and deterministic.

Layout: specs are `tests/e2e/*.spec.ts`; `seed.ts` builds the data and
`global-setup.ts` writes a JSON manifest per project; `support/` holds the
fixtures, sign-in helpers and emulator helpers. A spec imports `test` and
`expect` from `support/fixtures`, reads IDs and tags from the `seed` fixture,
and signs in with `test.use({ role: 'teacher' })` (or `signInWithEmailLink`
for the sign-in flow itself).

> **Windows:** run Playwright from an upper-case `C:\...` path too. A
> lower-case `c:\...` path has not failed in this setup so far, but a
> drive-letter case mismatch is a known cause of "Requiring @playwright/test
> second time".

Specs:

| Spec | Covers |
|---|---|
| `auth.spec.ts` | sign-in (email link, Google popup), allowlist refusal, sign-out, access rules |
| `people.spec.ts` | learners: add, edit, tags (normalised, move with confirmation), erase, no carry-over between learners |
| `groups.spec.ts` | create, batch add with grade filter, assign teacher, schedules |
| `register.spec.ts` | own groups only, save, date changes, ad-hoc sessions, homework, late-arrival upgrade (desktop and mobile) |
| `reports.spec.ts` | reports list, yearly report, CSV download and endpoint, access, audit of exports, homework summary, learner history, history and homework CSVs, audit of history views (desktop and mobile for the pages) |
| `devices.spec.ts` | create and revoke devices, device scan endpoint over HTTP, scan on the register |

Rules for specs: they never write to the database directly. The only place a
spec touches the DB is `support/db.ts`, which opens it read-only for
assertions the UI cannot show (for example `upgraded_at`). Specs create their
own data through the UI (unique names via `support/unique.ts`), so a retry
never starts from the first attempt's data. `nthWeekday` throws if the
requested day falls outside the month.

## Structure

```
src/
  hooks.server.ts            session cookie -> teacher allowlist -> access rule; security headers
  lib/grades.ts              allowed grade range (one constant)
  lib/weekdays.ts            ISO weekday names
  lib/reports.ts             report counting and formatting (pure; formatPct matches Python .1f)
  lib/csv.ts                 CSV writer (BOM, CRLF, formula guard) and filenames
  lib/register-form.ts       register form field names and parsing (pure, shared with the page)
  lib/server/
    time.ts                  SAST date and time helpers
    tags.ts                  tag UID normalisation
    db/schema.ts             all tables (Drizzle)
    audit.ts                 withAudit, hash chain, verifyChain, diffChanges
    repo/sessions.ts         on-demand sessions (module functions, shared with the scan repo)
    repo/register.ts         register load and save, with access checks
    repo/reports.ts          read-only reports and CSV bodies; audits exports and learner history views
    repo/devices.ts          create, revoke and authenticate scan devices (token stored as a hash)
    repo/scans.ts            batch ingest of device scans -> attendance
    repo/                    the ONLY code that reads/writes the DB (routes use locals.repos)
    auth/                    Firebase Admin, access rules, guards, session config
    auth/device.ts           requireDevice: bearer-token check for /api/device/*
  routes/
    login/                   Google sign-in + email link
    api/auth/session         ID token -> 12h httpOnly session cookie
    api/device/scans         tag reader uploads (bearer token, see Device API)
    register                 pick a group, take a register (teachers and admins)
    reports                  report list, yearly attendance per group, homework summary, learner history, CSV downloads
    admin/people             learners, tags, erasure
    admin/groups             groups, members, group teachers, weekly schedules
    admin/teachers           allowlist + roles
    admin/devices            create (token shown once) and revoke tag readers
    admin/audit              audit log viewer + chain status
drizzle/                     migrations (0001 = audit_log triggers, hand-written; 0002 = one schedule per group per weekday; 0003 = attendance.upgraded_at)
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

**Scan attendance rule** (`repo/scans.ts`, mirrors `register.save`):

- no row: insert `present`, `source 'tag'`, `time_in` = scan time;
- tag row: lower `time_in` if the scan is earlier, otherwise nothing;
- manual `absent`: **upgrade** to `present`, `source 'tag'`, `time_in` from the
  scan, and set `attendance.upgraded_at` (audited as `attendance.upgrade`, IDs
  only). The scan path never clears `upgraded_at`; #25 does once a teacher has
  reviewed it. `register.save` leaves it alone;
- manual `excused` or `present`: never touched.

What #25 can rely on: every scan write (insert, `time_in` lowering, upgrade) sets
`updated_at` (UTC ISO) and `updated_by` = device id. A scan that changes nothing
writes nothing, so (`status`, `source`, `updated_at`) is a valid version stamp for
a register page. `source = 'tag'` with `upgraded_at IS NOT NULL` is an upgraded
row that has not been reviewed.

## Reports

Read-only, in `repo/reports.ts` (counting and formatting in `lib/reports.ts`,
shared by the page and the CSV so they cannot disagree). The rules match v1
(`client/tabs/choir_yearly_report.py`) so #16 can compare files cell by cell.

- **Columns** are the group's `sessions` rows only, sorted by date. A scheduled
  date with no session row is not a column and is in no denominator. The page
  says "N sessions held".
- **Rows** are the current members (active or inactive), sorted by surname then
  name. Former members are not rows.
- **Cells:** `present` is ✅, `excused` is 📝, `absent` or no row is ❌. Tag rows
  and upgraded rows are `present`.
- **Total** is the number of present cells. **%** is present / (sessions -
  excused) with one decimal, or `N/A` when that is 0. `formatPct` gives the same
  string as Python's `f"{x:.1f}%"` (half-to-even on exact ties, unlike `toFixed`).
- **Queries:** a fixed number (access check, group, members, sessions, one
  attendance join), grouped in memory. A unit test checks the count does not
  grow with sessions or members.
- **CSV** (`/reports/<groupId>/yearly.csv`): `Name,<YYYY-MM-DD...>,Total,%` with
  `Name` = `"<name> <surname>"`. UTF-8 with a BOM, CRLF line ends, RFC 4180
  quoting, and a cell starting with `=`, `+`, `-`, `@`, tab or CR gets a leading
  `'` (formula guard). Served as an attachment with `no-store`.
- **Access:** other teachers' groups give 404 (checked in the repo). Admins see all.
- **Audit:** the page is not logged. Each CSV export writes `export.csv`
  (`entityType: group`, `entityId` and `groupId` = the group, `changes` =
  `{ report, rows, sessions, year }`) inside the repo, after the access check and
  before any data is returned. IDs and counts only, never names or the filename.
  A refused request writes nothing.

### Homework summary

`/reports/<groupId>/homework` (class groups only; a choir gives 404).

- **Rows** are the current members, as in the yearly report. **Done** = rows with
  `homework_done = 1`, **Checked** = rows with `homework_done IS NOT NULL`, **%** =
  done / checked (`N/A` when nothing was checked). `null` is never "not done":
  absent and excused learners and sessions where homework wasn't checked are not
  counted. The page also says "checked at N of M sessions".
- **CSV** (`homework.csv`): `Name,Done,Checked,%`, filename
  `homework-<year>-<group>.csv`. Audited as `export.csv` with
  `{ report: 'homework', rows, sessions, year }`; the page is not logged.

### Learner history

`/reports/learners/<personId>?year=YYYY`.

- **Scope:** the person's current groups plus groups where they have an
  attendance row (former groups). A teacher only gets groups they are assigned
  to; no group in scope (or an unknown id) gives 404. An admin sees all, and an
  existing learner with no groups gets an empty history.
- **Rows** for the chosen year: in a current group every session is a row, and no
  attendance row reads "Absent (not marked)" (same rule as the yearly report, so
  the cards always match it). A former group shows only sessions with a row.
- **Year:** `?year` if valid, else the newest year with data (so the admin link,
  which has no `?year`, opens on real data).
- **Audit:** viewing the page writes `learner.history.view` (`entityType: person`,
  `changes` = `{ year, groups, sessions }`). The history CSV
  (`history.csv`, filename `learner-history-<year>.csv`, no name in it) writes only
  `export.csv` with `{ report: 'learner_history', rows, sessions, year }`.
- **Preloading is off for every link to a learner history**
  (`data-sveltekit-preload-data="off"`). `app.html` preloads on hover, which would
  run the page load and write a view row for a page nobody opened. Any new link to
  `/reports/learners/...` must sit inside such an element (e2e test "hovering a
  learner link writes no audit row").

## Device API (for the firmware, #12)

`POST /api/device/scans` is the only endpoint a tag reader calls. It skips
teacher sign-in in hooks and authenticates the device itself.

- **Create a device** on `/admin/devices` (admins). The token is shown once; only
  its sha256 is stored. Revoke the device there to stop it at once.
- **Auth:** `Authorization: Bearer <token>` and `Content-Type: application/json`
  (a cross-origin `text/plain` or form POST gets 403 from SvelteKit's CSRF check;
  the ESP32 sends no `Origin`). A missing, malformed, unknown or revoked token
  gets the same `401`; each failure is audited (`device.auth.failed`) without the
  token.
- **Request:** `{ "scans": [ { "id": "<uuid>", "tagUid": "04A1B2C3D4", "at": "2026-03-02T14:05:00Z" } ] }`
  - at most 200 scans per request (more gives `413`: chunk the queue);
  - `at` is a real UTC time with a `Z` (impossible dates such as `2026-02-30` or
    `T24:00:00Z` are rejected as `bad_timestamp`), no later than 5 minutes in the future and no older
    than 30 days (sync NTP before scanning);
  - `tagUid` is 8-20 hex characters (separators and case are ignored).
- **Response `200`:** `{ "accepted": [ids], "duplicates": [ids], "rejected": [ { "id", "reason" } ] }`
  - ids are echoed exactly as sent (case is kept), but the server treats ids that
    differ only in case as the same scan;
  - `accepted`: the scan was stored, whether or not it matched a session;
  - `duplicates`: the id already exists (also repeats inside one batch);
  - `rejected` (`bad_id`, `bad_tag`, `bad_timestamp`) will never be accepted on
    retry. Its `id` is the id exactly as sent, so the firmware can match it; it is
    `null` only when the sent id was not a string or was longer than 64
    characters (such an item cannot be matched: drop it by position). **Delete accepted, duplicate and rejected ids from the queue**, and log
    the rejected ones locally.
- **Other statuses:** `400` malformed body, `401` auth, `405` wrong method,
  `413` too many scans, `5xx` retry the whole batch (safe: ids are idempotent).

**Matching rule.** A scan counts for a group the learner is a member of, in the
group's year, if it falls from 60 minutes before the start to 30 minutes after
the end of that day's session (SAST). An existing session (including a teacher's
ad-hoc one) wins over the schedule. One scan maps to one session: a window that
contains the time beats one matched only through grace, then the closest start,
then choir before class, then group name. With 07:30-08:15 and 08:15-09:00, 08:10
goes to the first and 08:20 to the second. A scan that matches nothing is still
stored. Devices create scheduled sessions but never ad-hoc ones.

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
4. **Sensitive reads are logged:** learner history and exports are audited inside
   `repo/reports.ts` (with `appendAudit`, not `repos.audit.record`), viewing the
   audit log with `repos.audit.record`.
5. **Admin actions call `requireAdmin(locals)`**, even though hooks already
   guard `/admin`.
6. **Register routes call `requireTeacher(locals)`**, and `register.*` checks
   group access itself (other groups give a 404), so access doesn't depend on
   the route alone.
7. **Device tokens are stored only as a sha256 hash**, and tag UIDs, names and
   scan times never go into the audit log (scan batches record counts and IDs).
