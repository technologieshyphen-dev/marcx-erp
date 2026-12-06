# MARCX ERP · Liquid Workspace (full-stack)

React 19 + Tailwind CSS front end with a Node API that stores every record in **Google Drive**.
It is the same ERP as the original single-file `MARCX-ERP-Liquid-Workspace.html` (22 screens: stock room,
purchases, sales, GST, payroll, investors, HR…), rebuilt as an editable source project with a real backend.

```
src/                 React app (Vite + Tailwind)
  pages/             one file per screen (StockPage, SalesPage, GstPage, …)
  components/        shared UI (ui.jsx), layout, Drive sync dialog
  lib/               business rules: engine, actions (create/update/delete logic), periods, GST, seed data
  store.jsx          app state + sync to the server
  sync/              API client and record-level diff (create / update / delete operations)
server/              API: routes, auth, Google Drive client, storage backends
api/index.js         Vercel Function entry (all /api/* routes)
tests/               API tests (local files + a Google Drive mock)
```

## How data is saved

* Google Drive folder **“MARCX ERP Data”** (created automatically) holds `meta.json` and one JSON file per
  register: `sales.json`, `purchases.json`, `units.json`, `contacts.json`, `users.json`, `audit.json`, …
* Every change in the UI becomes record-level **create / update / delete** operations sent to `POST /api/sync`.
  Other signed-in users get the changes automatically (every 25 s and when the tab gets focus).
* CSV exports are also copied to **Exports/**, and backups (download, restore, reset) go to **Backups/**.
* If the server has no storage configured, the app still works in **browser mode** (localStorage), exactly
  like the original HTML file. The header button shows *Drive* or *This browser*.

### REST API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | storage status |
| POST | `/api/auth/login` | `{ login, password }` → session token + data |
| GET | `/api/data` · `/api/revision` | full data · current revision |
| POST | `/api/sync` | batch `{ ops: [{ op: create\|update\|delete, collection, id, record }], meta }` |
| GET/POST | `/api/records/:collection` | list · create |
| GET/PUT/PATCH/DELETE | `/api/records/:collection/:id` | read · replace · merge · delete |
| GET | `/api/admin/export` | full JSON backup (owner) |
| POST | `/api/admin/import` · `/api/admin/reset` | restore · demo reset (owner, backup kept first) |
| POST | `/api/exports` | save a CSV to Drive › Exports |

Sessions are HMAC-signed tokens. Password hashes are never sent to other users' browsers, investor logins are
read-only, only owners can change other users, and the audit log is append-only.

## Run locally

```bash
npm install
cp .env.example .env      # STORAGE=file + SESSION_SECRET for a quick local start
npm run dev               # http://localhost:5173  (the /api routes run inside Vite)
npm test                  # API tests
```

Demo logins: `hawaz` / `Marcx@2026` (owner), `accounts` / `Staff@2026`, `office` / `Staff@2026`,
`nimisha` / `Staff@2026`, `investor` / `Invest@2026`. Change these passwords before real use.

## Google Drive setup

**Option A – any Google account (recommended)**

1. Google Cloud Console → create a project → *APIs & Services* → enable **Google Drive API**.
2. *OAuth consent screen*: External, add your Google account as a test user (or publish the app).
3. *Credentials* → *Create credentials* → *OAuth client ID* → **Web application**, authorised redirect URI
   `http://localhost:5178/oauth2callback`.
4. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`, run `npm run google:token`, open the link,
   allow access, and copy the printed `GOOGLE_REFRESH_TOKEN`.
   (If the consent screen stays in *Testing*, Google expires refresh tokens after 7 days — publish it for production.)

**Option B – Google Workspace service account**: set `GOOGLE_SERVICE_ACCOUNT_JSON` and `DRIVE_FOLDER_ID`
(a folder in a Shared Drive where the service account is a member).

## Deploy on Vercel

1. Import the Git repository in Vercel (framework preset **Vite**; `vercel.json` is included).
2. Project → Settings → Environment Variables:
   `SESSION_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` (optional `DRIVE_FOLDER_NAME`).
3. Redeploy. Open the site, sign in as an owner — the Drive folder and files are created on first login.

Without these variables the deployment runs in browser mode, so it can be tested straight away.

## Notes

* The first sign-in creates the demo company data in Drive; use *Settings → Reset demo* or restore a backup to
  start from your own data.
* Two people saving the same register within the same second can overwrite each other's change to that
  register; document numbers (`n` counters) always move forward. For heavy multi-user use, move to a database.
