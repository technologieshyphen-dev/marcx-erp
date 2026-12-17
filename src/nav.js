import {
  ArrowLeftRightIcon,
  BadgeIndianRupeeIcon,
  BellIcon,
  BoxesIcon,
  ClipboardCheckIcon,
  FileSpreadsheetIcon,
  HandshakeIcon,
  RulerIcon,
  Undo2Icon,
  CalculatorIcon,
  CalendarDaysIcon,
  ChartColumnIcon,
  FileTextIcon,
  HandCoinsIcon,
  LandmarkIcon,
  LayoutDashboardIcon,
  PiggyBankIcon,
  ReceiptIcon,
  ScrollTextIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  TagsIcon,
  TrophyIcon,
  UsersIcon,
  WalletIcon,
} from 'lucide-react';
export const NAV = [
  {
    group: null,
    items: [
      {
        to: '/',
        area: 'home',
        label: 'Home',
        hint: 'Dashboard',
        icon: LayoutDashboardIcon,
      },
      {
        to: '/alerts',
        area: 'alerts',
        label: 'Alerts',
        icon: BellIcon,
      },
    ],
  },
  {
    group: 'Inventory',
    items: [
      {
        to: '/stock',
        area: 'stock',
        label: 'Stock room',
        hint: 'Sadhanangal',
        icon: BoxesIcon,
      },
      {
        to: '/items',
        area: 'items',
        label: 'Items & SKU',
        icon: TagsIcon,
      },
    ],
  },
  {
    group: 'Buy & sell',
    items: [
      {
        to: '/purchases',
        area: 'purchases',
        label: 'Purchases',
        hint: 'Vaangal',
        icon: ShoppingCartIcon,
      },
      {
        to: '/sales',
        area: 'sales',
        label: 'Sales',
        hint: 'Vilpana',
        icon: ReceiptIcon,
      },
      {
        to: '/receipts',
        area: 'receipts',
        label: 'Dealer receipts',
        hint: 'Ledger',
        icon: HandCoinsIcon,
      },
      {
        to: '/returns',
        area: 'returns',
        label: 'Returns',
        hint: 'SR / PRN',
        icon: Undo2Icon,
      },
      {
        to: '/prices',
        area: 'prices',
        label: 'Price ranges',
        hint: 'By team',
        icon: RulerIcon,
      },
      {
        to: '/contacts',
        area: 'contacts',
        label: 'Contacts',
        icon: UsersIcon,
      },
    ],
  },
  {
    group: 'Accounts',
    items: [
      {
        to: '/payments',
        area: 'payments',
        label: 'Payments',
        icon: ArrowLeftRightIcon,
      },
      {
        to: '/banking',
        area: 'banking',
        label: 'Cash & Bank',
        hint: 'Kaash',
        icon: LandmarkIcon,
      },
      {
        to: '/expenses',
        area: 'expenses',
        label: 'Expenses',
        hint: 'Chilavu',
        icon: WalletIcon,
      },
      {
        to: '/credit',
        area: 'credit',
        label: 'Credit',
        hint: 'Kadam',
        icon: HandCoinsIcon,
      },
      {
        to: '/reports',
        area: 'reports',
        label: 'Reports',
        icon: ChartColumnIcon,
      },
      {
        to: '/gst',
        area: 'gst',
        label: 'GST workspace',
        hint: 'CA',
        icon: CalculatorIcon,
      },
    ],
  },
  {
    group: 'People & capital',
    items: [
      {
        to: '/payroll',
        area: 'payroll',
        label: 'Payroll',
        hint: 'Shambalam',
        icon: BadgeIndianRupeeIcon,
      },
      {
        to: '/performance',
        area: 'performance',
        label: 'Staff performance',
        icon: TrophyIcon,
      },
      {
        to: '/hr',
        area: 'hr',
        label: 'Leave & HR letters',
        icon: CalendarDaysIcon,
      },
      {
        to: '/partners',
        area: 'partners',
        label: 'Partners & profit',
        hint: '40·30·30',
        icon: HandshakeIcon,
      },
      {
        to: '/investors',
        area: 'investors',
        label: 'Investors',
        icon: PiggyBankIcon,
      },
    ],
  },
  {
    group: 'Other',
    items: [
      {
        to: '/approvals',
        area: 'approvals',
        label: 'Approvals',
        icon: ClipboardCheckIcon,
      },
      {
        to: '/docs',
        area: 'docs',
        label: 'Documents',
        icon: FileTextIcon,
      },
      {
        to: '/exports',
        area: 'exports',
        label: 'Bulk export',
        hint: 'Excel',
        icon: FileSpreadsheetIcon,
      },
      {
        to: '/settings',
        area: 'settings',
        label: 'Settings',
        icon: SettingsIcon,
      },
      {
        to: '/users',
        area: 'users',
        label: 'Users & roles',
        icon: ShieldCheckIcon,
      },
      {
        to: '/audit',
        area: 'audit',
        label: 'Audit log',
        icon: ScrollTextIcon,
      },
    ],
  },
];
const NAV_FLAT = NAV.flatMap((e) =>
  e.items.map((t) => ({
    ...t,
    group: e.group,
  }))
);
export const navFor = (e) => NAV_FLAT.find((t) => (t.to === '/' ? e === '/' : e.startsWith(t.to)));
