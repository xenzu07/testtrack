# FaciliTrack dashboard

The React dashboard for GSO coordinators and administrators: Overview, Pending
Reports, Job Orders, Job Order Forms, Technicians, Users, Analytics and the
archive. Reporters and technicians use the mobile app instead. See the
[main README](../README.md) for the whole system.

## Run

```sh
npm install
npm run dev               # http://localhost:5173
```

The dashboard calls `http://localhost:3000` by default. To use another API,
create `web/.env` with `VITE_API_URL=https://facilitrack-api.onrender.com`.
The API must list the dashboard's address in its `CORS_ORIGINS`.

## Build and deploy

```sh
npm run build             # type check, then build to dist/
```

The live dashboard is deployed on Vercel from this folder (`vercel.json`), with
`VITE_API_URL` set in the Vercel project. Each page is loaded when first
opened, so the first visit only downloads the sign-in page and the frame.

## Layout

| Path | Contents |
|---|---|
| `src/pages` | One file per page (`ReportDetailPage.tsx` holds the report workflow) |
| `src/Layout.tsx`, `src/navSection.tsx` | The frame and sidebar |
| `src/api.ts`, `src/auth.tsx`, `src/socket.ts` | API client, session, live updates |
| `src/notifications.tsx`, `public/sw.js` | Notifications and browser push |
| `src/charts.tsx`, `src/export.ts`, `src/xlsx.ts` | Analytics charts and CSV / Excel exports |
| `src/index.css` | Styles for light and dark mode |
