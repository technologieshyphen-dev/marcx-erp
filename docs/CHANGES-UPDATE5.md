# Update of 30 December 2026: Parts 9 to 12

## 9 · Purchase numbers MX-444, MX-445 …
- `src/lib/series.js`: the server starts the series once, after the highest sheet number in the book (`startBuySeries`). `settings.purchaseNo` and the counter `n.MX` hold it; only the owner changes the next number (Settings → Bills). A number is never given twice.
- Bills from before keep their id (`PB/…`). People see the number of the sheet (`buyName`): "Sheet: mrc-386", "Sheet bill mrc-442" or "mrc 442" in the remark gives MX-386 / MX-442, with the old number in small letters. Settings → Bills lists the bills without a sheet number.
- Temporary serials are `TMP-26-0001`; the old `MX-26-…` ones are renamed once, with the same digits. Searching the old name still finds them.
- Payment vouchers (`PM/…`) and sale bills are as before.

## 10 · Deleting
- Only the owner deletes or cancels (`/remove`, `/changes/decide`, e-mail approval). Everybody else has "Ask to delete". An ordinary save that would delete or cancel is refused for everybody, the owner too (`GUARDED` in `server/policy.js`).
- `server/deleted.js` writes a row into the Google Sheet "MARCX deleted records" first (one tab for each kind: the record, items, payments, files, who entered it and when, who deleted it, when, why, and a full copy). The sheet is read again to be sure. If that fails, nothing is deleted and the error is shown. A sheet that was thrown away is made again with all rows.
- Codes: to delete, only to the connected company mailbox; the owner's other codes to that mailbox and his own address (`settings.codeMails`); other logins get their own login code. A request to delete is mailed to the company mailbox only.

## 11 · E-mails
- All go out from the connected Google account. `src/lib/mails.js` lists the kinds, each with a switch (`settings.mails`). Settings → E-mails shows the switches and the log (to whom, what, when, sent or not). Codes and links are never written into the log.
- Partners and investors: money put in, taken out, commission, profit, profit share, other entries; with date, amount, payment method and new balance.
- Staff (`staff.email`, else the address of the login): salary slip and advance slip with the PDF. Payments older than 10 days send nothing by themselves; "E-mail" on the payslip and on the advance sends a slip by hand.

## 12 · Investor profit
- Page of each investor, tab "Profit": put in, taken out, balance, how long, what the money would earn at 10, 12, 16 and 18 % a year (balance of each day × rate ÷ 365), and what the business really earned in the same days.
- "Pay profit" / "Pay commission": any amount, account and date. It is an expense ("Investor profit") with the name (`expenses.who`); the capital stays as it is.
- Only the owner sees partners and investors. Admins and the CA get the capital entries without names, so cash and the total profit stay right (`withoutInvestors` in `server/policy.js`). Closing a month is for the owner too.
