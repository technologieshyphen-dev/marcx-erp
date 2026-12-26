# Update 1 (26 Dec 2026): what changed, the data migration, test checklist

Order of work as in the prompt (section 9). The book goes from **data version 9 to 10** by itself at the first visit after
the deployment; a backup of the old book is saved in Drive first. Do not roll the site back to a version before 10.

## 1. Payment screenshot: the right amount (section 5)

**Changed**
- The ₹ sign is no longer read as a 2 or a 7. Every place on the picture that shows the amount is compared; when they do not
  agree, the amount stays empty and must be typed.
- Two readers: in the browser (Tesseract) and Google Drive of the company account. The copy for Google is deleted at once.
- Screenshot and form side by side, the amount cut out and enlarged, how sure each field is.
- “Amount checked ✓” must be ticked. From ₹50,000 (Settings) the amount is typed a second time. The server checks this too.
- What was read, what was saved and who checked it are in the audit log.

**Migration:** `settings.retypeAbove = 50000`. Old receipts stay as they are.

**Test**
1. ₹3,000 screenshot → 3000 is filled in; “Confirm received” is grey until the tick.
2. ₹75,000 screenshot → a second box asks for the amount again; a wrong amount keeps the button grey.

## 2. Money accounts and “Money now” (sections 4a, 4b)

**Changed**
- Settings → Money accounts: cash, bank accounts (last 4 digits), UPI that pays into a bank account. Opening balance with its date.
- Every receipt, payment, expense, salary, advance, credit, repair and capital entry has its account. The last choice is offered.
- Home starts with **Money now**: total, each account, today in and out, last bank check. Tap → statement, PDF and Excel.
- Below zero → red alert with a button to the place where it is corrected. “Wrong account?” on each entry, “Move money”.

**Migration:** accounts *Cash in hand*, the bank and the UPI from Settings are made. Each old entry gets the account that fits its
way of paying (cash → cash, UPI → UPI, bank / cheque → bank). Old opening cash and bank are carried over, totals do not change.

**Test**
1. Enter the opening balance of each account → the card shows the right total.
2. Enter an expense larger than the cash → red alert, “Open the statement”.

## 3. Purchase without serial, remarks, photos, documents (sections 1, 2, 3, 3A)

**Changed**
- “No serial number” + reason → temporary number `MX-26-0001`, “Serial pending” in the Stock room; it can be sold; the real
  serial is added later and replaces it everywhere.
- Remarks (300 letters, quick buttons, Malayalam works) on purchase, sale, challan, proforma, receipt and returns, with “Print on bill”.
- Photos keep 1600 px or more. Under 50 KB, under 1000 px or blurred → “Photo too small or unclear – take again”. Only an admin can keep such a photo.
- Every file needs an answer to “What is this?”. The type can be changed later (logged).
- New page **Customer documents**: search, deals with number and staff, files by type, ZIP of all files. ID files only for the owner, admins and the CA.
- “Purchases without seller ID”: Remind (WhatsApp) and Attach.

**Migration:** none for old files; they appear under their old type.

**Test**
1. Purchase with “No serial number” → MX number, sell it.
2. Remark with “Print on bill” on / off → on the PDF / not on the PDF.
3. Tiny photo → refused. Three files → cannot be saved before each has a type.
4. Customer documents → search a mobile number → deals → Download all. A staff login cannot open the ID files.

## 4. Delete and cancel with approval (section 6)

**Changed**
- Tick one or many → Delete. Staff send one request for the group; Hawas and Rifan get an e-mail; one approval does all.
- An admin types the 6-digit code from the e-mail. GST bills, notes and receipts with a number are **cancelled**, the number stays.
- Recycle bin for 30 days with Restore; the night job empties it.
- Settings → **Reset all demo data** (super admin, code + the word RESET): backup is made and opened again first; users, settings, accounts,
  items and prices stay; numbering starts from 0001. Not possible after a month is closed.

**Migration:** empty list `bin`.

**Test:** checklist points 7, 8, 9 and 11 of the prompt.

## 5. Payroll (section 7)

**Changed**
- Staff profile: photo, role, team, salary from a chosen month, incentive rule, UPI / bank for the salary, ID (last 4 digits), active / left.
- Monthly sheet: attendance by tapping days, or total days typed. Leave above the free days, incentive and advance are worked out and can be changed;
  other additions and deductions need a remark. **Draft → Approved → Paid.** Only an admin approves; approved figures do not move any more.
- “Pay all” from one account; every payment has its own audit line. Payslip in English and Malayalam, PDF and WhatsApp. Staff ledger for any dates.
- A month from Excel: template → upload → preview → save. Expense of that period, money out of the chosen account.

**Migration:** `settings.payrollFrom = 2027-01` (live payroll starts 6 Jan 2027), unless the book already has salaries. `settings.weeklyOff = Sunday`.

**Test**
1. Payroll → “Add December 2026 from Excel” → download, fill, upload, check, save → Reports show the salaries in December, the account went down.
2. After 6 January: change a row, approve, pay, open the payslip, send it on WhatsApp.

## 6. Bank check and easier screens (sections 4c, 8)

**Changed**
- Cash & Bank → **Bank check**: Excel, CSV or PDF (also with a password) → Matched / In bank, not in ERP / In ERP, not in bank. Each
  difference has a button: enter it, move it to the right account, or write a remark. “Last checked on …” on the Money now card.
- One main button, always at the bottom on phones. Malayalam words beside titles and fields. Every alert says what to do and opens the right screen. Every
  list row opens its record.
- **Undo** for 10 seconds after a save. Bills, receipts, logins and requests are posted at once and are cancelled instead.

**Migration:** empty list `bankChecks`.

**Test**
1. Upload a statement → correct one difference → “Save the new result”.
2. Save an expense → Undo → it is gone and never reached Google Drive.

## 7. Added afterwards (26 Dec, evening)

**Changed**
- **Other income** (Expenses → Other income, or “+” → Other income): bank interest, cashback, refund of a cost. It goes into the chosen account
  and into the profit of its period, never into the turnover or the GST pages. Bank check knows an interest line and offers this entry by itself.
  Hawas and Rifan can delete it (e-mail code), others ask. Staff do not see it.
- The **old Excel type (.xls)** can be uploaded: bank statement, December salaries, price list, dealer's serial list. A file with a password must
  be saved without it first (a PDF with a password works).

**Migration:** none. The list `income` starts with the first entry.

**Test**
1. Upload an `.xls` statement → “entries read … adds up”.
2. Press “Enter it” on an interest line → it is matched, and Reports show it under Other income.

## 8. Money Master sheet and the opening position (26 Dec, night)

New page **Accounts → Sheet & opening** (Hawas and Rifan only).

**Check with the sheet**
- The Money Master workbook is read by its Google link or as an `.xlsx` file. The sheet itself is never changed, and Aadhaar numbers are not read.
- On an empty book, everything from the first day of the books is brought in: purchases, payments to customers, sales (with the mrc number as
  bill number), receipts of dealers, expenses, salary advances, investments, credit. What there was before that day becomes the opening position.
- Afterwards it shows both sides: closing balance, dealers, credit, stock, customers to pay, investors one by one, the month's profit, and
  every entry that is missing or different. New rows of the sheet can be added with one button; entries that were typed here by hand are recognised.
- The sheet counts salary advances as an expense. Here they are taken off the salary, so Reports show a different profit until the salaries are
  entered. The check compares both in the way of the sheet.

- Only entries from the first day of the books (06-Dec-2026) till today come in. Nothing older, only the balances of that morning.
- **Choose the expenses**: a tick for each one. What is left out here, or deleted later under Expenses or Payroll (salary advances), does not come
  back when the sheet is read again. It is listed under “Left out” and can be put back.

**Opening** – cash, each bank, investments, credit given, dealers who owe us, customers we owe: typed or from an Excel template.
Money of a dealer is set against his old balance first. An old balance we owe is paid on the contact's page.

**Real money** – what is really in the cash box and in each bank; the one total of the sheet is moved to the real accounts.

**Migration:** none. New optional fields: `opening` on contacts, investments and credit, `sheet` on entries that came from the sheet.

**Test**
1. Reset the demo data, read the sheet, press “Bring in” → “Sheet and system are the same”.
2. Add an expense in the sheet, read it again → it is listed as “not in the system”, and one button adds it.

## Also corrected on the way
- The urgent alert at the top said that messages were sent to all partners. Nothing was sent; the sentence is gone. “Acknowledge” now hides only that alert, not every later one.
- The office manager saw a wrong cash balance, because partner money was left out. The balance is right now, without names.
- An approved request to delete many records stayed on “pending”.
