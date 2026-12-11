# FACILITRACK

**An Integrated Mobile and Web-Based School Facility Issue Reporting and Maintenance Monitoring System for Cavite State University – Imus Campus**

FACILITRACK lets campus users report damaged or faulty facilities from their phones, routes each report to the right maintenance trade unit, generates digital job orders, and lets technicians and coordinators track repair progress in real time.

> **Project status: 100% milestone (polished system).** All features are complete and deployed. Reporters and technicians use the Android app, GSO coordinators the web dashboard. See [Feature status](#feature-status).

| Part | Live address |
|---|---|
| API | https://facilitrack-api.onrender.com (health: `/health`) |
| Coordinator dashboard | https://testtrack-facilitrack.vercel.app |
| Android app | `FaciliTrack.apk`, built from `mobile/` (see [Building the Android app](#building-the-android-app)) |

Each part also has its own short README: [backend](backend/README.md), [web](web/README.md), [mobile](mobile/README.md). Deployment steps are in [DEPLOY.md](DEPLOY.md).

---

## Table of contents

1. [How the system works](#how-the-system-works)
2. [Tech stack](#tech-stack)
3. [Repository structure](#repository-structure)
4. [Prerequisites](#prerequisites)
5. [First-time setup](#first-time-setup)
6. [Running the project](#running-the-project)
7. [Test accounts](#test-accounts)
8. [Running the mobile app on a phone](#running-the-mobile-app-on-a-phone)
9. [Building the Android app](#building-the-android-app)
10. [API reference](#api-reference)
11. [Real-time events](#real-time-events)
12. [Data model](#data-model)
13. [Feature status](#feature-status)
14. [Testing](#testing)
15. [Git workflow for the team](#git-workflow-for-the-team)
16. [Troubleshooting](#troubleshooting)
17. [Important rules and design decisions](#important-rules-and-design-decisions)

---

## How the system works

```
Reporter (mobile)            GSO coordinator (web)              Technician (mobile)
       |                              |                                 |
 1. Report a problem:                 |                                 |
    place, category, photo,           |                                 |
    impact answers; sign the          |                                 |
    Job Order Form                    |                                 |
       |--- system sets the priority and proposes a trade unit -------->|
       |                       2. Accept or return the request          |
       |                       3. Confirm the trade unit, create        |
       |                          the job order (JO-2026-0001),         |
       |                          offer it to a technician ------------>|
       |                              |                    4. Accept or decline
       |                              |                    5. Start, post progress,
       |                              |                       report a delay, finish
       |                       6. Verify the work (or send it back)     |
 7. Rate the repair                   |                                 |
       |<------ live updates (Socket.IO) and push notifications ------->|
```

Every status change is written to the `StatusLog` table, so each report has a complete audit trail.

**Status flow:** `SUBMITTED → UNDER_REVIEW → ASSIGNED → IN_PROGRESS → COMPLETED → CLOSED`, with `DELAYED` while a job waits (materials, another trade, no access) and back to `IN_PROGRESS` when it resumes or is sent back for rework.

**One report per problem:** a new report is refused while the same building, floor, room and category already has an ongoing report (from anyone): "A similar report is already being processed. Please report a different issue or try submitting again later." The app checks this as soon as the problem is chosen (`GET /reports/similar`) and the server checks again on submit.

**Monthly limit (a precaution):** each reporter can send at most 2 reports per calendar month (campus time). Every report sent that month counts; a refused repeat was never created, so it does not. A third report is refused with 429 and the date the count starts again; the app checks when New report opens (`GET /reports/allowance`) and shows "Monthly limit reached" instead of the form. `REPORTS_PER_MONTH` changes the number (0 turns it off). See `src/reports/report-limit.ts`.

**Priority (set by the system):** `P1` Critical, `P2` High, `P3` Medium, `P4` Low. Reporters do not choose an urgency; the priority is calculated from the category's severity and the reporter's answers about safety hazards, whether the room can still be used, and how many people are affected (see `src/priority/priority-scoring.ts`). A coordinator can confirm or override it with a reason. The report's `urgency` field always matches the priority. The score runs from 0 to 100 (severity 30, safety hazard 30, room unusable 20, people affected 20; P1 from 70, P2 from 50, P3 from 30). To adjust the algorithm, change `PRIORITY_WEIGHTS` and `THRESHOLDS` in that file (the weights must still total 100; a test checks this), then run `npm run priority:backfill` to recalculate existing reports.

**Archive:** closed reports and their job orders leave the everyday lists 7 days after closing (`ARCHIVE_AFTER_DAYS`), accepted Job Order Forms 7 days after acceptance (`FORM_ARCHIVE_AFTER_DAYS`), and reporters and technicians can tidy their own phone lists (`MOBILE_ARCHIVE_AFTER_DAYS`). Archived items stay in analytics and can be restored.

**Roles:**

| Role | Uses | Can do |
|---|---|---|
| `REPORTER` | Mobile app | Report problems with a photo, sign Job Order Forms, follow and rate repairs, keep their department and contact number |
| `TECHNICIAN` | Mobile app | Answer job offers, work jobs (progress, delays, finishing photo), see their history and stats, take the skills survey |
| `COORDINATOR` | Web dashboard | Triage reports and forms, review priorities, create and assign job orders, verify work, analytics, archive |
| `ADMIN` (Campus Admin) | Web dashboard | Everything a coordinator can; looks accounts up (read-only) |
| `SUPER_ADMIN` | Web dashboard | Everything a Campus Admin can, plus account management, roles & permissions, system settings, the full audit log, maintenance mode and feature flags |
| `DEVELOPER` | Web dashboard | Technical tools only: health, API docs, technical logs, feature flags, maintenance mode, test accounts (not in production); sees a masked account list |

Access is checked with permission keys, not role names: `backend/src/auth/permissions.ts` is the one table of what each role may do (shown on the dashboard under **Roles & permissions**). Safety rules, all enforced by the server:

- a Super Admin cannot deactivate themselves or change their own role, and the last active Super Admin cannot be deactivated or demoted;
- only a Super Admin creates or changes Super Admin and Developer accounts;
- deactivating an account, and making or demoting a Super Admin, ask for the acting user's password again;
- a role change, deactivation or password reset signs the user out everywhere; deactivated users see "Your account has been deactivated. Please contact the Super Admin.";
- every account action, developer action and refused attempt is written to the append-only audit log.

**First Super Admin:** run `npm run superadmin:create` in `backend` with `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD` set (or answer its prompts). No credentials are kept in the code, and the new account must choose its own password at first sign-in. `-- --promote` turns an existing account into the Super Admin instead.

Students, faculty, and staff are all `REPORTER` accounts, distinguished by the `userType` field.

---

## Tech stack

| Part | Technology |
|---|---|
| Backend | NestJS (CommonJS), TypeScript, Prisma 6, PostgreSQL |
| Database and files | Supabase (PostgreSQL, Storage for photos and signatures) |
| Auth | JWT access tokens with server-side sessions, role-based guards |
| Real-time | Socket.IO |
| Push notifications | Web Push (dashboard), Firebase Cloud Messaging (phones) |
| Web dashboard | React 19, TypeScript, Vite, React Router, Axios |
| Mobile app | Flutter (Dart), Dio, Provider, image_picker, socket_io_client, flutter_svg |
| Hosting | Render (API), Vercel (dashboard) |

---

## Repository structure

```
facilitrack/
├── backend/                 NestJS API
│   ├── prisma/              schema.prisma, seed, SQL migrations (prisma/sql)
│   ├── scripts/             maintenance: categories, locations, clear reports, scenarios
│   └── src/
│       ├── auth/            login, sessions, JWT, roles, reporter details
│       ├── reports/         reports, photos, category catalog, one-report-per-problem check
│       ├── forms/           Job Order Forms (signature, PDF)
│       ├── job-orders/      job orders, offers, progress, delays, verification, PDF
│       ├── routing/         Pending Reports queue, technician recommendation, priority review
│       ├── priority/        priority scoring
│       ├── technicians/     technicians and the skills survey
│       ├── analytics/       dashboard and technician analytics, exports
│       ├── archive/         GSO archive and the reporter's / technician's own archive
│       ├── notifications/   in-app notifications and web/phone push
│       ├── events/          Socket.IO gateway
│       └── storage/         Supabase Storage (photos, signatures)
├── web/                     React coordinator dashboard (Vite)
│   └── src/pages/           Overview, Pending Reports, Job Orders, Forms, Technicians, Users, Analytics
├── mobile/                  Flutter app for reporters and technicians
│   └── lib/features/        auth, reporter, tech (and the shared v2 design kit), notifications, survey
├── render.yaml              API deployment (Render)
└── DEPLOY.md                deployment notes
```

---

## Prerequisites

Install these before you start:

| Tool | Version / notes |
|---|---|
| Node.js | LTS (v20 or newer) |
| Git | Any recent version |
| Flutter SDK | Stable channel; run `flutter doctor` and fix any red items |
| Android Studio | For the Android SDK, command-line tools, and emulator |
| VS Code | Recommended editor |
| Postman | For testing the API |
| A PostgreSQL database | A free [Supabase](https://supabase.com) project works |

For the Flutter Android toolchain, install **Android SDK Command-line Tools** from Android Studio's SDK Manager, then run `flutter doctor --android-licenses` and accept everything.

---

## First-time setup

### 1. Clone the repository

```bash
git clone https://github.com/xenzu07/testtrack.git
cd testtrack
```

The working branch is `polished_system`. A push to it redeploys the live API (Render) and dashboard (Vercel), so work on your own branch and merge when ready.

---

### 2. Set up the database

You have two options:

- **Use the team's shared dev database.** Ask the project owner for the `DATABASE_URL` through a private channel. Everyone then shares the same test data.
- **Create your own database.** Create a free Supabase project and use your own connection string. This keeps your test data separate.

For Supabase, go to **Connect → Session pooler (port 5432)** and copy the connection string. The username looks like `postgres.<project-ref>`, not plain `postgres`. Replace `[YOUR-PASSWORD]` with your real password and remove the square brackets. Use a password with letters and numbers only, since symbols can break the URL.

### 3. Backend

```bash
cd backend
npm install
cp .env.example .env
```

Fill in `backend/.env` (every variable is explained in `.env.example`):

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | The database (Supabase session pooler, port 5432) |
| `JWT_SECRET` | Signing sign-in tokens (a long random string) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` | Photos and signatures in Supabase Storage |
| `CORS_ORIGINS` | Web addresses allowed to call the API (the dashboard) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Browser push (optional) |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | Phone push (optional) |
| `ARCHIVE_AFTER_DAYS`, `FORM_ARCHIVE_AFTER_DAYS`, `MOBILE_ARCHIVE_AFTER_DAYS` | Automatic archive (default 7 days each; 0 turns it off) |
| `REPORTS_PER_MONTH` | Reports each reporter may send per calendar month (default 2; 0 turns the limit off) |
| `APP_ENV` | `production`, `staging` or `development` (default: production when `NODE_ENV=production`). Test-account tools are off in production |
| `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`, `SUPER_ADMIN_NAME` | Only for `npm run superadmin:create` (optional `DEVELOPER_*` outside production) |

> **Never commit `.env`.** It is listed in `.gitignore`. If you ever see it in `git status`, stop and tell the team.

For a **new, empty database**, create the tables, lock down Supabase's public API and seed the starting data:

```bash
npx prisma db push
npx prisma generate
npm run db:phase1      # Supabase security: blocks the public Data API from the tables
npx prisma db seed
```

The seed creates the trade units, the report categories (`src/reports/category-catalog.ts`), the campus locations (`prisma/locations-data.ts`) and the test accounts listed below. It is safe to run more than once.

For an **existing database**, schema changes come as numbered SQL files in `prisma/sql`, each with an npm script (`npm run db:archive`, `npm run db:user-details`, ...). They are safe to run more than once. Check that the database matches the schema with:

```bash
npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script
```

An empty script means it matches.

#### Maintenance scripts

| Command | What it does |
|---|---|
| `npx ts-node prisma/sync-locations.ts [--apply]` | Brings the locations in line with `prisma/locations-data.ts` (dry run without `--apply`) |
| `npm run categories:update [-- --confirm]` | Brings the report categories in line with the catalog (preview without `--confirm`) |
| `npm run reports:clear [-- --confirm]` | Deletes every report and everything tied to it, including stored files (preview without `--confirm`; cannot be undone) |
| `npm run reports:delete -- <JO number \| report id \| text> [--confirm]` | Deletes one report and everything tied to it, including its stored files (preview without `--confirm`; cannot be undone) |
| `npm run reports:demo [-- --dry-run \| --remove]` | Adds 7 sample reports for demos (2 × P1, 2 × P2, 2 × P3, 1 × P4), filed by two demo reporters that cannot sign in; `--remove` takes them away again |
| `npm run priority:backfill [-- --dry-run]` | Recalculates the priority of existing reports |
| `npm run scenarios` | End-to-end checks against a running API (creates reports: development database only) |

---

### 4. Web dashboard

```bash
cd web
npm install
```

The dashboard talks to `http://localhost:3000` by default. To point it elsewhere, create `web/.env` with `VITE_API_URL=http://<host>:3000`.

### 5. Mobile app

```bash
cd mobile
flutter pub get
```

The server address is passed when running or building (see [Running the mobile app on a phone](#running-the-mobile-app-on-a-phone)).

---

## Running the project

Open **three terminals** from the repository root.

**Terminal 1: backend**
```bash
cd backend
npm run start:dev
```
Wait for `Nest application successfully started`. The API runs at `http://localhost:3000`.

**Terminal 2: web dashboard**
```bash
cd web
npm run dev
```
Open `http://localhost:5173` and sign in as the coordinator.

**Terminal 3: mobile app**
```bash
cd mobile
flutter devices
flutter run -d <device id> --dart-define=API_URL=http://<your PC IP>:3000
```

**Database viewer** (optional):
```bash
cd backend
npx prisma studio
```
Opens at `http://localhost:5555`.

---

## Test accounts

The seed gives every account the password **`password123`**. On the shared database the admin account's password has since been changed; ask the project owner for it. These accounts are for development and demos; change or remove them before real use.

| Email | Role | Trade unit |
|---|---|---|
| `student@test.com` | Reporter (student) | n/a |
| `faculty@test.com` | Reporter (faculty) | n/a |
| `coordinator@test.com` | Coordinator | n/a |
| `admin@test.com` | Admin (password changed, see above) | n/a |
| `plumber@test.com`, `plumber2@test.com` | Technician | Plumbing |
| `electrician@test.com`, `electrician2@test.com` | Technician | Electrical |
| `mechanic@test.com` | Technician | Mechanical |
| `painter@test.com` | Technician | Painting |

The web dashboard only accepts coordinator and admin accounts. Reporters and technicians use the mobile app. A reporter is asked for their department and contact number at first sign-in.

---

## Running the mobile app on a phone

The app must reach a backend. Pass its address with `--dart-define=API_URL=...`:

| Where the app runs | Address |
|---|---|
| Android emulator | `http://10.0.2.2:3000` |
| Real phone on the same Wi-Fi | `http://<your PC's IPv4>:3000` |
| Any phone, live server | `https://facilitrack-api.onrender.com` |

```bash
flutter run -d <device id> --dart-define=API_URL=http://192.168.1.15:3000
```

The address can also be changed inside the app: long-press the FaciliTrack logo on the sign-in screen. A saved address takes precedence over `API_URL`.

### Real phone checklist

1. Enable **Developer options** and **USB debugging** on the phone, plug it in with a data cable, and accept the prompt.
2. Run `flutter devices` and copy your phone's id.
3. Find your PC's IP address with `ipconfig` (Wi-Fi adapter, **IPv4 Address**).
4. Put the phone and the PC on the same Wi-Fi network.
5. Allow the API through the Windows firewall (PowerShell as Administrator):
   ```powershell
   New-NetFirewallRule -DisplayName "FACILITRACK API" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
   ```
6. From the phone's browser, open `http://<your PC IP>:3000/health`. Seeing `{"ok":true}` means the phone can reach the server.
7. Run `flutter run -d <device id> --dart-define=API_URL=http://<your PC IP>:3000`.

**If the Wi-Fi blocks device-to-device traffic** (common on campus networks), use the USB tunnel instead:
```powershell
adb reverse tcp:3000 tcp:3000
```
Then use `API_URL=http://localhost:3000`. Repeat the command each time you reconnect the phone.

### Android manifest

Plain HTTP is allowed for development (`android:usesCleartextTraffic="true"` in `android/app/src/main/AndroidManifest.xml`). The live server uses HTTPS.

### Using Chrome for quick checks

`flutter run -d chrome` works for most screens (it talks to `http://localhost:3000`). Camera behavior differs on the web, so test report submission on a real phone or emulator.

---

## Building the Android app

```bash
cd mobile
# once: the Firebase settings for phone push, from the google-services.json
# downloaded from the Firebase console (the file it writes is not committed)
dart run tool/firebase_defines.dart path/to/google-services.json
flutter build apk --release --dart-define-from-file=dart_defines.json --dart-define=API_URL=https://facilitrack-api.onrender.com
```

The tool also writes `android/app/src/main/res/values/firebase_config.xml`, which lets Android start Firebase when a push arrives while the app is completely closed (neither file is committed). Without them the app still builds, but phones get no push notifications (the in-app list still works). The API must also have `FIREBASE_SERVICE_ACCOUNT_BASE64` set (on Render too) to send them.

The app asks before using notifications, the camera and the photo gallery (explaining why first). On Android it also offers to run in the background and, on phones that stop swiped-away apps (Xiaomi, Oppo, Vivo, realme, Huawei and others), opens the phone's Autostart setting, so pushes arrive while the app is closed. Profile > App permissions shows each one and turns it on later. PDFs open in a browser the user picks, after a confirmation.

The APK is written to `mobile/build/app/outputs/flutter-apk/app-release.apk`. Share it as `FaciliTrack.apk`; installing it over an older copy updates the app. An iPhone build needs a Mac with Xcode and an Apple developer account.

---

## API reference

Base URL: `http://localhost:3000` locally, `https://facilitrack-api.onrender.com` live. All routes except login and `/health` need the header `Authorization: Bearer <token>`. The controllers in `src/**/*.controller.ts` are the full reference; the main routes:

| Area | Routes |
|---|---|
| Auth | `POST /auth/login`, `GET /auth/me`, `POST /auth/change-password`, `POST /auth/logout-all`, `GET /auth/departments`, `PATCH /auth/me/details` |
| Reports | `GET /reports/options`, `GET /reports/similar?locationId=&categoryId=`, `GET /reports/allowance`, `POST /reports` (multipart, photo required), `GET /reports/mine`, `GET /reports`, `GET /reports/:id`, `PATCH /reports/:id/review`, `PATCH /reports/:id/route`, `POST /reports/:id/feedback` |
| Job Order Forms | `GET /job-order-forms/prefill/:reportId`, `POST /job-order-forms`, `GET /job-order-forms/mine`, `GET /job-order-forms`, `GET /job-order-forms/:id`, `POST /job-order-forms/:id/receive`, `/approve`, `/decline`, `GET /job-order-forms/:id/pdf` |
| Routing | `GET /routing/queue`, `GET /reports/:id/recommendation`, `GET` / `POST /reports/:id/priority` |
| Job orders | `POST /job-orders`, `GET /job-orders`, `GET /job-orders/assigned`, `GET /job-orders/technicians`, `GET /job-orders/:id`, `PATCH /job-orders/:id/technician`, `POST /job-orders/:id/accept`, `/decline`, `PATCH /job-orders/:id/status`, `POST /job-orders/:id/progress`, `/delay`, `/resume`, `PATCH /job-orders/:id/verify`, `GET /job-orders/:id/pdf` |
| Technicians | `GET /technicians`, `GET /technicians/:id/survey`, `GET` / `POST /technicians/survey` |
| Analytics | `GET /analytics/overview`, `GET /analytics/reports`, `GET /analytics/technicians/:id`, `GET /analytics/me` |
| Archive | `GET /archive`, `POST /archive/closed`, `POST` / `DELETE /archive/reports/:id`, `POST /archive/forms/accepted`, `POST` / `DELETE /archive/forms/:id`, `POST` / `DELETE /me/archive/reports[/:id]`, `POST` / `DELETE /me/archive/jobs[/:id]` |
| Notifications | `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `GET /notifications/push-config`, `POST` / `DELETE /notifications/devices` |
| Users | `GET /users` (Super Admin, Campus Admin read-only, Developer masked), `POST /users`, `PATCH /users/:id`, `PATCH /users/:id/password`, `POST /users/:id/revoke-sessions` (Super Admin) |
| Administration | `GET /audit` (filters: `action`, `actor`, `from`, `to`, `before`), `GET` / `PATCH /settings`, `GET /settings/roles` |
| Developer tools | `GET /dev/health`, `GET /dev/environment`, `GET /dev/routes`, `GET` / `POST /dev/feature-flags`, `PATCH /dev/feature-flags/:key`, `GET` / `PATCH /dev/maintenance`, `GET` / `POST /dev/test-accounts`, `PATCH` / `DELETE /dev/test-accounts/:id` |

### Common responses

| Code | Meaning |
|---|---|
| 400 | Validation failed, missing photo, or an invalid status change |
| 401 | Missing, expired, or invalid token, or wrong password |
| 403 | Your role is not allowed, or the job or report is not yours |
| 404 | Record not found |
| 429 | Too many requests: this month's reports are used up, or too many sign-in attempts |
| 409 | Conflict: a similar report is already being processed, a job order already exists, or the technician is at the active-job limit |

---

## Real-time events

The backend runs a Socket.IO gateway on the same port as the API.

- **Connect** with the JWT in the handshake: `io(url, { auth: { token } })`. Connections without a valid token are disconnected.
- **`report.statusChanged`**: a report or job changed.
  ```json
  {
    "reportId": "uuid",
    "jobOrderId": "uuid or null",
    "status": "IN_PROGRESS",
    "message": "JO-2026-0001 is now in progress",
    "at": "2026-10-27T03:36:18.787Z"
  }
  ```
  Coordinators and admins receive every event, a reporter the events for their own reports, a technician the events for their own jobs (including when a job is reassigned away from them).
- **`notification.new`**: a new in-app notification, sent only to its owner.
- Clients react by reloading from the normal REST API, so REST stays the single source of truth. Push notifications (Web Push, Firebase) reach users when the app or page is closed.

---

## Data model

| Table | Purpose |
|---|---|
| `User` | Accounts with a role, optional `userType`, a trade unit for technicians, and a reporter's department and contact number |
| `TradeUnit`, `TechnicianRole`, `TechnicianSurvey` | Trades and the technicians' skills survey |
| `IssueCategory` | Category, group, hint, severity and default trade unit (the routing rule) |
| `Location` | Building, floor, and room (unique combination) |
| `Report` | The problem, its system-set priority, status, proposed trade unit and archive state |
| `ReportPhoto` | The reporter's photo(s) |
| `JobOrderForm` | The reporter's signed request (`JOF-YYYY-NNNN`), received / approved / declined (a declined request ends the report) |
| `JobOrder`, `JobAssignment` | `JO-YYYY-NNNN`, technician offers and answers |
| `StatusLog` | One row per change: old status, new status, remarks, optional photo, who, when |
| `MaterialDelay`, `Feedback`, `PriorityAdjustment` | Delays, ratings, and coordinator priority decisions |
| `Notification`, `PushDevice` | In-app notifications and push subscriptions |

The full schema is in `backend/prisma/schema.prisma`. Schema changes are applied with the SQL files in `prisma/sql` (see the `db:*` scripts in `package.json`). The `DuplicateFlag` table and the `duplicateOf` / `mergedInto` columns belong to the removed duplicate-linking feature and are no longer used.

---

## Feature status

Built: reporting with photo and impact questions, one report per problem, Job Order Forms with signatures and PDFs, system priority with coordinator review, rule-based routing with technician recommendation, job orders with offers, progress, delays and verification, ratings, live updates and push notifications, analytics with exports, the GSO and personal archives, Supabase Storage, and deployment (Render API, Vercel dashboard, Android APK).

### Out of scope by design

- Offline report submission (the system requires a network connection)
- Predictive or AI-based assignment (routing is rule-based, with coordinator review)
- Purchasing materials, budgeting, or performing repairs

---

## Testing

```sh
cd backend && npm test && npm run lint      # unit and scenario tests (Jest), oxlint
cd web && npm run build                     # type check and build
cd mobile && flutter analyze && flutter test
```

`npm run scenarios` runs end-to-end checks against a running API with the seeded test accounts; start that API with `REPORTS_PER_MONTH=0`, since the test accounts send more than 2 reports. It creates reports, so use it on a development database only and clear them afterwards with `npm run reports:clear -- --confirm`.

For the thesis test log, keep the columns **Test ID, Scenario, Steps, Expected, Actual, Pass/Fail, Date**, and run the demo path: **reporter submits and signs → coordinator accepts the request and creates the job order → technician accepts, starts and finishes → coordinator verifies → reporter rates the repair.**

---

## Git workflow for the team

1. **Pull before you start working:**
   ```bash
   git pull
   ```
2. **Work on a branch**, not directly on `main`:
   ```bash
   git checkout -b feature/short-description
   ```
   Examples: `feature/material-delay-notice`, `fix/photo-upload-error`.
3. **Commit small and often** with clear messages:
   ```bash
   git add .
   git commit -m "add material delay notice endpoint"
   ```
4. **Push your branch and open a pull request** on GitHub for review:
   ```bash
   git push -u origin feature/short-description
   ```
5. **Merge to `main`** only after someone else has looked at it and the app still runs.

### Never commit

- `backend/.env`, `web/.env` or any file with passwords or keys
- `node_modules/`, `build/`, `dist/`, `*.tsbuildinfo`
- APK files and screenshots

Run `git status` before every commit and read the list.

### Changing the database schema

`prisma/schema.prisma` is shared, so coordinate schema changes with the team.

The live site and local development share one database, so a schema change reaches production as soon as it is applied.

1. Edit `schema.prisma` (enum values go **one per line**).
2. Write the change as the next numbered file in `prisma/sql` (additive and safe to run twice) and add an npm script for it.
3. Apply it with that script, run `npx prisma generate`, and check with the `migrate diff` command above.
4. Update `seed.ts` if the change needs new starting data, and mention the script in the pull request.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `ECONNREFUSED` in Postman or the app | The backend is not running. Start `npm run start:dev` in `backend` |
| Prisma error `P1000: Authentication failed` | Wrong database credentials. On the Supabase pooler the username must be `postgres.<project-ref>`, and the password must have no square brackets or symbols |
| Prisma `P1012` "not an enum value definition" | Enum values must each be on their own line in `schema.prisma` |
| `Role` or other Prisma types not found | Run `npx prisma generate`, then restart the backend |
| `Cannot POST /reports/options` or similar 404 | Wrong HTTP method or URL. Check the [API reference](#api-reference) |
| Dashboard shows **Offline** | Backend not running, or sign out and in again to reconnect the socket |
| Phone shows "Cannot reach the server" | Wrong `API_URL` or saved server address, different Wi-Fi networks, or the firewall rule is missing. Run the phone browser check in the real phone checklist. On the free Render plan the first request after 15 idle minutes takes about a minute |
| Dashboard on Vercel cannot sign in | The Vercel address is missing from Render's `CORS_ORIGINS`, or `VITE_API_URL` is wrong |
| `prisma generate` fails with `EPERM` on Windows | A running backend holds the query engine file. Stop it, then generate again |
| Backend error `column ... does not exist` | The database is behind the schema. Run the matching `prisma/sql` script (see [Changing the database schema](#changing-the-database-schema)) |
| `Cleartext HTTP traffic not permitted` | `usesCleartextTraffic="true"` is missing from `AndroidManifest.xml`. Stop and rerun `flutter run` |
| Mobile build fails after adding a package | Stop the app fully and run `flutter run` again. Hot reload is not enough for new plugins |
| Report form fails in Chrome | Use a real phone or emulator for photo submission |
| `flutter doctor` reports missing `cmdline-tools` | Install Android SDK Command-line Tools in Android Studio, then `flutter doctor --android-licenses` |
| Photo upload returns "Only image files are allowed" | The file is not an image, or the upload field name is not `photo` |
| Photo upload fails for a large file | The limit is 5 MB. Use a smaller image |
| Port 3000 already in use | Close the other backend terminal, or run `Get-Process node \| Stop-Process` |

---

## Important rules and design decisions

1. **Role enforcement happens on the backend.** Hiding a button in the app is not security. Every protected route uses the JWT guard and the role guard.
2. **Routing is a database lookup, not AI.** `IssueCategory.defaultTradeUnitId` decides the proposed unit, and a coordinator can always change it.
3. **Never invent data.** Materials and target dates stay empty when unknown. The system must not fill them in.
4. **A photo is required** for every report, enforced on both the app and the server.
5. **Status changes are always logged.** Any code that changes a status must write a `StatusLog` row in the same transaction.
6. **Realtime notifications never block a save.** A failed emit is logged and ignored.
7. **Prisma is pinned to version 6.** Do not upgrade to a newer major version without checking the configuration changes.
8. **The system records and communicates information.** It does not purchase materials, approve budgets, or perform repairs.
9. **Technicians only move their own jobs**, along `ASSIGNED → IN_PROGRESS → COMPLETED` (with `DELAYED` and back); only a coordinator closes a job, by verifying the work.
10. **One report per problem.** A report is refused while the same room and category already has an ongoing report; there is no duplicate linking.
12. **Two reports per reporter per month.** Checked before the photo upload and again inside the create transaction (with a per-reporter lock), so two quick sends cannot both pass.
11. **Archiving hides, never deletes.** Archived reports, jobs and forms stay in analytics and can be restored.

---

## Team

| Name | Role |
|---|---|
| _De Guzman, Joshua Dredd Stephen_ | _Backend & Mobile Developer_ |
| _Garcia, Charles Derrick_ | _Frontend Developer_ |
| _Gumapac, Grindale_ | _Backend & Mobile Developer_ |

**Adviser:** _Mr. Ricky Tepora_

**Client office:** General Services Office, Cavite State University – Imus Campus
