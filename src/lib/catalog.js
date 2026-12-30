import { SKU_KINDS } from './sku.js';

// The kinds of items, with their HSN and GST. The codes in the SKU are in sku.js.
export const CATEGORIES = [
  {
    key: 'AC',
    label: 'Air conditioner',
    hsn: '8415',
    gst: 18, // 28% until 21 Sep 2025
    serialLabel: 'Serial no',
    hint: '1.5 ton 3 star',
  },
  {
    key: 'TV',
    label: 'Television',
    hsn: '8528',
    gst: 18,
    serialLabel: 'Serial no',
    hint: '43" S25M2',
  },
  {
    key: 'Fridge',
    label: 'Refrigerator',
    hsn: '8418',
    gst: 18,
    serialLabel: 'Serial no',
    hint: '650 L',
  },
  {
    key: 'WM',
    label: 'Washing machine',
    hsn: '8450',
    gst: 18,
    serialLabel: 'Serial no',
    hint: '7 kg front load',
  },
  {
    key: 'iPhone',
    label: 'iPhone',
    hsn: '8517',
    gst: 18,
    serialLabel: 'IMEI',
    hint: 'iPhone 15 128GB',
  },
  {
    key: 'Android',
    label: 'Android phone',
    hsn: '8517',
    gst: 18,
    serialLabel: 'IMEI',
    hint: 'Galaxy S25 Ultra 12/256',
  },
  {
    key: 'iPad',
    label: 'iPad',
    hsn: '8471',
    gst: 18,
    serialLabel: 'Serial no',
    hint: 'iPad Air 11 M3 128GB',
  },
  {
    key: 'MacBook',
    label: 'MacBook',
    hsn: '8471',
    gst: 18,
    serialLabel: 'Serial no',
    hint: 'MacBook Air 13 M4 16/512',
  },
  {
    key: 'Laptop',
    label: 'Laptop',
    hsn: '8471',
    gst: 18,
    serialLabel: 'Serial no',
    hint: 'Inspiron 15 i5 16/512',
  },
  {
    key: 'Watch',
    label: 'Watch',
    hsn: '8517',
    gst: 18,
    serialLabel: 'Serial no',
    hint: 'Watch S10 46mm',
  },
];
export const categoryOf = (e) => CATEGORIES.find((t) => t.key === e) || CATEGORIES[0];
/** "AC", "Air conditioner", "iphone" or the code of the SKU ("IPH") → the category, or undefined. */
export const categoryNamed = (text) => {
  const t = String(text || '').trim().toLowerCase();
  return t ? CATEGORIES.find((c) => [c.key, c.label, SKU_KINDS[c.key]?.code].some((x) => String(x).toLowerCase() === t)) : undefined;
};
export { BRAND_CODES, brandCode, codesOf, findBySku, findItem, makeSku, skuProblem, suggestSku } from './sku.js';
