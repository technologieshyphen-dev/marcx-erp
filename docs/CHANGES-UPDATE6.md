# Update 6, second part (30 December 2026): SKU format, Excel prices, one Money now, bottom menu

## Part 4 · Prices
- Each item has a **retail price from – up to** and a **wholesale price from – up to**, beside each other; one price = the same number twice. Nothing compares retail with wholesale. Stored as `retailMin`, `retail`, `wholesaleMin`, `wholesale`; a line of before has one price, read as from = up to.
- Prices page, owner only: **Download template** (the owner's own file: SKU, Category, Brand, Model / spec, Variant, Retail min, Retail max, Wholesale min, Wholesale max, Active, Notes; an example that is never imported; yellow cells; “SKU guide”), **Import**, **Download Excel** (same columns, stock in hand, updated on). No buying rate in the files.
- Import shows a preview first: new SKUs, old → new prices, mistakes (SKU missing, wrong format, twice in the file, not a number, min more than max). Nothing is saved before **Confirm import**. Found by SKU, never doubled, an empty cell changes nothing. A new SKU in the file finds the item that still has its old code.
- The buying rate is kept for the purchase bill only (“+ Buying rate for the purchase bill” in the form of an item).
- Users: **Price shown** = Retail only (default) / Wholesale only / Both. The other price does not leave the server for that login. Only the owner changes it; it is in the audit log.
- Sale: the upper price fills. A login that is not an admin may sell between from and up to; below (or above) it needs an approval. With one price it is locked. Every price that is not the filled one is in the audit log.
- The linked Google Sheet uses the same columns; a sheet with the columns of before is read once more and then written new.

## Part 12 · Investors
- No percent and no calculation. The page shows: total put in, total taken out, in the business now.
- **Pay profit** / **Pay commission**: amount, date, how it was paid, note. Saved as an expense “Investor profit” / “Investor commission” with the name. Only the owner.

## Part 13 · SKU
- One format: BRAND-CATEGORY-MODEL-VARIANT (capital letters, numbers, dot, hyphen, up to 30). `src/lib/sku.js`.
- The SKU is suggested from category, brand, model and variant. What is missing (e.g. the TV size) is asked for. The server refuses a wrong or a second SKU.
- Settings → SKU: brand codes (three letters), the pattern of each category.
- Items page, owner only: the list old → new SKU with ticks. Nothing changes until **Change N SKUs** is pressed. The old code stays with the item and is still found in every search.
- Colour, condition and serial are fields of the piece, not of the SKU.

## Part 14 · Money now
- One balance. Cash, Bank and UPI on an entry are only a label for search, filters and reports; no balance is kept or shown for them.
- A red warning only when the total is below zero.
- The money of the first day is one amount (Settings → Money, or Sheet & opening). It counts as the opening, not as money that came in.
- Settings → Money: the real bank balance of a day can be noted beside Money now of that evening. It changes nothing.
- “Paid another way?” on an entry corrects the label. “Move money” is only a note (cash into the bank, cash from the bank).
- The bank check finds each line of the statement in the book; balances are not compared any more.
- No stored entry is changed by this update.

## Part 15 · Bottom menu
- Home · Purchases · Stock · (+) · Sales · Money · More, seven columns of the same width, the + in the centre from 360 px.
- A login gets another page in the place of one it may not open (staff: Check in in the place of Money), so both sides stay equal.
