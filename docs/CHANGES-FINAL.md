# FINAL prompt: what changed, step by step

Data version 8 → 9. The upgrade runs once by itself at the first visit and moves the data files into `Live/`.

## 1. Bugs + credit sale / credit note
- A full credit note asks: *price reduction* or *sales return*. A return puts the unit back and reverses cost and profit.
- On an invoice with a balance due the app first asks “Is the payment only pending?”. Status shows **Payment due**.
- An old full credit note whose unit is still “sold” can be changed to a sales return with one button.
- One count for “bill pending” everywhere; sold units are shown apart.
- Login cards are off. Company GSTIN is required before the first GST bill. Seller ID numbers are never shown in full.

Test: credit note on an unpaid bill → question. Full credit note → choose “goods came back” → unit in stock, profit correct.

## 2. Data safety
- Saves can no longer overwrite each other; bill numbers are given in the same step (see README).

Test: save a purchase on two phones at the same second → both are there, with different numbers.

## 3. GST bill / Normal bill
- Big switch on every sale. GST on margin or on full price (IGST for other states). Normal bill prints no tax, but GST on the
  margin is counted in the GST workspace, not as exempt.
- Minimum price = cost + ₹2,000 (Settings). Below it: reason and approval.
- GST workspace by calendar month or quarter. E-way bill reminder above ₹50,000, also when moving a lot.

Test: Tamil Nadu GSTIN + full price → IGST 18%, B2B, e-way reminder.

## 4. Seller documents and KYC
- Step 5 “Documents” in New purchase: camera or upload, up to 15 files.
- Aadhaar: the first 8 digits and the QR code are covered on the phone; only the covered picture is saved.
- Owner, admin and CA can open ID files, and every opening is logged. ID files can never be shared with a dealer.
- “Purchases without seller ID”, by staff (Seller bills & ID).

Migration: stored Aadhaar numbers are cut to the last 4 digits.
Test: new purchase with bill, Aadhaar and PAN → right month folder, KYC (private), staff cannot open it.

## 5. Payments with screenshots
- Upload one or many screenshots: amount, date, UTR, payer and app are filled; staff check and confirm.
- The dealer is ticked by itself only for the same name or a payer seen before. The same UTR is blocked.
- Pay for chosen units: tick, paste or scan serials, or upload the dealer's list.

Test: ₹5,00,000 credit sale, ₹1,00,000 screenshot → balance ₹4,00,000. Same screenshot again → blocked.

## 6. Storage, folders, backups
- Storage meter with 80 / 95 / 98 % levels, e-mail to Hawas and Rifan at 95 %, WhatsApp button.
- Folder per month and category; PDFs of invoices, challans, receipts and notes are saved by the app.
- Daily and monthly backups with list, download and restore test.

Test: Settings → Storage & backup → Back up now → Restore test.

## 7. Daily flow and the other features
- **Today** screen for staff. Camera scan of serial / IMEI in Purchase, Sale and Stock.
- Stock numbers U/26-27/0001. Delete and restore for contacts, items and logins (admins only).
- Office can ask to void or correct a payment, receipt or expense; Hawas or Rifan decides.
- Staff logins no longer show dealer dues (they do not carry the receipts, so the figures would be wrong).
- Claude link: `seller_kyc_status`, `record_dealer_receipt` with UTR, drafts only.

## 8. Added after the second check of the prompt
- Purchase voucher as a PDF: download, WhatsApp to the seller (staff can send their own team's), saved in the bill's folder.
  Also payment vouchers, purchase returns, proformas and approval challans as PDFs.
- The purchase checklist is saved as a PDF in the bill's folder.
- Files and bills from before the folder plan are moved into the month folders by themselves (Settings → Storage & backup
  shows what is left). Old seller ID photos go to KYC (private).
- Excel and CSV on every list.

Test: open a purchase → “Voucher on WhatsApp”. Settings → Storage & backup → “Older files and bills” says all are in their folders.

## Needs the CA's word
1. Normal bill: no tax printed, GST on the margin counted. 2. Its number series. 3. Repair cost is not taken off the margin.

## Starting with real data (23 December 2026)

- **Settings → Start real business** (super admin only, once): makes a full backup (ZIP and Excel) in `Backups/Before the start <date>`, opens it again and counts every record, moves the trial's month, KYC and export folders into the same archive, and empties the book. Bill numbers start at 0001.
- Stays: logins, company settings, partners and their profit split, and staff that a login belongs to. Items, price ranges, contacts and staff can be kept with a switch.
- If Drive does not answer, or somebody saves in the same moment, nothing is changed. A page that still shows the trial cannot save into the real book.
- After that, records are only cancelled with a reason. The step cannot be done again, also not after restoring an old backup.
- The example address and jurisdiction of the first demo are no longer used. Alerts ask for the company address and phone.
- **Home → Before daily work**: what is still missing (address, GSTIN, money in hand, logins, items, price ranges, stock, e-mail codes).
- `/api/health` shows when the last backup was made and whether it worked.

