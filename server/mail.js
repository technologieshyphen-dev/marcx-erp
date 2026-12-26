// Sends e-mail through the Gmail API with the same Google OAuth login used for Drive
// (the refresh token needs the gmail.send scope – see scripts/google-auth.mjs).
import { config } from './config.js';
import { googleCreds } from './credentials.js';
import { DriveError, accessToken } from './google.js';

const encodeHeader = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`);

export async function mailAvailable() {
  const c = await googleCreds();
  return c?.kind === 'oauth' && (!c.scope || c.scope.includes('gmail.send'));
}

export async function sendMail({ to, subject, text, html }) {
  if (!(await mailAvailable())) throw new DriveError('E-mail is not set up (needs the Google OAuth login with Gmail permission).', 503);
  const boundary = `b${Date.now().toString(36)}`;
  const mime = [
    `To: ${to}`,
    `Subject: ${encodeHeader(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    text,
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    '',
    html || String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>'),
    `--${boundary}--`,
  ].join('\r\n');
  const token = await accessToken();
  const res = await fetch(`${config.gmailApi}/users/me/messages/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: Buffer.from(mime).toString('base64url') }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    let reason = `Gmail returned ${res.status}`;
    try {
      reason = JSON.parse(body).error?.message || reason;
    } catch {}
    if (res.status === 403) reason += ' — the Google login needs Gmail send permission (run npm run google:token again).';
    throw new DriveError(`Could not send e-mail: ${reason}`, 502);
  }
  return res.json();
}

export function codeMail(code, { company, purpose = 'sign in' }) {
  const text = `Your MARCX ERP code to ${purpose} is ${code}.\n\nIt expires in 10 minutes. If you did not try to ${purpose}, change your password.\n\n${company}`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#12233d">
  <p>Your <b>MARCX ERP</b> code to ${purpose} is</p>
  <p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:16px 0">${code}</p>
  <p style="color:#536680">It expires in 10 minutes. If you did not try to ${purpose}, change your password.</p>
  <p style="color:#536680">${company}</p></div>`;
  return { subject: `${code} is your MARCX ERP code`, text, html };
}

/** To the admins when somebody asks to delete records. The decision is made in the app, never in the mail. */
export function requestMail({ company, who, reason, lines, url }) {
  const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const text = `${who} asks to delete or cancel ${lines.length} record${lines.length === 1 ? '' : 's'}.\n\nReason: ${reason}\n\n${lines.join('\n')}\n\nApprove or reject here: ${url}\n\n${company}`;
  const button = (label, bg) => `<a href="${esc(url)}" style="display:inline-block;background:${bg};color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px;margin-right:10px">${label}</a>`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#12233d">
  <p><b>${esc(who)}</b> asks to delete or cancel ${lines.length} record${lines.length === 1 ? '' : 's'}.</p>
  <p>Reason: <b>${esc(reason)}</b></p>
  <ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
  <p>${button('Approve', '#0a7d4b')}${button('Reject', '#b3261e')}</p>
  <p style="color:#536680">Both buttons open the Approvals page in MARCX ERP. You decide there, after signing in.</p>
  <p style="color:#536680">${esc(company)}</p></div>`;
  return { subject: `Approval needed: ${who} asks to delete ${lines.length} record${lines.length === 1 ? '' : 's'}`, text, html };
}

export const maskEmail = (email) => {
  const [user, domain] = String(email).split('@');
  if (!domain) return email;
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(2, user.length - 2))}@${domain}`;
};
