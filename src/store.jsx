// Application store: ERP state, session, UI preferences and persistence.
//
// Two persistence modes, chosen automatically at start-up:
//   • server – the /api backend is configured (Google Drive). Every change is turned into record-level
//              create / update / delete operations and saved to Drive; other people's changes are pulled in.
//   • unconfigured – Google Drive is not connected yet: the app shows the "Connect Google Drive" screen.
//   Data is never kept only in the browser (the browser holds just a cache of the Drive data).
// A new install starts empty: the first visit shows the company + owner setup (no demo data).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { hashPassword, mayOpen, passwordProblem, seesPast } from './lib/access.js';
import { createEngine } from './lib/engine.js';
import { TODAY, uid } from './lib/format.js';
import { DEFAULT_PERIOD_RULES, periodOf } from './lib/periods.js';
import { createEmptyData } from './lib/setup.js';
import { ApiError, api, setServerMode, setSettle, tokenStore } from './sync/client.js';
import { dateProblem, isLive, needsApproval, olderEntries, stampNew } from './lib/live.js';
import { diffState } from './sync/diff.js';
import { hasShifts, renameState } from './sync/renumber.js';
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
const THEME_KEY = 'marcx-theme';
const POLL_MS = 25000;
const SAVE_DELAY_MS = 500;
/** After a save there is time to take it back; the change goes to Google Drive when this time is over. */
const UNDO_MS = 10000;
/** Bills, receipts, logins and requests are posted at once: they are cancelled, not undone. */
const POSTED = /GST bill|Normal bill|to invoice|purchase bill|receipt|[Rr]eturn\b|Payment|document|seller ID|user|login|password|Closed month|^Asked|Shared|Restored|Reset|from Excel|Checked with|Withdrew|Downloaded/;

const StoreContext = createContext(null);

const readJson = (key) => {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const data = JSON.parse(raw);
      if (data.version === DATA_VERSION) return data;
    }
  } catch {}
  return null;
};
const writeJson = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};
/** The last book stays on the device for a quick start, with its day: a login without the old prices reads its own ones of today only. */
const cacheBook = (state) => writeJson(SERVER_CACHE_KEY, { ...state, cachedOn: TODAY });
const readCache = () => {
  try {
    localStorage.removeItem(OLD_CACHE_KEY);
  } catch {}
  const { cachedOn, ...book } = readJson(SERVER_CACHE_KEY) || {};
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

  const endSession = useCallback((message) => {
    writeSession('');
    tokenStore.set('');
    setSessionId('');
    syncedRef.current = null;
    pendingRef.current = null;
    if (message) toast(message, 'neg');
  }, [toast]);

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
      if (tokenStore.get() && readSession()) {
        try {
          let unsent = null;
          try {
            unsent = JSON.parse(localStorage.getItem(UNSENT_KEY) || 'null');
          } catch {}
          if (unsent && unsent.user === readSession() && unsent.v === DATA_VERSION && Date.now() - unsent.at < 86400000) {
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
          const { state: serverState, rev } = await api.data();
          if (cancelled) return;
          adoptServerState(serverState, rev);
        } catch (e) {
          if (e.status === 401) endSession('Please sign in again.');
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
          endSession('Your session ended — sign in again. Unsaved changes are kept on this device.');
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
          const { rev, app, build } = await api.revision();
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
        if (e.status === 401) endSession('Please sign in again.');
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

  const engine = useMemo(() => createEngine(state), [state]);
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
  const alerts = useMemo(() => [...(watches ? system.alerts || [] : []), ...engine.alerts().filter((a) => mayOpen(user, a.go))].sort((a, b) => 'crit warn info'.indexOf(a.lvl) - 'crit warn info'.indexOf(b.lvl)), [engine, system, watches, user]);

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
            ...(audit.wholesale ? { wholesale: true } : {}), // names a wholesale price: not sent to logins that may not see it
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

  /** Password check. Returns { user } | { twoStep: { challenge, sentTo } } | { error }. */
  const login = useCallback(
    async (login, password) => {
      if (modeRef.current === 'server') {
        try {
          const res = await api.login(login, password);
          if (res.twoStep) return { twoStep: { challenge: res.challenge, sentTo: res.sentTo, role: res.role } };
          tokenStore.set(res.token);
          adoptServerState(res.state, res.rev);
          return { user: res.user };
        } catch (e) {
          return { error: e.message };
        }
      }
      const needle = login.trim().toLowerCase();
      const found = stateRef.current.users.find((u) =>
        [u.username, u.email, u.phone]
          .filter(Boolean)
          .map((v) => v.toLowerCase())
          .includes(needle)
      );
      if (!found) return { error: 'No user with that username, email or mobile' };
      if (!found.active) return { error: 'This user is switched off. Ask an owner to activate it.' };
      if ((await hashPassword(password)) === found.pass) return { user: found };
      return { error: 'Wrong password' };
    },
    [adoptServerState]
  );

  /** Second step: the 6-digit code e-mailed to owners and accountants. */
  const verifyCode = useCallback(
    async (challenge, code) => {
      try {
        const res = await api.verify(challenge, code);
        tokenStore.set(res.token);
        adoptServerState(res.state, res.rev);
        return { user: res.user };
      } catch (e) {
        return { error: e.message, expired: e.status === 400 || e.status === 429 };
      }
    },
    [adoptServerState]
  );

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


  const startSession = useCallback((who) => {
    writeSession(who.id);
    setSessionId(who.id);
    const next = structuredClone(stateRef.current);
    const me = next.users.find((u) => u.id === who.id);
    me.lastLogin = new Date().toISOString();
    next.audit.unshift({ id: uid('L'), at: me.lastLogin, user: who.name, action: 'Signed in', ref: who.username, detail: '' });
    stateRef.current = next;
    setState(next);
  }, []);

  /** Signs in with the answer of the server to a link from an e-mail. */
  const enterSession = useCallback(
    (res) => {
      tokenStore.set(res.token);
      adoptServerState(res.state, res.rev);
      startSession(res.user);
    },
    [adoptServerState, startSession]
  );

  const logout = useCallback(() => {
    if (modeRef.current === 'server') flush();
    writeSession('');
    setSessionId('');
    try {
      localStorage.removeItem(SERVER_CACHE_KEY); // the next person on this phone starts without this book
    } catch {}
    if (modeRef.current === 'server') {
      tokenStore.set('');
      syncedRef.current = null;
    }
  }, [flush]);

  const act = useCallback(
    (mutate, audit, okMessage, { undo: canUndo } = {}) => {
      const before = stateRef.current;
      const error = update(mutate, audit);
      if (error) {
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
    month,
    setMonth,
    taxView,
    setTaxView,
    taxOk: useCallback((rec) => taxView === 'all' || (taxView === 'tax' ? rec.tax !== 'bos' : rec.tax === 'bos'), [taxView]),
    login,
    startSession,
    enterSession,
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
