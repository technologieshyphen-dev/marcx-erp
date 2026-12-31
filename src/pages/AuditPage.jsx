import { useState } from 'react';
import { Avatar, Card, DataTable, PageHeader, SearchInput, Select } from '../components/ui.jsx';
import { fmtDateTime } from '../lib/format.js';
import { textMatch } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
import { useOpenRef } from '../lib/openref.js';
export function AuditPage() {
  const openRef = useOpenRef();
  let { S, c } = useStore();
  let [t, n] = useState('');
  let [r, i] = useState('');
  let a = [...new Set(S.audit.map((e) => e.user))];
  let o = S.audit.filter((e) => (!r || e.user === r) && textMatch(t, [e.action, e.ref, c.billNo(e.ref), e.detail, e.user, ...(e.changed || [])]));
  return (
    <>
      <PageHeader
        title="Audit log"
        sub="Every change, who made it and when. Read-only — nobody can edit or delete it."
      />
      <Card>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchInput
              value={t}
              onChange={n}
              placeholder="Search action, reference, detail…"
              className="flex-1"
            />
            <Select
              value={r}
              onChange={(e) => i(e.target.value)}
              options={[['', 'Everyone'], ...a]}
              className="sm:w-48"
            />
          </div>
          <DataTable
            exportName="audit-log"
            exportRows={() => [['When', 'User', 'Action', 'Reference', 'Detail'], ...o.map((e) => [fmtDateTime(e.at), e.user, e.action, e.ref || '', [e.detail, ...(e.changed || [])].filter(Boolean).join(' · ')])]}
            dense
            onRow={(e) => openRef(e.ref)}
            rows={o.slice(0, 300)}
            columns={[
              {
                key: 'at',
                label: 'When',
                mobile: 'sub',
                render: (e) => (
                  <span className="whitespace-nowrap text-[12px] text-muted">{fmtDateTime(e.at)}</span>
                ),
              },
              {
                key: 'u',
                label: 'User',
                mobile: 'sub',
                render: (e) => (
                  <span className="flex items-center gap-2">
                    <Avatar name={e.user} className="hidden h-7 w-7 text-[10px] md:grid" tone="muted" />
                    {e.user}
                  </span>
                ),
              },
              {
                key: 'a',
                label: 'Action',
                mobile: 'title',
                render: (e) => <b className="font-semibold">{e.action}</b>,
              },
              {
                key: 'r',
                label: 'Reference',
                render: (e) => <span className="font-mono text-[12px] text-brand">{c.billNo(e.ref)}</span>,
              },
              {
                key: 'd',
                label: 'Detail',
                render: (e) => (
                  <span className="text-[12px] text-muted">
                    {e.detail}
                    {/* old value → new value */}
                    {(e.changed || []).slice(0, 6).map((x, i) => (
                      <span key={i} className="block text-ink">
                        {x}
                      </span>
                    ))}
                    {e.changed?.length > 6 && <span className="block">and {e.changed.length - 6} more (in the Excel file)</span>}
                  </span>
                ),
              },
            ]}
          />
        </div>
      </Card>
    </>
  );
}
