# Update of 2 January 2027 (15 parts): payments, MX numbers, staff login

Nothing that was entered before is changed: no bill, payment, date or amount. Old numbers stay in the book and are still found.
Before the numbers and SKUs of the book change once, the server puts a full copy into Google Drive (“MARCX before new numbers and short
SKUs …”). Without that copy nothing is renamed.

## Parts 1 to 3 · A dealer's money

- "Confirm received" saves in one step, or says in red what is missing (live since the update before this one).
- The money is split over the open bills, the oldest first, and inside a bill over the items in order. Every line shows the MX
  number of the item, what was due and what is due after it. `src/lib/split.js`, `src/components/split.jsx`.
- "Oldest first", "One bill only", "One item only", or an amount typed on a line. One item only starts with the first item that can
  take the whole amount.
- Money that came in before the split existed is shown per item in the same order. It is worked out, nothing is rewritten.
- More than all bills is his advance, and the form says so. His next bill uses it first.
- The bill, the dues, the whole account, Cash & Bank, Money now, Home, Profit, the reports and the exports are worked out from the
  same receipt. Deleting the receipt puts all of them back.

## Part 4 · Dealer paid less

- "Close this bill. The rest is a discount" gives the discount to one item (the last one of the split, or the chosen one), with a
  reason. It gets a number D-1, D-2 …; the bill is Paid, the item stays sold, the profit and the GST on it are lower.
- Reports → "Discounts given" has the MX number of the item and who approved it.
- Only the owner and Admin give a discount. Another login that may record money asks for it, under Approvals.

## Part 5 · One series: MX

- Purchases and sales take the next number of one series (the first one is MX-451). A number is never used twice; a cancelled bill
  keeps its number. `src/lib/series.js`, `startNumbers` in `src/lib/names.js`.
- An item keeps the number of its purchase for life, on stock, bills, dues, payments and PDFs. A bill with several items: MX-460-1,
  MX-460-2.
- Receipts R-, payments to sellers P-, returns RET-, discounts D-, partner and investor money INV-. They go on from the last number
  and never start again at a new year.
- Every text of the app goes through `shown()` (`src/jsx`), so an old number like PB/26-27/0061 is shown as MX-444 with the old one
  small under it. The search, the files and the answers for Claude / ChatGPT know both.
- Lists of one day are in the order of the numbers (R-9 before R-28).

## Parts 6 and 11 · Login

- Users → Login link: WhatsApp is the first button, with a message in English and Malayalam; then Copy link, E-mail, QR code.
  "Send to all not signed in on WhatsApp" opens one chat after the other. Nothing goes out before send is pressed in WhatsApp.
- "Not signed in yet" → "Link sent" (how and when) → "Active".
- An old link opens a page with "Ask for a new link on WhatsApp", to the number in Settings → Company.
- The app can be put on the home screen (`public/manifest.webmanifest`). It opens full screen.
- "Remember this phone" keeps the login for 30 days, and each use starts the 30 days again. Owner, Admin, Partner and CA need the
  e-mailed code only on a new phone.
- A 4-digit PIN, or the fingerprint, opens the app after it was closed or after 12 hours. While a PIN is set, no token stays in the
  storage of the browser, only a key that opens nothing without the PIN. 5 wrong PINs need the password.
- My account: change the password, PIN, fingerprint, the list of phones with "Sign out" on each. The owner sees and ends the phones
  of every login. A new phone is an alert for the owner. "Switch off" ends a login everywhere.
- "Forgot password?": staff ask the owner on WhatsApp; owner, Admin, Partner and CA get a code by e-mail.

## Part 7 · The check window

Every money entry, its change and its delete shows who, how much, for which bill and item, and Money now before and after. The yes
button names the amount and wakes up after 1.5 seconds. Cancel keeps the form filled.

## Parts 8 and 10 · Who sees what

- Staff: no sales, proforma or sales return, and no tick for it. Their own purchases, sellers, files, attendance and salary, and the
  retail purchase prices. Contacts and customer documents are "Own".
- No sum of the company for Staff, Office and Billing: no stock value, counts with a total, dues, Money now, profit or cost. Hidden
  on the screen and left out of what the server sends (`server/policy.js`).
- Admin is the new name of "Partner / Admin", Investor of "Partner / investor".
- Partner (view only): sales, purchases, stock, profit, investors, Cash & Bank, dues and reports, without a button that changes
  something. On each Partner login the owner can tick "add an expense", "record money from a dealer", "record money paid to a
  seller". The server refuses everything else. No salaries, ID photos, users or settings.

## Part 9 · Short SKUs

- Codes: DAI, BLU, VOL, LOYD, LG, SNY, APL. Air conditioner: BRAND-TON/STAR (DAI-1.5/3). The kind is in the code only when a brand
  has more than one (LG-AC-1/3, LG-TV-43-UR75). `src/lib/sku.js`.
- The server renames the SKUs of the book once, on the first save after the update (`shortenSkus`). Bills, stock and prices stay with
  the item. Old codes are found, also in the price file, for 90 days.
- "SKUs to fix" on the page Items lists the ones where something is missing (a size, for example).

## Part 12 · Attendance

Only "Check in", later "Check out". The office times still work for the late marks.

## Part 13 · Papers

- Settings → Company (owner only): name, address, two phones, e-mail, GSTIN, state, bank, UPI, logo, signature or seal, the text at
  the bottom, and the WhatsApp number for login help. A preview shows how it prints.
- Every paper in Documents has WhatsApp, PDF and Print. A PDF is named like "MX-451 Name.pdf".
- No financial year, no temporary code, no empty label. An item line has the name, the MX number, the serial or "No serial yet", the
  condition and the price.
- A GST bill is refused until the GST number of the company is entered. "GST on full price" prints the taxable value with CGST and
  SGST, or IGST. Under the margin scheme (GST on our profit) the tax is not printed, because it would show the profit to the buyer
  and he cannot claim it.
- "Bill pending" is "Seller's bill not added" now, with "Add photo" and "Seller has no bill".

## Part 14 · Investor e-mails

- Money in, money out, profit and commission: the investor gets a short e-mail in English and Malayalam with the amount, the date, how
  it was paid and his total.
- The check window says where the e-mail goes, with the tick "Do not send this time", or "No e-mail saved for this investor".
- A changed amount, date or way of payment sends a correction, and a cancelled entry too.
- The page of an investor has the log: Sent, Failed or "Not sent (owner choice)", with "Send again".

## Tests

`tests/update10.test.js`, and the older tests with the new numbers, SKUs and rights.
