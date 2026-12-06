import { CATEGORIES, makeSku } from './catalog.js';
import { CONDITIONS } from './constants.js';
import { createEngine } from './engine.js';
import { TODAY, addDays, addMonthsKey, monthOf, nextDocNo, padNum } from './format.js';
import { DEFAULT_PERIOD_RULES, periodOf, periodRange, shiftPeriod } from './periods.js';
function seededRandom(e) {
  return () => {
    e |= 0;
    e = (e + 1831565813) | 0;
    let t = Math.imul(e ^ (e >>> 15), 1 | e);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const findById = (e, t) => e.find((e) => e.id === t);
const DEMO_HASHES = {
  admin: 'be5e73db53f00e4407f1ca0190a9b832e766fbdba28a8c11d765631ce06b39b6',
  staff: '10de8f201f2588df59bd9a6ac41443bf262abf41262ff89c46e9dd49d16881a8',
  investor: 'ede65daab5a7e9060fa5a1607da622ac92d8814b8874d3c118861c98f0ed840b',
};
export function createSeedData() {
  let e = seededRandom(11);
  let t = DEFAULT_PERIOD_RULES;
  let n = `${addMonthsKey(monthOf(TODAY), -4)}-01`;
  let r = periodOf(TODAY, t);
  let i = periodOf(n, t);
  let a = {
    version: 5,
    settings: {
      company: 'INMARKX DIGI HUB PRIVATE LIMITED',
      brand: 'MARCX',
      tagline: 'Rebuy the Resold.',
      address: 'Mavoor Road, Kozhikode, Kerala 673004',
      phone: '9847000111',
      email: 'accounts@marcx.in',
      gstin: '',
      state: 'Kerala',
      pan: '',
      cin: '',
      bank: 'HDFC Bank · A/c 50200012345678 · IFSC HDFC0001234',
      upi: 'marcx@hdfcbank',
      terms:
        'Goods once sold will not be taken back except under the written warranty. Subject to Kozhikode jurisdiction.',
      costBasis: 'agreed',
      minCash: 25000 /* 25e3 */,
      stockDays: 30,
      pendDays: 7,
      recvDays: 3,
      shipDays: 5,
      sellerDays: 7,
      opening: 150000 /* 15e4 */,
      openingMode: 'Bank',
      openingDate: n,
      twoStep: true,
      periodRules: t.map((e) => ({
        ...e,
      })),
      paidLeave: 1,
      brandCodes: {},
    },
    n: {},
  };
  a.users = [
    {
      id: 'USR1',
      name: 'Hawaz',
      username: 'hawaz',
      email: 'hawaz@marcx.in',
      phone: '9847100001',
      role: 'owner',
      pass: DEMO_HASHES.admin,
      active: true,
      createdAt: `${n}T09:00:00`,
      lastLogin: '',
      admin: true,
    },
    {
      id: 'USR2',
      name: 'Rifan',
      username: 'rifan',
      email: 'rifan@marcx.in',
      phone: '9847100002',
      role: 'owner',
      pass: DEMO_HASHES.admin,
      active: true,
      createdAt: `${n}T09:05:00`,
      lastLogin: '',
      admin: true,
    },
    {
      id: 'USR3',
      name: 'Anjali (CA)',
      username: 'accounts',
      email: 'accounts@marcx.in',
      phone: '9847100003',
      role: 'accountant',
      pass: DEMO_HASHES.staff,
      active: true,
      createdAt: `${n}T10:00:00`,
      lastLogin: '',
    },
    {
      id: 'USR6',
      name: 'Office Manager',
      username: 'office',
      email: '',
      phone: '9847100009',
      role: 'ops',
      pass: DEMO_HASHES.staff,
      active: true,
      createdAt: `${n}T10:05:00`,
      lastLogin: '',
    },
    {
      id: 'USR4',
      name: 'Nimisha',
      username: 'nimisha',
      email: '',
      phone: '9847100004',
      role: 'staff',
      staffId: 'S2',
      pass: DEMO_HASHES.staff,
      active: true,
      createdAt: `${n}T10:10:00`,
      lastLogin: '',
    },
    {
      id: 'USR5',
      name: 'Momi new (Investor)',
      username: 'investor',
      email: '',
      phone: '9847100005',
      role: 'investor',
      investorId: 'I4',
      pass: DEMO_HASHES.investor,
      active: true,
      createdAt: `${n}T10:20:00`,
      lastLogin: '',
    },
  ];
  a.contacts = [
    {
      id: 'K1',
      types: ['dealer'],
      name: 'CHENNAI DEALERS',
      phone: '9840012345',
      place: 'Chennai',
      state: 'Tamil Nadu',
      gstin: '33AABCC1234D1Z5',
      days: 15,
      opening: 0,
    },
    {
      id: 'K2',
      types: ['dealer'],
      name: 'JABIR',
      phone: '9847011122',
      place: 'Kozhikode',
      state: 'Kerala',
      gstin: '32AACFJ5678K1Z2',
      days: 15,
      opening: 0,
    },
    {
      id: 'K3',
      types: ['dealer'],
      name: 'HASHIM',
      phone: '9995033344',
      place: 'Kochi',
      state: 'Kerala',
      gstin: '',
      days: 10,
      opening: 25000 /* 25e3 */,
    },
    {
      id: 'K4',
      types: ['dealer'],
      name: 'AKN CHENNAI',
      phone: '9840055566',
      place: 'Chennai',
      state: 'Tamil Nadu',
      gstin: '',
      days: 15,
      opening: 0,
    },
    {
      id: 'K5',
      types: ['dealer', 'seller'],
      name: 'SHALITH',
      phone: '9562077788',
      place: 'Malappuram',
      state: 'Kerala',
      gstin: '',
      idno: 'XXXX-XXXX-4410',
      days: 10,
      opening: 0,
    },
    {
      id: 'K6',
      types: ['dealer'],
      name: 'SAHEER',
      phone: '9746011199',
      place: 'Thrissur',
      state: 'Kerala',
      gstin: '',
      days: 7,
      opening: 0,
    },
    {
      id: 'K7',
      types: ['customer'],
      name: 'Niyas',
      phone: '9633099900',
      place: 'Kozhikode',
      state: 'Kerala',
      gstin: '',
      days: 3,
      opening: 0,
    },
  ];
  let o = [
    'Rahul',
    'Anil',
    'Naveen',
    'Shiju',
    'Kasim',
    'Radha',
    'Saji',
    'Biju',
    'Sreesha',
    'Ajith',
    'Shaji',
    'Akhil',
    'Vineesh',
    'Reni',
    'Ali',
    'Shyam',
    'Amal',
    'Suneer',
    'Jodish',
    'Jincy',
    'Maneesh',
    'Mujeeb',
    'Sreekumar',
    'Satheesh',
  ];
  let s = [
    'Thrissur',
    'Kozhikode',
    'Kottayam',
    'Palakkad',
    'Malappuram',
    'Kochi',
    'Alappuzha',
    'Kollam',
    'Kannur',
  ];
  o.forEach((t, n) =>
    a.contacts.push({
      id: `P${n + 1}`,
      types: ['seller'],
      name: t,
      phone: String(9000000000 /* 9e9 */ + Math.floor(e() * 899999999)),
      place: s[n % s.length],
      state: 'Kerala',
      gstin: '',
      idno: `XXXX-XXXX-${String(1000 /* 1e3 */ + Math.floor(e() * 8999))}`,
      days: 0,
    })
  );
  a.investors = [
    {
      id: 'I1',
      name: 'Hawaz',
      phone: '9847100001',
      partner: true,
    },
    {
      id: 'I2',
      name: 'Momi',
      phone: '9847100006',
      partner: true,
    },
    {
      id: 'I3',
      name: 'Rifan',
      phone: '9847100002',
      partner: true,
    },
    {
      id: 'I4',
      name: 'Momi new',
      phone: '9847100005',
      partner: false,
    },
    {
      id: 'I5',
      name: 'Extra Momi',
      phone: '9847100007',
      partner: false,
    },
    {
      id: 'I6',
      name: 'Kuri Rifan family',
      phone: '9847100008',
      partner: false,
    },
  ];
  let c = addDays(n, 364);
  a.contracts = [
    {
      id: 'C1',
      inv: 'I1',
      date: n,
      amount: 220000 /* 22e4 */,
      type: 'Musharakah',
      share: 33,
      due: c,
      version: 1,
      remark: 'Partner capital',
      mode: 'Bank',
    },
    {
      id: 'C2',
      inv: 'I2',
      date: n,
      amount: 220000 /* 22e4 */,
      type: 'Musharakah',
      share: 33,
      due: c,
      version: 1,
      remark: 'Partner capital',
      mode: 'Bank',
    },
    {
      id: 'C3',
      inv: 'I3',
      date: n,
      amount: 220000 /* 22e4 */,
      type: 'Musharakah',
      share: 34,
      due: c,
      version: 1,
      remark: 'Rifan umma cash',
      mode: 'Cash',
    },
    {
      id: 'C4',
      inv: 'I4',
      date: addDays(n, 35),
      amount: 240000 /* 24e4 */,
      type: 'Mudarabah',
      share: 60,
      due: addDays(TODAY, 58),
      version: 1,
      remark: 'favas cash',
      mode: 'Bank',
    },
    {
      id: 'C5',
      inv: 'I5',
      date: addDays(n, 65),
      amount: 180000 /* 18e4 */,
      type: 'Mudarabah',
      share: 50,
      due: addDays(TODAY, 4),
      version: 1,
      remark: '',
      mode: 'Bank',
    },
    {
      id: 'C6',
      inv: 'I6',
      date: addDays(n, 45),
      amount: 30000 /* 3e4 */,
      type: 'Mudarabah',
      share: 50,
      due: addDays(TODAY, 105),
      version: 1,
      remark: 'Kuri amount',
      mode: 'Cash',
    },
  ];
  a.withdrawals = [
    {
      id: 'W1',
      contract: 'C4',
      date: addDays(TODAY, -33),
      amount: 20000 /* 2e4 */,
      kind: 'profit',
      mode: 'Bank',
      remark: 'Monthly profit',
    },
    {
      id: 'W2',
      contract: 'C2',
      date: addDays(TODAY, -21),
      amount: 10000 /* 1e4 */,
      kind: 'capital',
      mode: 'Bank',
      remark: 'Momi personal',
    },
  ];
  let l = (e, t = 0, n = 4, r = 500, a = {}) => [
    {
      from: i,
      basic: e,
      allow: t,
      other: 0,
      target: n,
      rate: r,
      profitPct: 0,
      bonus: 0,
      ...a,
    },
  ];
  let u = '2026-11';
  a.staff = [
    {
      id: 'S1',
      name: 'Sheena',
      phone: '9746200001',
      designation: 'Purchase executive',
      joined: n,
      history: l(10000 /* 1e4 */),
    },
    {
      id: 'S2',
      name: 'Nimisha',
      phone: '9746200003',
      designation: 'Senior purchase executive',
      joined: n,
      history: [
        ...l(12000 /* 12e3 */, 0, 5),
        {
          from: u > i ? u : shiftPeriod(i, 1),
          basic: 15000 /* 15e3 */,
          allow: 0,
          other: 0,
          target: 5,
          rate: 500,
          profitPct: 0,
          bonus: 0,
        },
      ],
    },
    {
      id: 'S3',
      name: 'Priteesha',
      phone: '9746200004',
      designation: 'Purchase executive',
      joined: n,
      history: l(12500),
    },
    {
      id: 'S4',
      name: 'Anwar',
      phone: '9746200005',
      designation: 'Field & delivery',
      joined: n,
      history: l(20000 /* 2e4 */, 0, 3, 500),
    },
    {
      id: 'S5',
      name: 'Pooja',
      phone: '9746200006',
      designation: 'Purchase executive',
      joined: addDays(n, 30),
      history: [
        {
          ...l(11000 /* 11e3 */)[0],
          from: periodOf(addDays(n, 30), t),
        },
      ],
    },
    {
      id: 'S6',
      name: 'Rifan',
      phone: '9847100002',
      designation: 'Partner · purchase',
      joined: n,
      history: l(25000 /* 25e3 */, 0, 3, 500),
    },
    {
      id: 'S7',
      name: 'Hawaz',
      phone: '9847100001',
      designation: 'Partner · sales',
      joined: n,
      history: l(12000 /* 12e3 */, 0, 0, 0),
    },
    {
      id: 'S8',
      name: 'OFFICE',
      phone: '9847000111',
      designation: 'Office purchases from dealers',
      joined: n,
      office: true,
      history: l(0, 0, 0, 0),
    },
  ];
  a.items = [
    ['AC', 'Daikin', '1 ton 3 star', 21000 /* 21e3 */, 25000 /* 25e3 */],
    ['AC', 'LG', '1.5 ton 3 star', 23000 /* 23e3 */, 27500],
    ['AC', 'Lloyd', '1 ton 3 star', 19500, 23500],
    ['AC', 'Voltas', '1.5 ton 3 star', 21500, 25750, 'vol1.5/3'],
    ['AC', 'Bluestar', '1.5 ton 5 star', 27000 /* 27e3 */, 32000 /* 32e3 */, 'blu1.5/5'],
    ['AC', 'Daikin', '1.5 ton 3 star', 24000 /* 24e3 */, 28500, 'acdaik1.5/3'],
    ['TV', 'Sony', '43" S25M2', 26000 /* 26e3 */, 31000 /* 31e3 */, 'tvs43s25m2'],
    ['Fridge', 'LG', '650 L', 42000 /* 42e3 */, 49000 /* 49e3 */, 'frlg650'],
    ['WM', 'Samsung', '7 kg front load', 17000 /* 17e3 */, 21000 /* 21e3 */],
    ['iPhone', 'Apple', 'iPhone 15 128GB', 44500, 49500],
    ['iPhone', 'Apple', 'iPhone 17 256GB', 72700, 80700],
    ['Android', 'Samsung', 'Galaxy S24 256GB', 38000 /* 38e3 */, 42500],
    ['Laptop', 'Apple', 'MacBook Air M4', 83000 /* 83e3 */, 91000 /* 91e3 */],
  ].map((e, t) => {
    let n = CATEGORIES.find((t) => t.key === e[0]);
    return {
      id: `IT${padNum(t + 1, 3)}`,
      sku:
        e[5] ||
        makeSku({
          cat: e[0],
          brand: e[1],
          model: e[2],
        }),
      legacy: !!e[5],
      cat: e[0],
      brand: e[1],
      model: e[2],
      hsn: n.hsn,
      gst: n.gst,
      buy: e[3],
      sell: e[4],
    };
  });
  let d = ['C4', 'C4', 'C5', 'C6', 'C1', 'C2', 'C3', ''];
  a.units = [];
  a.purchases = [];
  a.sales = [];
  a.pay = [];
  a.notes = [];
  a.proformas = [];
  a.receipts = [];
  let f = 1;
  let p = a.contacts.filter((e) => e.types.includes('seller') && e.id !== 'K5').map((e) => e.id);
  let m = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S2', 'S1'];
  let h = (t, n, r) => {
    let i = {
      id: `U${padNum(f++)}`,
      item: t.id,
      sku: t.sku,
      cat: t.cat,
      brand: t.brand,
      model: t.model,
      hsn: t.hsn,
      serial:
        (['iPhone', 'Android'].includes(t.cat) ? '35' : 'SN') +
        String(Math.floor(e() * 10000000000000 /* 0x9184e72a000 */)).padStart(13, '0'),
      cond: r || CONDITIONS[1 + Math.floor(e() * 3)],
      price: n,
      status: 'in_stock',
      pb: '',
      sale: '',
      dealer: '',
      sentOn: '',
      warranty: '',
    };
    a.units.push(i);
    return i;
  };
  let g = (t, n, r, i, o = {}) => {
    let s = i.map(([e, t, n]) => h(e, t, n).id);
    let c = s.reduce((e, t) => e + findById(a.units, t).price, 0);
    let l = {
      id: nextDocNo(a, 'PB', t),
      date: t,
      contact: r,
      lines: s,
      total: c,
      staff: n,
      fund: d[Math.floor(e() * d.length)],
      status: 'received',
      receivedOn: t,
      notes: '',
      by: 'USR1',
      ...o,
    };
    s.forEach((e) => (findById(a.units, e).pb = l.id));
    a.purchases.push(l);
    return l;
  };
  let _ = (e, t, n, r) =>
    a.pay.push({
      id: nextDocNo(a, 'PM', t),
      kind: 'out',
      doc: e.id,
      date: t,
      amount: n,
      mode: r,
      ref: '',
    });
  let v = () => a.items[Math.floor(e() * a.items.length)];
  for (let t = 0; t < 110; t++) {
    let n = Math.round(124 - (120 / 110) * t - e() * 2);
    let r = addDays(TODAY, -Math.max(1, n));
    let i = v();
    let a = e() < 0.12;
    let o = e() < 0.12 ? 2 : 1;
    let s = Array.from(
      {
        length: o,
      },
      () => [i, i.buy + Math.round((e() - 0.5) * 4) * 500, a ? 'New box' : undefined]
    );
    let c = g(r, a ? 'S8' : m[Math.floor(e() * m.length)], a ? 'K5' : p[Math.floor(e() * p.length)], s);
    if (r >= addDays(TODAY, -10) && e() < 0.6) {
      _(c, r, Math.round((c.total * (0.3 + e() * 0.3)) / 100) * 100, 'UPI');
    } else if (e() < 0.35) {
      let e = Math.round((c.total * 0.4) / 100) * 100;
      _(c, r, e, 'Cash');
      _(c, addDays(r, 2) <= TODAY ? addDays(r, 2) : r, c.total - e, 'Bank');
    } else {
      _(c, r, c.total, e() < 0.5 ? 'Cash' : 'Bank');
    }
  }
  let y = periodRange(shiftPeriod(r, -1), t);
  let y_end = y.end;
  let x = addDays(y.end, -2);
  let S = a.items.find((e) => e.brand === 'Lloyd');
  let C = a.items.find((e) => e.model === 'iPhone 15 128GB');
  if (x <= TODAY) {
    let e = g(x, 'S2', p[3], [[S, 19500]], {
      notes: 'Boundary example: last days of the period',
    });
    _(e, x, e.total, 'UPI');
  }
  if (y_end <= TODAY) {
    _(
      g(y_end, 'S2', p[5], [[C, 44000 /* 44e3 */]], {
        notes: 'Salary day (5th): still the previous period',
      }),
      y_end,
      20000 /* 2e4 */,
      'Cash'
    );
  }
  _(
    g(TODAY, 'S1', p[7], [[a.items[1], 23000 /* 23e3 */]], {
      notes: 'First purchase of the new period',
    }),
    TODAY,
    10000 /* 1e4 */,
    'UPI'
  );
  let w = a.contacts.filter((e) => e.types.includes('dealer') || e.types.includes('customer'));
  let T = () => a.units.filter((e) => e.status === 'in_stock');
  a.purchases
    .slice()
    .sort((e, t) => e.date.localeCompare(t.date))
    .forEach((t) => {
      let n = addDays(t.date, 3 + Math.floor(e() * 10));
      if (n > TODAY || t.date >= addDays(TODAY, -6) || e() > 0.8) {
        return;
      }
      let r = w[Math.floor(e() * w.length)];
      let i = t.lines.map((e) => findById(a.units, e)).filter((e) => e.status === 'in_stock');
      if (!i.length) {
        return;
      }
      let o = e() < 0.22 ? 'bos' : t.staff === 'S8' && e() < 0.5 ? 'full' : 'margin';
      let s = {
        id: nextDocNo(a, 'INV', n),
        date: n,
        contact: r.id,
        lines: i.map((t) => ({
          unit: t.id,
          price: findById(a.items, t.item).sell + 1500 + Math.round(e() * 5) * 500,
        })),
        exp: e() < 0.35 ? Math.round(e() * 8) * 100 : 0,
        comm: e() < 0.2 ? 500 : 0,
        tax: o,
        status: 'delivered',
        shippedOn: n,
        deliveredOn: n,
        by: 'USR1',
      };
      a.sales.push(s);
      i.forEach((e) => {
        e.status = 'sold';
        e.sale = s.id;
      });
    });
  let E = (e) => e.lines.reduce((e, t) => e + t.price, 0);
  a.sales.forEach((t) => {
    if (t.contact !== 'K2' && (t.date < addDays(TODAY, -15) || e() < 0.4)) {
      let e = nextDocNo(a, 'PR', t.date);
      a.pay.push({
        id: e,
        rcpt: e,
        kind: 'in',
        doc: t.id,
        contact: t.contact,
        date: addDays(t.date, 1) <= TODAY ? addDays(t.date, 1) : t.date,
        amount: E(t),
        mode: 'Bank',
        ref: '',
      });
    }
  });
  let D = T().filter((e) => findById(a.purchases, e.pb).date < addDays(TODAY, -8));
  if (D[0]) {
    let [e] = D;
    let t = addDays(TODAY, -7);
    a.sales.push({
      id: nextDocNo(a, 'INV', t),
      date: t,
      contact: 'K6',
      lines: [
        {
          unit: e.id,
          price: Math.round((e.price * 1.15) / 500) * 500,
        },
      ],
      exp: 300,
      comm: 0,
      tax: 'margin',
      status: 'shipped',
      shippedOn: t,
      deliveredOn: '',
      by: 'USR2',
    });
    e.status = 'sold';
    e.sale = a.sales.at(-1).id;
  }
  let O = T().sort((e, t) =>
    findById(a.purchases, e.pb).date.localeCompare(findById(a.purchases, t.pb).date)
  )[0];
  if (O) {
    O.status = 'at_dealer';
    O.dealer = 'K1';
    O.sentOn = addDays(TODAY, -11);
    O.challan = nextDocNo(a, 'DC', O.sentOn);
  }
  let k = a.purchases.filter(
    (e) =>
      e.date >= addDays(TODAY, -5) &&
      e.date < TODAY &&
      e.lines.every((e) => findById(a.units, e).status === 'in_stock')
  )[0];
  if (k) {
    k.status = 'ordered';
    k.receivedOn = '';
    k.lines.forEach((e) => (findById(a.units, e).status = 'incoming'));
  }
  let A = a.sales.filter((e) => e.contact === 'K2').sort((e, t) => e.date.localeCompare(t.date));
  if (A.length) {
    let e = A.reduce((e, t) => e + E(t), 0);
    let t = Math.round((e * 0.8) / 1000 /* 1e3 */) * 1000; /* 1e3 */
    let n = addDays(TODAY, -3);
    let r = nextDocNo(a, 'PR', n);
    let i = [
      {
        name: 'Rifan',
        amount: Math.round(t * 0.46),
      },
      {
        name: 'Anwar',
        amount: Math.round(t * 0.15),
      },
      {
        name: 'Momi',
        amount: Math.round(t * 0.15),
      },
    ];
    i.push({
      name: 'JABIR (UPI)',
      amount: t - i.reduce((e, t) => e + t.amount, 0),
    });
    let o = t;
    A.forEach((e) => {
      if (o <= 0) {
        return;
      }
      let t = Math.min(o, E(e));
      a.pay.push({
        id: r + (a.pay.some((e) => e.id === r) ? `-${e.id.slice(-4)}` : ''),
        rcpt: r,
        kind: 'in',
        doc: e.id,
        contact: 'K2',
        date: n,
        amount: t,
        mode: 'Bank',
        ref: 'Lump sum',
        payers: i,
      });
      o -= t;
    });
    a.receipts.push({
      id: r,
      date: n,
      contact: 'K2',
      amount: t,
      mode: 'Bank',
      alloc: 'fifo',
      payers: i,
      note: 'Lump sum from several accounts',
    });
    let s = A.find((e) => e.lines.some((e) => findById(a.units, e.unit).cat === 'TV')) || A.at(-1);
    s.lines[0].hold = true;
    s.lines[0].holdNote = 'Disputed — panel line';
  }
  let j = a.sales.filter((e) => e.status === 'delivered' && e.date < addDays(TODAY, -20));
  if (j[0]) {
    let [e] = j;
    a.notes.push({
      id: nextDocNo(a, 'CN', addDays(e.date, 4)),
      kind: 'credit',
      invoice: e.id,
      date: addDays(e.date, 4),
      amount: 1000 /* 1e3 */,
      reason: 'Discount agreed after delivery (remote missing)',
      units: [],
      status: 'ok',
    });
  }
  let ee = a.sales.find(
    (e) =>
      e.status === 'delivered' &&
      e.lines.length === 1 &&
      e.date < addDays(TODAY, -25) &&
      !a.pay.some((t) => t.doc === e.id)
  );
  if (ee) {
    let e = ee.lines[0];
    let t = findById(a.units, e.unit);
    a.notes.push({
      id: nextDocNo(a, 'CN', addDays(ee.date, 6)),
      kind: 'credit',
      invoice: ee.id,
      date: addDays(ee.date, 6),
      amount: e.price,
      reason: 'Sales return — cooling issue',
      units: [t.id],
      status: 'ok',
    });
    t.status = 'in_stock';
    t.sale = '';
    t.returnedFrom = ee.id;
  }
  let te = T().slice(-2);
  if (te.length) {
    a.proformas.push({
      id: nextDocNo(a, 'PF', addDays(TODAY, -1)),
      date: addDays(TODAY, -1),
      contact: 'K4',
      tax: 'margin',
      status: 'draft',
      lines: te.map((e) => ({
        unit: e.id,
        price: findById(a.items, e.item).sell,
      })),
      note: 'Price confirmation on WhatsApp',
    });
  }
  a.expenses = [];
  let ne = [
    ['Rent', 'Office rent', 18000 /* 18e3 */, 2],
    ['Leads/Ads', 'Facebook / OLX leads', 6000 /* 6e3 */, 6],
    ['Delivery / vehicle', 'Pickup vehicle', 4500, 9],
    ['Office', 'Office items', 3500, 12],
    ['Tea/Food', 'Tea & food', 2500, 15],
    ['Recharge', 'Staff recharge', 1400, 1],
    ['Commission', 'Agent commission', 2000 /* 2e3 */, 18],
    ['Kuri', 'Kuri (personal)', 5000 /* 5e3 */, 20],
  ];
  let re = i;
  while (re <= r) {
    let r = periodRange(re, t);
    ne.forEach(([t, i, o, s]) => {
      let c = addDays(r.start, s);
      if (c <= TODAY && c <= r.end && c >= n) {
        a.expenses.push({
          id: `E${a.expenses.length + 1}`,
          date: c,
          cat: t,
          desc: i,
          mode: t === 'Tea/Food' ? 'Cash' : 'Bank',
          amount: Math.round((o * (0.85 + e() * 0.3)) / 10) * 10,
          exclude: t === 'Kuri',
          remarks: '',
        });
      }
    });
    re = shiftPeriod(re, 1);
  }
  a.credits = [
    {
      id: 'CR1',
      to: 'Rifan',
      date: addDays(n, 8),
      amount: 30000 /* 3e4 */,
      returns: [],
      note: 'Personal credit',
      mode: 'Bank',
    },
    {
      id: 'CR2',
      to: 'Hawaz',
      date: addDays(n, 8),
      amount: 21800,
      returns: [
        {
          date: addDays(n, 38),
          amount: 12000 /* 12e3 */,
          mode: 'Bank',
        },
      ],
      note: 'Personal credit',
      mode: 'Bank',
    },
    {
      id: 'CR3',
      to: 'Code Station',
      date: addDays(TODAY, -22),
      amount: 30000 /* 3e4 */,
      returns: [],
      note: 'New room advance',
      mode: 'Bank',
    },
  ];
  a.leaves = [
    {
      id: 'LV1',
      staff: 'S1',
      date: addDays(TODAY, -40),
      type: 'Casual',
      days: 1,
    },
    {
      id: 'LV2',
      staff: 'S3',
      date: addDays(TODAY, -18),
      type: 'Sick',
      days: 2,
    },
    {
      id: 'LV3',
      staff: 'S5',
      date: addDays(TODAY, -12),
      type: 'Unpaid',
      days: 1,
    },
  ];
  a.advances = [
    {
      id: 'A1',
      staff: 'S4',
      date: addDays(TODAY, -47),
      amount: 2000 /* 2e3 */,
      mode: 'Cash',
    },
    {
      id: 'A2',
      staff: 'S3',
      date: addDays(TODAY, -28),
      amount: 2000 /* 2e3 */,
      mode: 'UPI',
    },
    {
      id: 'A3',
      staff: 'S1',
      date: addDays(y.end, -1),
      amount: 1500,
      mode: 'Cash',
      periodOverride: r,
      note: 'Moved to next month',
    },
  ];
  a.salPay = [];
  a.audit = [
    {
      id: 'L1',
      at: `${n}T09:00:00`,
      user: 'System',
      action: 'Opened books',
      ref: '',
      detail: 'Opening balance imported from Google Sheet',
    },
  ];
  a.ack = false;
  let ie = shiftPeriod(r, -1);
  let ae = createEngine(a).payrollLine(
    a.staff.find((e) => e.id === 'S6'),
    ie
  );
  if (!ae.inactive) {
    let e = ae.gross - ae.leaveDed - ae.adv - ae.carryIn + 9570;
    a.advances.push(
      {
        id: 'A4',
        staff: 'S6',
        date: addDays(y.start, 9),
        amount: Math.round(e * 0.6),
        mode: 'Cash',
      },
      {
        id: 'A5',
        staff: 'S6',
        date: addDays(y.start, 20),
        amount: e - Math.round(e * 0.6),
        mode: 'Bank',
      }
    );
  }
  let oe = createEngine(a);
  oe.months()
    .filter((e) => e < r)
    .forEach((e) => {
      let n = periodRange(e, t).end;
      if (n <= TODAY) {
        oe.payroll(e).forEach((t) => {
          if (t.net > 0) {
            if (t.st.id === 'S4' && e === ie) {
              a.salPay.push({
                id: `SP${a.salPay.length + 1}`,
                staff: t.st.id,
                period: e,
                date: n,
                amount: Math.round(t.net / 2),
                mode: 'Cash',
              });
            } else {
              a.salPay.push({
                id: `SP${a.salPay.length + 1}`,
                staff: t.st.id,
                period: e,
                date: n,
                amount: t.net,
                mode: 'Bank',
              });
            }
          }
        });
      }
    });
  return a;
}
