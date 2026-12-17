// Storage backends. Each stores named JSON documents: "meta" plus one document per ERP collection.
//   DriveStorage – Google Drive folder "MARCX ERP Data" with one <name>.json file per document
//   FileStorage  – local folder of JSON files (development and automated tests)
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { resolveStorageMode } from './credentials.js';
import * as drive from './google.js';

/** Sub-folders of the Drive folder for files that are not data documents. */
const FOLDERS = { backup: ['backups', 'Backups'], bill: ['bills', 'Bills'], doc: ['documents', 'Documents'], export: ['exports', 'Exports'] };

const DOC_RE = /^[A-Za-z][A-Za-z0-9_-]{0,48}$/;
export const assertDocName = (name) => {
  if (!DOC_RE.test(name)) throw Object.assign(new Error(`Invalid collection name "${name}"`), { status: 400 });
};

class DriveStorage {
  kind = 'drive';
  #folder = null; // { id, name, webViewLink }
  #files = null; // Map name -> file
  #filesAt = 0;
  #sub = new Map();
  #binary = new Map();

  async folder() {
    if (this.#folder) return this.#folder;
    this.#folder = config.folderId
      ? await drive.getFile(config.folderId)
      : await drive.ensureFolder(config.folderName, { role: 'root' });
    return this.#folder;
  }

  async #index(force = false) {
    if (!force && this.#files && Date.now() - this.#filesAt < 30_000) return this.#files;
    const folder = await this.folder();
    const files = await drive.listFiles(`'${folder.id}' in parents and mimeType='application/json'`);
    this.#files = new Map();
    for (const f of files) {
      const name = f.appProperties?.marcxDoc || f.name.replace(/\.json$/, '');
      if (!this.#files.has(name)) this.#files.set(name, f);
    }
    this.#filesAt = Date.now();
    return this.#files;
  }

  async read(name) {
    assertDocName(name);
    let file = (await this.#index()).get(name);
    if (!file) file = (await this.#index(true)).get(name);
    if (!file) return null;
    try {
      return JSON.parse(await drive.downloadText(file.id));
    } catch (e) {
      if (e.status === 404) {
        this.#files = null;
        return null;
      }
      throw e;
    }
  }

  async readMany(names) {
    await this.#index(true);
    const out = {};
    await Promise.all(names.map(async (n) => (out[n] = await this.read(n))));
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
    const folder = await this.folder();
    const created = await drive.createFile({
      name: `${name}.json`,
      parent: folder.id,
      content,
      appProperties: { marcxDoc: name },
    });
    files.set(name, created);
  }

  async #subfolder(role, name) {
    if (!this.#sub.has(role)) {
      const folder = await this.folder();
      this.#sub.set(role, await drive.ensureFolder(name, { parent: folder.id, role }));
    }
    return this.#sub.get(role);
  }

  /** Saves a standalone file (CSV export or JSON backup) into a subfolder. */
  async saveFile(kind, name, content, mimeType) {
    const [role, label] = FOLDERS[kind] || FOLDERS.export;
    const folder = await this.#subfolder(role, label);
    const file = await drive.createFile({ name, parent: folder.id, content, mimeType });
    return { id: file.id, name: file.name, link: file.webViewLink || '' };
  }

  /** Reads a file back, only if it sits in that kind's folder (Bills / Documents). */
  async readFile(kind, id) {
    const [role, label] = FOLDERS[kind] || [];
    if (!role) return null;
    const folder = await this.#subfolder(role, label);
    const meta = await drive.getFileMeta(id).catch(() => null);
    if (!meta || !(meta.parents || []).includes(folder.id)) return null;
    return { buffer: await drive.downloadBuffer(id), mimeType: meta.mimeType, name: meta.name };
  }
  readBill(id) {
    return this.readFile('bill', id);
  }

  async binaryInfo(name) {
    const folder = await this.folder();
    const found = await drive.listFiles(`'${folder.id}' in parents and name='${name.replace(/'/g, "\\'")}'`);
    if (!found[0]) return null;
    this.#binary.set(name, found[0]);
    return { link: found[0].webViewLink || `https://drive.google.com/file/d/${found[0].id}/view`, modifiedTime: found[0].modifiedTime };
  }

  /** Creates or replaces a binary file (the Excel copy) in the main folder; returns its Drive link. */
  async putBinary(name, buffer, mimeType) {
    const folder = await this.folder();
    if (!this.#binary.has(name)) {
      const found = await drive.listFiles(`'${folder.id}' in parents and name='${name.replace(/'/g, "\\'")}'`);
      if (found[0]) this.#binary.set(name, found[0]);
    }
    const existing = this.#binary.get(name);
    if (existing) {
      try {
        await drive.updateFile(existing.id, buffer, mimeType);
        return { id: existing.id, link: existing.webViewLink || `https://drive.google.com/file/d/${existing.id}/view` };
      } catch (e) {
        if (e.status !== 404) throw e;
        this.#binary.delete(name);
      }
    }
    const created = await drive.createFile({ name, parent: folder.id, content: buffer, mimeType, appProperties: { marcxDoc: 'excel' } });
    this.#binary.set(name, created);
    return { id: created.id, link: created.webViewLink || `https://drive.google.com/file/d/${created.id}/view` };
  }

  async info() {
    const folder = await this.folder();
    return { kind: this.kind, folderId: folder.id, folderName: folder.name, folderLink: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}` };
  }
}

class FileStorage {
  kind = 'file';
  get dir() {
    return path.resolve(config.dataDir);
  }
  async read(name) {
    assertDocName(name);
    try {
      return JSON.parse(await fs.readFile(path.join(this.dir, `${name}.json`), 'utf8'));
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
    await fs.mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, `${name}.json`);
    await fs.writeFile(`${file}.tmp`, JSON.stringify(data, null, 1));
    await fs.rename(`${file}.tmp`, file);
  }
  async readFile(kind, id) {
    const safe = String(id).replace(/[^\w.\- ]+/g, '_');
    const label = (FOLDERS[kind] || [])[1];
    if (!label) return null;
    try {
      return { buffer: await fs.readFile(path.join(this.dir, label, safe)), mimeType: safe.endsWith('.png') ? 'image/png' : safe.endsWith('.pdf') ? 'application/pdf' : safe.endsWith('.webp') ? 'image/webp' : 'image/jpeg', name: safe };
    } catch {
      return null;
    }
  }
  readBill(id) {
    return this.readFile('bill', id);
  }
  async saveFile(kind, name, content) {
    const dir = path.join(this.dir, (FOLDERS[kind] || FOLDERS.export)[1]);
    await fs.mkdir(dir, { recursive: true });
    const safe = name.replace(/[^\w.\- ]+/g, '_');
    await fs.writeFile(path.join(dir, safe), content);
    return { id: safe, name: safe, link: '' };
  }
  async binaryInfo(name) {
    try {
      const st = await fs.stat(path.join(this.dir, name));
      return { link: '', modifiedTime: st.mtime.toISOString() };
    } catch {
      return null;
    }
  }
  async putBinary(name, buffer) {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(path.join(this.dir, name), buffer);
    return { id: name, link: '' };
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
}
