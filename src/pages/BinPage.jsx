import { RotateCcwIcon, SheetIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Callout, Card, DataTable, Empty, PageHeader, SearchInput } from '../components/ui.jsx';
import { restoreRecord } from '../lib/actions.js';
import { daysBetween, fmtDateTime, inr, TODAY } from '../lib/format.js';
import { textMatch } from '../lib/hooks.js';
import { BIN_DAYS, REMOVABLE, restoreBin } from '../lib/remove.js';
import { useStore } from '../store.jsx';
import { api } from '../sync/client.js';

/** Deleted records wait here for 30 days. Admins see them; only the owner deletes. The Google Sheet keeps every one for ever. */
export function BinPage() {
  const { S, act, user, toast, saveNow, syncNow, confirm, preview } = useStore();
  const [sheet, setSheet] = useState(null);
  useEffect(() => {
    if (user.role === 'owner') api.deletedSheet().then(setSheet, () => null);
  }, [user.role, S.bin]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const hidden = ['items', 'users', 'contacts', 'proformas'].flatMap((c) =>
    (S[c] || []).filter((r) => r.deleted).map((r) => ({ id: r.id, soft: c, at: r.deletedAt, byName: r.deletedBy, reason: r.deletedReason, kind: { items: 'Item', users: 'Login', contacts: 'Contact', proformas: 'Proforma' }[c], ref: r.name || r.sku || r.id, party: '', amount: 0, links: [] }))
  );
  const rows = [...(S.bin || []).map((b) => ({ ...b, kind: REMOVABLE[b.kind] || b.kind })), ...hidden]
    .filter((b) => textMatch(q, [b.ref, b.party, b.kind, b.reason, b.byName, b.askedBy]))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const back = async (b) => {
    if (b.soft) return act((s) => restoreRecord(s, { collection: b.soft, id: b.id }), { action: 'Restored', ref: b.ref }, `${b.ref} is back`, { ask: { title: `Bring ${b.ref} back?`, lines: [b.kind], yes: 'Yes, bring it back' } });
    return confirm({
      title: `Bring ${b.ref} back?`,
      lines: [[b.kind, b.party || b.ref], b.amount > 0 && ['Amount', inr(b.amount), true], ['Deleted by', b.byName || ''], b.reason && ['Reason then', b.reason]],
      text: 'It counts again, with everything that belonged to it. Money, stock and profit change back.',
      effect: preview((s) => restoreBin(s, b.id)),
      yes: 'Yes, bring it back',
      run: async () => {
        await saveNow();
        await api.restoreBin(b.id);
        await syncNow();
        toast(`${b.ref} is back in the book`);
      },
    });
  };
  const make = async () => {
    setBusy('sheet');
    try {
      setSheet(await api.makeDeletedSheet());
      toast('The Google Sheet is ready');
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy('');
    }
  };
  return (
    <>
      <PageHeader
        title="Recycle bin"
        sub={`Deleted records stay here for ${BIN_DAYS} days and can be put back with everything that belonged to them.`}
        actions={
          sheet && !sheet.link ? (
            <Button variant="secondary" icon={SheetIcon} disabled={!!busy} onClick={make}>
              {busy === 'sheet' ? 'Making the sheet…' : 'Make the Google Sheet of deleted records'}
            </Button>
          ) : sheet?.link && (
            <a href={sheet.link} target="_blank" rel="noreferrer">
              <Button variant="secondary" icon={SheetIcon}>
                Google Sheet of all deleted records
              </Button>
            </a>
          )
        }
      />
      <Card>
        <div className="flex flex-col gap-3">
          <SearchInput value={q} onChange={setQ} placeholder="Search number, name, reason…" />
          {rows.length ? (
            <DataTable
              exportName="recycle-bin"
              rows={rows}
              columns={[
                { key: 'ref', label: 'Record', mobile: 'title', render: (b) => (<div><b>{b.ref}</b> <span className="text-muted">{b.party}</span><div className="text-[12px] text-muted">{b.links.join(' · ')}</div></div>) },
                { key: 'kind', label: 'Kind', mobile: 'badge', render: (b) => <Badge>{b.kind}</Badge> },
                { key: 'amount', label: 'Amount', num: true, mobile: 'amount', render: (b) => (b.amount ? inr(b.amount) : '') },
                { key: 'by', label: 'Deleted by', render: (b) => (<span>{b.byName}{b.askedBy && b.askedBy !== b.byName ? <span className="text-muted"> · asked by {b.askedBy}</span> : ''}</span>) },
                { key: 'at', label: 'When', mobile: 'sub', render: (b) => fmtDateTime(b.at) },
                { key: 'why', label: 'Reason', render: (b) => b.reason },
                { key: 'left', label: 'Days left', num: true, render: (b) => (b.until ? Math.max(0, daysBetween(TODAY, b.until.slice(0, 10))) : '—') },
                { key: 'x', label: '', render: (b) => (<Button size="sm" variant="secondary" icon={RotateCcwIcon} disabled={!!busy} onClick={() => back(b)}>{busy === b.id ? 'Restoring…' : 'Restore'}</Button>) },
              ]}
            />
          ) : (
            <Empty icon={Trash2Icon} text="The recycle bin is empty" />
          )}
          <Callout tone="info">After {BIN_DAYS} days a record is gone for good, together with its photos. Who deleted it, when and why stays in the audit log for ever{user.role === 'owner' ? ', and the Google Sheet “MARCX deleted records” keeps a copy of every detail' : ''}.</Callout>
        </div>
      </Card>
    </>
  );
}
