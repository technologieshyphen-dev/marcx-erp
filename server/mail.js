// Sends e-mail through the Gmail API with the same Google OAuth login used for Drive
// (the refresh token needs the gmail.send scope – see scripts/google-auth.mjs).
import { config } from './config.js';
import { googleCreds } from './credentials.js';
import { DriveError, accessToken, accountOf } from './google.js';

const encodeHeader = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`);

export async function mailAvailable() {
  const c = await googleCreds();
  return c?.kind === 'oauth' && (!c.scope || c.scope.includes('gmail.send'));
}

/** The Google account every e-mail is sent from: the one that is connected in Settings. */
export async function companyMail() {
  return (await googleCreds())?.email || (await accountOf().catch(() => '')) || '';
}

const fold = (b64) => b64.replace(/(.{76})/g, '$1\r\n');
const ascii = (name) => String(name).replace(/[^\x20-\x7e]/g, '-').replace(/["\\]/g, '');
/** to: one address or several with a comma. files: [{ name, content: Buffer, mime }] */
export async function sendMail({ to, subject, text, html, files = [] }) {
  if (!(await mailAvailable())) throw new DriveError('E-mail is not set up (needs the Google OAuth login with Gmail permission).', 503);
  const boundary = `b${Date.now().toString(36)}`;
  const outer = `m${boundary}`;
  const mime = [
    `To: ${to}`,
    `Subject: ${encodeHeader(subject)}`,
    'MIME-Version: 1.0',
    ...(files.length ? [`Content-Type: multipart/mixed; boundary="${outer}"`, '', `--${outer}`] : []),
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
    ...files.flatMap((f) => [`--${outer}`, `Content-Type: ${f.mime || 'application/pdf'}; name="${ascii(f.name)}"`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${ascii(f.name)}"; filename*=UTF-8''${encodeURIComponent(f.name)}`, '', fold(f.content.toString('base64'))]),
    ...(files.length ? [`--${outer}--`] : []),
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

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** The link somebody signs in with, in English and Malayalam. first: the very first login (24 hours), else 15 minutes. */
export function linkMail({ name, url, company, first }) {
  const en = first ? 'Your login for MARCX ERP is ready. Press the button to open it.' : 'Press the button to sign in to MARCX ERP.';
  const enEnd = first ? 'The link works once, for 24 hours. Do not send it to anybody: whoever opens it gets your login.' : 'The link works once, for 15 minutes. If you did not ask for it, you can ignore this e-mail.';
  const ml = first ? 'നിങ്ങളുടെ MARCX ERP ലോഗിൻ തയ്യാറാണ്. തുറക്കാൻ ബട്ടൺ അമർത്തുക.' : 'MARCX ERP-ൽ കയറാൻ ബട്ടൺ അമർത്തുക.';
  const mlEnd = first ? 'ഈ ലിങ്ക് 24 മണിക്കൂർ, ഒരു തവണ മാത്രം പ്രവർത്തിക്കും. ഇത് മറ്റാർക്കും അയക്കരുത്.' : 'ഈ ലിങ്ക് 15 മിനിറ്റ്, ഒരു തവണ മാത്രം പ്രവർത്തിക്കും. നിങ്ങൾ ചോദിച്ചതല്ലെങ്കിൽ ഇത് വിട്ടേക്കുക.';
  const text = `${name},\n\n${en}\n${ml}\n\n${url}\n\n${enEnd}\n${mlEnd}\n\n${company}`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#12233d;max-width:480px">
  <p><b>${esc(name)}</b></p><p>${en}<br>${ml}</p>
  <p style="margin:24px 0"><a href="${esc(url)}" style="display:inline-block;background:#0a55b8;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 28px;border-radius:12px">${first ? 'Open MARCX ERP' : 'Sign in'}</a></p>
  <p style="color:#536680;font-size:14px">${enEnd}<br>${mlEnd}</p><p style="color:#536680;font-size:14px">${esc(company)}</p></div>`;
  return { subject: first ? 'Your login for MARCX ERP' : 'Sign in to MARCX ERP', text, html };
}

/** A short note to the company mailbox: a new device, a locked login, a failed backup. */
export function noticeMail(title, lines, company) {
  return {
    subject: `MARCX ERP: ${title}`,
    text: `${title}\n\n${lines.join('\n\n')}\n\n${company}`,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#12233d;max-width:520px"><p style="font-size:18px;font-weight:700">${esc(title)}</p>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}<p style="color:#536680;font-size:14px">${esc(company)}</p></div>`,
  };
}

export const maskEmail = (email) => {
  const [user, domain] = String(email).split('@');
  if (!domain) return email;
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(2, user.length - 2))}@${domain}`;
};
