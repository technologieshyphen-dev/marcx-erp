# MARCX ERP · Liquid Workspace (full-stack)

React 19 + Tailwind CSS front end with a Node API that stores every record in **Google Drive**.
It is the same ERP as the original single-file `MARCX-ERP-Liquid-Workspace.html` (22 screens: stock room,
purchases, sales, GST, payroll, investors, HR…), rebuilt as a real application: no demo data, a first-run
company setup, server-side sign-in with e-mailed two-step codes, and Google Drive storage.

```
src/                 React app (Vite + Tailwind)
  pages/             one file per screen (StockPage, SalesPage, GstPage, …)
  components/        shared UI (ui.jsx), layout, Drive sync dialog
  lib/               business rules: engine, actions (create/update/delete logic), periods, GST, empty-company setup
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
* **MARCX ERP Data.xlsx** in the same folder is an Excel copy of the books — one sheet per register (Sales, Purchases,
  Stock units, Contacts, Expenses, Payroll…, with invoice lines etc. on their own sheets). It is rebuilt automatically
  after every change; owners and the accountant can also download it from the Backup button. Editing the Excel file
  does not change the app.
* CSV exports are also copied to **Exports/**, and backups (download, restore) go to **Backups/**.
* If the server has no storage configured, the site shows a **Connect Google Drive** screen. The owner can still
  choose *Use this browser only* (data stays on that device). The header button shows *Drive* or *This browser*.

## First run and sign-in

1. The first visit (empty Drive folder) opens **Set up your company**: company details, opening cash/bank and the
   owner login (name, username, e-mail, password). No demo records are created.
2. A 6-digit code is e-mailed to the owner to confirm the address works, then the empty company is created.
3. Owners and accountants get a new e-mailed code at every sign-in (Settings → Security → two-step). Codes work once,
   expire after 10 minutes and are cancelled after 5 wrong tries. Staff and investors sign in with a password.
4. Add staff, accountants and investors in **Users & roles** (owners/accountants need an e-mail).

If e-mail ever stops working, set `TWO_STEP=off` in Vercel and redeploy to sign in with passwords only.

### REST API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | storage status |
| POST | `/api/setup` | first run only: company + owner (e-mails a code, then `{ challenge, code }`) |
| POST | `/api/auth/login` | `{ login, password }` → session, or `{ twoStep, challenge }` |
| POST | `/api/auth/verify` | `{ challenge, code }` → session token + data |
| GET | `/api/data` · `/api/revision` | full data · current revision |
| POST | `/api/sync` | batch `{ ops: [{ op: create\|update\|delete, collection, id, record }], meta }` |
| GET/POST | `/api/records/:collection` | list · create |
| GET/PUT/PATCH/DELETE | `/api/records/:collection/:id` | read · replace · merge · delete |
| GET | `/api/admin/export` | full JSON backup (owner) |
| POST | `/api/admin/import` | restore a JSON backup (owner, backup of current data kept first) |
| POST | `/api/exports` | save a CSV to Drive › Exports |

Sessions are HMAC-signed tokens. Password hashes are never sent to other users' browsers, investor logins are
read-only, only owners can change other users, and the audit log is append-only.

## Run locally

```bash
npm install
cp .env.example .env      # set STORAGE=file + SESSION_SECRET for a quick local start
npm run dev               # http://localhost:5173  (the /api routes run inside Vite)
npm test                  # API tests (local files + a Google Drive/Gmail mock)
```

With `STORAGE=file` there is no e-mail, so the setup creates the company with two-step sign-in switched off.

## Google Drive setup (inside the app — no terminal)

Open the site. Until Google is connected it shows **Connect Google Drive**:

1. In Google Cloud: create a project, enable **Google Drive API** and **Gmail API**, set up the Google Auth Platform
   (External) and **publish** the app, then create an **OAuth client → Web application** with the redirect URI shown on
   the screen (`https://<your-site>/api/google/callback`).
2. Enter the **Setup key** (Vercel env `SETUP_KEY`), the **Client ID** and **Client secret**, click **Connect with
   Google** and allow *Drive files created by this app* and *send e-mail*.
3. The Google login is stored encrypted (AES-256-GCM, key from `SESSION_SECRET`) in the project's private Vercel Blob
   store. The company setup opens next.

Once the company exists, only a signed-in owner can reconnect (Drive button → *Reconnect Google*).

**Alternative – environment variables:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`
(get the token with `npm run google:token`), or a Workspace service account (`GOOGLE_SERVICE_ACCOUNT_JSON` +
`DRIVE_FOLDER_ID`, no e-mail codes). Environment variables win over the in-app connection.

## Deploy on Vercel

1. Import the Git repository in Vercel (framework preset **Vite**; `vercel.json` is included).
2. Add a **private Blob store** to the project (sets `BLOB_READ_WRITE_TOKEN`) and the env vars `SESSION_SECRET`
   (long random string) and `SETUP_KEY` (one-time key for connecting Google).
3. Deploy, open the site, connect Google Drive, then set up the company.

## Notes

* To move data from the old HTML app, export its JSON backup there and use *Drive → Restore backup…* here (owner).
* Two people saving the same register within the same second can overwrite each other's change to that
  register; document numbers (`n` counters) always move forward. For heavy multi-user use, move to a database.
