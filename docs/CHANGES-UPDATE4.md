# Request of 30 December 2026

## Part 0. Old prices, buyers and profit are only for Hawas and Rifan

Only the logins "Super admin" and "Partner / Admin" get last purchase rates, what was paid before, sold prices, buyers, dues and the profit on an item.

**Every other login (Staff, Office, Billing, any new one)**

| Where | What they get now |
|---|---|
| New purchase | The item, the retail price, and today's buying rate if the switch is on. No last rates, no last sale, no "Check last purchase rate" |
| Old purchase bills | Number, date, item, seller of their own bills, papers. No amount, no payment |
| Sales | Only the bills they entered today. No older bill, buyer or price |
| Stock room, item details, search | Item, serial, condition, days, retail price (wholesale only with the tick in Users & roles). A sold item says only "Sold" |
| Items (models) | No column "Last rate" |
| My report | How many bought and sold, target. No price or profit of one item |
| Pages that are closed | Today & all transactions, Who owes whom, Receipts, Payments, Cash & Bank, GST, Reports, Returns, Bulk export |

- **What somebody entered today stays readable for him until midnight**, so that he can finish the bill, correct it and send the voucher. A voucher link that a seller got keeps working.
- **Done on the server** (`server/policy.js`): the amounts and names are not sent at all. The same rule holds for `/api/data`, `/api/records/*`, every PDF, files, the Excel of the whole book, Claude and Muse.
- A change saved by such a login never wipes what it could not see (`mergeHidden`).
- Copies of the book that older versions left in the browser are deleted at the next start.
- **Settings, Who sees what: "Staff see today's buying rate"** (on). When it is off the server compares the price with the rate itself, and a purchase above it is listed for Hawas under Prices, "Bought for more".
- An accountant login sees the whole book, because he needs it for GST. Only Hawas can make one; there is none today.

Tests: `tests/update5.test.js` puts amounts and buyers that appear nowhere else into a book and looks for them in everything staff, office and billing receive.
