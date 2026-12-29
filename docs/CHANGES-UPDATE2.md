# Update 2 (29 December 2026)

What the owner asked for in "MARCX developer – full request" (Parts 1–4) and "staff profit report".
All new collections and settings are optional, so the version of the data stays 10 and nothing old changes with the deploy.

## Where things are

| Subject | Files |
| --- | --- |
| Total profit both ways, staff profit, targets, investor shares, incentive | `src/lib/profit.js`, `src/pages/ProfitPage.jsx`, `src/pages/StaffProfitPage.jsx` |
| The book as it was on a day | `src/lib/asof.js` |
| Capital groups, partner cards, rates, moves between accounts | `src/lib/capital.js`, `src/pages/InvestorsPage.jsx` |
| Who owes whom, line by line; old balance in lines | `src/lib/dues.js`, `src/pages/DuesPage.jsx`, `src/components/dues.jsx` |
| Every money movement with time, person, account and running balance | `src/lib/moves.js`, `src/pages/TodayPage.jsx` |
| Bill numbers that go on from the sheet (MRC-440 …) | `src/lib/series.js`, `src/sync/renumber.js` |
| "Live": today only, approval by e-mail, final opening | `src/lib/live.js`, `server/policy.js`, `server/notify.js`, `server/app.js` (`/live`, `/opening`, `/decide/:token`) |
| Attendance, holidays, leave | `src/lib/attendance.js`, `src/pages/AttendancePage.jsx`, `src/components/attendance.jsx` |
| Salary paid, advances out of Expenses | `src/lib/salary.js`, `src/components/expenses.jsx` |
| Month report: screen, PDF, Excel, Drive, message | `src/lib/monthreport.js`, `server/reports.js`, `src/components/monthReport.jsx` |
| All settings on one page | `src/pages/SettingsPage.jsx` (a list of cards), `src/components/settings.jsx` |
| Who may add what | `src/lib/access.js` (`ADD_AREAS`, `canAdd`), `src/pages/UsersPage.jsx` |

## Rules worth knowing

- **Total profit** = what the company has (cash and bank + credit given + dealers owe us + stock at purchase price − we owe sellers) − money put in now. The second way is the opening ("left after all this") + the profit of every month. A difference shows a red box and an alert.
- **A profit belongs to the person who bought the item**, in the month of the sale. The sum of the staff table is the company's "profit from sales" of the same days.
- **An outside investor's share** = (sale − purchase − its part of the expenses) × rate, for the items bought with his money ("Paid from an outside investor's money" on the purchase). Without marked items: capital × days. The usual way is **by hand**: the owner types the amount, or a % of that profit or of the money put in, for each month or week; the app shows the other one. A fixed % is possible too.
- **Advances** are a part of the salary and are entered in Payroll only. What is more than the salary is carried to the next month ("Owes ₹500").
- **Attendance** is taken off the salary only from the day set in Settings. Until then it is only written down.
- **"Live" on**: the server makes a full backup first, checks that both ways of the total profit agree, then locks the opening. New entries get today's date (the owner can open older dates for 2 hours; logged). A saved entry changes only after "Approve" in the e-mail. Deleting asks for the reason and the code from the e-mail, as before.
- **“Reset all demo data”** is no longer in Settings once the real book has started.
- **The month report** of a month is made in the night after its last day (5th), or later if so set, and again every night until it worked.

## Tests

`npm test` runs everything on a Drive that exists only in the test. `tests/fixtures/book.js` makes an invented December book; no real name or amount is in this repository.
