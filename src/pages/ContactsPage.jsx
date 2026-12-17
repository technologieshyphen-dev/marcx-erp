import { MessageCircleIcon, PencilIcon, PhoneIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Badge,
  Button,
  Card,
  DataTable,
  DefList,
  Field,
  Hint,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Tabs,
  cx,
} from '../components/ui.jsx';
import { can } from '../lib/access.js';
import { saveContact } from '../lib/actions.js';
import { MOBILE_RE, STATE_CODES, fmtDate, inr, waLink } from '../lib/format.js';
import { textMatch, useFilterParam, useOpenParams } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
const CONTACT_TYPES = {
  seller: ['Seller', 'accent'],
  dealer: ['Dealer', 'brand'],
  customer: ['Direct buyer', 'ok'],
};
function ContactForm({ contact, onClose }) {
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
            onClick={() =>
              act(
                (e) => saveContact(e, i),
                {
                  action: contact ? 'Edited contact' : 'Added contact',
                  ref: i.name,
                },
                'Contact saved'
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
          <Field label="GSTIN (buyers, optional)" hint="Prints in 'Bill to' on their tax invoices">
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
            <Field label="Aadhaar / ID (sellers)" required className="sm:col-span-2">
              <Input
                value={i.idno}
                onChange={(e) =>
                  o({
                    idno: e.target.value,
                  })
                }
              />
            </Field>
          )}
        </div>
      </div>
    </Modal>
  );
}
function ContactDetail({ id, onClose, onEdit }) {
  let { c: r, S, user } = useStore();
  let o = useNavigate();
  let s = r.byId(S.contacts, id);
  let c = r.purchases().filter((t) => t.contact === id);
  let l = r.sales().filter((t) => t.contact === id);
  let u = [
    ...c.map((e) => ({
      id: e.id,
      date: e.date,
      t: 'Purchase',
      amt: r.pbNet(e),
      go: `/purchases?open=${e.id}`,
    })),
    ...l.map((e) => ({
      id: e.id,
      date: e.date,
      t: 'Sale',
      amt: r.saleNet(e),
      go: `/sales?open=${e.id}`,
    })),
  ].sort((e, t) => t.date.localeCompare(e.date));
  return (
    <Modal
      open
      onClose={onClose}
      title={s.name}
      sub={`${s.place || ''} · ${s.state}`}
      badge={s.types.map((e) => (
        <Badge key={e} tone={CONTACT_TYPES[e][1]}>
          {CONTACT_TYPES[e][0]}
        </Badge>
      ))}
      footer={
        <>
          <a href={`tel:${s.phone}`}>
            <Button variant="secondary" icon={PhoneIcon}>
              Call
            </Button>
          </a>
          <a href={waLink(s.phone, `Hi ${s.name}, `)} target="_blank" rel="noreferrer">
            <Button variant="secondary" icon={MessageCircleIcon}>
              WhatsApp
            </Button>
          </a>
          {can(user, 'contacts', 'full') && (
            <Button icon={PencilIcon} onClick={onEdit}>
              Edit
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2">
          {[
            ["Bought from", c.reduce((e, t) => e + r.pbNet(t), 0)],
            ["Sold to", l.reduce((e, t) => e + r.saleNet(t), 0)],
            ['We owe', c.reduce((e, t) => e + r.pbDue(t), 0), 'neg'],
            ['They owe', l.reduce((e, t) => e + r.saleDue(t), 0), 'neg'],
          ].map(([e, t, n]) => (
            <div key={e} className="rounded-xl border border-line p-3">
              <div className="text-[12px] text-muted">{e}</div>
              <b className={cx('num font-display text-[17px]', n && t ? 'text-neg' : '')}>{inr(t)}</b>
            </div>
          ))}
        </div>
        <DefList
          rows={[
            ['Mobile', s.phone],
            ['GSTIN', s.gstin || '— (B2C)'],
            ['Aadhaar / ID', s.idno || '—'],
            ['Payment days', s.days],
          ]}
        />
        <div>
          <h3 className="mb-2 text-[13.5px] font-bold">Documents</h3>
          <DataTable
            dense
            rows={u}
            onRow={(e) => o(e.go)}
            empty="No documents"
            columns={[
              {
                key: 'id',
                label: 'No',
                mobile: 'title',
                render: (e) => <b className="text-brand">{e.id}</b>,
              },
              {
                key: 't',
                label: 'Type',
                mobile: 'sub',
                render: (e) => e.t,
              },
              {
                key: 'd',
                label: 'Date',
                mobile: 'sub',
                render: (e) => fmtDate(e.date),
              },
              {
                key: 'a',
                label: 'Amount',
                num: true,
                mobile: 'amount',
                render: (e) => inr(e.amt),
              },
            ]}
          />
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
  let [l, u] = useState('');
  let [d, f] = useState(null);
  let p = {
    all: S.contacts,
    seller: S.contacts.filter((e) => e.types.includes('seller')),
    dealer: S.contacts.filter((e) => e.types.includes('dealer')),
    customer: S.contacts.filter((e) => e.types.includes('customer')),
  };
  let m = (t) => {
    let n = c.purchases().filter((e) => e.contact === t.id);
    let r = c.sales().filter((e) => e.contact === t.id);
    return {
      b: n.reduce((e, t) => e + c.pbNet(t), 0),
      s: r.reduce((t, n) => t + c.saleNet(n), 0),
      owe: n.reduce((t, n) => t + c.pbDue(n), 0),
      they: r.reduce((t, n) => t + c.saleDue(n), 0),
    };
  };
  let h = p[r]
    .filter((e) => textMatch(a, [e.name, e.phone, e.place, e.gstin]))
    .map((e) => ({
      ...e,
      st: m(e),
    }));
  return (
    <>
      <PageHeader
        title="Contacts"
        sub="Sellers we buy from, dealers and direct buyers."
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
          <SearchInput value={a} onChange={o} placeholder="Search name, mobile, place, GSTIN…" />
          <Tabs
            value={r}
            onChange={i}
            items={[
              ['all', 'All', p.all.length],
              ['seller', 'Sellers (we buy)', p.seller.length],
              ['dealer', 'Dealers', p.dealer.length],
              ['customer', 'Direct buyers', p.customer.length],
            ]}
          />
          <DataTable
            rows={h}
            exportName="contacts"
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
                key: 'gstin',
                label: 'GSTIN',
                render: (e) => <span className="font-mono text-[11.5px]">{e.gstin || '—'}</span>,
              },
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
            all their tax invoices.
          </Hint>
        </div>
      </Card>
      {(isNew || d) && (
        <ContactForm
          contact={d}
          onClose={() => {
            setNew(false);
            f(null);
          }}
        />
      )}
      {l && !d && <ContactDetail id={l} onClose={() => u('')} onEdit={() => f(c.byId(S.contacts, l))} />}
    </>
  );
}
