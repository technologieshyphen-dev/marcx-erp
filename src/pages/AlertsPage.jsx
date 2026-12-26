import { BellOffIcon, InfoIcon, SirenIcon, TriangleAlertIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Badge, Button, Card, Empty, PageHeader, cx } from '../components/ui.jsx';
import { alertPath } from '../nav.js';
import { useStore } from '../store.jsx';
const ALERT_LEVELS = {
  crit: ['Urgent', 'crit', SirenIcon, 'bg-neg text-white'],
  warn: ['Warning', 'warn', TriangleAlertIcon, 'bg-warn-soft text-warn'],
  info: ['Info', 'info', InfoIcon, 'bg-brand-soft text-brand'],
};
export function AlertsPage() {
  let { alerts: n, user } = useStore();
  let t = useNavigate();
  return (
    <>
      <PageHeader
        title="Alerts"
        sub="Checked live. Period checks run on the 6th (new period) and on salary day, the 5th; a very full Google Drive is also e-mailed to Hawas and Rifan. Limits are in Settings."
        actions={
          <div className="flex gap-2">
            {['crit', 'warn', 'info'].map((e) => (
              <Badge key={e} tone={ALERT_LEVELS[e][1]}>
                {n.filter((t) => t.lvl === e).length} {ALERT_LEVELS[e][0]}
              </Badge>
            ))}
          </div>
        }
      />
      <Card>
        {n.length ? (
          <ul className="flex flex-col gap-2">
            {n.map((e, n) => {
              let [r, , I, a] = ALERT_LEVELS[e.lvl];
              return (
                <li
                  key={n}
                  className={cx(
                    'flex flex-wrap items-center gap-3 rounded-xl border px-3.5 py-3 sm:flex-nowrap',
                    e.lvl === 'crit' ? 'border-neg/40 bg-neg-soft' : 'border-line'
                  )}
                >
                  <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', a)}>
                    <I className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-[13.5px]">{e.t}</b>
                      <Badge tone={ALERT_LEVELS[e.lvl][1]}>{r}</Badge>
                    </div>
                    <div className="text-[12.5px] text-muted">{e.d}</div>
                  </div>
                  {alertPath(user, e) && (
                    <Button size="sm" variant="secondary" onClick={() => t(alertPath(user, e))} className="ml-12 sm:ml-0">
                      Open
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty icon={BellOffIcon} text="No alerts right now." />
        )}
      </Card>
    </>
  );
}
