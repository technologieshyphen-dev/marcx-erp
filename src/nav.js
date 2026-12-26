import { can } from './lib/access.js';
import {
  ArrowLeftRightIcon,
  BadgeIndianRupeeIcon,
  BellIcon,
  BoxesIcon,
  BellRingIcon,
  FileCheckIcon,
  ClipboardCheckIcon,
  FileSpreadsheetIcon,
  HandshakeIcon,
  RulerIcon,
  Undo2Icon,
  CalculatorIcon,
  CalendarDaysIcon,
  ChartColumnIcon,
  FileTextIcon,
  FolderOpenIcon,
  HandCoinsIcon,
  LandmarkIcon,
  LayoutDashboardIcon,
  PiggyBankIcon,
  ReceiptIcon,
  ScrollTextIcon,
  ScaleIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  TagsIcon,
  Trash2Icon,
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
        hint: 'Shraddhikkuka',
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
        hint: 'Inangal',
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
        hint: 'Kittiya panam',
        icon: HandCoinsIcon,
      },
      {
        to: '/bills',
        area: 'bills',
        label: 'Seller bills & ID',
        hint: 'Seller rekhakal',
        icon: FileCheckIcon,
      },
      {
        to: '/returns',
        area: 'returns',
        label: 'Returns',
        hint: 'Thirichu varav',
        icon: Undo2Icon,
      },
      {
        to: '/prices',
        area: 'prices',
        label: 'Price ranges',
        hint: 'Vila',
        icon: RulerIcon,
      },
      {
        to: '/contacts',
        area: 'contacts',
        label: 'Contacts',
        hint: 'Aalukal',
        icon: UsersIcon,
      },
      {
        to: '/customer-documents',
        area: 'custdocs',
        label: 'Customer documents',
        hint: 'Rekhakal',
        icon: FolderOpenIcon,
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
        hint: 'Panam idapaadu',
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
        hint: 'Kanakkukal',
        icon: ChartColumnIcon,
      },
      {
        to: '/gst',
        area: 'gst',
        label: 'GST workspace',
        hint: 'CA',
        icon: CalculatorIcon,
      },
      {
        to: '/sheet',
        area: 'settings',
        label: 'Sheet & opening',
        hint: 'Sheet othunokkal',
        icon: ScaleIcon,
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
        hint: 'Staff joli',
        icon: TrophyIcon,
      },
      {
        to: '/hr',
        area: 'hr',
        label: 'Leave & HR letters',
        hint: 'Avadhi',
        icon: CalendarDaysIcon,
      },
      {
        to: '/partners',
        area: 'partners',
        label: 'Partners & profit',
        hint: 'Pankalikal',
        icon: HandshakeIcon,
      },
      {
        to: '/investors',
        area: 'investors',
        label: 'Investors',
        hint: 'Nikshepam',
        icon: PiggyBankIcon,
      },
    ],
  },
  {
    group: 'Other',
    items: [
      {
        to: '/followups',
        area: 'followups',
        label: 'Follow-ups',
        hint: 'Ormappeduthal',
        icon: BellRingIcon,
      },
      {
        to: '/approvals',
        area: 'approvals',
        label: 'Approvals',
        hint: 'Anumathi',
        icon: ClipboardCheckIcon,
      },
      {
        to: '/docs',
        area: 'docs',
        label: 'Documents',
        hint: 'Ella billukalum',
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
        hint: 'Kramikaranangal',
        icon: SettingsIcon,
      },
      {
        to: '/users',
        area: 'users',
        label: 'Users & roles',
        hint: 'Upayogikkunnavar',
        icon: ShieldCheckIcon,
      },
      {
        to: '/audit',
        area: 'audit',
        label: 'Audit log',
        hint: 'Maattangal',
        icon: ScrollTextIcon,
      },
      {
        to: '/bin',
        area: 'bin',
        label: 'Recycle bin',
        hint: 'Maaychathu',
        icon: Trash2Icon,
      },
    ],
  },
];
export const NAV_FLAT = NAV.flatMap((e) =>
  e.items.map((t) => ({
    ...t,
    group: e.group,
  }))
);
export const navFor = (e) => NAV_FLAT.find((t) => (t.to === '/' ? e === '/' : e.startsWith(t.to)));

/** Where an alert is put right, for this user. '' when their role cannot open it. */
export function alertPath(user, a) {
  const open = (path) => {
    const at = path.split(/[?#]/)[0];
    const n = at.startsWith('/party/') ? { area: 'contacts' } : navFor(at);
    return n && can(user, n.area) ? path : '';
  };
  return a.go ? open(a.go) || (a.go === '/settings#money' ? open('/banking') : '') : '';
}
