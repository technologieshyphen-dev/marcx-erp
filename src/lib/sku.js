// One SKU format for every item: BRAND-CATEGORY-MODEL-VARIANT, e.g. APL-IPH-17-256, DAI-AC-1.5T-5S.
//   · capital letters, numbers, dot and hyphen; at most 30 signs
//   · colour, condition and serial number are not in it: they belong to the unit
//   · an item that got a new SKU keeps the old one in `codes`, so the search and the owner's sheet still find it
export const SKU_MAX = 30;

/** Three letters for each brand. The owner can add more (settings.brandCodes: { Brand: 'ABC' }). */
export const BRAND_CODES = {
  Apple: 'APL', Samsung: 'SAM', Sony: 'SNY', LG: 'LGE', OnePlus: 'ONE', Xiaomi: 'XIA', Redmi: 'XIA', Mi: 'XIA', Vivo: 'VIV', Oppo: 'OPP', Realme: 'RLM', Google: 'GOO', Motorola: 'MOT', Nothing: 'NOT',
  Daikin: 'DAI', Voltas: 'VOL', 'Blue Star': 'BLU', Bluestar: 'BLU', Lloyd: 'LLY', Hitachi: 'HIT', Panasonic: 'PAN', Carrier: 'CAR', Godrej: 'GOD', Whirlpool: 'WHR', Haier: 'HAI', IFB: 'IFB', TCL: 'TCL',
  HP: 'HPI', Dell: 'DEL', Lenovo: 'LEN', Asus: 'ASU', Acer: 'ACR',
};
/** Other names of a brand that is in the list already. */
const ALIAS = new Set(['Redmi', 'Mi', 'Bluestar']);

const clean = (s) => String(s || '').trim();
const up = (s) => clean(s).toUpperCase();
const n = (s) => String(+s);

/** Code of a brand: the owner's own, the usual one, or the first three letters. */
export function brandCode(brand, own = {}) {
  const b = clean(brand);
  if (!b) return '';
  const find = (list) => Object.keys(list || {}).find((k) => k.toLowerCase() === b.toLowerCase());
  const mine = find(own);
  if (mine && /^[A-Z0-9]{3}$/.test(own[mine])) return own[mine];
  const usual = find(BRAND_CODES);
  return usual ? BRAND_CODES[usual] : b.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
}
/** The brands with their codes, for Settings: [{ brand, code, own }]. `items`: brands in use are listed too. */
export function brandList(own = {}, items = []) {
  const names = new Map();
  for (const b of [...Object.keys(BRAND_CODES).filter((k) => !ALIAS.has(k)), ...Object.keys(own || {}), ...items.filter((i) => !i.deleted).map((i) => i.brand)]) if (clean(b) && !names.has(clean(b).toLowerCase())) names.set(clean(b).toLowerCase(), clean(b));
  return [...names.values()].map((brand) => ({ brand, code: brandCode(brand, own), own: Object.keys(own || {}).some((k) => k.toLowerCase() === brand.toLowerCase()) })).sort((a, b) => a.brand.localeCompare(b.brand));
}
/** "DAI" → Daikin */
export const brandOf = (code, own = {}, items = []) => brandList(own, items).find((x) => x.code === up(code))?.brand || '';

/** Memory of a phone or computer: "12/256", "16GB 512GB", "1TB" → { ram, disk, rest } */
function memory(text) {
  const size = (v, unit) => (unit === 'TB' ? `${n(v)}TB` : n(v));
  const pair = text.match(/(\d{1,3})\s*(?:GB)?\s*[/+]\s*(\d{1,4})\s*(GB|TB)?(?![\d.])/);
  if (pair && (+pair[2] >= 32 || pair[3] === 'TB')) return { ram: n(pair[1]), disk: size(pair[2], pair[3]), rest: text.replace(pair[0], ' ') };
  const all = [...text.matchAll(/(\d{1,4})\s*(GB|TB)\b/g)].map((m) => ({ all: m[0], v: m[1], unit: m[2], gb: +m[1] * (m[2] === 'TB' ? 1024 : 1) })).sort((a, b) => a.gb - b.gb);
  if (all.length) {
    const rest = all.reduce((t, x) => t.replace(x.all, ' '), text);
    const big = all.at(-1);
    if (all.length > 1) return { ram: n(all[0].v), disk: size(big.v, big.unit), rest };
    return big.gb >= 32 ? { ram: '', disk: size(big.v, big.unit), rest } : { ram: n(big.v), disk: '', rest };
  }
  const bare = text.match(/(?:^|\s)(32|64|128|256|512)\s*$/);
  return bare ? { ram: '', disk: bare[1], rest: text.slice(0, bare.index) } : { ram: '', disk: '', rest: text };
}
/** "PRO MAX" → PM, "PRO" → P, "PLUS" → PL, "ULTRA" → U */
const shortWords = (t) => t.replace(/\bPRO\s*MAX\b/g, ' PM').replace(/\bPRO\b/g, ' P').replace(/\bPLUS\b|\+/g, ' PL').replace(/\bULTRA\b/g, ' U');
const glue = (t) => t.replace(/[^A-Z0-9.]+/g, '');

/**
 * For each kind of item: its code, how the part after the category looks, an example, and `make(text)` → the parts, or
 * `need`: what is missing in the model text.
 */
export const SKU_KINDS = {
  iPhone: {
    code: 'IPH', shape: /^[A-Z0-9]+-(\d{2,4}|\dTB)$/, pattern: 'model + storage (P Pro, PM Pro Max, PL Plus)', example: 'APL-IPH-17-256',
    make(t) {
      const m = memory(t.replace(/\bI\s?PHONE\b/g, ' ').replace(/(\d)\s*[/-]\s*(\d{2,4})\b/, '$1 $2GB'));
      const hit = m.rest.match(/\b(SE|XS|XR|X|AIR|\d{1,2}E?)\b\s*(.*)$/);
      if (!hit) return { need: 'the model, e.g. 17' };
      const tail = hit[1] === 'SE' ? (hit[2].match(/20\d\d|\d/) || [''])[0] : (hit[2].match(/^\s*(PRO\s*MAX|PRO|PLUS|MAX|MINI)\b/) || [''])[0].trim();
      const model = hit[1] + ({ PRO: 'P', PLUS: 'PL', MAX: 'M', MINI: 'MINI' }[tail] ?? (/^PRO\s*MAX$/.test(tail) ? 'PM' : tail));
      return { parts: [model, m.disk], ...(m.disk ? {} : { need: 'the storage, e.g. 256GB', gap: 1 }) };
    },
  },
  iPad: {
    code: 'IPD', shape: /^[A-Z0-9.]+(-[A-Z0-9.]+){1,3}$/, pattern: 'model + chip + storage', example: 'APL-IPD-AIR11-M3-128',
    make(t) {
      const m = memory(t.replace(/\bI\s?PAD\b/g, ' '));
      const chip = (m.rest.match(/\b[MA]\d{1,2}(\s*PRO)?\b/) || [''])[0];
      const r = m.rest.replace(chip, ' ');
      const family = (r.match(/\b(AIR|PRO|MINI)\b/) || [''])[0];
      const size = (r.match(/\d{1,2}(\.\d)?/) || [''])[0];
      if (!family && !size) return { need: 'the model, e.g. Air 11' };
      return { parts: [family + size, glue(chip), m.disk], ...(m.disk ? {} : { need: 'the storage, e.g. 128GB', gap: 2 }) };
    },
  },
  MacBook: {
    code: 'MAC', shape: /^[A-Z0-9.]+(-[A-Z0-9.]+){0,3}$/, pattern: 'model + chip + RAM + SSD', example: 'APL-MAC-AIR13-M4-16-512',
    make(t) {
      const m = memory(t.replace(/\bMAC\s?BOOKS?\b/g, ' ').replace(/\bINCH(ES)?\b|["”]/g, ' '));
      const family = (m.rest.match(/\b(AIR|PRO|NEO)\b/) || [''])[0];
      const r = family ? m.rest.replace(family, ' ') : m.rest;
      const chip = (r.match(/\bM\d\s*(PRO|MAX|ULTRA)?\b|\bI[3579]\b/) || [''])[0];
      const size = (r.replace(chip, ' ').match(/\b1\d(\.\d)?\b/) || [''])[0];
      return family || size ? { parts: [family + size, glue(chip), m.ram, m.disk] } : { need: 'the model, e.g. Air 13 M4 16/512' };
    },
  },
  Watch: {
    code: 'WAT', shape: /^[A-Z0-9]+(-[A-Z0-9.]+){1,2}$/, pattern: 'model + size', example: 'APL-WAT-S10-46',
    make(t) {
      const size = t.match(/(\d{2})\s*MM\b/) || t.match(/(?:^|\s)([34]\d)\s*$/);
      const r = (size ? t.replace(size[0], ' ') : t).replace(/\b(WATCH|GALAXY|SMART)\b/g, ' ').replace(/\bSERIES\b/g, 'S');
      const model = glue(r);
      if (!model) return { need: 'the model, e.g. S10' };
      return { parts: [model, size?.[1]], ...(size ? {} : { need: 'the size, e.g. 46mm', gap: 1 }) };
    },
  },
  Android: {
    code: 'MOB', shape: /^[A-Z0-9.]+(-(\d{1,4}|\dTB)){1,2}$/, pattern: 'model + RAM + storage', example: 'SAM-MOB-S25U-12-256',
    make(t) {
      const m = memory(t);
      const model = glue(shortWords(m.rest.replace(/\b(GALAXY|MOBILE|PHONE|5G|4G)\b/g, ' ')));
      if (!model) return { need: 'the model, e.g. S25 Ultra' };
      return { parts: [model, m.ram, m.disk], ...(m.disk ? {} : { need: 'RAM and storage, e.g. 12/256', gap: 2 }) };
    },
  },
  Laptop: {
    code: 'LAP', shape: /^[A-Z0-9.]+(-[A-Z0-9.]+){1,4}$/, pattern: 'model + CPU + RAM + SSD', example: 'DEL-LAP-INSP15-I5-16-512',
    make(t) {
      const m = memory(t.replace(/\bINCH(ES)?\b|["”]/g, ' '));
      const cpu = (m.rest.match(/\bI[3579]\b|\b(RYZEN|R)\s*[3579]\b|\bULTRA\s*[579]\b|\bM\d\b|\bCELERON\b|\bPENTIUM\b/) || [''])[0];
      const words = (cpu ? m.rest.replace(cpu, ' ') : m.rest).split(/[^A-Z0-9.]+/).filter((w) => w && !/^(LAPTOP|CORE|INTEL|AMD|SSD|RAM|GEN|\d+TH)$/.test(w));
      const model = words.slice(0, 2).map((w) => (/^[A-Z]{6,}$/.test(w) ? w.slice(0, 4) : w)).join('');
      if (!model) return { need: 'the model, e.g. Inspiron 15' };
      const chip = glue(cpu).replace(/^RYZEN/, 'R').replace(/^ULTRA/, 'U');
      return { parts: [model, chip, m.ram, m.disk], ...(chip || m.disk ? {} : { need: 'CPU, RAM and SSD, e.g. i5 16/512', gap: 1 }) };
    },
  },
  TV: {
    code: 'TV', shape: /^\d{2,3}-[A-Z0-9.]+(-[A-Z0-9.]+)*$/, pattern: 'size + model', example: 'SNY-TV-65-S25M2',
    make(t) {
      const size = t.match(/(\d{2,3})\s*(?:"|''|”|INCH(?:ES)?|IN\b)/) || t.match(/^\s*(\d{2,3})(?=\s|$)/);
      const rest = (size ? t.replace(size[0], ' ') : t).split(/[^A-Z0-9]+/).filter((w) => w && !/^(TV|LED|LCD|OLED|QLED|SMART|GOOGLE|ANDROID|UHD|FHD|HD|FULL|4K|8K|BRAVIA|TELEVISION|CRYSTAL)$/.test(w));
      const model = rest.filter((w) => /\d/.test(w) && /[A-Z]/.test(w)).pop() || rest.join('');
      if (!model) return { need: 'the model number, e.g. S25M2' };
      return { parts: [size?.[1], model], ...(size ? {} : { need: 'the size, e.g. 55 inch', gap: 0 }) };
    },
  },
  AC: {
    code: 'AC', shape: /^\d+(\.\d+)?T-\dS(-[A-Z0-9]+)?$/, pattern: 'ton + star', example: 'DAI-AC-1.5T-5S',
    make(t) {
      const ton = t.match(/(\d+(?:\.\d+)?)\s*-?\s*(?:TONS?|TR|T)(?![A-Z])/) || t.match(/^\s*(\d(?:\.\d+)?)\s*\/\s*\d/);
      const star = t.match(/(\d)\s*-?\s*(?:STARS?|S|★|\*)(?![A-Z0-9])/) || t.match(/\/\s*(\d)\b/);
      const kind = /\bWINDOW\b/.test(t) ? 'WIN' : /\bCASSETTE\b/.test(t) ? 'CAS' : '';
      if (!ton) return { need: 'the ton, e.g. 1.5 ton' };
      return { parts: [`${n(ton[1])}T`, star && `${star[1]}S`, kind], ...(star ? {} : { need: 'the star, e.g. 3 star', gap: 1 }) };
    },
  },
  Fridge: {
    code: 'FRG', shape: /^\d{2,4}L(-[A-Z0-9]+)*$/, pattern: 'litres + type (DD double door, SD single door)', example: 'LGE-FRG-260L-DD',
    make(t) {
      const l = t.match(/(\d{2,4})\s*(?:L|LTRS?|LITRES?|LITERS?)(?![A-Z])/) || t.match(/\b(\d{3})\b/);
      if (!l) return { need: 'the litres, e.g. 260 L' };
      const type = /SIDE\s*BY\s*SIDE|\bSBS\b/.test(t) ? 'SBS' : /TRIPLE|\bTD\b/.test(t) ? 'TD' : /FRENCH|\bFD\b/.test(t) ? 'FD' : /DOUBLE|\bDD\b/.test(t) ? 'DD' : /SINGLE|\bSD\b/.test(t) ? 'SD' : '';
      return { parts: [`${n(l[1])}L`, type] };
    },
  },
  WM: {
    code: 'WM', shape: /^\d+(\.\d+)?KG(-[A-Z0-9]+)*$/, pattern: 'kg + type (FL front load, TL top load)', example: 'SAM-WM-7KG-FL',
    make(t) {
      const kg = t.match(/(\d+(?:\.\d+)?)\s*KGS?(?![A-Z])/);
      if (!kg) return { need: 'the kg, e.g. 7 kg' };
      return { parts: [`${n(kg[1])}KG`, /FRONT|\bFL\b/.test(t) ? 'FL' : /SEMI/.test(t) ? 'SEMI' : /TOP|\bTL\b/.test(t) ? 'TL' : ''] };
    },
  },
};
/** "IPH" → iPhone */
export const kindOfCode = (code) => Object.keys(SKU_KINDS).find((k) => SKU_KINDS[k].code === up(code)) || '';

/**
 * The SKU of a brand, category and model text: { sku, need }. `need` says what is missing ("the size, e.g. 55 inch");
 * `sku` then has ?? at that place and cannot be saved.
 */
export function suggestSku({ cat, brand, model, variant } = {}, own = {}) {
  const kind = SKU_KINDS[cat];
  const b = brandCode(brand, own);
  if (!kind || !b) return { sku: '', need: !clean(brand) ? 'the brand' : 'the category' };
  if (b.length < 3) return { sku: '', need: 'a code of 3 letters for this brand (Settings › SKU)' };
  const words = up(`${clean(model)} ${clean(variant)}`).replace(new RegExp(`\\b${up(brand).replace(/[^A-Z0-9 ]/g, '.')}\\b`, 'g'), ' ').replace(/\s+/g, ' ').trim();
  if (!words) return { sku: '', need: 'the model' };
  const { parts, need = '', gap } = kind.make(words);
  if (!parts) return { sku: '', need };
  const list = parts.map((p, i) => (p ? up(p) : i === gap ? '??' : ''));
  const head = `${b}-${kind.code}-`;
  // too long: the model gets shorter, the size and the memory stay
  const long = (head + list.filter(Boolean).join('-')).length - SKU_MAX;
  if (long > 0) list[0] = list[0].slice(0, Math.max(3, list[0].length - long));
  return { sku: head + list.filter(Boolean).join('-'), need };
}
/** The suggested SKU, or '' while something is missing. */
export const makeSku = (t, own) => {
  const s = suggestSku(t, own);
  return s.need ? '' : s.sku;
};

/** What is wrong with a SKU, or ''. cat and brand: it has to fit them, when they are given. */
export function skuProblem(sku, { cat, brand } = {}, own = {}) {
  const s = clean(sku);
  if (!s) return 'The SKU is missing';
  if (/[a-z]/.test(s)) return 'Only capital letters in a SKU';
  if (/[^A-Z0-9.-]/.test(s)) return 'Only capital letters, numbers, dot and hyphen. No space, no slash';
  if (s.length > SKU_MAX) return `At most ${SKU_MAX} letters, this has ${s.length}`;
  const [b, k, ...rest] = s.split('-');
  const kind = kindOfCode(k);
  const like = SKU_KINDS[cat]?.example || (kind && SKU_KINDS[kind].example) || 'DAI-AC-1.5T-5S';
  if (!/^[A-Z0-9]{3}$/.test(b) || !kind || !rest.length) return `The format is BRAND-CATEGORY-MODEL-VARIANT, like ${like}`;
  if (cat && SKU_KINDS[cat] && kind !== cat) return `The second part is ${SKU_KINDS[cat].code} for this category, like ${like}`;
  if (clean(brand) && b !== brandCode(brand, own)) return `The SKU of ${clean(brand)} begins with ${brandCode(brand, own)}`;
  if (!SKU_KINDS[kind].shape.test(rest.join('-'))) return `After ${b}-${k}- comes ${SKU_KINDS[kind].pattern}, like ${SKU_KINDS[kind].example}`;
  return '';
}
export const isNewSku = (sku) => !skuProblem(sku);

/**
 * The name of an item from "Model / spec" and "Variant": "1.5 ton" + "3 star" → "1.5 ton 3 star". A variant that only says
 * the end of the SKU again ("1.5 ton 5 star inverter" + "1.5T 5S") is not written into the name.
 */
export function modelName({ cat, brand, model, variant }, sku, own = {}) {
  const [m, v] = [clean(model), clean(variant)];
  if (!v || m.toLowerCase().endsWith(v.toLowerCase())) return m;
  const parts = up(sku).split('-');
  const again = up(v).split(/[\s-]+/).every((w) => parts.includes(w)) && makeSku({ cat, brand, model: m }, own) === up(sku);
  return again ? m : `${m} ${v}`;
}

const key = (s) => clean(s).toLowerCase();
/** Every code of an item: the SKU of today and the old ones. */
export const codesOf = (item) => [item?.sku, ...(item?.codes || [])].filter(Boolean);
/** The item with this SKU, or with this old code. */
export function findBySku(items, sku) {
  const k = key(sku);
  if (!k) return undefined;
  const list = items || [];
  return list.find((i) => key(i.sku) === k) || list.find((i) => (i.codes || []).some((c) => key(c) === k));
}
/** The item of a line that has a SKU, or only brand and model: an item with an old code is found by what it is. */
export function findItem(items, t, own = {}) {
  const hit = findBySku(items, t.sku) || (clean(t.sku) ? undefined : findBySku(items, makeSku(t, own)));
  if (hit) return hit;
  const want = clean(t.sku) || makeSku(t, own);
  if (!want) return (items || []).find((i) => !i.deleted && i.cat === t.cat && key(i.brand) === key(t.brand) && key(i.model) === key(t.model));
  // the owner's own list counts before the SKU that the words of the item would give (macneo → APL-MAC-NEO)
  return (items || []).find((i) => !i.deleted && !isNewSku(i.sku) && (OWNER_LIST[key(i.sku)] || makeSku(i, own)) === up(want));
}

/** The owner's own list for the change to the new format (30 December 2026). ?? = he gives the size. */
const OWNER_LIST = {
  'daik1.5/3': 'DAI-AC-1.5T-3S', 'acdaik1.5/5': 'DAI-AC-1.5T-5S', 'acdaik1/3': 'DAI-AC-1T-3S', 'acdaik1/5': 'DAI-AC-1T-5S', 'daik1.8/3': 'DAI-AC-1.8T-3S', 'vol1/3': 'VOL-AC-1T-3S', 'vol1.5/3': 'VOL-AC-1.5T-3S',
  'loy1/3': 'LLY-AC-1T-3S', 'loy1.5/3': 'LLY-AC-1.5T-3S', 'blu1/3': 'BLU-AC-1T-3S', 'blu1/5': 'BLU-AC-1T-5S', 'blu2/3': 'BLU-AC-2T-3S', tvs43s25m2: 'SNY-TV-43-S25M2', tv65s25m2: 'SNY-TV-65-S25M2', tvs25m2: 'SNY-TV-??-S25M2',
  tvs43s22m2: 'SNY-TV-43-S22M2', 'iph17/256': 'APL-IPH-17-256', macneo: 'APL-MAC-NEO',
};
/** The items whose SKU does not have the format yet: [{ id, old, name, next, need }] with the new SKU to check. */
export function skuPlan(S) {
  const own = S.settings?.brandCodes;
  const order = Object.keys(SKU_KINDS);
  return (S.items || [])
    .filter((i) => !i.deleted && !isNewSku(i.sku))
    .map((i) => {
      const listed = OWNER_LIST[key(i.sku)];
      const s = listed ? { sku: listed, need: listed.includes('??') ? 'the size, e.g. 55 inch' : '' } : suggestSku(i, own);
      return { id: i.id, old: i.sku, cat: i.cat, name: `${i.brand} ${i.model}`.trim(), next: s.sku, need: s.need, listed: !!listed };
    })
    .sort((a, b) => order.indexOf(a.cat) - order.indexOf(b.cat) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
/** What is wrong in the list the owner is about to save: { id: text }. */
export function planProblems(S, list) {
  const out = {};
  const seen = new Map();
  for (const r of list) {
    const sku = up(r.sku);
    const item = (S.items || []).find((i) => i.id === r.id);
    const other = findBySku((S.items || []).filter((i) => i.id !== r.id && !list.some((x) => x.id === i.id)), sku);
    const twin = seen.get(sku);
    out[r.id] = !item ? 'This item is not there any more' : skuProblem(sku) || (other ? `${other.brand} ${other.model} has this SKU already` : '') || (twin ? 'Two items have the same SKU in this list' : '');
    seen.set(sku, r.id);
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}
/** "daikin" → Daikin, "VOLTAS" → Voltas, "bluestar" → Blue Star. A brand we do not know stays as it is typed. */
export function cleanBrand(brand, sku = '', own = {}) {
  const b = clean(brand).replace(/\s+/g, ' ');
  const same = [...Object.keys(own || {}), ...Object.keys(BRAND_CODES)].find((k) => key(k) === key(b));
  if (same && same !== 'Bluestar') return same;
  return brandOf(sku.split('-')[0], own) || b;
}
/** "1TON3STAR", "1.5 ton 3star" → 1.5 ton 3 star. Of the other kinds only double spaces go. */
export function cleanModel(cat, model) {
  const m = clean(model).replace(/\s+/g, ' ');
  if (cat !== 'AC') return m;
  return m.replace(/(\d+(?:\.\d+)?)\s*-?\s*tons?/gi, (_, v) => `${n(v)} ton `).replace(/(\d)\s*-?\s*stars?/gi, '$1 star ').replace(/\s+/g, ' ').trim();
}
/**
 * Gives items their new SKU and a clean name. The old code stays with the item (hidden, still found), and its units, its price
 * line and the lists that name the SKU follow. No number, date, amount or serial changes. → [{ old, sku, name?, was? }]
 */
export function changeSkus(e, list) {
  if (!list?.length) throw new Error('Choose at least one SKU');
  const [bad] = Object.entries(planProblems(e, list));
  if (bad) throw new Error(`${(e.items.find((i) => i.id === bad[0]) || {}).sku || bad[0]}: ${bad[1]}`);
  const own = e.settings?.brandCodes;
  return list.map((r) => {
    const item = e.items.find((i) => i.id === r.id);
    const old = item.sku;
    const was = `${item.brand} ${item.model}`.trim();
    const sku = up(r.sku);
    const cat = kindOfCode(sku.split('-')[1]);
    const [brand, model] = [cleanBrand(item.brand, sku, own), cleanModel(cat, item.model)];
    Object.assign(item, { sku, cat, brand, model, codes: [...new Set([...(item.codes || []), old])].filter((c) => key(c) !== key(sku)), legacy: false });
    const mine = new Set();
    for (const u of e.units || [])
      if (u.item === item.id) {
        mine.add(u.id);
        Object.assign(u, { sku, cat, brand, model });
      }
    for (const p of e.priceList || []) if (p.item === item.id) Object.assign(p, { sku, name: `${brand} ${model}` });
    // "Bought for more" keeps the SKU of the line as it was entered
    for (const p of e.purchases || []) for (const x of [...(p.range?.over || []), ...(p.range?.below || [])]) if (mine.has(x.unit)) x.sku = sku;
    const name = `${brand} ${model}`.trim();
    return { old, sku, ...(name !== was ? { was, name } : {}) };
  });
}
