# FaciliTrack API

The NestJS backend for FaciliTrack: reports, Job Order Forms, job orders,
priority and routing, analytics, the archive, notifications and live updates.
The project overview, full setup and the API reference are in the
[main README](../README.md).

## Run

```sh
npm install
cp .env.example .env      # then fill in the values (see the comments in the file)
npm run start:dev         # http://localhost:3000, health check at /health
```

Production: `npm run build` then `npm run start:prod`. The live API runs on
Render from `render.yaml` at the repository root.

## Database

The schema is `prisma/schema.prisma`. A new database is created with
`npx prisma db push`, `npm run db:phase1` and `npx prisma db seed`. Changes to an
existing database are the numbered SQL files in `prisma/sql`, each applied with
its `npm run db:*` script; they are safe to run more than once.

The development and live sites share one database: apply schema changes with
care, and run `reports:clear` or `scenarios` only when you mean to.

## Scripts

| Command | What it does |
|---|---|
| `npm test` | Unit and scenario tests (Jest) |
| `npm run lint` | oxlint, type-aware |
| `npm run seed` | Trade units, categories, locations and test accounts |
| `npm run superadmin:create [-- --promote]` | Create the first Super Admin from `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` (or prompts) |
| `npm run db:super-admin` / `db:super-admin:down` | Apply or roll back the Super Admin and Developer schema change |
| `npm run db:student-number` | Add the student number column (run before deploying the API that uses it) |
| `npm run db:form-declined` | Let the GSO decline Job Order Forms (run before deploying the API that uses it) |
| `npm run categories:update [-- --confirm]` | Sync report categories with `src/reports/category-catalog.ts` |
| `npx ts-node prisma/sync-locations.ts [--apply]` | Sync campus locations with `prisma/locations-data.ts` |
| `npm run reports:clear [-- --confirm]` | Delete every report and everything tied to it (cannot be undone) |
| `npm run reports:delete -- <JO number \| text> [--confirm]` | Delete one report and everything tied to it (preview without `--confirm`) |
| `npm run reports:demo [-- --dry-run \| --remove]` | Add 7 sample reports, P1 to P4, for demos (`--remove` takes them away) |
| `npm run priority:backfill [-- --dry-run]` | Recalculate priorities of existing reports |
| `npm run scenarios` | End-to-end checks against a running API (creates reports) |

## Layout

| Folder | Contents |
|---|---|
| `src/auth`, `src/users` | Sign-in, sessions, permissions (`permissions.ts`), accounts, reporter details |
| `src/audit`, `src/system` | Audit log, system settings, maintenance mode, developer tools |
| `src/reports` | Reports, photos, categories, the one-report-per-problem check |
| `src/forms` | Job Order Forms, signatures, PDFs |
| `src/job-orders` | Job orders, offers, progress, delays, verification |
| `src/routing`, `src/priority`, `src/technicians` | Pending Reports, recommendation, priority, skills survey |
| `src/analytics`, `src/archive` | Analytics and exports, GSO and personal archives |
| `src/notifications`, `src/events`, `src/storage` | Notifications and push, Socket.IO, Supabase Storage |
