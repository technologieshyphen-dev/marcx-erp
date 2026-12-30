// Storage backends. Each stores named JSON documents ("meta" + one per ERP collection), files in a folder
// plan (see layout.js) and the save journal that keeps two people from overwriting each other.
//   DriveStorage – Google Drive folder "MARCX ERP Data"
//   FileStorage  – local folder (development and automated tests)
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { resolveStorageMode } from './credentials.js';
import * as drive from './google.js';
import { ARCHIVE_ROLES, BACKUPS, EXPORTS, JOURNAL, LIVE } from './layout.js';

const DOC_RE = /^[A-Za-z][A-Za-z0-9_-]{0,48}$/;
export const assertDocName = (name) => {
  if (!DOC_RE.test(name)) throw Object.assign(new Error(`Invalid collection name "${name}"`), { status: 400 });
};
const safeName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '-').slice(0, 140);
const KINDS = { backup: BACKUPS, export: EXPORTS };
const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const MIME = { png: 'image/png', pdf: 'application/pdf', webp: 'image/webp', jpg: 'image/jpeg', zip: 'application/zip', json: 'application/json', csv: 'text/csv', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
const mimeOf = (name) => MIME[String(name).split('.').pop().toLowerCase()] || 'application/octet-stream';

export class DriveStorage {
  kind = 'drive';
  #root = null; // Promise of { id, name, webViewLink }
  #files = null; // Map name -> file (data documents)
  #filesAt = 0;
  #folders = new Map(); // key path -> Promise<folder>
  #binary = new Map();
  #quota = null;
  #writing = new Map(); // key → the write that is running
  #book = 0; // number of the save that last replaced the whole book (see startReal)

  async folder() {
    // one request for everybody who asks at the same time
    this.#root ||= (config.folderId ? drive.getFile(config.folderId) : drive.ensureFolder(config.folderName, { role: 'root' })).catch((e) => {
      this.#root = null;
      throw e;
    });
    return this.#root;
  }

  /** The Drive folder for a list of { name, key }, made on first use. */
  async ensurePath(parts) {
    let parent = await this.folder();
    let at = '';
    for (const part of parts) {
      at += `/${part.key || part.name}`;
      if (!this.#folders.has(at)) {
        const parentId = parent.id;
        const job = drive.ensureFolder(part.name, { parent: parentId, role: part.key || '' });
        this.#folders.set(at, job);
        job.catch(() => this.#folders.delete(at));
      }
      parent = await this.#folders.get(at);
    }
    return parent;
  }

  async #index(force = false) {
    if (!force && this.#files && Date.now() - this.#filesAt < 30_000) return this.#files;
    const [root, live] = await Promise.all([this.folder(), this.ensurePath(LIVE)]);
    const [inLive, inRoot] = await Promise.all([live.id, root.id].map((id) => drive.listFiles(`'${id}' in parents and mimeType='application/json'`)));
    this.#files = new Map();
    // "Live" wins; the main folder is where older versions kept the data.
    for (const f of [...inLive, ...inRoot]) {
      const name = f.appProperties?.marcxDoc || f.name.replace(/\.json$/, '');
      if (!this.#files.has(name)) this.#files.set(name, f);
    }
    if (!this.#files.has('meta')) await this.#findLive();
    this.#filesAt = Date.now();
    return this.#files;
  }

  /** The data is not where it should be (a second "Live" folder, or somebody moved the folder): look for it before saying "new system". */
  async #findLive() {
    const [meta] = (await drive.listFiles("mimeType='application/json' and appProperties has { key='marcxDoc' and value='meta' }")).sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)));
    const id = meta?.parents?.[0];
    if (!id) return;
    const folder = await drive.getFile(id);
    if (folder.trashed) return;
    console.warn(`[drive] the data is in "${folder.name}" (${id}) — using that folder`);
    this.#folders.clear();
    this.#folders.set(`/${LIVE[0].key}`, Promise.resolve(folder));
    this.#binary.clear();
    for (const f of await drive.listFiles(`'${id}' in parents and mimeType='application/json'`)) this.#files.set(f.appProperties?.marcxDoc || f.name.replace(/\.json$/, ''), f);
  }

  async read(name) {
    assertDocName(name);
    let file = (await this.#index()).get(name);
    if (!file) file = (await this.#index(true)).get(name);
    if (!file) return null;
    try {
      const doc = JSON.parse(await drive.downloadText(file.id));
      // Another server started a new book: the month folders this one remembers belong to the old one.
      if (name === 'meta' && (doc.bookRev || 0) !== this.#book) {
        this.#forget();
        this.#book = doc.bookRev || 0;
      }
      return doc;
    } catch (e) {
      if (e.status === 404) {
        this.#files = null;
        return null;
      }
      throw e;
    }
  }

  async readMany(names) {
    const known = await this.#index();
    if (names.some((n) => !known.has(n))) await this.#index(true);
    const out = {};
    await Promise.all(names.map(async (n) => (out[n] = this.#files?.has(n) ? await this.read(n) : null)));
    return out;
  }

  async write(name, data) {
    assertDocName(name);
    const files = await this.#index();
    const content = JSON.stringify(data, null, 1);
    const existing = files.get(name);
    if (existing) {
      try {
        await drive.updateFile(existing.id, content);
        return;
      } catch (e) {
        if (e.status !== 404) throw e;
      }
    }
    const folder = await this.ensurePath(LIVE);
    const created = await drive.createFile({ name: `${name}.json`, parent: folder.id, content, appProperties: { marcxDoc: name } });
    files.set(name, created);
  }

  // ---- save journal: whoever creates the file with the reserved id saves first ----
  newSlot() {
    return drive.newFileId();
  }
  /** → { ok } when this save may go ahead, { ok: false, journal } when another save took the slot, { bad } when the id cannot be used. */
  async claimSlot(slot, payload) {
    const folder = await this.ensurePath(JOURNAL);
    try {
      await drive.createFile({ id: slot, name: `save-${payload.rev}.json`, parent: folder.id, content: JSON.stringify(payload) });
      return { ok: true };
    } catch (e) {
      if (e.http === 409) {
        const journal = await this.readSlot(slot);
        return journal?.token === payload.token ? { ok: true } : { ok: false, journal };
      }
      if ([400, 403, 404].includes(e.http)) {
        drive.dropIdPool();
        return { ok: false, bad: true, error: e };
      }
      throw e;
    }
  }
  async readSlot(slot) {
    try {
      return JSON.parse(await drive.downloadText(slot));
    } catch (e) {
      if (e.status === 404 || e instanceof SyntaxError) return null;
      throw e;
    }
  }
  /** Old journal entries are not needed once their save is in the live data. */
  async cleanJournal(olderThanMs = 3 * 864e5) {
    const folder = await this.ensurePath(JOURNAL);
    const old = (await drive.listFiles(`'${folder.id}' in parents and mimeType='application/json'`)).filter((f) => Date.now() - Date.parse(f.createdTime || f.modifiedTime) > olderThanMs);
    for (const f of old.slice(0, 200)) await drive.deleteFile(f.id).catch(() => null);
    return old.length;
  }

  // ---- files in folders ----
  async saveTo(parts, { name, content, mime, props = {} }) {
    const folder = await this.ensurePath(parts);
    const f = await drive.createFile({ name: safeName(name), parent: folder.id, content, mimeType: mime || mimeOf(name), appProperties: props });
    return { id: f.id, name: f.name, link: f.webViewLink || '', size: +f.size || Buffer.byteLength(content) };
  }
  /** Creates or replaces the file with this key in a folder (registers, invoice PDFs). */
  async putTo(parts, file) {
    const folder = await this.ensurePath(parts);
    const cacheKey = `${folder.id}:${file.key}`;
    // two saves shortly after each other write the same file: one after the other, never side by side
    const before = this.#writing.get(cacheKey) || Promise.resolve();
    const job = before.catch(() => null).then(() => this.#putFile(folder, cacheKey, file));
    this.#writing.set(cacheKey, job);
    try {
      return await job;
    } finally {
      if (this.#writing.get(cacheKey) === job) this.#writing.delete(cacheKey);
    }
  }
  async #putFile(folder, cacheKey, { name, key, content, mime }) {
    const query = `'${folder.id}' in parents and appProperties has { key='marcxKey' and value='${String(key).replace(/'/g, "\\'")}' }`;
    const oldest = (list) => list.sort((a, b) => String(a.createdTime).localeCompare(String(b.createdTime)) || String(a.id).localeCompare(String(b.id)))[0];
    let id = this.#binary.get(cacheKey);
    if (!id) id = oldest(await drive.listFiles(query))?.id;
    if (id) {
      try {
        await drive.updateFile(id, content, mime || mimeOf(name));
        this.#binary.set(cacheKey, id);
        return { id, link: `https://drive.google.com/file/d/${id}/view` };
      } catch (e) {
        if (e.status !== 404) throw e;
      }
    }
    const f = await drive.createFile({ name: safeName(name), parent: folder.id, content, mimeType: mime || mimeOf(name), appProperties: { marcxKey: key } });
    // another server may have made it at the same moment: everybody keeps the oldest one
    const first = oldest(await drive.listFiles(query));
    if (first && first.id !== f.id) {
      await drive.updateFile(first.id, content, mime || mimeOf(name));
      await drive.trashFile(f.id).catch(() => null);
      this.#binary.set(cacheKey, first.id);
      return { id: first.id, link: first.webViewLink || '' };
    }
    this.#binary.set(cacheKey, f.id);
    return { id: f.id, link: f.webViewLink || '' };
  }
  // ---- a real Google Sheet, written and read as Excel (needs nothing but the Drive permission the app has) ----
  async makeSheet(name, buffer, key = 'price-sheet') {
    const f = await drive.createFile({ name, parent: (await this.folder()).id, content: buffer, mimeType: 'application/vnd.google-apps.spreadsheet', contentType: SHEET, appProperties: { marcxKey: key } });
    return this.sheetInfo(f.id);
  }
  async sheetInfo(id) {
    const f = await drive.getFile(id);
    return { id, link: f.webViewLink || `https://docs.google.com/spreadsheets/d/${id}/edit`, changed: f.modifiedTime || '', trashed: !!f.trashed };
  }
  async readSheet(id) {
    return drive.exportFile(id, SHEET);
  }
  async writeSheet(id, buffer) {
    const f = await drive.updateFile(id, buffer, SHEET);
    return { changed: f.modifiedTime || '' };
  }
  /** The text in a picture, read by Google Drive. */
  async readPicture(buffer, mime) {
    return drive.ocrImage(buffer, mime, await this.ensurePath(LIVE));
  }
  /** Reads a file by id. The caller checks first that the id belongs to a record this login may open. */
  async readById(id) {
    const meta = await drive.getFileMeta(id).catch(() => null);
    if (!meta) return null;
    return { buffer: await drive.downloadBuffer(id), mimeType: meta.mimeType, name: meta.name };
  }
  async moveTo(id, parts, name) {
    const [folder, meta] = await Promise.all([this.ensurePath(parts), drive.getFileMeta(id)]);
    if ((meta.parents || []).includes(folder.id) && !name) return;
    await drive.moveFile(id, { to: folder.id, from: (meta.parents || []).join(','), name: name && safeName(name) });
  }
  async trash(id) {
    await drive.trashFile(id).catch((e) => {
      if (e.status !== 404) throw e;
    });
  }
  async folderLink(parts) {
    const f = await this.ensurePath(parts);
    return f.webViewLink || `https://drive.google.com/drive/folders/${f.id}`;
  }
  async startUpload(parts, { name, mime, size }) {
    const folder = await this.ensurePath(parts);
    return drive.startUpload({ name: safeName(name), parent: folder.id, mimeType: mime, size });
  }
  async uploadPiece(url, piece, start, total) {
    return drive.uploadPiece(url, piece, start, total);
  }

  async saveFile(kind, name, content, mimeType) {
    return this.saveTo(KINDS[kind] || EXPORTS, { name, content, mime: mimeType });
  }

  async #findBinary(name) {
    if (this.#binary.has(name)) return this.#binary.get(name);
    const q = `name='${name.replace(/'/g, "\\'")}'`;
    const [root, live] = await Promise.all([this.folder(), this.ensurePath(LIVE)]);
    for (const id of [live.id, root.id]) {
      const found = await drive.listFiles(`'${id}' in parents and ${q}`);
      if (found[0]) {
        this.#binary.set(name, found[0]);
        return found[0];
      }
    }
    return null;
  }
  async binaryInfo(name) {
    this.#binary.delete(name);
    const f = await this.#findBinary(name);
    return f ? { link: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`, modifiedTime: f.modifiedTime } : null;
  }
  /** Creates or replaces the Excel copy in the Live folder; returns its Drive link. */
  async putBinary(name, buffer, mimeType) {
    const existing = await this.#findBinary(name);
    if (existing) {
      try {
        await drive.updateFile(existing.id, buffer, mimeType);
        return { id: existing.id, link: existing.webViewLink || `https://drive.google.com/file/d/${existing.id}/view` };
      } catch (e) {
        if (e.status !== 404) throw e;
        this.#binary.delete(name);
      }
    }
    const folder = await this.ensurePath(LIVE);
    const created = await drive.createFile({ name, parent: folder.id, content: buffer, mimeType, appProperties: { marcxDoc: 'excel' } });
    this.#binary.set(name, created);
    return { id: created.id, link: created.webViewLink || `https://drive.google.com/file/d/${created.id}/view` };
  }

  /** Moves data files that older versions kept in the main folder into "Live". Safe to run again. */
  async tidy() {
    const [root, live] = await Promise.all([this.folder(), this.ensurePath(LIVE)]);
    const loose = (await drive.listFiles(`'${root.id}' in parents`)).filter((f) => f.appProperties?.marcxDoc);
    for (let i = 0; i < loose.length; i += 6) await Promise.all(loose.slice(i, i + 6).map((f) => drive.moveFile(f.id, { to: live.id, from: root.id }).catch((e) => console.error('[tidy]', f.name, e.message))));
    this.#files = null;
    this.#binary.clear();
    return loose.length;
  }

  #forget() {
    for (const at of [...this.#folders.keys()]) if (!at.startsWith(`/${LIVE[0].key}`)) this.#folders.delete(at);
    this.#binary.clear();
    this.#quota = null;
  }
  /** Moves the month, KYC and export folders into an archive folder. → what was moved, for unarchive() */
  async archive(into) {
    const [root, to] = await Promise.all([this.folder(), this.ensurePath(into)]);
    const moved = [];
    try {
      for (const role of ARCHIVE_ROLES) {
        for (const f of await drive.listFiles(`mimeType='application/vnd.google-apps.folder' and appProperties has { key='marcx' and value='${role}' } and '${root.id}' in parents`)) {
          await drive.moveFile(f.id, { to: to.id, from: root.id });
          moved.push({ id: f.id, from: to.id, to: root.id });
        }
      }
    } catch (e) {
      await this.unarchive(moved).catch(() => null);
      throw e;
    }
    this.#forget();
    return moved;
  }
  async unarchive(moved) {
    for (const m of moved) await drive.moveFile(m.id, { to: m.to, from: m.from });
    this.#forget();
  }

  /** Every file and folder of the running book (the app can only see what it made itself), without the archive. */
  async inventory() {
    const [files, folders] = await Promise.all([drive.listFiles("mimeType!='application/vnd.google-apps.folder'"), drive.listFiles("mimeType='application/vnd.google-apps.folder'")]);
    const parent = new Map(folders.map((f) => [f.id, f.parents?.[0]]));
    const old = new Set(folders.filter((f) => String(f.appProperties?.marcx || '').startsWith('archive:')).map((f) => f.id));
    const archived = (id) => {
      for (let i = 0; id && i < 12; i++, id = parent.get(id)) if (old.has(id)) return true;
      return false;
    };
    return old.size ? { files: files.filter((f) => !archived(f.parents?.[0])), folders: folders.filter((f) => !archived(f.id)) } : { files, folders };
  }
  /** Folders of an older layout go to the bin once nothing is left in them. */
  async dropEmpty(roles) {
    const root = await this.folder();
    for (const role of roles) {
      for (const f of await drive.listFiles(`mimeType='application/vnd.google-apps.folder' and appProperties has { key='marcx' and value='${role}' } and '${root.id}' in parents`)) {
        if (!(await drive.listFiles(`'${f.id}' in parents`)).length) await drive.trashFile(f.id);
      }
    }
  }

  /** Space on the Google account and what this app uses of it (cached 5 minutes). */
  async usage(fresh = false) {
    if (!fresh && this.#quota && Date.now() - this.#quota.at < 300_000) return this.#quota.value;
    const [q, files] = await Promise.all([drive.storageQuota(), drive.listFiles("mimeType!='application/vnd.google-apps.folder'")]);
    const isData = (f) => f.appProperties?.marcxDoc || /json|zip|spreadsheet|csv/.test(f.mimeType || ''); // the rest: photos, PDFs
    const sum = (list) => list.reduce((a, f) => a + (+f.size || 0), 0);
    const value = { limit: q.limit, used: q.usage, account: q.account, app: sum(files), documents: sum(files.filter((f) => !isData(f))), files: files.length };
    this.#quota = { at: Date.now(), value };
    return value;
  }

  async info() {
    const folder = await this.folder();
    return { kind: this.kind, folderId: folder.id, folderName: folder.name, folderLink: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}` };
  }
}

class FileStorage {
  kind = 'file';
  async readPicture() {
    return ''; // only Google Drive can read pictures
  }
  #uploads = new Map();
  get dir() {
    return path.resolve(config.dataDir);
  }
  #at(parts) {
    return path.join(this.dir, ...parts.map((p) => safeName(p.name)));
  }
  #byId(id) {
    const full = path.resolve(this.dir, String(id));
    if (!full.startsWith(this.dir + path.sep)) return null;
    return full;
  }
  async #docPath(name) {
    const live = path.join(this.dir, 'Live', `${name}.json`);
    try {
      await fs.access(live);
      return live;
    } catch {
      return path.join(this.dir, `${name}.json`);
    }
  }
  async read(name) {
    assertDocName(name);
    try {
      return JSON.parse(await fs.readFile(await this.#docPath(name), 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  }
  async readMany(names) {
    const out = {};
    await Promise.all(names.map(async (n) => (out[n] = await this.read(n))));
    return out;
  }
  async write(name, data) {
    assertDocName(name);
    const file = path.join(this.dir, 'Live', `${name}.json`);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 1));
    await fs.rename(tmp, file);
  }

  async newSlot() {
    return crypto.randomBytes(12).toString('hex');
  }
  async claimSlot(slot, payload) {
    if (!/^[\w-]+$/.test(slot)) return { ok: false, bad: true };
    const dir = this.#at(JOURNAL);
    await fs.mkdir(dir, { recursive: true });
    try {
      await fs.writeFile(path.join(dir, `${slot}.json`), JSON.stringify(payload), { flag: 'wx' });
      return { ok: true };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const journal = await this.readSlot(slot);
      return journal?.token === payload.token ? { ok: true } : { ok: false, journal };
    }
  }
  async readSlot(slot) {
    try {
      return JSON.parse(await fs.readFile(path.join(this.#at(JOURNAL), `${slot}.json`), 'utf8'));
    } catch {
      return null;
    }
  }
  async cleanJournal(olderThanMs = 3 * 864e5) {
    const dir = this.#at(JOURNAL);
    let n = 0;
    for (const f of await fs.readdir(dir).catch(() => [])) {
      const st = await fs.stat(path.join(dir, f));
      if (Date.now() - st.mtimeMs > olderThanMs) await fs.rm(path.join(dir, f)), n++;
    }
    return n;
  }

  async saveTo(parts, { name, content }) {
    const dir = this.#at(parts);
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, safeName(name));
    await fs.writeFile(file, content);
    return { id: path.relative(this.dir, file), name: path.basename(file), link: '', size: Buffer.byteLength(content) };
  }
  async putTo(parts, { name, content }) {
    return this.saveTo(parts, { name, content });
  }
  async readById(id) {
    const full = this.#byId(id);
    if (!full) return null;
    try {
      return { buffer: await fs.readFile(full), mimeType: mimeOf(full), name: path.basename(full) };
    } catch {
      return null;
    }
  }
  async moveTo() {}
  async makeSheet(name, buffer) {
    const f = await this.saveTo([], { name: `${name}.xlsx`, content: buffer });
    return this.sheetInfo(f.id);
  }
  async sheetInfo(id) {
    const st = await fs.stat(this.#byId(id));
    return { id, link: `file:${id}`, changed: st.mtime.toISOString(), trashed: false };
  }
  async readSheet(id) {
    return fs.readFile(this.#byId(id));
  }
  async writeSheet(id, buffer) {
    await fs.writeFile(this.#byId(id), buffer);
    return { changed: (await this.sheetInfo(id)).changed };
  }
  async trash(id) {
    const full = this.#byId(id);
    if (full) await fs.rm(full, { force: true });
  }
  async folderLink() {
    return '';
  }
  async archive(into) {
    const to = this.#at(into);
    await fs.mkdir(to, { recursive: true });
    const moved = [];
    for (const name of ['Periods', 'KYC (private)', 'Exports']) {
      const from = path.join(this.dir, name);
      if (!(await fs.access(from).then(() => true, () => false))) continue;
      await fs.rename(from, path.join(to, name));
      moved.push({ from: path.join(to, name), to: from });
    }
    return moved;
  }
  async unarchive(moved) {
    for (const m of moved) await fs.rename(m.from, m.to);
  }
  async startUpload(parts, { name, size }) {
    const key = crypto.randomBytes(8).toString('hex');
    this.#uploads.set(key, { parts, name, size, buf: Buffer.alloc(0) });
    return key;
  }
  async uploadPiece(key, piece, start, total) {
    const u = this.#uploads.get(key);
    if (!u || u.buf.length !== start) throw Object.assign(new Error('Upload expired — choose the file again'), { status: 409 });
    u.buf = Buffer.concat([u.buf, piece]);
    if (u.buf.length < total) return null;
    this.#uploads.delete(key);
    return this.saveTo(u.parts, { name: u.name, content: u.buf });
  }
  async saveFile(kind, name, content) {
    return this.saveTo(KINDS[kind] || EXPORTS, { name, content });
  }
  async binaryInfo(name) {
    try {
      const st = await fs.stat(path.join(this.dir, 'Live', name));
      return { link: '', modifiedTime: st.mtime.toISOString() };
    } catch {
      return null;
    }
  }
  async putBinary(name, buffer) {
    await this.saveTo(LIVE, { name, content: buffer });
    return { id: name, link: '' };
  }
  async tidy() {
    let n = 0;
    await fs.mkdir(path.join(this.dir, 'Live'), { recursive: true });
    for (const f of await fs.readdir(this.dir)) {
      if (!/\.(json|xlsx)$/.test(f)) continue;
      const to = path.join(this.dir, 'Live', f);
      if (await fs.access(to).then(() => true, () => false)) continue;
      await fs.rename(path.join(this.dir, f), to);
      n++;
    }
    return n;
  }
  async usage() {
    // Tests can pretend any fill level with DEV_STORAGE_USED / DEV_STORAGE_LIMIT.
    let app = 0;
    let files = 0;
    const walk = async (d) => {
      for (const e of await fs.readdir(d, { withFileTypes: true }).catch(() => [])) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await walk(p);
        else (app += (await fs.stat(p)).size), files++;
      }
    };
    await walk(this.dir);
    return { limit: +process.env.DEV_STORAGE_LIMIT || 15 * 1024 ** 3, used: +process.env.DEV_STORAGE_USED || app, account: 'local', app, documents: 0, files };
  }
  async info() {
    return { kind: this.kind, folderName: this.dir, folderLink: '' };
  }
}

let instance = null;
let instanceMode = '';
/** Returns the configured storage, or null when no backend is configured. */
export async function getStorage() {
  const mode = await resolveStorageMode();
  if (instance && instanceMode === mode) return instance;
  instanceMode = mode;
  instance = mode === 'drive' ? new DriveStorage() : mode === 'file' ? new FileStorage() : null;
  return instance;
}

/** Drop the cached backend (after Google is connected to a different account). */
export function resetStorage() {
  instance = null;
  instanceMode = '';
  drive.dropIdPool();
}
