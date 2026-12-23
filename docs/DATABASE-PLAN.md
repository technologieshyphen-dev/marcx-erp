# Moving the live data to a database (Supabase Postgres)

Drive stays for files, PDFs, the Excel copy and backups. Only the live data moves.

**Why:** saves become faster and searches do not load the whole book. The present journal already stops lost changes, so this
is for growth (many staff saving at once, or when saving starts to feel slow), not an emergency.

| Step | What | Result |
|---|---|---|
| 1 | Supabase project (region Mumbai), one table per register, one table for number series, audit log append-only | empty database |
| 2 | `server/storage-pg.js`: the same functions as the Drive storage; a save is one transaction, the number row is locked in it | all present tests pass on it too |
| 3 | Copy from a fresh backup, compare counts and the balance check | equal figures |
| 4 | One week side by side: every save also goes to the database, reads stay on Drive, a nightly comparison | no differences |
| 5 | Switch in a quiet hour: stop saves, last copy, compare, switch | about 30 minutes |
| 6 | Drive keeps the nightly backup and the Excel copy | going back is possible from the last backup |

**Time (estimate):** steps 1 to 3 are about 2 hours of Claude's work with tests; with the side-by-side week, about 10 days from
start to switch.

**Cost (supabase.com/pricing, 23 Dec 2026):** Free = 500 MB, paused after a week without use, no automatic backups. Pro = from
$25 a month, not paused, daily backups kept 7 days. For the company's live books take Pro.

**Needed from the company:** a Supabase account, and the yes to the monthly cost.
