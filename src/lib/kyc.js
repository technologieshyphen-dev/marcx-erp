// Seller ID (KYC) rules. UIDAI: a stored Aadhaar copy must have its number masked — so the app keeps only
// the last 4 digits as text and only a photo with the first 8 digits and the QR code covered.
export const KYC_TYPES = ['aadhaar_front', 'aadhaar_back', 'pan', 'other_id'];
export const AADHAAR_TYPES = ['aadhaar_front', 'aadhaar_back'];
export const isKycType = (t) => KYC_TYPES.includes(t) || t === 'seller_id'; // seller_id: name used before version 9
export const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
/** Roles that may open saved ID files and see full PAN / other ID numbers. */
export const KYC_READERS = ['owner', 'admin', 'accountant'];
export const canOpenKyc = (user) => !!user && KYC_READERS.includes(user.role);

const compact = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const last4 = (d) => `XXXX XXXX ${d.slice(-4)}`;

/**
 * What to keep from an ID number someone typed: { idno, pan }.
 * Aadhaar (12 digits, or just its last 4) → "XXXX XXXX 1234". PAN goes to its own field. Other IDs stay.
 */
export function normalizeId(text) {
  const raw = String(text || '').trim();
  const c = compact(raw);
  if (!c) return { idno: '' };
  if (PAN_RE.test(c)) return { pan: c };
  if (/^\d{12}$/.test(c) || /^\d{4}$/.test(c)) return { idno: last4(c) };
  if (/^X{8}\d{4}$/.test(c)) return { idno: last4(c) };
  // An Aadhaar number written with other text around it ("Aadhaar 1234 5678 9012")
  const inside = raw.replace(/(\d{4})[ -]?(\d{4})[ -]?(\d{4})(?!\d)/g, (_, _a, _b, d) => `XXXX XXXX ${d}`);
  return { idno: inside };
}

/** Number as shown on screens, vouchers and exports: only the last 4 characters. */
export function maskId(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  if (/X{4}/.test(t)) return t;
  const c = compact(t);
  if (c.length <= 4) return t;
  return /^\d{12}$/.test(c) ? last4(c) : `${'•'.repeat(Math.min(6, c.length - 4))}${c.slice(-4)}`;
}
export const showPan = (pan, user) => (canOpenKyc(user) ? pan || '' : maskId(pan));

/** ID files on record for a contact. */
export const kycDocs = (state, contactId) => (state.docs || []).filter((d) => d.contact === contactId && d.status !== 'removed' && isKycType(d.type));

/** 'files' = ID photo on record, 'number' = only a number was noted, '' = nothing. */
export function kycLevel(state, contactId) {
  if (!contactId) return '';
  if (kycDocs(state, contactId).length) return 'files';
  const k = (state.contacts || []).find((c) => c.id === contactId);
  return k?.idno || k?.pan ? 'number' : '';
}
