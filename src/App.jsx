import { useState } from 'react';
import { CircleCheckIcon, LockIcon, TriangleAlertIcon } from 'lucide-react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { ConfirmHost } from './components/confirm.jsx';
import { AppLayout } from './components/layout.jsx';
import { Empty, cx } from './components/ui.jsx';
import { can } from './lib/access.js';
import { AlertsPage } from './pages/AlertsPage.jsx';
import { ApprovalsPage } from './pages/ApprovalsPage.jsx';
import { BillsPage } from './pages/BillsPage.jsx';
import { BinPage } from './pages/BinPage.jsx';
import { CustomerDocsPage } from './pages/CustomerDocsPage.jsx';
import { FollowupsPage } from './pages/FollowupsPage.jsx';
import { ExportsPage } from './pages/ExportsPage.jsx';
import { ProfitPage } from './pages/ProfitPage.jsx';
import { TodayPage } from './pages/TodayPage.jsx';
import { DuesPage } from './pages/DuesPage.jsx';
import { StaffProfitPage } from './pages/StaffProfitPage.jsx';
import { AttendancePage } from './pages/AttendancePage.jsx';
import { PartyPage } from './pages/PartyPage.jsx';
import { PricesPage } from './pages/PricesPage.jsx';
import { ReturnsPage } from './pages/ReturnsPage.jsx';
import { AuditPage } from './pages/AuditPage.jsx';
import { BankingPage } from './pages/BankingPage.jsx';
import { ContactsPage } from './pages/ContactsPage.jsx';
import { CreditPage } from './pages/CreditPage.jsx';
import { DocsPage } from './pages/DocsPage.jsx';
import { ExpensesPage } from './pages/ExpensesPage.jsx';
import { GstPage } from './pages/GstPage.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { HrPage } from './pages/HrPage.jsx';
import { InvestorsPage } from './pages/InvestorsPage.jsx';
import { ItemsPage } from './pages/ItemsPage.jsx';
import { AppSetup } from './components/appsetup.jsx';
import { LockPage } from './pages/LockPage.jsx';
import { LoginPage, WelcomePage, isWelcome } from './pages/LoginPage.jsx';
import { MyMoneyPage } from './pages/MyMoneyPage.jsx';
import { PaymentsPage } from './pages/PaymentsPage.jsx';
import { PayrollPage } from './pages/PayrollPage.jsx';
import { PurchasesPage } from './pages/PurchasesPage.jsx';
import { ReceiptsPage } from './pages/ReceiptsPage.jsx';
import { ReportsPage } from './pages/ReportsPage.jsx';
import { SalesPage } from './pages/SalesPage.jsx';
import { SearchPage } from './pages/SearchPage.jsx';
import { SettingsPage } from './pages/SettingsPage.jsx';
import { SetupPage, StorageMissingPage } from './pages/SetupPage.jsx';
import { SheetPage } from './pages/SheetPage.jsx';
import { StockPage } from './pages/StockPage.jsx';
import { UsersPage } from './pages/UsersPage.jsx';
import { StoreProvider, useStore } from './store.jsx';
function RequireArea({ area, children }) {
  let { user } = useStore();
  return can(user, area) ? (
    children
  ) : (
    <Empty icon={LockIcon} text="Your role does not open this screen. Ask an owner if you need access." />
  );
}
function Toasts() {
  let { toasts, undo, dropToast } = useStore();
  // over an open window the message stands at the top: its buttons are at the bottom
  let over = toasts.length > 0 && !!document.querySelector('[role=dialog]');
  return (
    <div
      className={cx('pointer-events-none fixed inset-x-0 z-[70] flex flex-col items-center gap-2 px-4', over ? 'top-3' : 'bottom-[138px] lg:bottom-6 lg:items-end lg:pr-6')}
      aria-live="polite"
    >
      {toasts.map((e) => (
        <div
          key={e.id}
          onClick={e.undo ? undefined : () => dropToast(e.id)}
          className={cx(
            'pointer-events-auto relative flex max-w-md animate-fade-up items-start gap-2.5 overflow-hidden rounded-2xl px-4 py-3 text-[13px] font-semibold shadow-lift',
            e.tone === 'neg' ? 'bg-neg text-white' : 'bg-ink text-surface'
          )}
        >
          {e.tone === 'neg' ? (
            <TriangleAlertIcon className="mt-px h-4 w-4 shrink-0" />
          ) : (
            <CircleCheckIcon className="mt-px h-4 w-4 shrink-0 text-accent" />
          )}
          <span className="flex-1">{e.msg}</span>
          {e.undo && (
            <>
              <button type="button" onClick={undo} className="-my-2 -mr-2 ml-2 min-h-10 rounded-xl px-3 text-[13.5px] font-bold text-accent underline underline-offset-4">
                Undo
              </button>
              <i aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] origin-left animate-[undo_10s_linear_forwards] bg-accent" />
            </>
          )}
        </div>
      ))}
    </div>
  );
}
const ROUTES = [
  ['/', 'home', HomePage],
  ['/alerts', 'alerts', AlertsPage],
  ['/stock', 'stock', StockPage],
  ['/purchases', 'purchases', PurchasesPage],
  ['/sales', 'sales', SalesPage],
  ['/contacts', 'contacts', ContactsPage],
  ['/payments', 'payments', PaymentsPage],
  ['/banking', 'banking', BankingPage],
  ['/expenses', 'expenses', ExpensesPage],
  ['/credit', 'credit', CreditPage],
  ['/reports', 'reports', ReportsPage],
  ['/investors', 'investors', InvestorsPage],
  ['/payroll', 'payroll', PayrollPage],
  ['/docs', 'docs', DocsPage],
  ['/items', 'items', ItemsPage],
  ['/receipts', 'receipts', ReceiptsPage],
  ['/hr', 'hr', HrPage],
  ['/gst', 'gst', GstPage],
  ['/settings', 'settings', SettingsPage],
  ['/sheet', 'settings', SheetPage],
  ['/users', 'users', UsersPage],
  ['/audit', 'audit', AuditPage],
  ['/approvals', 'approvals', ApprovalsPage],
  ['/prices', 'prices', PricesPage],
  ['/returns', 'returns', ReturnsPage],
  ['/profit', 'partners', ProfitPage],
  ['/partners', 'partners', () => <Navigate to="/profit" replace />],
  ['/my-transactions', 'mymoney', MyMoneyPage],
  ['/today', 'today', TodayPage],
  ['/dues', 'dues', DuesPage],
  ['/staff-profit', 'staffprofit', StaffProfitPage],
  ['/attendance', 'attendance', AttendancePage],
  ['/exports', 'exports', ExportsPage],
  ['/party/:id', 'contacts', PartyPage],
  ['/bills', 'bills', BillsPage],
  ['/followups', 'followups', FollowupsPage],
  ['/customer-documents', 'custdocs', CustomerDocsPage],
  ['/customer-documents/:id', 'custdocs', CustomerDocsPage],
  ['/bin', 'bin', BinPage],
];
function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center" aria-busy="true">
      <div className="flex flex-col items-center gap-4 text-muted">
        <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-brand/20 border-t-brand" />
        <span className="text-[13px] font-semibold">Opening MARCX workspace…</span>
      </div>
    </div>
  );
}
function AppRoutes() {
  let { user, ready, mode, needsSetup, locked, forgetPin } = useStore();
  let [why, setWhy] = useState('');
  let [welcome, setWelcome] = useState(isWelcome);
  let [name, setName] = useState('');
  let [saved, setSaved] = useState(false);
  if (!ready) return <Splash />;
  if (mode === 'unconfigured') return <StorageMissingPage />;
  if (needsSetup)
    return (
      <>
        <SetupPage />
        <Toasts />
      </>
    );
  if (welcome && mode === 'server') return <WelcomePage onDone={(n) => (setName(n), setSaved(!!n), setWelcome(false))} />;
  if (!user && locked && mode === 'server') return <LockPage onPassword={(n, reason) => (setName(n), setWhy(reason), forgetPin())} />;
  return user ? (
    <AppLayout>
      <Routes>
        {ROUTES.map(([e, t, N]) => (
          <Route
            key={e}
            path={e}
            element={
              <RequireArea area={t}>
                <N />
              </RequireArea>
            }
          />
        ))}
        <Route path="/search" element={<SearchPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <AppSetup />
      <ConfirmHost />
      <Toasts />
    </AppLayout>
  ) : (
    <>
      <LoginPage name={name} why={why} saved={saved} />
      <ConfirmHost />
      <Toasts />
    </>
  );
}
const Router = BrowserRouter;
export function App() {
  return (
    <StoreProvider>
      <Router>
        <AppRoutes />
      </Router>
    </StoreProvider>
  );
}
export default App;
