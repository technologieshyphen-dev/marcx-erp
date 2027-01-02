// Application store: ERP state, session, UI preferences and persistence.
//
// Two persistence modes, chosen automatically at start-up:
//   • server – the /api backend is configured (Google Drive). Every change is turned into record-level
//              create / update / delete operations and saved to Drive; other people's changes are pulled in.
//   • unconfigured – Google Drive is not connected yet: the app shows the "Connect Google Drive" screen.
//   Data is never kept only in the browser (the browser holds just a cache of the Drive data).
// A new install starts empty: the first visit shows the company + owner setup (no demo data).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { STRONG_ROLES, hashPassword, mayOpen, passwordProblem, seesPast } from './lib/access.js';
import { createEngine } from './lib/engine.js';
import { setBook } from './lib/names.js';
import { TODAY, uid } from './lib/format.js';
import { DEFAULT_PERIOD_RULES, periodOf } from './lib/periods.js';
import { createEmptyData } from './lib/setup.js';
import { ApiError, api, askOtherTabs, setServerMode, setSettle, tokenStore, unlockStore } from './sync/client.js';
import { dateProblem, isLive, needsApproval, olderEntries, stampNew } from './lib/live.js';
import { diffState } from './sync/diff.js';
import { effects } from './lib/effects.js';
import { changedFields } from './lib/changes.js';
import { hasShifts, renameState } from './sync/renumber.js';
import { newPhones } from './lib/alerts.js';
import { BUILD } from './lib/build.js';
import { DATA_VERSION } from './lib/migrate.js';

const STORAGE_KEY = 'marcx-erp:local-book';
const SERVER_CACHE_KEY = 'marcx-erp:book';
const OLD_CACHE_KEY = 'marcx-erp:drive-cache'; // copies from before 30-12-2026 still hold old prices: they are removed
const SESSION_KEY = 'marcx-session';
/** The change that waits for “Undo”: if the phone dies in these seconds it is sent when the app opens again. */
const UNSENT_KEY = 'marcx-erp:unsent';
const forgetUnsent = () => {
  try {
    localStorage.removeItem(UNSENT_KEY);
  } catch {}
};
/** The change that was still waiting for “Undo” when the app was closed. → true when something was sent */
async function sendUnsent(userId, toast) {
  let unsent = null;
  try {
    unsent = JSON.parse(localStorage.getItem(UNSENT_KEY) || 'null');
  } catch {}
  const mine = unsent && unsent.user === userId && unsent.v === DATA_VERSION && Date.now() - unsent.at < 86400000;
  if (mine) {
    const { v, batch, ops, meta, baseRev } = unsent;
    // the server knows the batch, so a change that did arrive is not saved twice
    await api.sync({ v, batch, ops, meta, baseRev }).then(
      (r) => !r.again && toast('Your last change is saved now'),
      (e) => {
        if (e.status === 0 || e.status === 401 || e.status === 503) throw e;
        toast(`Your last change was not saved: ${e.message}`, 'neg');
      }
    );
  }
  forgetUnsent();
  return !!mine;
}
const THEME_KEY = 'marcx-theme';
const POLL_MS = 25000;
/** Owner, admin, partner and CA without a PIN are signed out after this time without a touch (the server has the same rule). */
const IDLE_MS = 30 * 60_000;
/** With a PIN the app is locked after this time without a touch, and whenever it was closed. */
const LOCK_MS = 12 * 3600_000;
const TOUCH_KEY = 'marcx-touch'; // shared by all tabs
const lastTouch = () => {
  try {
    return +localStorage.getItem(TOUCH_KEY) || Date.now();
  } catch {
    return Date.now();
  }
};
const touch = () => {
  try {
    localStorage.setItem(TOUCH_KEY, String(Date.now()));
  } catch {}
};
const dropCache = () => {
  try {
    localStorage.removeItem(SERVER_CACHE_KEY);
    sessionStorage.removeItem(SERVER_CACHE_KEY);
  } catch {}
};
const SAVE_DELAY_MS = 500;
/** After a save there is time to take it back; the change goes to Google Drive when this time is over. */
const UNDO_MS = 10000;
/** Bills, receipts, logins and requests are posted at once: they are cancelled, not undone. */
const POSTED = /GST bill|Normal bill|to invoice|purchase bill|receipt|[Rr]eturn\b|Payment|document|seller ID|user|login|password|Closed month|^Asked|Shared|Restored|Reset|from Excel|Checked with|Withdrew|Downloaded/;

const StoreContext = createContext(null);

const readJson = (key, from = localStorage) => {
  try {
    const raw = from.getItem(key);
    if (raw) {
      const data = JSON.parse(raw);
      if (data.version === DATA_VERSION) return data;
    }
  } catch {}
  return null;
};
const writeJson = (key, value, to = localStorage) => {
  try {
    to.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};
/** The last book stays on the device for a quick start, with its day: a login without the old prices reads its own ones of today only. */
const bookBox = () => (unlockStore.get() ? sessionStorage : localStorage); // with a PIN nothing of the book is left when the app is closed
const cacheBook = (state) => writeJson(SERVER_CACHE_KEY, { ...state, cachedOn: TODAY }, bookBox());
const readCache = () => {
  try {
    localStorage.removeItem(OLD_CACHE_KEY);
  } catch {}
  const { cachedOn, ...book } = readJson(SERVER_CACHE_KEY, bookBox()) || {};
  const me = book.users?.find((u) => u.id === readSession());
  return me && (seesPast(me) || cachedOn === TODAY) ? book : null;
};
const readSession = () => {
  try {
    return localStorage.getItem(SESSION_KEY) || '';
  } catch {
    return '';
  }
};
const writeSession = (id) => {
  try {
    if (id) localStorage.setItem(SESSION_KEY, id);
    else localStorage.removeItem(SESSION_KEY);
  } catch {}
};

export function StoreProvider({ children }) {
  const [state, setState] = useState(() => readCache() || createEmptyData());
  const [sessionId, setSessionId] = useState(readSession);
  const [locked, setLocked] = useState(() => !!unlockStore.get() && !tokenStore.get()); // the PIN is asked
  const [toasts, setToasts] = useState([]);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(THEME_KEY) || 'light';
    } catch {
      return 'light';
    }
  });
  const [month, setMonth] = useState(() => periodOf(TODAY, state.settings.periodRules || DEFAULT_PERIOD_RULES));
  const [taxView, setTaxView] = useState('all');
  const [mode, setMode] = useState('checking'); // checking | unconfigured | local | server
  const [needsSetup, setNeedsSetup] = useState(false);
  const [health, setHealth] = useState(null);
  const [sync, setSync] = useState({ status: 'checking', storage: '', rev: 0, savedAt: '', message: '', folder: null, pending: 0 });

  const stateRef = useRef(state);
  stateRef.current = state;
  const syncedRef = useRef(null); // last state known to be on the server
  const revRef = useRef(0);
  const flushing = useRef(null);
  const [renamed, setRenamed] = useState(null); // last number shift, so an open bill follows its new number
  const timer = useRef(null);
  const retry = useRef(0);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const patchSync = useCallback((p) => setSync((s) => ({ ...s, ...p })), []);

  const toast = useCallback((msg, tone = 'ok') => {
    const id = uid('t');
    setToasts((list) => [...list, { id, msg, tone }]);
    // an error says what to do, so it stays long enough to be read
    setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), tone === 'neg' ? Math.max(4500, msg.length * 65) : 3200);
  }, []);
  const dropToast = useCallback((id) => setToasts((list) => list.filter((x) => x.id !== id)), []);

  // ---------- the last change waits here while it can still be taken back ----------
  const hold = useRef(null); // { before, after, until, toast }
  const releaseHold = useCallback(() => {
    const h = hold.current;
    if (!h) return;
    hold.current = null;
    setToasts((list) => list.filter((x) => x.id !== h.toast));
  }, []);
  const undo = useCallback(() => {
    const h = hold.current;
    releaseHold();
    forgetUnsent();
    if (!h || stateRef.current !== h.after) return;
    stateRef.current = h.before;
    setState(h.before);
    if (h.before === syncedRef.current) {
      clearTimeout(timer.current);
      setSync((s) => ({ ...s, status: 'saved', pending: 0 }));
      cacheBook(h.before);
    }
    toast('Taken back. Nothing was saved.');
  }, [releaseHold, toast]);

  /** Replaces the whole state with what the server has (after login, a pull or a restore). */
  const loadedOn = useRef('');
  const adoptServerState = useCallback((serverState, rev) => {
    loadedOn.current = TODAY;
    stateRef.current = serverState;
    syncedRef.current = serverState;
    revRef.current = rev;
    setState(serverState);
    cacheBook(serverState);
    setSync((s) => ({ ...s, status: 'saved', rev, message: '', pending: 0 }));
  }, []);

  // ---------- "Are you sure?" ----------
  const [asking, setAsking] = useState(null);
  const askRef = useRef(null);
  const answer = useCallback((ok) => {
    askRef.current?.(ok);
    askRef.current = null;
    setAsking(null);
  }, []);
  /** Opens the popup (components/confirm.jsx). → true when it was confirmed and, with `run`, done. */
  const confirm = useCallback(
    (question) =>
      new Promise((ok) => {
        askRef.current?.(false); // one question at a time
        askRef.current = ok;
        setAsking({ ...question, key: uid('q') });
      }),
    []
  );

  const endSession = useCallback((message) => {
    unlockStore.set(null); // this sign-in is over: the password comes next
    setLocked(false);
    // nothing of the book stays on a phone that is signed out; a change that was not sent yet waits in its own place
    dropCache();
    writeSession('');
    tokenStore.set('');
    setSessionId('');
    syncedRef.current = null;
    pendingRef.current = null;
    answer(false); // no question stays open over the sign-in page
    if (message) toast(message, 'neg');
  }, [toast, answer]);

  // ---------- start-up: is the Drive backend available? ----------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let health = null;
      try {
        health = await api.health();
      } catch {}
      if (cancelled) return;
      setHealth(health);
      const back = new URLSearchParams(window.location.search);
      if (health?.configured && back.get('google') === 'connected') {
        window.history.replaceState({}, '', '/');
        setTimeout(() => {
          if (back.get('mail') === 'off')
            toast('Google connected, but “Send email” was not ticked — two-step codes stay off. Settings → Security to try again.', 'neg');
          else toast('Google connected. Two-step e-mail codes can be used.');
        }, 1200);
      }
      if (!health?.configured) {
        setServerMode(false);
        setMode('unconfigured');
        setSync((s) => ({ ...s, status: 'local', message: health?.error || '' }));
        return;
      }
      if (health.needsSetup) {
        setServerMode(true);
        writeSession('');
        tokenStore.set('');
        setSessionId('');
        try {
          localStorage.removeItem(SERVER_CACHE_KEY);
        } catch {}
        const blank = createEmptyData();
        stateRef.current = blank;
        setState(blank);
        setNeedsSetup(true);
        setSync((s) => ({ ...s, folder: health.folder || null, storage: health.storage, status: 'idle' }));
        setMode('server');
        return;
      }
      setServerMode(true);
      setSync((s) => ({ ...s, folder: health.folder || null, storage: health.storage, status: 'idle' }));
      if (unlockStore.get() && !tokenStore.get()) {
        const token = await askOtherTabs();
        if (token) tokenStore.set(token);
      }
      if (tokenStore.get() && unlockStore.get() && Date.now() - lastTouch() > LOCK_MS) tokenStore.set('');
      setLocked(!!unlockStore.get() && !tokenStore.get());
      if (tokenStore.get() && readSession()) {
        try {
          await sendUnsent(readSession(), toast);
          const { state: serverState, rev } = await api.data();
          if (cancelled) return;
          adoptServerState(serverState, rev);
        } catch (e) {
          if (e.status === 401) endSession(e.message);
          else setSync((s) => ({ ...s, status: 'offline', message: e.message }));
        }
      } else {
        writeSession('');
        setSessionId('');
      }
      if (!cancelled) setMode('server');
    })();
    return () => {
      cancelled = true;
    };
  }, [adoptServerState, endSession, toast]);

  // ---------- push local changes to Drive ----------
  // One batch is sent at a time and kept until the server has answered, so a lost answer never saves twice.
  const pendingRef = useRef(null); // { batch, ops, meta, sending }
  const flush = useCallback(async () => {
    if (modeRef.current !== 'server' || !syncedRef.current || !tokenStore.get()) return {};
    if (flushing.current) return flushing.current;
    const batchId = hold.current?.batch || uid('B');
    releaseHold();
    if (!pendingRef.current) {
      const sending = stateRef.current;
      const { ops, meta, empty } = diffState(syncedRef.current, sending);
      if (empty) {
        setSync((s) => (['saving', 'held'].includes(s.status) ? { ...s, status: 'saved', pending: 0 } : s));
        return {};
      }
      pendingRef.current = { batch: batchId, ops, meta, sending };
    }
    const { batch, ops, meta, sending } = pendingRef.current;
    setSync((s) => ({ ...s, status: 'saving', pending: ops.length }));
    const job = (async () => {
      try {
        const res = await api.sync({ v: DATA_VERSION, batch, ops, meta, baseRev: revRef.current });
        pendingRef.current = null;
        if (!hold.current) forgetUnsent();
        const shifts = res.renamed || null;
        if (hasShifts(shifts)) {
          // Someone else had just used the same number(s): take the numbers the server gave.
          const changedSince = stateRef.current !== sending;
          syncedRef.current = renameState(sending, shifts);
          stateRef.current = changedSince ? renameState(stateRef.current, shifts) : syncedRef.current;
          setState(stateRef.current);
          if (hold.current) Object.assign(hold.current, { before: syncedRef.current, after: stateRef.current });
          setRenamed(shifts);
          const first = Object.entries(shifts)[0];
          toast(`Someone else saved at the same moment — the next number was given (${first[0]}, +${first[1].by}).`);
        } else {
          syncedRef.current = sending;
        }
        revRef.current = res.rev;
        retry.current = 0;
        setSync((s) => ({ ...s, status: 'saved', rev: res.rev, savedAt: new Date().toISOString(), message: '', pending: 0 }));
        cacheBook(stateRef.current);
        flushing.current = null;
        if (stateRef.current !== syncedRef.current) schedule();
        else if (res.behind || hasShifts(shifts)) pull();
        return { ok: true, renamed: shifts };
      } catch (e) {
        flushing.current = null;
        if (e instanceof ApiError && e.status === 401) {
          endSession(`${e.message} Your last change was not saved.`);
          return { error: e.message };
        }
        if (e instanceof ApiError && [400, 403, 409].includes(e.status)) {
          // The server refused the change: show why and go back to the server's copy.
          pendingRef.current = null;
          forgetUnsent();
          toast(e.message, 'neg');
          await pull(true);
          return { error: e.message };
        }
        retry.current = Math.min(retry.current + 1, 5);
        setSync((s) => ({ ...s, status: e.status === 0 ? 'offline' : e.status === 503 ? 'saving' : 'error', message: e.message }));
        clearTimeout(timer.current);
        timer.current = setTimeout(() => flush(), e.status === 503 ? 1500 : 2000 * 2 ** retry.current);
        return { error: e.message, retrying: true };
      }
    })();
    flushing.current = job;
    return job;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endSession, releaseHold, toast]);

  /** Saves everything now and waits for it. → { ok, renamed } or { error }. Used before files are attached to a new record. */
  const saveNow = useCallback(async () => {
    clearTimeout(timer.current);
    let renamed = {};
    for (let i = 0; i < 6; i++) {
      const r = await flush();
      if (r.renamed) renamed = { ...renamed, ...r.renamed };
      if (r.error && !r.retrying) return { error: r.error };
      if (r.error) await new Promise((ok) => setTimeout(ok, 1600));
      else if (!pendingRef.current && stateRef.current === syncedRef.current) return { ok: true, renamed };
      else if (!r.ok) return { ok: true, renamed };
    }
    return { error: 'Could not save yet — check the internet and try again.' };
  }, [flush]);

  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), hold.current ? Math.max(SAVE_DELAY_MS, hold.current.until - Date.now()) : SAVE_DELAY_MS);
  }, [flush]);

  // ---------- pull other people's changes ----------
  const pull = useCallback(
    async (force = false) => {
      if (modeRef.current !== 'server' || !tokenStore.get() || flushing.current) return;
      if (!force && (pendingRef.current || (syncedRef.current && stateRef.current !== syncedRef.current))) return; // local edits waiting
      try {
        if (!force) {
          const { rev, app, build, token, unlock } = await api.revision((Date.now() - lastTouch()) / 1000);
          if (unlock && unlockStore.get()) unlockStore.set({ key: unlock });
          if (token && tokenStore.get()) tokenStore.set(token); // somebody works here: the session goes on
          if (app > DATA_VERSION || build > BUILD) {
            // The site was updated while this page was open. Nothing is waiting to be saved here: load the new version,
            // but never while a form is open.
            if (!document.querySelector('[role=dialog], dialog[open]')) window.location.reload();
            return;
          }
          // a new day: what a staff login entered yesterday now comes without its price
          if (rev <= revRef.current && loadedOn.current === TODAY) return;
        }
        const { state: serverState, rev } = await api.data();
        if (!force && syncedRef.current && stateRef.current !== syncedRef.current) return;
        adoptServerState(serverState, rev);
      } catch (e) {
        if (e.status === 401) endSession(e.message);
      }
    },
    [adoptServerState, endSession]
  );

  // PDFs, files and every other call that needs the newest entries: save them first.
  useEffect(() => {
    setSettle(() => (hold.current ? saveNow() : null));
    return () => setSettle(null);
  }, [saveNow]);

  // persist every change
  useEffect(() => {
    if (mode === 'local' && state.users.length) {
      writeJson(STORAGE_KEY, state);
      setSync((s) => ({ ...s, status: 'local', savedAt: new Date().toISOString() }));
    } else if (mode === 'server' && syncedRef.current && state !== syncedRef.current) {
      cacheBook(state);
      setSync((s) => ({ ...s, status: hold.current ? 'held' : 'saving' }));
      schedule();
    }
  }, [state, mode, schedule]);

  // poll for remote changes, and on focus
  useEffect(() => {
    if (mode !== 'server' || !sessionId) return;
    const id = setInterval(() => pull(), POLL_MS);
    // leaving the app ends the time to undo: the change is saved at once
    const onFocus = () => (document.visibilityState === 'visible' ? pull() : hold.current && flush());
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    const beforeUnload = (e) => {
      if (syncedRef.current && stateRef.current !== syncedRef.current) {
        flush();
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [mode, sessionId, pull, flush]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {}
  }, [theme]);

  const engine = useMemo(() => {
    setBook(state); // numbers of before are written as they are called today
    return createEngine(state);
  }, [state]);
  const user = useMemo(() => state.users.find((u) => u.id === sessionId && u.active) || null, [state.users, sessionId]);

  // ---------- Google Drive space and backups (owner, admin, CA) ----------
  const [system, setSystem] = useState({ alerts: [], storage: null });
  const loadSystem = useCallback(async () => {
    try {
      setSystem(await api.system());
    } catch {
      // the books work without this
    }
  }, []);
  const watches = mode === 'server' && user && ['owner', 'admin', 'accountant'].includes(user.role);
  useEffect(() => {
    if (!watches) return;
    const first = setTimeout(loadSystem, 2500);
    const id = setInterval(loadSystem, 30 * 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [watches, loadSystem]);
  const alerts = useMemo(() => [...(watches ? system.alerts || [] : []), ...(user?.role === 'owner' ? newPhones(state) : []), ...engine.alerts().filter((a) => mayOpen(user, a.go))].sort((a, b) => 'crit warn info'.indexOf(a.lvl) - 'crit warn info'.indexOf(b.lvl)), [engine, system, watches, user, state]);

  /** Runs a mutation on a copy of the state; returns '' on success or the error message. */
  const update = useCallback(
    (mutate, audit) => {
      const next = structuredClone(stateRef.current);
      try {
        const result = mutate(next);
        const actor = next.users.find((u) => u.id === sessionId);
        const was = stateRef.current;
        stampNew(was, next, actor);
        // "Live": the same rules the server has, so that the answer comes at once
        if (isLive(was.settings) && isLive(next.settings)) {
          for (const o of diffState(was, next).ops) {
            const why = o.op === 'create' ? dateProblem(was.settings, actor, o.collection, o.record) : o.op === 'update' ? needsApproval(o.collection, was[o.collection].find((x) => x.id === o.id), o.record) : '';
            if (why) throw new Error(why);
          }
          const older = olderEntries(was, next);
          if (older.length) next.audit.unshift({ id: uid('L'), at: new Date().toISOString(), user: actor?.name || '', action: 'Entered an older date', ref: `${older.length} ${older.length === 1 ? 'entry' : 'entries'}`, detail: older.slice(0, 20).join(', ') });
        }
        if (audit) {
          next.audit.unshift({
            id: uid('L'),
            at: new Date().toISOString(),
            user: actor?.name || 'System',
            action: audit.action,
            ref: audit.ref || (typeof result == 'string' ? result : ''),
            detail: audit.detail || '',
            ...changedFields(was, next),
            ...(audit.prices ? { prices: true } : {}), // names retail and wholesale prices: only for logins that see both
          });
        }
        releaseHold(); // a second change saves the first one
        stateRef.current = next;
        setState(next);
        return '';
      } catch (e) {
        return e.message || 'Could not save';
      }
    },
    [sessionId, releaseHold]
  );

  /**
   * What the server answers to a password, a code, a fingerprint or a link:
   *   { user } — in · { twoStep } — the e-mailed code comes next · { newPassword } — the own password comes first · { error }
   */
  const take = useCallback(
    async (job) => {
      try {
        const res = await job();
        if (res.twoStep) return { twoStep: { challenge: res.challenge, sentTo: res.sentTo, role: res.role } };
        if (res.newPassword) return { newPassword: { ticket: res.newPassword, name: res.name, username: res.username } };
        if (!res.token) return res;
        touch();
        unlockStore.set(res.unlock ? { key: res.unlock, uid: res.user.id, name: res.user.name, username: res.user.username, finger: !!res.user.keys?.length } : null);
        dropCache();
        tokenStore.set(res.token);
        const sent = await sendUnsent(res.user.id, toast).catch(() => false);
        const now = sent ? await api.data().catch(() => res) : res;
        setLocked(false);
        adoptServerState(now.state, now.rev);
        writeSession(res.user.id);
        setSessionId(res.user.id);
        // the folder and the Google account are told only to somebody who is signed in
        api.health().then((h) => (setHealth(h), setSync((s) => ({ ...s, folder: h.folder || null }))), () => {});
        return { user: res.user };
      } catch (e) {
        return { error: e.message, status: e.status, expired: [400, 410, 429].includes(e.status), closed: e.name === 'NotAllowedError' || e.name === 'AbortError' };
      }
    },
    [adoptServerState, toast]
  );
  const login = useCallback(
    async (login, password, stay) => {
      if (modeRef.current === 'server') return take(() => api.login(login, password, { stay }));
      const needle = login.trim().toLowerCase();
      const found = stateRef.current.users.find((u) => [u.username, u.email, u.phone].filter(Boolean).some((v) => v.toLowerCase() === needle));
      if (!found || (await hashPassword(password)) !== found.pass) return { error: 'Wrong username or password' };
      return found.active ? { user: found } : { error: 'This login is switched off' };
    },
    [take]
  );
  const unlock = useCallback((pin) => take(() => api.unlock(pin)), [take]);
  const verifyCode = useCallback((challenge, code, stay) => take(() => api.verify(challenge, code, { stay })), [take]);

  /**
   * First-run setup: company details + owner login.
   * Server mode may answer { verify } first – a code is e-mailed to prove the address works.
   */
  const setupCompany = useCallback(
    async (form) => {
      if (modeRef.current === 'server') {
        try {
          const res = await api.setup(form);
          if (res.verify) return { verify: { challenge: res.challenge, sentTo: res.sentTo } };
          tokenStore.set(res.token);
          adoptServerState(res.state, res.rev);
          setNeedsSetup(false);
          return { user: res.user };
        } catch (e) {
          return { error: e.message, mailFailed: /e-mail|Gmail/i.test(e.message) };
        }
      }
      const problem = passwordProblem(form.owner.password);
      if (problem) return { error: problem };
      const book = createEmptyData(
        { ...form.company, twoStep: false },
        { ...form.owner, username: form.owner.username.trim().toLowerCase(), pass: await hashPassword(form.owner.password) }
      );
      stateRef.current = book;
      setState(book);
      setNeedsSetup(false);
      return { user: book.users[0] };
    },
    [adoptServerState]
  );


  /** Only for the first set-up: every other sign-in is noted by the server. */
  const startSession = useCallback((who) => {
    touch();
    writeSession(who.id);
    setSessionId(who.id);
  }, []);

  /** `everywhere`: all phones and computers of this login. `idle`: after 30 minutes without use. */
  const logout = useCallback(async ({ everywhere = false, idle = false } = {}) => {
    if (modeRef.current === 'server') {
      await Promise.race([flush(), new Promise((ok) => setTimeout(ok, 8000))]);
      const bye = api.logout({ everywhere });
      if (everywhere) await bye;
      else bye.catch(() => {});
    }
    answer(false);
    dropCache(); // the next person on this phone starts without this book
    writeSession('');
    setSessionId('');
    setLocked(false);
    if (modeRef.current === 'server') {
      unlockStore.set(null);
      tokenStore.set('');
      syncedRef.current = null;
    }
    if (idle) toast('Signed out after 30 minutes without use', 'neg');
  }, [answer, flush, toast]);

  /** The PIN is asked again; the session itself goes on. What is not saved yet is sent first. */
  const lock = useCallback(async () => {
    await Promise.race([flush(), new Promise((ok) => setTimeout(ok, 8000))]);
    answer(false);
    dropCache();
    tokenStore.set('');
    syncedRef.current = null;
    setSessionId('');
    setLocked(true);
  }, [answer, flush]);
  /** From the lock page to the password: the key of this phone is thrown away. */
  const forgetPin = useCallback(() => {
    unlockStore.set(null);
    setLocked(false);
  }, []);
  /** Chooses, changes ({ pin }) or turns off ({ off }) the PIN of this phone. */
  const setPin = useCallback(
    async (payload) => {
      const r = await api.pin(payload);
      const me = stateRef.current.users.find((u) => u.id === readSession());
      unlockStore.set(r.unlock ? { key: r.unlock, uid: me?.id, name: me?.name, username: me?.username, finger: !!me?.keys?.length } : null);
      tokenStore.set(r.token);
      dropCache();
      cacheBook(stateRef.current);
    },
    []
  );

  // Without a PIN owner, admin, partner and CA are signed out after 30 minutes without a touch, in every open tab.
  // With one every login is locked after 12 hours.
  const strong = !!user && STRONG_ROLES.includes(user.role) && mode === 'server';
  useEffect(() => {
    if (mode !== 'server' || !user) return;
    let last = 0;
    const seen = () => {
      if (Date.now() - last < 5000) return;
      last = Date.now();
      touch();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
    events.forEach((e) => window.addEventListener(e, seen, { passive: true }));
    const look = () => {
      const idle = Date.now() - lastTouch();
      if (unlockStore.get()) idle > LOCK_MS && lock();
      else if (strong && idle > IDLE_MS) logout({ idle: true });
    };
    // coming back to the app after a night: first the PIN, then the book
    const back = () => document.visibilityState === 'visible' && look();
    document.addEventListener('visibilitychange', back);
    const id = setInterval(look, 20_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, seen));
      document.removeEventListener('visibilitychange', back);
      clearInterval(id);
    };
  }, [mode, user, strong, logout, lock]);

  const actNow = useCallback(
    (mutate, audit, okMessage, { undo: canUndo, say } = {}) => {
      const before = stateRef.current;
      const error = update(mutate, audit);
      if (error) {
        if (say) throw new Error(error); // the open window shows it, the form stays filled
        toast(error, 'neg');
        return false;
      }
      const msg = typeof okMessage === 'function' ? okMessage() : okMessage;
      if (msg && modeRef.current === 'server' && (canUndo ?? !POSTED.test(audit?.action || ''))) {
        const id = uid('t');
        const batch = uid('B');
        hold.current = { before, after: stateRef.current, until: Date.now() + UNDO_MS, toast: id, batch };
        if (syncedRef.current) {
          const { ops, meta } = diffState(syncedRef.current, stateRef.current);
          writeJson(UNSENT_KEY, { user: sessionId, at: Date.now(), v: DATA_VERSION, batch, ops, meta, baseRev: revRef.current });
        }
        setToasts((list) => [...list, { id, msg, tone: 'ok', undo: true }]);
      } else if (msg) toast(msg);
      return true;
    },
    [update, toast, sessionId]
  );
  /**
   * Saves a change. Without `ask` at once → true / false.
   * `ask: { title, text, lines, yes, word, backup, … }`: tried on a copy first (a mistake is said before any popup), then the
   * popup says what will happen to the money, and only "Yes" saves → a promise of true / false.
   */
  const act = useCallback(
    (mutate, audit, okMessage, { ask, ...more } = {}) => {
      if (!ask) return actNow(mutate, audit, okMessage, more);
      const now = stateRef.current;
      const trial = structuredClone(now);
      try {
        mutate(trial);
      } catch (e) {
        // said in a window that stays open: nobody may think that it was saved
        return confirm({ title: 'Not saved yet', warn: e.message || 'Could not save', text: 'Nothing was saved. Go back, correct it and save again.', no: 'Back to the form', stop: true });
      }
      const me = now.users.find((u) => u.id === sessionId);
      let effect;
      if (ask.effect !== false)
        try {
          effect = effects(now, trial, engine, { past: seesPast(me) });
        } catch {
          // the popup works without the figures
        }
      const a = typeof audit === 'function' ? audit() : audit;
      return confirm({ title: `${a?.action || 'Save'}?`, lines: [a?.ref, a?.detail].filter(Boolean), ...ask, effect, run: () => actNow(mutate, audit, okMessage, { ...more, say: true }) });
    },
    [actNow, confirm, engine, sessionId, toast]
  );

  /** What `mutate` would change, tried on a copy: for windows whose save runs on the server. undefined when it cannot be said. */
  const preview = useCallback(
    (mutate) => {
      const now = stateRef.current;
      const trial = structuredClone(now);
      try {
        mutate(trial);
        return effects(now, trial, engine, { past: seesPast(now.users.find((u) => u.id === sessionId)) });
      } catch {
        return undefined;
      }
    },
    [engine, sessionId]
  );

  /** Replaces all data from a backup file (owner only). */
  const restoreBackup = useCallback(
    async (pack) => {
      const data = pack?.format === 'MARCX_ERP_BACKUP' ? pack.data : pack;
      if (!data || !(data.version >= 5 && data.version <= DATA_VERSION) || !Array.isArray(data.users) || !data.users.some((u) => u.role === 'owner' && u.active)) {
        throw new Error('Not a compatible MARCX data snapshot.');
      }
      if (modeRef.current === 'server') {
        await flush();
        await api.importAll({ format: 'MARCX_ERP_BACKUP', version: 1, data });
        const { state: fresh, rev } = await api.data();
        adoptServerState(fresh, rev);
      } else {
        stateRef.current = data;
        setState(data);
      }
      setMonth(periodOf(TODAY, data.settings.periodRules || DEFAULT_PERIOD_RULES));
    },
    [adoptServerState, flush]
  );

  /** Super admin, once: archives the trial entries and opens the empty real book. → { ok } or { error } */
  const startReal = useCallback(
    async (payload) => {
      const saved = await saveNow();
      if (saved.error) return saved;
      // While the month folders in Drive are being filled the server asks to wait: try again until they are free.
      for (let i = 0; ; i++) {
        try {
          await api.startReal(payload);
          const { state: fresh, rev } = await api.data();
          adoptServerState(fresh, rev);
          return { ok: true };
        } catch (e) {
          if (e.status !== 503 || i >= 14) return { error: e.message };
          await new Promise((ok) => setTimeout(ok, 7000));
        }
      }
    },
    [adoptServerState, saveNow]
  );

  const value = {
    S: state,
    c: engine,
    alerts,
    system,
    loadSystem,
    user,
    update,
    act,
    confirm,
    preview,
    asking,
    answer,
    month,
    setMonth,
    taxView,
    setTaxView,
    taxOk: useCallback((rec) => taxView === 'all' || (taxView === 'tax' ? rec.tax !== 'bos' : rec.tax === 'bos'), [taxView]),
    login,
    startSession,
    take,
    locked,
    unlock,
    forgetPin,
    setPin,
    logout,
    toast,
    toasts,
    dropToast,
    undo,
    theme,
    setTheme,
    verifyCode,
    setupCompany,
    // persistence
    mode,
    health,
    needsSetup,
    ready: mode !== 'checking',
    sync,
    saveNow,
    renamed,
    syncNow: () => (mode === 'server' ? flush().then(() => pull(true)) : Promise.resolve()),
    restoreBackup,
    startReal,
  };
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export const useStore = () => useContext(StoreContext);
