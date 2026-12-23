export const CATEGORIES = [
  {
    key: 'AC',
    label: 'Air conditioner',
    code: 'Ac',
    hsn: '8415',
    gst: 18, // 28% until 21 Sep 2025
    serialLabel: 'Serial no',
    hint: '1.5 ton 3 star',
  },
  {
    key: 'TV',
    label: 'Television',
    code: 'TV',
    hsn: '8528',
    gst: 18,
    serialLabel: 'Serial no',
    hint: '43" S25M2',
  },
  {
    key: 'Fridge',
    label: 'Refrigerator',
    code: 'FR',
    hsn: '8418',
    gst: 18,
    serialLabel: 'Serial no',
    hint: '650 L',
  },
  {
    key: 'WM',
    label: 'Washing machine',
    code: 'WM',
    hsn: '8450',
    gst: 18,
    serialLabel: 'Serial no',
    hint: '7 kg front load',
  },
  {
    key: 'iPhone',
    label: 'iPhone',
    code: 'PH',
    hsn: '8517',
    gst: 18,
    serialLabel: 'IMEI',
    hint: 'iPhone 15 128GB',
  },
  {
    key: 'Android',
    label: 'Android phone',
    code: 'PH',
    hsn: '8517',
    gst: 18,
    serialLabel: 'IMEI',
    hint: 'Galaxy S24 256GB',
  },
  {
    key: 'Laptop',
    label: 'Laptop / MacBook',
    code: 'LP',
    hsn: '8471',
    gst: 18,
    serialLabel: 'Serial no',
    hint: 'MacBook Air M4',
  },
];
export const categoryOf = (e) => CATEGORIES.find((t) => t.key === e) || CATEGORIES[0];
export const BRAND_CODES = {
  Lloyd: 'LOY',
  Daikin: 'DAI',
  LG: 'LG',
  Voltas: 'VOL',
  Bluestar: 'BLU',
  'Blue Star': 'BLU',
  Samsung: 'SAM',
  Sony: 'SON',
  Apple: 'APL',
  OnePlus: 'ONE',
  Dell: 'DEL',
  Whirlpool: 'WHI',
  Godrej: 'GOD',
  Hitachi: 'HIT',
  Panasonic: 'PAN',
  Carrier: 'CAR',
  Haier: 'HAI',
  IFB: 'IFB',
  Bosch: 'BOS',
  Mi: 'MI',
  Xiaomi: 'XIA',
  HP: 'HP',
  Lenovo: 'LEN',
  Asus: 'ASU',
};
export function brandCode(e, t = BRAND_CODES) {
  let n = String(e || '').trim();
  if (!n) {
    return '';
  }
  let r = Object.keys(t).find((e) => e.toLowerCase() === n.toLowerCase());
  return r
    ? t[r]
    : n
        .replace(/[^A-Za-z]/g, '')
        .slice(0, 3)
        .toUpperCase();
}
function parseModelSpec(e, t = '', n = '') {
  let r = String(t);
  let i = (e) => (r.match(e) || [])[1] || '';
  switch (e) {
    case 'AC': {
      let e = i(/(\d+(?:\.\d+)?)\s*(?:ton|tr|t\b)/i);
      let t = i(/(\d)\s*star/i);
      return e || t ? `${e}${t ? `/${t}` : ''}` : r.replace(/\s+/g, '').slice(0, 6);
    }
    case 'TV': {
      return `${i(/(\d{2})\s*(?:"|''|inch|in\b|”)/i)}${((r.replace(/(\d{2})\s*(?:"|''|inch|in\b|”)/i, '').match(/[A-Za-z]*\d[A-Za-z0-9]*/g) || []).pop() || '').toLowerCase()}`;
    }
    case 'Fridge': {
      return i(/(\d{2,4})\s*(?:l\b|ltr|litre|liter)/i) || i(/(\d{2,4})/);
    }
    case 'WM': {
      return (
        i(/(\d+(?:\.\d+)?)\s*kg/i) +
        (/front/i.test(r) ? 'F' : /top/i.test(r) ? 'T' : /semi/i.test(r) ? 'S' : '')
      );
    }
    case 'iPhone':
    case 'Android': {
      let e = (r
        .replace(/iphone|galaxy|apple|samsung|oneplus/gi, '')
        .match(/[A-Za-z]*\d+[A-Za-z]*(?:\s*(?:pro\s*max|pro|plus|max|ultra|r))?/i) || [''])[0]
        .replace(/\s+/g, '')
        .toUpperCase();
      let t = i(/(\d{2,4})\s*(?:gb|tb)/i);
      return `${e}${t ? `-${t}` : ''}`;
    }
    case 'Laptop': {
      return (
        (r.match(/\b(m\d(?:\s*(?:pro|max))?|i\d|ryzen\s*\d)\b/i) || [''])[0]
          .replace(/\s+/g, '')
          .toUpperCase() ||
        r
          .replace(/[^A-Za-z0-9]/g, '')
          .slice(0, 6)
          .toUpperCase()
      );
    }
    default: {
      return r.replace(/\s+/g, '').slice(0, 8);
    }
  }
}
export function makeSku({ cat, brand, model }, r) {
  let i = categoryOf(cat);
  if (!brand && !model) {
    return '';
  }
  let a = brandCode(brand, r);
  let o = parseModelSpec(cat, model, brand);
  return cat === 'TV' ? `${i.code}${o || a}` : `${i.code}${a}${o}`;
}
const normKey = (e) =>
  String(e || '')
    .trim()
    .toLowerCase();
export const findBySku = (e, t) => (e || []).find((e) => normKey(e.sku) === normKey(t));
