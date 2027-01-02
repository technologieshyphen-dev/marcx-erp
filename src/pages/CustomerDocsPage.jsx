import { ArchiveIcon, ArrowLeftIcon, CameraIcon, CheckIcon, ChevronDownIcon, DownloadIcon, ExternalLinkIcon, FileTextIcon, FolderOpenIcon, LockIcon, XIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { AddDocSheet, DocRow } from '../components/documents.jsx';
import { Badge, Button, Callout, Card, DataTable, DefList, Empty, Hint, PageHeader, PeriodFilter, SearchInput, Select, cx, periodMatch } from '../components/ui.jsx';
import { ownWorkOnly, can, isAdmin, seesCost, seesDues, teamsOf } from '../lib/access.js';
import { DOC_TYPES, alive, docLabel } from '../lib/actions.js';
import { customerIndex, customerRow, customerWords } from '../lib/custdocs.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { textMatch } from '../lib/hooks.js';
import { canOpenKyc, isKycType } from '../lib/kyc.js';
import { useStore } from '../store.jsx';
import { downloadPdf, fetchFile, fetchPdf, saveBlob } from '../sync/client.js';

const TYPE = { seller: 'Seller', dealer: 'Dealer', customer: 'Buyer' };
const Mark = ({ ok, text }) =>
  ok == null ? (
    <span className="text-muted" title="Not needed">—</span>
  ) : ok ? (
    <CheckIcon className="inline h-[18px] w-[18px] text-ok" aria-label={`${text} is there`} />
  ) : (
    <XIcon className="inline h-[18px] w-[18px] text-neg" aria-label={`${text} is missing`} />
  );
const typesOf = (k) => k.types.map((t) => TYPE[t] || t).join(' + ');
const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80);

/** Level 1: all customers with what is there and what is missing. */
function CustomerList() {
  const { S, c, month, user } = useStore();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [f, setF] = useState({ who: '', missing: '', staff: '', team: '', period: 'all' });
  const set = (x) => setF({ ...f, ...x });
  const index = useMemo(() => customerIndex(S, c), [S, c]);
  const all = useMemo(() => alive(S.contacts).map((k) => customerRow(k, index.get(k.id), c)), [S.contacts, index, c]);
  const rows = all
    .filter((r) => r.deals.length || r.files)
    .filter((r) => !f.who || (f.who === 'seller' ? r.seller : r.k.types.includes(f.who)))
    .filter((r) => !f.missing || (f.missing === 'aadhaar' ? r.seller && !r.aadhaar : f.missing === 'pan' ? r.seller && !r.pan : r.bill === false))
    .filter((r) => !f.staff || r.deals.some((d) => d.staff === f.staff))
    .filter((r) => !f.team || r.deals.some((d) => d.team === f.team))
    .filter((r) => f.period === 'all' || r.deals.some((d) => periodMatch(c, month, f.period, d.rec)))
    .filter((r) => textMatch(q, customerWords(r)))
    .sort((a, b) => b.last.localeCompare(a.last));
  return (
    <>
      <PageHeader title="Customer documents" sub="Every bill, photo and ID by customer. Tap a customer to see each deal and who dealt with it." />
      <Card>
        <div className="flex flex-col gap-3">
          <SearchInput value={q} onChange={setQ} placeholder="Name, mobile, invoice or purchase no, serial, original shop" />
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <Select aria-label="Who" value={f.who} onChange={(e) => set({ who: e.target.value })} options={[['', 'Everyone'], ['seller', 'Sellers'], ['customer', 'Buyers'], ['dealer', 'Dealers']]} />
            <Select aria-label="What is missing" value={f.missing} onChange={(e) => set({ missing: e.target.value })} options={[['', 'Complete or not'], ['aadhaar', 'Aadhaar missing'], ['pan', 'PAN missing'], ['bill', 'Bill pending']]} />
            {!ownWorkOnly(user) && <Select aria-label="Staff" value={f.staff} onChange={(e) => set({ staff: e.target.value })} options={[['', 'All staff'], ...S.staff.map((s) => [s.id, s.name])]} />}
            {!ownWorkOnly(user) && <Select aria-label="Team" value={f.team} onChange={(e) => set({ team: e.target.value })} options={[['', 'All teams'], ...teamsOf(S.settings).map((t) => [t.id, t.name])]} />}
            <PeriodFilter value={f.period} onChange={(period) => set({ period })} />
          </div>
          <DataTable
            exportName="customer-documents"
            rows={rows}
            rowKey={(r) => r.k.id}
            onRow={(r) => nav(`/customer-documents/${r.k.id}`)}
            empty={q ? 'Nobody matches. Try the last digits of the mobile number.' : 'No customer with a deal or a file yet'}
            columns={[
              { key: 'n', label: 'Customer', mobile: 'title', render: (r) => <b>{r.k.name}</b> },
              { key: 'p', label: 'Mobile', mobile: 'sub', render: (r) => <span className="whitespace-nowrap">{r.k.phone}</span> },
              { key: 't', label: 'Type', mobile: 'sub', render: (r) => typesOf(r.k) },
              { key: 'd', label: 'Deals', num: true, render: (r) => r.deals.length },
              { key: 'l', label: 'Last deal', render: (r) => (r.last ? <span className="whitespace-nowrap">{fmtDate(r.last)}</span> : '—') },
              { key: 'b', label: 'Bill', render: (r) => <><Mark ok={r.bill} text="Bill" /><span className="sr-only">{r.bill == null ? '' : r.bill ? 'Yes' : 'No'}</span></> },
              { key: 'a', label: 'Aadhaar', render: (r) => <><Mark ok={r.seller ? r.aadhaar : r.aadhaar || null} text="Aadhaar" /><span className="sr-only">{r.aadhaar ? 'Yes' : r.seller ? 'No' : ''}</span></> },
              { key: 'pan', label: 'PAN', render: (r) => <><Mark ok={r.seller ? r.pan : r.pan || null} text="PAN" /><span className="sr-only">{r.pan ? 'Yes' : r.seller ? 'No' : ''}</span></> },
              { key: 'f', label: 'Files', num: true, mobile: 'amount', render: (r) => (<>{r.files}<span data-noexport className="text-[12px] font-semibold text-muted md:hidden"> files</span></>) },
            ]}
          />
          <Hint>{canOpenKyc(user) ? 'Opening an ID file is written to the audit log.' : 'Aadhaar and PAN files can be opened only by the owner, an admin and the CA. ✓ means the file is there.'}</Hint>
        </div>
      </Card>
    </>
  );
}

/** PDFs that belong to a deal: made from the book, so they are always right. */
const madePdfs = (d, user) =>
  (user.role === 'staff' && !['Purchase', 'Sale'].includes(d.kind)) || d.amount == null
    ? []
    : d.kind === 'Purchase'
      ? [['purchase', d.id, 'Purchase voucher']]
      : d.kind === 'Sale'
        ? [['sale', d.id, 'Our bill'], ...(d.rec.challan ? [['challan', d.id, 'Delivery challan']] : [])]
        : [['receipt', d.id, 'Payment receipt']];

function Deal({ d, open, onToggle }) {
  const { user, toast, S, c } = useStore();
  const nav = useNavigate();
  const [add, setAdd] = useState(false);
  const shot = d.kind === 'Receipt' && d.rec.shot?.id && user.role !== 'staff';
  const pdfs = madePdfs(d, user);
  const order = Object.keys(DOC_TYPES);
  const files = d.files.slice().sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  const go = { Purchase: 'purchases', Sale: 'sales', Receipt: 'receipts' }[d.kind];
  const target = { Purchase: { pb: d.id }, Sale: { sale: d.id }, Receipt: { rcpt: d.id } }[d.kind];
  return (
    <li className="overflow-hidden rounded-2xl border border-line">
      <button type="button" aria-expanded={open} onClick={onToggle} className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-brand-soft/30 md:grid-cols-[92px_84px_150px_1fr_110px_120px_100px_auto]">
        <span className="text-[12.5px] text-muted md:text-[13px]">{fmtDate(d.date)}</span>
        <Badge tone={d.kind === 'Purchase' ? 'brand' : d.kind === 'Sale' ? 'ok' : 'accent'} className="justify-self-end md:justify-self-start">{d.kind}</Badge>
        <b className="col-span-2 font-mono text-[12.5px] md:col-span-1">{d.no}</b>
        <span className="col-span-2 min-w-0 text-[13px] md:col-span-1">{d.units.map((u) => `${c.mx(u)} ${u.brand} ${u.model} · ${c.sn(u)}`).join(', ') || 'Payment'}</span>
        <b className="num text-[13.5px]">{d.amount == null ? '' : inr(d.amount)}</b>
        <span className="text-right text-[13px] md:text-left"><span className="text-muted md:hidden">Dealt by </span>{d.by || '—'}</span>
        <span className="text-[12.5px] text-muted">{teamsOf(S.settings).find((t) => t.id === d.team)?.name.replace(/ team$/i, '') || '—'}</span>
        <span className="flex items-center justify-end gap-2 text-[13px] font-semibold">
          {d.files.length + (shot ? 1 : 0)} file{d.files.length + (shot ? 1 : 0) === 1 ? '' : 's'} <ChevronDownIcon className={cx('h-4 w-4 transition', open && 'rotate-180')} />
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t border-line bg-surface2/40 p-3">
          {files.length > 0 && (
            <ul className="grid gap-2 lg:grid-cols-2">
              {files.map((x) => (
                <DocRow key={x.id} doc={x} note={<span className="block text-[11.5px] text-muted">{d.no}</span>} />
              ))}
            </ul>
          )}
          {shot && (
            <ul className="grid gap-2 lg:grid-cols-2">
              <ShotRow receipt={d.rec} />
            </ul>
          )}
          {!files.length && !shot && <Hint>No files on this deal yet.</Hint>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={CameraIcon} onClick={() => setAdd(true)}>
              Add files
            </Button>
            {pdfs.map(([kind, id, label]) => (
              <Button key={kind} size="sm" variant="secondary" icon={FileTextIcon} onClick={() => downloadPdf(kind, id).catch((e) => toast(e.message, 'neg'))}>
                {label} PDF
              </Button>
            ))}
            {can(user, go) && (
              <Button size="sm" variant="ghost" icon={ExternalLinkIcon} onClick={() => nav(`/${go}?open=${encodeURIComponent(d.id)}`)}>
                Open {d.no}
              </Button>
            )}
          </div>
        </div>
      )}
      {add && <AddDocSheet {...target} onClose={() => setAdd(false)} />}
    </li>
  );
}
/** The payment screenshot kept with a receipt. */
function ShotRow({ receipt }) {
  const { toast } = useStore();
  const get = async (save) => {
    try {
      const f = await fetchFile(receipt.shot.id);
      if (save) return saveBlob(f.blob, `${safe(receipt.id)} payment screenshot.jpg`);
      window.open(URL.createObjectURL(f.blob), '_blank');
    } catch (e) {
      toast(e.message, 'neg');
    }
  };
  return (
    <li className="flex items-center gap-3 rounded-xl border border-line bg-surface p-2.5 text-[12.5px]">
      <span className="min-w-0 flex-1">
        <b className="block">Payment screenshot</b>
        <span className="text-muted">{receipt.id}</span>
      </span>
      <Button size="icon-sm" variant="ghost" className="min-h-10 min-w-10" icon={ExternalLinkIcon} aria-label="Open" onClick={() => get(false)} />
      <Button size="icon-sm" variant="ghost" className="min-h-10 min-w-10" icon={DownloadIcon} aria-label="Download" onClick={() => get(true)} />
    </li>
  );
}

const EXT = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/webp': 'webp' };

/** Level 2: one customer. */
function CustomerRoom({ id }) {
  const { S, c, user, toast, act } = useStore();
  const nav = useNavigate();
  const [open, setOpen] = useState('');
  const [add, setAdd] = useState(null);
  const [busy, setBusy] = useState('');
  const index = useMemo(() => customerIndex(S, c), [S, c]);
  const k = S.contacts.find((x) => x.id === id);
  if (!k) return <Empty icon={FolderOpenIcon} text="Customer not found" />;
  const r = customerRow(k, index.get(id), c);
  const sum = (kind) => r.deals.filter((d) => d.kind === kind).reduce((a, d) => a + (d.amount || 0), 0);
  const kyc = r.x.kyc;
  const mayId = canOpenKyc(user);
  const zipAll = async () => {
    const failed = [];
    let n = 0;
    try {
      setBusy('Collecting the files…');
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const jobs = [];
      const put = (folder, name, load) => jobs.push({ folder, name, load });
      const file = (folder, d) => put(folder, `${safe(docLabel(d))}${d.unit ? ` ${safe(c.tag(d.unit))}` : ''} ${String(d.at).slice(0, 10)}`, () => fetchFile(d.fileId, { download: isKycType(d.type) }));
      for (const d of r.x.deals) {
        const folder = `${safe(d.no)} ${d.kind} ${d.date}`;
        d.files.filter((x) => x.fileId).forEach((x) => file(folder, x));
        if (d.kind === 'Receipt' && d.rec.shot?.id && user.role !== 'staff') put(folder, 'Payment screenshot', () => fetchFile(d.rec.shot.id));
        madePdfs(d, user).forEach(([kind, no, label]) => put(folder, `${label} ${safe(no)}`, () => fetchPdf(kind, no)));
      }
      r.x.free.filter((x) => x.fileId).forEach((x) => file('Other files', x));
      // Aadhaar and PAN leave the system only in an admin's hands.
      if (isAdmin(user)) kyc.filter((x) => x.fileId).forEach((x) => file('ID (private)', x));
      const used = new Set();
      for (const j of jobs) {
        setBusy(`File ${n + failed.length + 1} of ${jobs.length}…`);
        try {
          const { blob } = await j.load();
          let name = `${j.folder}/${j.name}`;
          for (let i = 2; used.has(name); i++) name = `${j.folder}/${j.name} (${i})`;
          used.add(name);
          zip.file(`${name}.${EXT[blob.type] || 'jpg'}`, blob);
          n++;
        } catch (e) {
          failed.push(`${j.folder}/${j.name}: ${e.message}`);
        }
      }
      if (!n) throw new Error(failed[0] || 'This customer has no files yet');
      if (failed.length) zip.file('Not downloaded.txt', failed.join('\n'));
      setBusy('Making the ZIP…');
      saveBlob(await zip.generateAsync({ type: 'blob' }), `${safe(`${k.name} ${k.phone}`)} documents ${TODAY}.zip`);
      act(() => {}, { action: 'Downloaded all files of a customer', ref: k.name, detail: `${n} files${isAdmin(user) && kyc.length ? ' with ID files' : ''}` });
      toast(failed.length ? `${n} files in the ZIP, ${failed.length} could not be read` : `${n} files in one ZIP`, failed.length ? 'neg' : 'ok');
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy('');
    }
  };
  return (
    <>
      <PageHeader
        title={k.name}
        sub={[k.phone, k.place, typesOf(k)].filter(Boolean).join(' · ')}
        actions={
          <>
            <Button variant="ghost" icon={ArrowLeftIcon} onClick={() => nav('/customer-documents')}>
              All customers
            </Button>
            <Button variant="secondary" icon={ArchiveIcon} disabled={!!busy} onClick={zipAll}>
              {busy || 'Download all (ZIP)'}
            </Button>
            <Button icon={CameraIcon} onClick={() => setAdd({ contact: id })}>
              Add files
            </Button>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="At a glance">
          <DefList
            rows={[
              ['ID (KYC)', <span key="i" className="inline-flex flex-wrap items-center justify-end gap-x-4">{[['Aadhaar', r.aadhaar], ['PAN', r.pan]].map(([t, ok]) => (<span key={t} className="inline-flex items-center gap-1">{t} <Mark ok={ok} text={t} /></span>))}</span>],
              ...(seesCost(user) ? [['Bought from them', inr(sum('Purchase'))], ['Sold to them', inr(sum('Sale'))]] : []),
              ...(seesDues(user) ? [['Balance', <b key="b" className={c.ledger(id).balance > 0.5 ? 'text-neg' : ''}>{inr(c.ledger(id).balance)}</b>, true]] : []),
            ]}
          />
          <Button size="sm" variant="ghost" className="mt-2" icon={ExternalLinkIcon} onClick={() => nav(`/party/${id}`)}>
            Open the full account
          </Button>
        </Card>
        <Card
          title="ID files (private)"
          icon={LockIcon}
          actions={
            user.role !== 'billing' && (
              <Button size="sm" variant="soft" icon={CameraIcon} onClick={() => setAdd({ contact: id, kycOnly: true })}>
                Add ID
              </Button>
            )
          }
        >
          {kyc.length ? (
            <ul className="grid gap-2">
              {kyc.map((d) => (
                <DocRow key={d.id} doc={d} />
              ))}
            </ul>
          ) : (
            <Callout tone={r.seller ? 'warn' : 'info'}>{r.seller ? 'No ID on file. Take a photo of the Aadhaar or PAN card.' : 'No ID on file. It is needed only for people we buy from.'}</Callout>
          )}
          {!mayId && kyc.length > 0 && <Hint className="mt-2">You can see that they are there. Only the owner, an admin and the CA can open them.</Hint>}
        </Card>
      </div>
      <Card title={`Deals (${r.x.deals.length})`} sub="Tap a deal to see its files">
        {r.x.deals.length ? (
          <ul className="flex flex-col gap-2">
            {r.x.deals.map((d) => (
              <Deal key={d.id} d={d} open={open === d.id} onToggle={() => setOpen(open === d.id ? '' : d.id)} />
            ))}
          </ul>
        ) : (
          <Empty icon={FolderOpenIcon} text="No deal yet" />
        )}
      </Card>
      {r.x.free.length > 0 && (
        <Card title="Files without a deal">
          <ul className="grid gap-2 lg:grid-cols-2">
            {r.x.free.map((d) => (
              <DocRow key={d.id} doc={d} />
            ))}
          </ul>
        </Card>
      )}
      {add && <AddDocSheet {...add} onClose={() => setAdd(null)} />}
    </>
  );
}

export function CustomerDocsPage() {
  const { id } = useParams();
  return id ? <CustomerRoom key={id} id={id} /> : <CustomerList />;
}
