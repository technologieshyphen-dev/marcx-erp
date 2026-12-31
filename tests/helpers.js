// Test helpers: run the API handler in-process against a temporary storage folder.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export async function startApi(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marcx-'));
  Object.assign(process.env, { STORAGE: 'file', DATA_DIR: dir, SESSION_SECRET: 'test-secret-123' }, env);
  const { handle } = await import('../server/app.js');
  const server = http.createServer((req, res) => handle(req, res));
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  /** Logins are made on their own page, with a code. A test that only needs some logins puts them straight into the book. */
  const seedUsers = async (ops) => {
    const { Repo } = await import('../server/repo.js');
    const { getStorage } = await import('../server/storage.js');
    await new Repo(await getStorage()).mutate('Test', (s) => {
      for (const o of ops) {
        const at = s.users.findIndex((u) => u.id === o.id);
        if (at < 0) s.users.push({ ...o.record });
        else s.users[at] = { ...s.users[at], ...o.record };
      }
    });
  };
  const isOwnerToken = async (token) => {
    const { verifyToken } = await import('../server/auth.js');
    const { Repo } = await import('../server/repo.js');
    const { getStorage } = await import('../server/storage.js');
    const id = verifyToken(token)?.uid;
    return !!id && (await new Repo(await getStorage()).users()).some((u) => u.id === id && u.role === 'owner');
  };
  const call = async (method, url, body, token) => {
    if (method === 'POST' && url === '/sync' && token && body?.ops?.some((o) => o.collection === 'users') && (await isOwnerToken(token).catch(() => false))) {
      const mine = body.ops.filter((o) => o.collection === 'users');
      await seedUsers(mine);
      body = { ...body, ops: body.ops.filter((o) => o.collection !== 'users') };
      if (Number.isInteger(body.baseRev)) body.baseRev += 1;
    }
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  return { dir, base, call, seedUsers, close: () => new Promise((r) => server.close(r)) };
}
