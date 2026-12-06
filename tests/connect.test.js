// "Connect Google Drive" from inside the app: setup key → Google consent → callback stores the login (encrypted).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startDriveMock } from './drive-mock.js';
import { startApi } from './helpers.js';

let drive;
let api;
before(async () => {
  drive = await startDriveMock();
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, STORAGE, ...urls } = drive.env;
  api = await startApi({ ...urls, STORAGE: '', VAULT: 'file', SETUP_KEY: 'key-123' });
});
after(async () => {
  await api.close();
  await drive.close();
});

const CLIENT = { clientId: '1234-abc.apps.googleusercontent.com', clientSecret: 'csecret-1234' };

test('without Google the site reports not configured but connectable', async () => {
  const h = await api.call('GET', '/health');
  assert.equal(h.body.storage, 'none');
  assert.equal(h.body.configured, false);
  assert.equal(h.body.canConnect, true);
});

test('connect needs the setup key and a real client id', async () => {
  assert.equal((await api.call('POST', '/google/connect', { ...CLIENT, setupKey: 'wrong' })).status, 403);
  assert.equal((await api.call('POST', '/google/connect', { clientId: 'x', clientSecret: 'y', setupKey: 'key-123' })).status, 400);
});

test('consent callback stores the login and switches storage to Drive', async () => {
  const r = await api.call('POST', '/google/connect', { ...CLIENT, setupKey: 'key-123' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const url = new URL(r.body.authUrl);
  assert.equal(url.searchParams.get('client_id'), CLIENT.clientId);
  assert.match(url.searchParams.get('scope'), /drive\.file/);
  assert.match(url.searchParams.get('redirect_uri'), /\/api\/google\/callback$/);
  const state = url.searchParams.get('state');
  const bad = await fetch(`${api.base}/google/callback?code=good-code&state=nope`, { redirect: 'manual' });
  assert.equal(bad.status, 302);
  assert.match(bad.headers.get('location'), /google=error/);
  const ok = await fetch(`${api.base}/google/callback?code=good-code&state=${state}`, { redirect: 'manual' });
  assert.equal(ok.status, 302);
  assert.equal(ok.headers.get('location'), '/?google=connected');
  const vaultText = fs.readFileSync(path.join(api.dir, 'vault-google.enc'), 'utf8');
  assert.ok(!vaultText.includes('good-refresh'), 'refresh token is encrypted at rest');
  const h = await api.call('GET', '/health');
  assert.equal(h.body.storage, 'drive');
  assert.equal(h.body.configured, true, h.body.error);
  assert.equal(h.body.googleSource, 'app');
  assert.equal(h.body.googleAccount, 'owner@gmail.com');
  assert.equal(h.body.needsSetup, true);
});

test('after setup, only a signed-in owner may reconnect', async () => {
  const s = await api.call('POST', '/setup', { company: { company: 'INMARKX' }, owner: { name: 'O', username: 'owner', email: 'o@example.com', password: 'Owner#2026a' } });
  assert.equal(s.body.verify, true);
  const done = await api.call('POST', '/setup', { challenge: s.body.challenge, code: drive.mails.at(-1).code });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal((await api.call('POST', '/google/connect', { ...CLIENT, setupKey: 'key-123' })).status, 401);
  const again = await api.call('POST', '/google/connect', CLIENT, done.body.token);
  assert.equal(again.status, 200);
});
