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
  const call = async (method, url, body, token) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  return { dir, base, call, close: () => new Promise((r) => server.close(r)) };
}
