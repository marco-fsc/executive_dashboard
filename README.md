# FSC Dashboard — First Step Communities

**Executive housing outcomes dashboard for shelter and transitional housing programs.**
Built with Next.js, deployed on Vercel, authenticated via Microsoft Entra ID.

Live: <https://www.dashboard.firststepcommunities.org>

---

```bash
cd C:\Users\MarcoDelFava\PycharmProjects\PythonProject\FSC_Code\fsc_dashboard\dashboard
npx tsx scripts/push-dataset.ts "C:\Users\MarcoDelFava\PycharmProjects\PythonProject\FSC_Code\fsc_dashboard\sac_connection_model client_model 2026-12-17T1130.csv"
```

## Run Dashboard - 3 Tier report in hmis
(Run The Report)[https://sac.clarityhs.com/report/embed/117577/1]

## Quick Start

```bash
cd dashboard
npm install
npm run dev
```

Visit **http://localhost:3000**. Sign in with Microsoft or configure the local administrator below.

### Local administrator (Microsoft-independent fallback)

From the `dashboard` directory, run:

```powershell
npx tsx scripts\setup-local-admin.ts
```

This creates a strong random password, prints it once for you to save privately,
and stores only its salted scrypt hash in the git-ignored `.env.local`.
It also creates `AUTH_SECRET` locally if missing. Restart the app, then use
username **admin** and the generated password on the home page.
There is no built-in `admin/password` credential.

For the deployed dashboard, copy the printed `LOCAL_ADMIN_PASSWORD_HASH` value
into Vercel's environment variables, ensure `AUTH_SECRET` is set, and redeploy.
Do not commit either value. Running the script again rotates the local password;
update Vercel and redeploy to rotate the deployed password too.
Without the hash, local admin sign-in is disabled and its form is hidden.
The fallback uses the configured `ADMIN_EMAIL` identity, so it has the same
permissions as the Microsoft administrator, including access management.

### Microsoft sign-in troubleshooting

Set the three `AUTH_MICROSOFT_ENTRA_ID_*` variables and `AUTH_SECRET` in the
environment where the app runs, and register the matching redirect URI below.
Set `ADMIN_EMAIL` to the exact email identity returned by Microsoft for the
administrator (default: `mdelfava@firststepcommunities.org`). Other accounts
must be granted access on the Admin page; sharing the organization domain alone
does not grant access. The legacy `EXEC_ALLOWED_EMAILS` variable is not used.

---

## Project Structure

```
dashboard/                    ← Vercel root directory
├── scripts/
│   └── push-dataset.ts       ← CLI: ingest CSV → Vercel Blob
├── src/
│   ├── auth.ts               ← NextAuth config (Entra ID provider)
│   ├── middleware.ts          ← Edge middleware (route protection)
│   ├── app/
│   │   ├── page.tsx           ← Home (redirects to /dashboard)
│   │   ├── dashboard/         ← Executive dashboard
│   │   ├── supervisor/        ← Supervisor dashboard
│   │   ├── clients/           ← Client list
│   │   ├── upload/            ← CSV upload form
│   │   ├── unauthorized/      ← Auth error page
│   │   ├── api/auth/          ← NextAuth route handlers
│   │   ├── api/data/          ← Dataset metadata endpoint
│   │   ├── api/export/        ← Excel / PDF exports
│   │   ├── _actions/          ← Server actions (ingest, data load)
│   │   └── _components/       ← Shared components (TopNav, charts)
│   └── lib/
│       ├── dataset.ts         ← TypeScript types
│       ├── ingest.ts          ← CSV parsing & metric computation
│       └── metrics.ts         ← Metric definitions & constants
├── public/                    ← Static assets (logo)
├── next.config.mjs
├── package.json
└── tsconfig.json

docs/                          ← Reference documents & legacy scripts
```

---

## Web Routes

| Route | Description |
|-------|-------------|
| `/` | Redirects to `/dashboard` |
| `/dashboard` | **Executive Dashboard** — KPI cards, destination chart, length-of-stay histogram, program summary |
| `/supervisor` | **Supervisor Dashboard** — per-case-manager performance metrics, filterable by program |
| `/clients` | **Client List** — filterable table with risk flags, health status, service history |
| `/upload` | Upload a new HMIS CSV export (processes and stores in Vercel Blob) |
| `/api/export` | Excel / PDF data exports |
| `/report/preview` | **Report Preview** — Clean HTML rendering for PDF conversion (internal) |
| `/api/report/generate` | **Generate PDF Report** — Puppeteer-based PDF generation from preview HTML |

In the Program Summary on the executive dashboard and report preview, **Perm %**
and **Positive %** show the exit count followed by the percentage, e.g.
`113 (21.3%)`.

---

## Data Ingestion

HMIS data is exported from **ServicePoint** (SUP2 custom report) as CSV.

The service date comes from `Service Attendance Date`, falling back to
`Last Attendance Date`. Populated attendance always takes precedence over service
start dates, even if a service start date is newer.

Services are sometimes saved in HMIS without an attendance date (most Roseville
Road and all CAN Team services since October 2026). For **all programs**, when
both attendance values are blank (or their columns are absent), the service is
dated by its start date, provided that date is **on or after September 1, 2026**.
There is no end date. The start date comes from `Start Start Date`, then
`Start Date Date`; if the export has neither column, the rolled-up
`Last Start Date` is used. Earlier start dates do not qualify, so history before
September 2026 is unchanged. The cutoff is fixed in `dashboard/src/lib/ingest.ts`.
The normalized dataset retains the internal field name `Service Attendance Date`
for compatibility with dashboards and exports.

`Last Start Date` is one row per client and service item holding only the most
recent start date and a `Count`. It gives an exact last-service date, but those
services are counted once, on that latest date. Add the per-service start date
column to the HMIS report when exact per-period counts of unattended services
are needed.

A service is included only when its date is on or after `Project Start Date`
and on or before `Enrollment Exit Date` (falling back to `Project Exit Date`).
A blank exit date leaves the upper bound open. Out-of-range services do not affect
service totals, contact dates, or service-derived risk flags; their enrollment is
still retained. This filters invalid enrollment associations, not duplicate records
within overlapping valid enrollments.

Before September 2026, blank attendance is not replaced with a summary or
enrollment start date. Undated rows do not count as real services or reminders;
undated attempted engagements retain their separate attempted-engagement count.
For exports with no attendance columns and no per-service start column, the
legacy `Last Start Date` fallback applies to all dates. Date-only values retain their calendar date regardless of server
timezone, and invalid nonblank dates reject ingestion.

These rules apply to both web upload routes and the local push script. Existing
stored datasets must be re-ingested to apply them.
Both `/clients` and `/supervisor` read these same processed enrollment metrics;
the supervisor's `Last Real Svc` excludes attempted engagements and reminders.
Its client drawer includes both active and exited enrollments, sorted by days in
program. A returning client can therefore appear twice: an exited enrollment with
an older last-service date, and a current enrollment with a recent one. Services
after an enrollment's exit must not update that historical enrollment.
In the supervisor drawer's Clients tab, use the Status filter to show active
only (the default), all enrollments, or exited only. Click any column header
to sort, then click it again to reverse the order. Risk sorts by severity;
Status sorts active versus exited, then by exit date. Missing values sort last
in either direction. Filtering affects only the client table, not CM totals or
the Service Log.
Staff assignments accept either `Assigned Staff` or `Assigned Staff Name`, with
the former taking precedence when populated.

Run the regression tests from `dashboard` with
`node --import tsx --test src\lib\ingest.test.ts src\lib\date-filter.test.ts`.

### Executive Dashboard filters

- **Programs**: tick one or more programs, or leave "All Programs" selected.
  KPIs, the program summary, services and the Excel export combine the selection.
- **Date range**: All time (default), This month, Last month (the previous full
  calendar month), Past 3 / 6 / 12 months (the same day that many months ago
  through today), Year to date, or Custom range with a start and end date.
  The resolved dates are shown next to the selector and both ends are inclusive.
  "Today" is the Pacific-time calendar date.

The date range filters exits (by exit date) and services (by service date).
Active-client figures such as "No recent contact" always describe current
active clients as of the latest upload and never include exited clients.
Filters are kept in the URL (`program`, `range`, `startDate`, `endDate`), so a
filtered view can be bookmarked; a preset range in a bookmark stays relative to
the day it is opened.

### Option A — Upload via browser

1. Sign in as an administrator, executive, or Director/CM Supervisor and open **Upload**.
2. Click **Open Source Report in Clarity HS**, run the report, and download **CSV → All results**.
3. Choose the downloaded CSV (up to 400 MiB), click **Upload & Process**, and keep the tab open.
4. Wait for **Dashboard updated** and check the row count and timestamp. Click **View updated dashboard**.

The browser uploads directly to private Vercel Blob in parts. The server processes
the temporary CSV, saves the dataset, and attempts to remove the CSV after processing.
The report link alone does not refresh the dashboard.
Uploading replaces the shared dataset for all programs. Director/CM Supervisors
still see only their assigned program in dashboard views.

### Option B — Push from local machine

```bash
cd dashboard
npx tsx scripts/push-dataset.ts "../path/to/export.csv"
```

Requires `BLOB_READ_WRITE_TOKEN` and `INGEST_SALT` in `dashboard/.env.local`.

---

## Report Generation

The dashboard includes an enhanced PDF report generator that renders the actual dashboard HTML into professional, print-ready PDFs.

### Features

- **Multi-program reports**: Select multiple programs to generate a single PDF with one page per program
- **Date filtering**: Apply custom date ranges to filter metrics
- **Optional services table**: Include or exclude the services breakdown
- **Professional formatting**: Clean, print-optimized layouts with headers, KPI cards, and program summaries
- **Expanded exit destinations**: Program tables automatically show exit destination breakdowns

### Using the Report Generator

1. Sign in and navigate to the Executive Dashboard (`/dashboard`)
2. Apply any desired filters (programs, preset or custom date range)
3. Click **"Generate Report"** button
4. In the modal:
   - Select one or more programs (or keep "All Programs")
   - Adjust date range if needed
   - Check "Include Services Table" if desired
   - Click "Generate PDF"
5. The PDF will download automatically

### Technical Implementation

The report generator uses:
- **Puppeteer** (`puppeteer-core` + `@sparticuz/chromium`) for headless Chrome rendering
- **Preview page** (`/report/preview`) that renders clean HTML without navigation elements
- **API endpoint** (`/api/report/generate`) that converts the preview HTML to PDF
- **Print-optimized CSS** with page breaks, hidden navigation, and clean borders

**Important:** PDF generation runs entirely **on Vercel's servers** using a headless Chrome browser. Your local browser (Edge, Chrome, etc.) is not involved. The process is:
1. User clicks "Generate PDF" in their browser
2. Request sent to `/api/report/generate` on Vercel
3. Vercel launches headless Chrome, renders the preview page server-side
4. PDF is generated and sent back to the browser as a download
5. No local browser dependencies required

Reports reuse existing metric calculations and component structures, ensuring consistency with the live dashboard.

### Troubleshooting PDF Generation on Vercel

If PDF generation fails with chromium library errors:

1. **Verify function configuration**: Check that `vercel.json` is deployed with memory allocation (3008 MB minimum)
2. **Check logs**: View function logs in Vercel dashboard for detailed error messages
3. **First generation timeout**: Cold starts may take 20-30 seconds; subsequent requests are faster
4. **Memory issues**: If "out of memory" errors occur, increase `memory` value in `vercel.json`
5. **NEXTAUTH_URL**: Ensure this environment variable is set correctly in Vercel (should be your production URL)

The `@sparticuz/chromium` package is optimized for Vercel's serverless environment and includes all necessary system libraries.

---

## Environment Variables

| Variable | Description |
|----------|-------------|
| `AUTH_SECRET` | NextAuth encryption secret (`openssl rand -base64 32`) |
| `AUTH_MICROSOFT_ENTRA_ID_ID` | Entra **Application (client) ID** |
| `AUTH_MICROSOFT_ENTRA_ID_SECRET` | Entra client secret value |
| `AUTH_MICROSOFT_ENTRA_ID_ISSUER` | `https://login.microsoftonline.com/<TENANT_ID>/v2.0` |
| `ADMIN_EMAIL` | Microsoft administrator email; defaults to `mdelfava@firststepcommunities.org` |
| `LOCAL_ADMIN_PASSWORD_HASH` | Optional salted scrypt hash from the setup script; enables the `admin` fallback |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob store token |
| `INGEST_SALT` | Random salt for anonymised identifiers |

Set these in **Vercel → Project Settings → Environment Variables** for production,
and in `dashboard/.env.local` for local development.

---

## Deployment (Vercel)

| Setting | Value |
|---------|-------|
| Framework Preset | Next.js |
| Root Directory | `dashboard` |
| Node.js Version | `24.x` (set by `dashboard/package.json` engines) |
| Build Command | `npm run build` |
| Output Directory | *(default)* |

Pushes to `main` trigger automatic deployments.

### Entra Redirect URIs

Register these in the Azure App Registration:

- `http://localhost:3000/api/auth/callback/microsoft-entra-id`
- `https://www.dashboard.firststepcommunities.org/api/auth/callback/microsoft-entra-id`

---

## Tech Stack

- **Next.js 15** (App Router) + **React 19** + **TypeScript**
- **Auth.js / next-auth** 5 beta — Microsoft Entra ID provider
- **Vercel Blob** — dataset storage
- **PapaParse** — CSV parsing
- **ExcelJS** — spreadsheet export
- **Puppeteer** (`puppeteer-core` + `@sparticuz/chromium`) — HTML-to-PDF conversion
- **pdf-lib** — legacy PDF export (minimal)

---

## License

Internal use — First Step Communities.
