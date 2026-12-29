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

Everything is in the Google Drive folder **“MARCX ERP Data”** (made automatically):

```
Live/                                   current data (JSON) + MARCX ERP Data.xlsx, + Save journal/
Periods/2026-12 (06 Dec 2026 - 05 Jan 2027)/
  Purchases/PB-26-27-0001 - Seller/     original bill, warranty, photos, checklist, voucher, payment vouchers
  Sales/INV-26-27-0001 - Dealer/        invoice and challan PDF
  Receipts/PR-26-27-0001 - Dealer/      payment screenshot, receipt PDF
  Returns/ · Expenses/ · Backup/        notes and returns · expense bills · the month's Excel + JSON zip
KYC (private)/Seller 98… - Name/        covered Aadhaar, PAN
Backups/Daily/                          last 30 days
Exports/                                CSV exports
```

* The month folder comes from the **document date** and the accounting period (6th → 5th).
* Every change becomes record-level create / update / delete operations sent to `POST /api/sync`.
* **Safe saves:** `meta.json` names a reserved Drive file id (the “slot”). A save must create that file first; Google
  lets only one save win, the other reloads and applies its change again. Bill numbers are given in the same step. The
  slot file is also a journal: a save that dies half-way is finished by the next one.
* **Backups:** every night at 02:00 India time (Vercel cron → `/api/cron/daily`), monthly on the first day of the new
  period and at “Close month”. Settings → Storage & backup lists them, downloads them and runs a restore test.
* **Do not roll the site back to a version before data version 10**: older code does not know the money accounts.
* **Older files** (uploaded before this layout) and PDFs of older bills are put in place by `server/arrange.js`: a part at each
  visit and every night, or at once from Settings → Storage & backup.
* If the server has no storage configured, the site shows a **Connect Google Drive** screen.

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
   and `CRON_SECRET` (long random string; Vercel sends it with the nightly job).
3. Deploy, open the site, connect Google Drive, then set up the company.

## Notes

* To move data from the old HTML app, export its JSON backup there and use *Drive → Restore backup…* here (owner).
* Stickers and Aadhaar photos are read **inside the browser** (Tesseract, files in `/ocr`); only the covered Aadhaar picture is
  uploaded. A payment screenshot is read there too, and a second time by the company's own Google Drive (`POST /api/ocr`; that
  copy is deleted at once).
* A bank statement is read in the browser. Its lines are kept with the last bank check of each account, the file itself is not.
* What changed in Update 1 (26 Dec 2026), with migration and tests: `docs/CHANGES-UPDATE1.md`.
* What changed in Update 2 (29 Dec 2026): `docs/CHANGES-UPDATE2.md`.
* What changed in Update 3 (29 Dec 2026, evening): `docs/CHANGES-UPDATE3.md`.
* What changed in the FINAL prompt, with test checklists: `docs/CHANGES-FINAL.md`. Moving to a database: `docs/DATABASE-PLAN.md`.
