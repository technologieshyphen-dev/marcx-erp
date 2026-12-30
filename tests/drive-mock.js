// In-memory stand-in for the Google OAuth token endpoint and the Drive v3 endpoints the server uses.
import http from 'node:http';

export async function startDriveMock() {
  const ocr = { text: '' }; // what Google's text reader answers
  const files = new Map(); // id -> { id, name, mimeType, parents, appProperties, content, trashed, modifiedTime }
  const calls = [];
  const mails = [];
  const broken = new Set(); // ids of files that Google refuses to change
  let seq = 0;

  const matches = (f, query) => {
    let rest = query;
    const take = (re) => {
      const m = rest.match(re);
      if (m) rest = rest.replace(m[0], '');
      return m;
    };
    let ok = true;
    let m;
    while ((m = take(/appProperties has \{ key='([^']+)' and value='([^']+)' \}/))) ok &&= f.appProperties?.[m[1]] === m[2];
    while ((m = take(/mimeType!='([^']+)'/))) ok &&= f.mimeType !== m[1];
    while ((m = take(/mimeType='([^']+)'/))) ok &&= f.mimeType === m[1];
    while ((m = take(/name='([^']+)'/))) ok &&= f.name === m[1];
    while ((m = take(/'([^']+)' in parents/))) ok &&= (f.parents || []).includes(m[1]);
    if (take(/trashed=false/)) ok &&= !f.trashed;
    if (rest.replace(/\band\b/g, '').trim()) throw new Error('unsupported query part: ' + rest);
    return ok;
  };
  const sizeOf = (f) => (f.mimeType?.includes('folder') ? undefined : String(Buffer.byteLength(f.content || '')));
  const uploads = new Map();
  const quota = { limit: 15 * 1024 ** 3, usage: 0 };
  const reserved = new Set();
  const pub = (f) => ({ size: sizeOf(f), createdTime: f.createdTime || f.modifiedTime, id: f.id, name: f.name, mimeType: f.mimeType, parents: f.parents, appProperties: f.appProperties, modifiedTime: f.modifiedTime, trashed: !!f.trashed, webViewLink: `https://drive.mock/${f.id}` });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const rawBuf = Buffer.concat(chunks);
    const raw = rawBuf.toString('utf8');
    calls.push(`${req.method} ${url.pathname}`);
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === '/token') {
      const p = new URLSearchParams(raw);
      if (p.get('grant_type') === 'refresh_token' && p.get('refresh_token') === 'good-refresh') return json(200, { access_token: 'tok-1', expires_in: 3600 });
      if (p.get('grant_type') === 'authorization_code' && p.get('code') === 'good-code' && p.get('client_secret') === 'csecret-1234') {
        const idt = ['e30', Buffer.from(JSON.stringify({ email: 'owner@gmail.com' })).toString('base64url'), 'sig'].join('.');
        return json(200, { access_token: 'tok-1', expires_in: 3600, refresh_token: 'good-refresh', id_token: idt, scope: 'openid email https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send' });
      }
      return json(400, { error: 'invalid_grant' });
    }
    const up = url.pathname.match(/^\/resume\/(.+)$/);
    if (up && req.method === 'PUT') {
      const u = uploads.get(up[1]);
      const [, start, , total] = req.headers['content-range'].match(/bytes (\d+)-(\d+)\/(\d+)/);
      if (!u || +start !== u.buf.length || +total !== u.size) return json(400, { error: { message: 'bad range' } });
      u.buf = Buffer.concat([u.buf, rawBuf]);
      if (u.buf.length < u.size) {
        if (rawBuf.length % 262144) return json(400, { error: { message: 'piece must be a multiple of 256 KB' } });
        res.writeHead(308, { Range: `bytes=0-${u.buf.length - 1}` });
        return res.end();
      }
      const f = { id: `f${++seq}`, ...u.meta, content: u.buf, modifiedTime: new Date().toISOString() };
      files.set(f.id, f);
      return json(200, pub(f));
    }
    if (req.headers.authorization !== 'Bearer tok-1') return json(401, { error: { message: 'bad token' } });
    if (url.pathname === '/gmail/v1/users/me/messages/send' && req.method === 'POST') {
      const mime = Buffer.from(JSON.parse(raw).raw, 'base64url').toString('utf8');
      mails.push({ to: mime.match(/^To: (.*)$/m)[1], subject: mime.match(/^Subject: (.*)$/m)[1], code: mime.match(/is (\d{6})/)?.[1], text: mime });
      return json(200, { id: `m${mails.length}` });
    }
    if (url.pathname === '/drive/v3/files/generateIds') {
      const ids = Array.from({ length: +url.searchParams.get('count') || 10 }, () => `gen-${++seq}-${Math.random().toString(36).slice(2, 8)}`);
      ids.forEach((id) => reserved.add(id));
      return json(200, { ids });
    }
    if (url.pathname === '/drive/v3/about') {
      const used = quota.usage || [...files.values()].reduce((a, f) => a + (+sizeOf(f) || 0), 0);
      return json(200, { storageQuota: { limit: String(quota.limit), usage: String(used), usageInDrive: String(used) }, user: { emailAddress: 'marcxerp@gmail.com' } });
    }
    if (url.pathname === '/drive/v3/files' && req.method === 'GET') {
      const list = [...files.values()].filter((f) => matches(f, url.searchParams.get('q')));
      return json(200, { files: list.map(pub) });
    }
    if (url.pathname === '/drive/v3/files' && req.method === 'POST') {
      const meta = JSON.parse(raw);
      const f = { id: `f${++seq}`, ...meta, parents: meta.parents || [], content: '', modifiedTime: new Date().toISOString() };
      files.set(f.id, f);
      return json(200, pub(f));
    }
    let m = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)\/export$/);
    if (m && req.method === 'GET') {
      if (!files.has(m[1])) return json(404, { error: { message: 'File not found' } });
      if (files.get(m[1]).mimeType === 'application/vnd.google-apps.spreadsheet') {
        res.writeHead(200, { 'Content-Type': url.searchParams.get('mimeType') });
        return res.end(files.get(m[1]).content);
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(ocr.text);
    }
    m = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
    if (m && req.method === 'PATCH') {
      const f = files.get(m[1]);
      if (!f) return json(404, { error: { message: 'File not found' } });
      Object.assign(f, JSON.parse(raw || '{}'));
      const drop = (url.searchParams.get('removeParents') || '').split(',');
      if (url.searchParams.get('addParents')) f.parents = [...(f.parents || []).filter((p) => !drop.includes(p)), url.searchParams.get('addParents')];
      return json(200, pub(f));
    }
    if (m && req.method === 'DELETE') {
      files.delete(m[1]);
      res.writeHead(204);
      return res.end();
    }
    if (m && req.method === 'GET') {
      const f = files.get(m[1]);
      if (!f) return json(404, { error: { message: 'File not found' } });
      if (url.searchParams.get('alt') === 'media') {
        res.writeHead(200, { 'Content-Type': f.mimeType });
        return res.end(f.content);
      }
      return json(200, pub(f));
    }
    if (url.pathname === '/upload/drive/v3/files' && req.method === 'POST' && url.searchParams.get('uploadType') === 'multipart') {
      // binary-safe: latin1 maps every byte to one character and back
      const boundary = req.headers['content-type'].match(/boundary=(.+)$/)[1];
      const parts = rawBuf
        .toString('latin1')
        .split(`--${boundary}`)
        .slice(1, -1)
        .map((p) => p.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, ''));
      const meta = JSON.parse(Buffer.from(parts[0], 'latin1').toString('utf8'));
      const bytes = Buffer.from(parts[1], 'latin1');
      const text = /json|text|csv/.test(meta.mimeType || '');
      if (meta.id && !reserved.has(meta.id)) return json(400, { error: { message: 'The provided file ID is not usable.' } });
      if (meta.id && files.has(meta.id)) return json(409, { error: { message: 'A file already exists with the provided ID.' } });
      const f = { id: `f${++seq}`, ...meta, parents: meta.parents || [], content: text ? bytes.toString('utf8') : bytes, modifiedTime: new Date().toISOString() };
      files.set(f.id, f);
      return json(200, pub(f));
    }
    if (url.pathname === '/upload/drive/v3/files' && req.method === 'POST' && url.searchParams.get('uploadType') === 'resumable') {
      const key = `u${++seq}`;
      uploads.set(key, { meta: JSON.parse(raw), size: +req.headers['x-upload-content-length'], buf: Buffer.alloc(0) });
      res.writeHead(200, { Location: `http://${req.headers.host}/resume/${key}` });
      return res.end();
    }
    m = url.pathname.match(/^\/upload\/drive\/v3\/files\/([^/]+)$/);
    if (m && req.method === 'PATCH') {
      const f = files.get(m[1]);
      if (!f) return json(404, { error: { message: 'File not found' } });
      if (broken.has(m[1])) return json(403, { error: { message: 'The user does not have write access' } });
      f.content = /json|text|csv/.test(String(req.headers['content-type']).replace('spreadsheetml', '')) ? raw : rawBuf;
      f.modifiedTime = new Date().toISOString();
      return json(200, pub(f));
    }
    json(404, { error: { message: `mock: no route ${req.method} ${url.pathname}` } });
  });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    files,
    broken,
    ocr,
    quota,
    calls,
    mails,
    env: {
      STORAGE: 'drive',
      GOOGLE_CLIENT_ID: 'cid',
      GOOGLE_CLIENT_SECRET: 'csecret',
      GOOGLE_REFRESH_TOKEN: 'good-refresh',
      GOOGLE_TOKEN_URL: `${base}/token`,
      GOOGLE_DRIVE_API: `${base}/drive/v3`,
      GOOGLE_DRIVE_UPLOAD: `${base}/upload/drive/v3`,
      GOOGLE_GMAIL_API: `${base}/gmail/v1`,
    },
    close: () => new Promise((r) => server.close(r)),
  };
}
