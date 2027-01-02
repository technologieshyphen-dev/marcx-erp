# Update of 2 January 2027: dealer payment, short payment, a check before every money entry

## Part 1 · "He paid" saves in one step

- The money is split by itself over the open bills of the dealer, the oldest first (`src/lib/split.js`, `shareOut`). Each line
  says what it was and what it is after: `₹60,000 → ₹40,000`.
- The split can be changed: "One bill only", a line taken out or ticked (a ticked line is filled first), an amount typed on a
  line (the other lines take the rest). More than all bills is kept as his advance and is said in the form.
- Confirm is never dead and never silent. What is missing stands in red under its field and next to the button, and the form goes
  to the first one.
- The same form opens from Dues, Whole account, Receipts and "Record payment" on a sale bill. From a bill the money goes to that
  bill, with "Split over his other bills too" when more are open.
- "Print on bill" is off for the remark of a payment.

## Part 2 · One save, every place

Nothing is kept twice: bill, dues, whole account, cash book, Money now, Home, Profit and the reports are worked out from the same
receipt. Deleting a receipt (owner, with the code) takes its payments away and cancels the discount that was given with it; the
recycle bin brings all of it back.

## Part 3 · Dealer paid less

- "Close this bill. The rest is a discount" (`giveDiscount` in `src/lib/actions.js`): a credit note `CN/…` with `discount: true`,
  the reason, who allowed it and the receipt it belongs to. The bill is Paid, the item stays sold, no money moves, profit and the
  GST on it are lower.
- Split over several bills: the newest bill gets the discount, or the one that is chosen.
- On the bill: More… → "Discount / short paid". The money can be 0 there.
- Only the owner and Admin give it. Others ask (`giveDiscount`, `paidLess`, `creditNote` in `src/lib/approvals.js`); the server
  refuses such a note from any other login.
- Shown on the bill, in the whole account, on the Profit page and under Reports → "Discounts given".
- An old balance (from before the books began) has no bill, so it cannot be closed with a discount.

## Part 4 · The check window

- Every money entry, its change and its delete show: who, the amount, Cash / Bank / UPI, the date, the bills, and under
  "After this" the bill, the person, the totals and always Money now, before and after (`src/lib/effects.js`,
  `src/components/effect.jsx`). A staff login sees only its own bills there, never a sum of the company.
- The button names the amount ("Yes, save ₹20,000") and wakes up after 1.5 seconds. Nothing is saved before it is pressed; when a
  save fails the window says why and the form stays filled.

## Repaired

- On a sale bill "Record payment", "Mark delivered" and "Credit / Debit note" did nothing since the update of 31 December.
- A repair job open for more than 7 days stopped the alerts.
- A staff login with the "Sales" tick could not open its pages when somebody else had bought an item that is in stock.

Tests: `tests/update9.test.js`.
