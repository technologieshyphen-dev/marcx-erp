import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { KycBadge } from '../components/documents.jsx';
import { Badge, Button, Card, DataTable, Field, Hint, Input, Modal, PageHeader, SearchInput, Select, Tabs, cx } from '../components/ui.jsx';
import { can, ownWorkOnly, seesDues } from '../lib/access.js';
import { alive, saveContact } from '../lib/actions.js';
import { MOBILE_RE, STATE_CODES, inr } from '../lib/format.js';
import { textMatch, useFilterParam, useOpenParams } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
import { useRemove } from '../components/remove.jsx';
import { ByFilter } from '../components/entry.jsx';
const CONTACT_TYPES = {
  seller: ['Seller', 'accent'],
  dealer: ['Dealer', 'brand'],
  customer: ['Direct buyer', 'ok'],
};
export function ContactForm({ contact, onClose }) {
  let { S, act } = useStore();
  let [i, a] = useState(() =>
    contact
      ? {
          ...contact,
        }
      : {
          name: '',
          phone: '',
          types: ['dealer'],
          place: '',
          state: S.settings.state,
          gstin: '',
          idno: '',
          days: 15,
        }
  );
  let o = (e) =>
    a((t) => ({
      ...t,
      ...e,
    }));
  let s = (e) =>
    o({
      types: i.types.includes(e) ? i.types.filter((t) => t !== e) : [...i.types, e],
    });
  return (
    <Modal
      open
      onClose={onClose}
      title={contact ? 'Edit contact' : 'New contact'}
      sub="Mobile number is required and unique"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={async () =>
              await act(
                (e) => saveContact(e, i),
                {
                  action: contact ? 'Edited contact' : 'Added contact',
                  ref: i.name,
                },
                'Contact saved', { ask: { title: contact ? `Change ${contact.name}?` : `Add ${i.name.trim()}?`, lines: [i.phone && ['Phone', i.phone], i.place && ['Place', i.place]], effect: false, money: false, yes: 'Yes, save' } }
              ) && onClose()
            }
          >
            Save contact
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Type (one person can be several)">
          <div className="flex flex-wrap gap-2">
            {Object.entries(CONTACT_TYPES).map(([e, [t]]) => (
              <button
                key={e}
                type="button"
                onClick={() => s(e)}
                className={cx(
                  'h-9 rounded-xl border px-3.5 text-[13px] font-semibold',
                  i.types.includes(e) ? 'border-brand bg-brand-soft text-brand' : 'border-line text-muted'
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required>
            <Input
              value={i.name}
              onChange={(e) =>
                o({
                  name: e.target.value,
                })
              }
            />
          </Field>
          <Field
            label="Mobile"
            required
            error={i.phone.length === 10 && !MOBILE_RE.test(i.phone) ? '10 digits starting 6–9' : ''}
          >
            <Input
              inputMode="numeric"
              maxLength={10}
              value={i.phone}
              onChange={(e) =>
                o({
                  phone: e.target.value.replace(/\D/g, ''),
                })
              }
            />
          </Field>
          <Field label="Place">
            <Input
              value={i.place}
              onChange={(e) =>
                o({
                  place: e.target.value,
                })
              }
            />
          </Field>
          <Field label="State" hint="Outside Kerala → IGST on invoices">
            <Select
              value={i.state}
              onChange={(e) =>
                o({
                  state: e.target.value,
                })
              }
              options={STATE_CODES.map((e) => e[1])}
            />
          </Field>
          <Field label="GST number (only for buyers with GST)" hint="It is printed on their GST bills">
            <Input
              value={i.gstin}
              onChange={(e) =>
                o({
                  gstin: e.target.value.toUpperCase().slice(0, 15),
                })
              }
              className="font-mono"
            />
          </Field>
          <Field label="Payment days" hint="Overdue alert after these days">
            <Input
              type="number"
              value={i.days}
              onChange={(e) =>
                o({
                  days: e.target.value,
                })
              }
            />
          </Field>
          {i.types.includes('seller') && (
            <>
              <Field label="Aadhaar (last 4 digits) or other ID" hint="Only the last 4 digits of an Aadhaar number are kept">
                <Input value={i.idno} onChange={(e) => o({ idno: e.target.value })} placeholder="1234" autoComplete="off" />
              </Field>
              <Field label="PAN">
                <Input value={i.pan || ''} onChange={(e) => o({ pan: e.target.value.toUpperCase().slice(0, 10) })} className="font-mono" placeholder="ABCDE1234F" />
              </Field>
              <Field label="Address" className="sm:col-span-2">
                <Input value={i.address || ''} onChange={(e) => o({ address: e.target.value })} />
              </Field>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
export function ContactsPage() {
  let { c, S, user } = useStore();
  let nav = useNavigate();
  let [r, i] = useFilterParam('all');
  let [a, o] = useState('');
  let { isNew, setNew } = useOpenParams();
  let del = useRemove('contacts');
  let [by, setBy] = useState('');
  let office = !ownWorkOnly(user);
  let people = alive(S.contacts);
  let gone = S.contacts.filter((e) => e.deleted);
  let p = {
    all: people,
    seller: people.filter((e) => e.types.includes('seller')),
    dealer: people.filter((e) => e.types.includes('dealer')),
    customer: people.filter((e) => e.types.includes('customer')),
    deleted: gone,
  };
  let m = (t) => {
    let n = c.purchases().filter((e) => e.contact === t.id);
    let r = c.sales().filter((e) => e.contact === t.id);
    return {
      b: n.reduce((e, t) => e + c.pbNet(t), 0),
      s: r.reduce((t, n) => t + c.saleNet(n), 0),
      owe: n.reduce((t, n) => t + c.pbDue(n), 0) + c.openOwe(t.id),
      they: r.reduce((t, n) => t + c.saleDue(n), 0) + c.openDue(t.id),
    };
  };
  let h = (p[r] || p.all)
    .filter((e) => (!by || c.enteredBy(e) === by) && textMatch(a, [e.name, e.phone, e.place, e.gstin]))
    .map((e) => ({
      ...e,
      st: m(e),
    }));
  return (
    <>
      <PageHeader
        title="Contacts"
        sub={ownWorkOnly(user) ? 'The sellers of your own purchases.' : 'Sellers we buy from, dealers and direct buyers.'}
        actions={
          can(user, 'contacts', 'full') && (
            <Button icon={PlusIcon} onClick={() => setNew(true)}>
              New contact
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchInput value={a} onChange={o} placeholder="Name, mobile, place, GST number" className="flex-1" />
            {office && <ByFilter rows={people} value={by} onChange={setBy} className="sm:w-48" />}
          </div>
          <Tabs
            value={r}
            onChange={i}
            items={[
              ['all', 'All', p.all.length],
              ['seller', 'Sellers (we buy)', p.seller.length],
              ['dealer', 'Dealers', p.dealer.length],
              ['customer', 'Direct buyers', p.customer.length],
              ...(gone.length ? [['deleted', 'Deleted', gone.length]] : []),
            ]}
          />
          <DataTable
            rows={h}
            pick={r === 'deleted' ? undefined : del.pick}
            exportName="contacts"
            hide={seesDues(user) ? [] : ['b', 's', 'owe', 'they']}
            onRow={(e) => nav(`/party/${e.id}`)}
            columns={[
              {
                key: 'name',
                label: 'Name',
                mobile: 'title',
                render: (e) => <b>{e.name}</b>,
              },
              {
                key: 'type',
                label: 'Type',
                mobile: 'badge',
                render: (e) => (
                  <div className="flex gap-1">
                    {e.types.map((e) => (
                      <Badge key={e} tone={CONTACT_TYPES[e][1]}>
                        {CONTACT_TYPES[e][0]}
                      </Badge>
                    ))}
                  </div>
                ),
              },
              {
                key: 'phone',
                label: 'Phone',
                mobile: 'sub',
                render: (e) => <span className="num">{e.phone}</span>,
              },
              {
                key: 'place',
                label: 'Place',
                mobile: 'sub',
                render: (e) => e.place,
              },
              {
                key: 'kyc',
                label: 'Seller ID',
                render: (e) => (e.types.includes('seller') ? <KycBadge contact={e.id} /> : ''),
              },
              {
                key: 'gstin',
                label: 'GST number',
                render: (e) => <span className="font-mono text-[11.5px]">{e.gstin || '—'}</span>,
              },
              ...(office ? [{ key: 'by', label: 'Entered by', render: (e) => <span className="text-muted">{c.enteredBy(e) || '—'}</span> }] : []),
              {
                key: 'b',
                label: 'Bought from',
                num: true,
                render: (e) => inr(e.st.b),
              },
              {
                key: 's',
                label: 'Sold to',
                num: true,
                render: (e) => inr(e.st.s),
              },
              {
                key: 'owe',
                label: 'We owe',
                num: true,
                render: (e) => <span className={e.st.owe ? 'text-neg' : 'text-muted'}>{inr(e.st.owe)}</span>,
              },
              {
                key: 'they',
                label: 'They owe',
                num: true,
                render: (e) => (
                  <span className={e.st.they ? 'text-neg' : 'text-muted'}>{inr(e.st.they)}</span>
                ),
              },
            ]}
          />
          <Hint>
            A 10-digit mobile number is required for every contact. A buyer's GSTIN, entered once, prints on
            all their GST bills.
          </Hint>
        </div>
      </Card>
      {isNew && <ContactForm onClose={() => setNew(false)} />}
      {del.ui}
    </>
  );
}
