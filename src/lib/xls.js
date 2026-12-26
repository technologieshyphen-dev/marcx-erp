// Reads the old Excel type (.xls, Excel 95 to 2003), which many banks still send. Only the values are read:
// text, numbers, dates and the saved result of formulas. → [[[cell, …], …], …] one list of rows per sheet.

const fail = (msg) => {
  throw new Error(msg);
};
export const isXls = (b) => b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;
const LOCKED = 'This Excel file has a password. Open it in Excel, save a copy without the password, and upload that. A CSV or PDF works too.';
const BROKEN = 'This Excel file cannot be opened. Open it in Excel, choose “Save as” .xlsx, and upload that.';

/** The file is a small disk of its own; the book is the stream called "Workbook" (or "Book"). */
function bookStream(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = 1 << v.getUint16(30, true);
  const mini = 1 << v.getUint16(32, true);
  const sector = (n) => bytes.subarray((n + 1) * size, (n + 2) * size);
  const END = 0xfffffffa; // this and everything above it is a mark, not a sector
  const limit = Math.ceil(bytes.length / size) + 2;
  const table = [];
  const addTable = (n) => {
    const s = sector(n);
    const d = new DataView(s.buffer, s.byteOffset, s.byteLength);
    for (let i = 0; i + 4 <= s.byteLength; i += 4) table.push(d.getUint32(i, true));
  };
  for (let i = 0; i < 109; i++) {
    const n = v.getUint32(76 + i * 4, true);
    if (n < END) addTable(n);
  }
  let more = v.getUint32(68, true);
  for (let i = 0; more < END && i < limit; i++) {
    const s = sector(more);
    const d = new DataView(s.buffer, s.byteOffset, s.byteLength);
    for (let k = 0; k < size - 4; k += 4) if (d.getUint32(k, true) < END) addTable(d.getUint32(k, true));
    more = d.getUint32(size - 4, true);
  }
  const join = (parts) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) (out.set(p, at), (at += p.length));
    return out;
  };
  const chain = (start, next, piece, max) => {
    const parts = [];
    for (let n = start, i = 0; n < END && n !== undefined && i < max; n = next[n], i++) parts.push(piece(n));
    return join(parts);
  };
  const dir = chain(v.getUint32(48, true), table, sector, limit);
  const d = new DataView(dir.buffer);
  const entries = [];
  for (let at = 0; at + 128 <= dir.length; at += 128) {
    const len = Math.max(0, d.getUint16(at + 64, true) - 2);
    const name = String.fromCharCode(...Array.from({ length: Math.min(31, len / 2) }, (_, i) => d.getUint16(at + i * 2, true)));
    entries.push({ name, type: dir[at + 66], start: d.getUint32(at + 116, true), size: d.getUint32(at + 120, true) });
  }
  const find = (name) => entries.find((x) => x.type === 2 && x.name.toLowerCase() === name);
  const book = find('workbook') || find('book');
  if (!book) fail(find('encryptedpackage') ? LOCKED : BROKEN);
  if (book.size >= v.getUint32(56, true)) return chain(book.start, table, sector, limit).subarray(0, book.size);
  const root = entries.find((x) => x.type === 5);
  const small = chain(root.start, table, sector, limit);
  const smallTable = chain(v.getUint32(60, true), table, sector, limit);
  const st = new DataView(smallTable.buffer);
  const next = Array.from({ length: smallTable.length / 4 }, (_, i) => st.getUint32(i * 4, true));
  return chain(book.start, next, (n) => small.subarray(n * mini, (n + 1) * mini), Math.ceil(small.length / mini) + 2).subarray(0, book.size);
}

/** Bytes of one record and the records that continue it. A text that runs on starts there with a new "wide or not" byte. */
class Pieces {
  constructor(list) {
    this.list = list;
    this.n = 0;
    this.at = 0;
  }
  get done() {
    while (this.n < this.list.length && this.at >= this.list[this.n].length) (this.n++, (this.at = 0));
    return this.n >= this.list.length;
  }
  byte() {
    return this.done ? 0 : this.list[this.n][this.at++];
  }
  u16() {
    return this.byte() | (this.byte() << 8);
  }
  u32() {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }
  skip(k) {
    for (; k > 0 && !this.done; ) {
      const step = Math.min(k, this.list[this.n].length - this.at);
      this.at += step;
      k -= step;
    }
  }
  /** Text of `len` letters; `flags` are read from the file. */
  text(len) {
    const flags = this.byte();
    const runs = flags & 8 ? this.u16() : 0;
    const extra = flags & 4 ? this.u32() : 0;
    let wide = flags & 1;
    let out = '';
    for (let i = 0; i < len; i++) {
      if (this.n < this.list.length && this.at >= this.list[this.n].length) {
        if (this.done) break;
        wide = this.byte() & 1;
      }
      out += String.fromCharCode(wide ? this.u16() : this.byte());
    }
    this.skip(runs * 4 + extra);
    return out;
  }
}

const DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
const isDateFormat = (text) => {
  const t = text.replace(/"[^"]*"|\\.|\[[^\]]*\]|_.|\*./g, '');
  return /d/i.test(t) || (/y/i.test(t) && /m/i.test(t));
};
const rkNumber = (rk) => {
  let n;
  if (rk & 2) n = rk >> 2;
  else {
    const v = new DataView(new ArrayBuffer(8));
    v.setInt32(4, rk & ~3, true);
    n = v.getFloat64(0, true);
  }
  return rk & 1 ? n / 100 : n;
};

export function readXls(bytes) {
  if (!isXls(bytes)) fail(BROKEN);
  try {
    return readBook(bookStream(bytes));
  } catch (e) {
    throw e.message === LOCKED ? e : new Error(BROKEN);
  }
}

function readBook(data) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const records = function* (from) {
    for (let at = from; at + 4 <= data.length; ) {
      const type = v.getUint16(at, true);
      const len = v.getUint16(at + 2, true);
      yield { type, at: at + 4, len: Math.min(len, data.length - at - 4), bytes: data.subarray(at + 4, at + 4 + len) };
      at += 4 + len;
    }
  };
  const sheets = [];
  const strings = [];
  const xf = [];
  const formats = new Map();
  let modern = true; // Excel 97 and later
  let start1904 = false;
  let page = 'windows-1252';
  let shared = null; // the pieces of the list of texts, while it is being read
  const old = (from, len) => new TextDecoder(page).decode(data.subarray(from, from + len));
  const readShared = () => {
    if (!shared) return;
    const p = new Pieces(shared);
    p.skip(4);
    const count = p.u32();
    for (let i = 0; i < count && !p.done; i++) strings.push(p.text(p.u16()));
    shared = null;
  };
  for (const r of records(0)) {
    if (r.type === 0x3c && shared) {
      shared.push(r.bytes);
      continue;
    }
    readShared();
    if (r.type === 0x809 && r.at === 4) modern = v.getUint16(r.at, true) >= 0x600;
    else if (r.type === 0x2f) fail(LOCKED);
    else if (r.type === 0x22) start1904 = v.getUint16(r.at, true) === 1;
    else if (r.type === 0x42) {
      const n = v.getUint16(r.at, true);
      if (n >= 1250 && n <= 1258) page = `windows-${n}`;
    } else if (r.type === 0x85) {
      const kind = data[r.at + 5];
      if (kind === 0) sheets.push(v.getUint32(r.at, true));
    } else if (r.type === 0xfc) shared = [r.bytes];
    else if (r.type === 0xe0) xf.push(v.getUint16(r.at + 2, true));
    else if (r.type === 0x41e) {
      const id = v.getUint16(r.at, true);
      formats.set(id, modern ? new Pieces([r.bytes.subarray(4)]).text(v.getUint16(r.at + 2, true)) : old(r.at + 3, data[r.at + 2]));
    } else if (r.type === 0x0a) break;
  }
  readShared();
  const isDate = xf.map((id) => (formats.has(id) ? isDateFormat(formats.get(id)) : DATE_FORMATS.has(id)));
  const number = (n, style) => (isDate[style] && n > 0 && n < 2958466 ? new Date(Math.round((n - (start1904 ? 24107 : 25569)) * 86400000)) : n);
  return sheets.map((from) => {
    const rows = [];
    const put = (row, col, value) => {
      (rows[row] ||= [])[col] = value;
    };
    let formula = null; // a formula whose result is a text: the text is in the next record
    let depth = 0;
    for (const r of records(from)) {
      if (r.type === 0x809) depth++;
      if (r.type === 0x0a && --depth <= 0) break;
      if (depth > 1) continue; // a chart inside the sheet
      if (r.type === 0x207 && formula) {
        put(...formula, modern ? new Pieces([r.bytes.subarray(2)]).text(v.getUint16(r.at, true)) : old(r.at + 2, v.getUint16(r.at, true)));
        formula = null;
        continue;
      }
      if (![0xfd, 0x204, 0xd6, 0x203, 0x27e, 0xbd, 0x06, 0x205].includes(r.type)) continue;
      const [row, col, style] = [v.getUint16(r.at, true), v.getUint16(r.at + 2, true), v.getUint16(r.at + 4, true)];
      if (r.type === 0xfd) put(row, col, strings[v.getUint32(r.at + 6, true)] ?? '');
      else if (r.type === 0x204 || r.type === 0xd6) {
        const len = v.getUint16(r.at + 6, true);
        put(row, col, modern ? new Pieces([r.bytes.subarray(8)]).text(len) : old(r.at + 8, len));
      } else if (r.type === 0x203) put(row, col, number(v.getFloat64(r.at + 6, true), style));
      else if (r.type === 0x27e) put(row, col, number(rkNumber(v.getInt32(r.at + 6, true)), style));
      else if (r.type === 0xbd) for (let i = 0; 4 + i * 6 + 6 <= r.len - 2; i++) put(row, col + i, number(rkNumber(v.getInt32(r.at + 6 + i * 6, true)), v.getUint16(r.at + 4 + i * 6, true)));
      else if (r.type === 0x205) put(row, col, data[r.at + 7] ? '' : !!data[r.at + 6]);
      else if (v.getUint16(r.at + 12, true) !== 0xffff) put(row, col, number(v.getFloat64(r.at + 6, true), style));
      else if (data[r.at + 6] === 0) formula = [row, col];
      else if (data[r.at + 6] === 1) put(row, col, !!data[r.at + 8]);
    }
    return Array.from(rows, (r) => Array.from(r || [], (x) => x ?? ''));
  });
}
