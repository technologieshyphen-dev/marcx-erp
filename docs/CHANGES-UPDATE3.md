# Update 3 (29 December 2026, evening)

What the owner asked for in "MARCX developer – new changes" (Parts 1–7).
All new collections and settings are optional, so the version of the data stays 10 and nothing old changes with the deploy.

## Where things are

| Part | What | Files |
| --- | --- | --- |
| 1 | A salary comes off the profit when it is paid (salary payment or advance, on its date) | `src/lib/engine.js`, `src/lib/capital.js`, `src/lib/profit.js`, `src/pages/PayrollPage.jsx` |
| 2 | Known seller fills everything, card with the old bills, "Repeat last item", "Update this seller's saved details too?" | `src/pages/PurchasesPage.jsx`, `src/components/shared.jsx` (`ContactPicker`), `server/policy.js` (`sellerBills`) |
| 3 | Papers one by one (rename, replace, delete with a code) and all in one PDF or ZIP | `src/components/documents.jsx`, `src/sync/bundle.js`, `server/pdf.js` (`coverPdf`), `src/lib/remove.js` |
| 4 | One daily price list, Excel, Google Sheet, retail price locked for staff, wholesale price for each user | `src/lib/prices.js`, `src/pages/PricesPage.jsx`, `src/components/prices.jsx`, `server/pricesheet.js`, `server/policy.js` |
| 5 | Staff logins, own password at the first login | `src/pages/UsersPage.jsx`, `src/pages/LoginPage.jsx` (`WelcomePage`), `server/app.js` (`/users/:id/invite`, `/auth/invite`) |
| 6 | The phone number of the demo is never printed | `src/lib/format.js` (`companyPhone`) |
| 7 | "Read with AI", automatic WhatsApp messages | `server/ai.js`, `src/components/ai.jsx`, `server/whatsapp.js`, `src/lib/whatsapp.js`, `src/components/whatsapp.jsx` |

## Rules worth knowing

- **Salary**: what is agreed or approved changes no profit. Payroll shows "Salary still to pay" for information only.
- **Prices**: one line for each item (`priceList`, id `PL-<item>`), one history entry for each day. Only the owner changes them; the server refuses everybody else. An item without a retail price can be sold by staff at a typed price.
- **Wholesale price**: `users[].wholesale`, set by the owner only. For a login without it the server leaves the wholesale price out of the data, the history, the audit log, Excel and the Claude connection.
- **Sale by staff**: the retail price is locked, also on the server. Another price is a request (`saleBelowList`); the bill is made when it is approved and is entered by the person who asked.
- **Staff and old bills of a seller**: a staff login sees how many bills there are, the last date and the last item. The price is shown only for the own bills.
- **First-login link**: a random key, stored as a hash, for one use and 7 days. It stands behind the `#` of the address, so it is in no server log. No password is known to anybody but the person.
- **Read with AI** fills a form and saves nothing. An Aadhaar photo is read only after its number was covered, and never more than 4 digits come back. Without credit on Vercel AI Gateway the text reader of Google Drive does the work.
- **WhatsApp**: nothing is sent before the account is connected, the text is approved by WhatsApp and its switch is on. Only entries of today send a message. The access token is in the encrypted vault, never in the book.

## Added the same evening: links by e-mail, Muse

- **Login links by e-mail** (Users & roles): the owner types the addresses once and presses “Send”. The link (7 days, once) lets a staff, office, billing or investor login in with one press, without a password. Files: `server/app.js` (`/users/:id/invite`, `/auth/invite`), `server/mail.js` (`linkMail`, English and Malayalam), `src/pages/UsersPage.jsx`, `src/pages/LoginPage.jsx`.
- **“Get a sign-in link by e-mail”** on the sign-in page (`/auth/link`, `/auth/link/use`): 15 minutes, once, one a minute, five an hour. The answer is the same whether the login exists or not. Owner, admin and CA always use the password and the code. “Stay signed in” is 30 days; a new link from the owner or a password reset ends the older sign-ins (`users[].since`).
- **Claude or Muse** (Settings → AI & WhatsApp, `src/components/assistants.jsx`): the same MCP address and OAuth sign-in for both, no API key. Muse builds its connector from a message that is copied there. The audit log and the drafts name the assistant by the address the sign-in goes back to. The token of an assistant works for `/api/mcp` only, so it cannot write past the drafts. “Disconnect my assistants” ends them all (`users[].aiSince`).
- Tests: `tests/update4.test.js`.

## Optional environment variables

`AI_MODEL` (another model of Vercel AI Gateway), `AI_GATEWAY_API_KEY` (only outside Vercel). `CRON_SECRET` is used by the reminders at 10:00 in India (`/api/cron/morning`) too.

## Tests

`tests/update3.test.js`, with stand-ins for Google Drive, WhatsApp and the AI gateway. No real name or amount is in this repository.
