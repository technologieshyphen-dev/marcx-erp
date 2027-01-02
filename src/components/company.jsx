// Settings → Company: what is printed on every bill, voucher, note and PDF. Only the owner changes it.
import { BuildingComplexIcon, ImagePlusIcon, SaveIcon, Trash2Icon } from 'lucide-react';
import { useRef, useState } from 'react';
import { saveSettings } from '../lib/actions.js';
import { bankLines, companyLines } from '../lib/company.js';
import { STATE_CODES, isDemoPhone } from '../lib/format.js';
import { DEFAULT_TERMS } from '../lib/setup.js';
import { useStore } from '../store.jsx';
import { photoCanvas } from '../sync/client.js';
import { Button, Card, Field, Hint, Input, Select } from './ui.jsx';

const WORDS = { company: 'Company name', brand: 'Short name', address: 'Address', phone: 'Phone', helpPhone: 'WhatsApp for login help', email: 'E-mail', gstin: 'GST number', state: 'State', pan: 'PAN', cin: 'CIN', bankName: 'Bank', bankAccount: 'Account number', bankIfsc: 'IFSC', bank: 'Bank (old text)', upi: 'UPI ID', logo: 'Logo', seal: 'Signature / seal', terms: 'Text at the bottom' };
const KEYS = Object.keys(WORDS);
const PICTURE = { logo: 480, seal: 420 };

/** A small picture kept with the settings, so that every PDF can print it. PNG keeps a clear background. */
function PictureField({ label, hint, value, side, onChange }) {
  const { toast } = useStore();
  const pick = useRef(null);
  const read = async (file) => {
    if (!file) return;
    try {
      const canvas = await photoCanvas(file, side);
      let data = canvas.toDataURL('image/png');
      if (data.length > 130_000) data = canvas.toDataURL('image/jpeg', 0.85);
      if (data.length > 130_000) data = (await photoCanvas(file, Math.round(side * 0.6))).toDataURL('image/jpeg', 0.8);
      onChange(data);
    } catch (e) {
      toast(e.message, 'neg');
    }
  };
  return (
    <Field label={label} hint={hint}>
      <div className="flex min-h-[76px] items-center gap-3 rounded-xl border border-line p-3">
        {value ? <img src={value} alt={label} className="h-12 max-w-[140px] rounded bg-white object-contain" /> : <span className="text-[13px] text-muted">None</span>}
        <span className="ml-auto flex gap-1">
          <Button size="sm" variant="secondary" icon={ImagePlusIcon} onClick={() => pick.current.click()}>
            {value ? 'Change' : 'Choose'}
          </Button>
          {value && <Button size="icon-sm" variant="ghost" icon={Trash2Icon} aria-label={`Remove ${label}`} onClick={() => onChange('')} />}
        </span>
        <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => (read(e.target.files[0]), (e.target.value = ''))} />
      </div>
    </Field>
  );
}

export function CompanyCard() {
  const { S, act, user } = useStore();
  const s = S.settings;
  const [patch, setPatch] = useState({});
  if (user.role !== 'owner')
    return (
      <Card title="Company" sub="Printed on every bill, voucher and note" icon={BuildingComplexIcon}>
        <b className="text-[14px]">{s.company}</b>
        {[...companyLines(s), ...bankLines(s)].map((l) => (
          <p key={l} className="text-[13px] text-muted">{l}</p>
        ))}
        <Hint className="mt-3">Only the owner can change this.</Hint>
      </Card>
    );
  const f = { ...s, ...patch };
  const set = (x) => setPatch((p) => Object.fromEntries(Object.entries({ ...p, ...x }).filter(([k, v]) => (v ?? '') !== (s[k] ?? ''))));
  const box = (k, label, hint, more = {}) => (
    <Field label={label} hint={hint} required={more.required}>
      <Input value={f[k] ?? ''} onChange={(e) => set({ [k]: more.up ? e.target.value.toUpperCase() : e.target.value })} {...more.input} />
    </Field>
  );
  const [one = '', two = ''] = String(f.phone || '').split(',').map((x) => x.trim());
  const phone = (a, b) => set({ phone: [a, b].map((x) => x.replace(/,/g, '')).filter((x) => x.trim()).join(', ') });
  const changed = Object.keys(patch);
  const short = (k, v) => (k in PICTURE ? (v ? 'a picture' : 'none') : String(v || 'nothing').slice(0, 90));
  const save = async () => {
    if (await act((e) => saveSettings(e, patch), { action: 'Changed the company details', detail: changed.map((k) => WORDS[k]).join(', ') }, 'Saved. It prints on every new PDF', { ask: { title: 'Change the company details?', lines: changed.map((k) => [WORDS[k], `${short(k, s[k])} → ${short(k, patch[k])}`]), text: 'It prints on every new bill and PDF. Papers that were sent already stay as they are.', money: false, yes: 'Yes, save' } })) setPatch({});
  };
  return (
    <Card title="Company" sub="Printed on every bill, voucher, receipt and note. An empty box is not printed" icon={BuildingComplexIcon}>
      <div className="grid gap-3 sm:grid-cols-2">
        {box('company', 'Company name', '', { required: true })}
        {box('brand', 'Short name')}
        <Field label="Address" className="sm:col-span-2">
          <textarea className="field min-h-[76px] py-2" value={f.address || ''} onChange={(e) => set({ address: e.target.value })} />
        </Field>
        <Field label="Phone" hint={isDemoPhone(one) ? 'This is the number of the demo. It is not printed; enter the real one' : ''}>
          <Input inputMode="tel" value={one} onChange={(e) => phone(e.target.value, two)} placeholder="+91…" />
        </Field>
        <Field label="Second phone" hint="Both are printed">
          <Input inputMode="tel" value={two} onChange={(e) => phone(one, e.target.value)} />
        </Field>
        {box('email', 'E-mail', '', { input: { type: 'email', autoCapitalize: 'none' } })}
        {box('helpPhone', 'WhatsApp for login help', 'Staff who cannot sign in write to this number. Empty: the first phone', { input: { inputMode: 'tel', placeholder: one } })}
        {box('gstin', 'GST number (GSTIN)', f.gstin ? 'Printed on every paper' : 'Without it no GST bill can be made', { up: true, input: { maxLength: 15, className: 'font-mono', placeholder: '32ABCDE1234F1Z5' } })}
        <Field label="State" hint="IGST when the buyer is in another state">
          <Select value={f.state} onChange={(e) => set({ state: e.target.value })} options={STATE_CODES.map((x) => x[1])} />
        </Field>
        {box('pan', 'PAN', '', { up: true })}
        {box('cin', 'CIN', '', { up: true })}
        {box('bankName', 'Bank and branch')}
        {box('bankAccount', 'Account number', '', { input: { inputMode: 'numeric', autoComplete: 'off' } })}
        {box('bankIfsc', 'IFSC', '', { up: true, input: { maxLength: 11, className: 'font-mono' } })}
        {box('upi', 'UPI ID', '', { input: { autoCapitalize: 'none', placeholder: 'name@bank' } })}
        <PictureField label="Logo" hint={f.logo ? '' : 'None: the MARCX logo is printed'} value={f.logo} side={PICTURE.logo} onChange={(logo) => set({ logo })} />
        <PictureField label="Signature / seal" hint="Above “Authorised signatory”. A photo on white paper is fine" value={f.seal} side={PICTURE.seal} onChange={(seal) => set({ seal })} />
        <Field label="Text at the bottom of a bill" className="sm:col-span-2">
          <textarea className="field min-h-[76px] py-2" value={f.terms ?? DEFAULT_TERMS} onChange={(e) => set({ terms: e.target.value })} />
        </Field>
      </div>
      <div className="mt-4 rounded-xl bg-surface2 px-3.5 py-3 text-[12.5px]">
        <b className="block text-[12px] text-muted">It prints like this</b>
        <b>{f.company}</b>
        {[...companyLines(f), ...bankLines(f)].map((l) => (
          <span key={l} className="block">{l}</span>
        ))}
      </div>
      {changed.length > 0 && (
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setPatch({})}>
            Undo
          </Button>
          <Button icon={SaveIcon} onClick={save}>
            Save company details
          </Button>
        </div>
      )}
    </Card>
  );
}
export const COMPANY_KEYS = KEYS;
