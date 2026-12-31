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
  UsersIcon,
  WalletIcon,
  ArrowDownUpIcon,
  ClockIcon,
  ListChecksIcon,
  MedalIcon,
} from 'lucide-react';
export const NAV = [
  {
    group: null,
    items: [
      {
        to: '/',
        area: 'home',
        label: 'Home',
        hint: 'Thudakkam',
        icon: LayoutDashboardIcon,
      },
      {
        to: '/my-transactions',
        area: 'mymoney',
        label: 'My transactions',
        hint: 'Ente idapaadukal',
        icon: ArrowDownUpIcon,
      },
      {
        to: '/today',
        area: 'today',
        label: 'Today',
        hint: 'Innathe idapaadukal',
        icon: ArrowDownUpIcon,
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
    group: 'Stock',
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
        label: 'Items (models)',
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
        to: '/dues',
        area: 'dues',
        label: 'Who owes whom',
        hint: 'Kittanum kodukkanum',
        icon: ListChecksIcon,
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
        label: 'Prices',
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
        label: 'GST (tax)',
        hint: 'Nikuthi',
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
    group: 'Profit, partners & investors',
    items: [
      {
        to: '/profit',
        area: 'partners',
        label: 'Profit',
        hint: 'Laabham',
        icon: HandshakeIcon,
      },
      {
        to: '/investors',
        area: 'investors',
        label: 'Partners & investors',
        hint: 'Pankalikal, nikshepam',
        icon: PiggyBankIcon,
      },
    ],
  },
  {
    group: 'Staff',
    items: [
      {
        to: '/attendance',
        area: 'attendance',
        label: 'Attendance',
        hint: 'Haajar',
        icon: ClockIcon,
      },
      {
        to: '/hr',
        area: 'hr',
        label: 'Leave & letters',
        hint: 'Avadhi',
        icon: CalendarDaysIcon,
      },
      {
        to: '/payroll',
        area: 'payroll',
        label: 'Payroll',
        hint: 'Shambalam',
        icon: BadgeIndianRupeeIcon,
      },
      {
        to: '/staff-profit',
        area: 'staffprofit',
        label: 'Staff profit report',
        hint: 'Staff laabham, target',
        icon: MedalIcon,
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
export const navFor = (e) => NAV_FLAT.find((t) => (t.to === '/' ? e === '/' : e === t.to || e.startsWith(`${t.to}/`)));

/** Bottom bar of the phone: three places, the + exactly in the centre, two places and More. The owner can choose other pages (Settings). */
export const BOTTOM_DEFAULT = ['/', '/purchases', '/stock', '/sales', '/banking'];
/** What a login gets in the place of a page it cannot open, so that both sides of the + stay equal. */
const BOTTOM_MORE = ['/attendance', '/prices', '/today', '/contacts', '/receipts', '/bills'];
const BOTTOM_LABEL = { '/': 'Home', '/attendance': 'Check in', '/stock': 'Stock', '/banking': 'Money', '/today': 'Today', '/my-transactions': 'My money', '/receipts': 'Receipts', '/dues': 'Dues', '/investors': 'Investors', '/staff-profit': 'Staff', '/customer-documents': 'Files', '/bills': 'Bills', '/hr': 'Leave' };
export const bottomLabel = (n) => BOTTOM_LABEL[n.to] || n.label.split(' ')[0];
export const bottomPages = (user, settings) => {
  const open = (to) => NAV_FLAT.find((n) => n.to === to && can(user, n.area));
  if (user?.role === 'investor') return ['/', '/investors'].map(open).filter(Boolean);
  const chosen = settings?.bottomNav?.length === BOTTOM_DEFAULT.length ? settings.bottomNav : BOTTOM_DEFAULT;
  const list = [...new Set(chosen)].map(open).filter(Boolean);
  for (const to of [...BOTTOM_DEFAULT, ...BOTTOM_MORE]) if (list.length < BOTTOM_DEFAULT.length && open(to) && !list.some((n) => n.to === to)) list.push(open(to));
  // with “More” on the right there must be an odd number of pages, or the + leaves the centre
  return list.slice(0, list.length % 2 ? list.length : list.length - 1);
};

/** Where an alert is put right, for this user. '' when their role cannot open it. */
export function alertPath(user, a) {
  const open = (path) => {
    const at = path.split(/[?#]/)[0];
    const n = at.startsWith('/party/') ? { area: 'contacts' } : navFor(at);
    return n && can(user, n.area) ? path : '';
  };
  return a.go ? open(a.go) || (a.go === '/settings#money' ? open('/banking') : '') : '';
}
