# Update 7 (31 December 2026): safety, staff see only their own work, proforma with hold, SKU change

## Proforma (Part 19)
- Sales → **New proforma**. Own number series `PF-26-0001`. Draft → Sent → Converted, or Expired / Cancelled / Hold released. `src/lib/proforma.js`, `src/lib/holds.js`, `src/components/proforma.jsx`.
- The items are **on hold** until “Valid until”: by SKU and quantity, or by exact serial. No other bill, challan or proforma can take them (checked on the screen and by the server). Nothing in the books changes: no stock out, sale, profit or GST.
- **Receive advance**: real money with a receipt. It comes off the invoice by itself. **Refund advance**, also after a cancel.
- **Convert to invoice**, also a part of it: the rest stays on hold. The invoice gets its number only then, so the numbers have no gap.
- PDF, WhatsApp, e-mail (from the company mailbox). Edit with history, extend, release, cancel with a reason; delete by the owner only, with the code.
- Alerts: expires tomorrow, today, has expired. Home: “Proformas on hold”. Settings: how many days a new proforma is valid.

## Part 16 · Safety
- Every button that changes money, stock, bills, salaries, logins or settings asks in a popup with names, amounts and what changes. Cancel is chosen first; Enter, a double tap or a tap outside confirms nothing; while it saves the button is off.
- A word must be typed for: Approve all, Salary paid for all, Change SKUs, bill numbers, month rule, Disconnect assistants, Restore.
- Owner + code from the company mailbox: every delete, Users & roles, role, security, “Live”.
- Payroll: warning before the salary day, undo of an approval by the owner with a reason, a month is paid once.
- A backup to Drive before: Approve all, Salary paid, Import prices, Change SKUs, Live, month close. Every night a full one; a failed one is an alert and an e-mail.
- Sign-in: 5 wrong passwords lock for 15 minutes, mail for a new phone, codes work once for 10 minutes, 30 minutes without use signs owner and admins out, phone remembered for 30 days, fingerprint / face, links work once for 24 hours and go by e-mail or WhatsApp, sessions of each login with “Sign out everywhere”, Sign out with the word.
- All rules go by role. An admin cannot delete, change logins, security, Live, bill numbers or the month rule.

## Part 17 · Staff
- The server sends a staff login only its own work (`server/policy.js`, `staffBook`): own purchases, their sellers and files, own payments, advances, salary, attendance, the purchase price list and “In stock” without a number.
- No stock room, items, sales, profit, reports, bank, dues, other people. **Sales** only when the owner ticks it for that login; the old tick of every staff login was taken off once.
- “Purchase price” = the retail range, grouped by category. More than its upper price needs a reason and is listed under “Bought for more”.
- New page “My transactions”. Own bills can be corrected with a reason (after Live: by approval).
- For the owner and admins: “Entered by” on bills, contacts, payments, expenses, receipts and seller bills, with a filter by login.

## SKU change
- Items → “New SKU for … items”: popup with the full list, the word CHANGE, a backup first, everything in one step. Names are written cleanly (“Daikin 1.5 ton 3 star”). The old code is still found. An item without its size stays as it is.

## Tests
`npm test`: 220. New: `tests/update8.test.js`.
