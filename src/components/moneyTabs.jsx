// "Money" on the bottom bar: Cash & Bank, today and all transactions beside each other.
import { useNavigate } from 'react-router';
import { can } from '../lib/access.js';
import { useStore } from '../store.jsx';
import { Tabs } from './ui.jsx';

const TO = { bank: '/banking', today: '/today', all: '/today?v=all', dues: '/dues' };
export function MoneyTabs({ value }) {
  const { user } = useStore();
  const nav = useNavigate();
  const items = [['bank', 'Cash & Bank', 'banking'], ['today', 'Today', 'today'], ['all', 'All transactions', 'today'], ['dues', 'Who owes whom', 'dues']].filter(([, , area]) => can(user, area));
  return <Tabs value={value} onChange={(v) => nav(TO[v])} items={items.map(([id, label]) => [id, label])} />;
}
