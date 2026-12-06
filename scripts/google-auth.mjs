#!/usr/bin/env node
// One-time helper: gets a Google OAuth refresh token so the server can save ERP data to your Drive.
//
//   GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... npm run google:token
//
// The OAuth client must be of type "Web application" with this authorised redirect URI:
//   http://localhost:5178/oauth2callback
// Scopes: drive.file (only the files and folder the app creates) + gmail.send (e-mails sign-in codes).
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const clientId = process.env.GOOGLE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
const PORT = 5178;
const redirectUri = `http://localhost:${PORT}/oauth2callback`;
const scope = process.env.GOOGLE_SCOPE || 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send';

if (!clientId || !clientSecret) {
  console.error('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first (in .env or the environment).');
  process.exit(1);
}

const authUrl =
  'https://accounts.google.com/o/oauth2/v2/auth?' +
  new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope, access_type: 'offline', prompt: 'consent' });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, redirectUri);
  if (url.pathname !== '/oauth2callback') return res.writeHead(404).end();
  const code = url.searchParams.get('code');
  if (!code) {
    res.writeHead(400).end(`Google returned: ${url.searchParams.get('error') || 'no code'}`);
    return;
  }
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  });
  const body = await r.json();
  if (!body.refresh_token) {
    res.writeHead(500, { 'Content-Type': 'text/plain' }).end('No refresh token returned: ' + JSON.stringify(body));
    console.error(body);
    process.exit(1);
  }
  res.writeHead(200, { 'Content-Type': 'text/html' }).end('<h2>Done ✔</h2><p>You can close this tab and go back to the terminal.</p>');
  console.log('\nAdd these to Vercel → Settings → Environment Variables (and to .env for local use):\n');
  console.log(`GOOGLE_CLIENT_ID=${clientId}`);
  console.log(`GOOGLE_CLIENT_SECRET=${clientSecret}`);
  console.log(`GOOGLE_REFRESH_TOKEN=${body.refresh_token}\n`);
  server.close();
});

server.listen(PORT, () => {
  console.log('\nOpen this link, sign in with the Google account whose Drive should hold the ERP data, and allow access:\n');
  console.log(authUrl + '\n');
});
