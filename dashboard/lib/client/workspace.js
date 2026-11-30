'use client';

/**
 * Workspace state for the dashboard — offline-first.
 *
 *  - The last snapshot is cached in IndexedDB and shown instantly, so the
 *    workspace opens even when the server (or the network) is down.
 *  - Changes made while the server is unreachable go into an outbox and are
 *    replayed in order when it comes back. Nothing a teammate types is lost.
 *  - While online, the snapshot is polled (cheap: the server answers
 *    `unchanged` when the revision matches) and refreshed after every change.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { computeActions } from '@/lib/shared/model';
import { kvGet, kvSet } from '@/lib/client/offline';

const Ctx = createContext(null);
const POLL_MS = 8000;
const IDLE_POLL_MS = 30000;

export function rememberWorkspace(id, name) {
  try {
    const list = JSON.parse(localStorage.getItem('hpt_workspaces') || '[]').filter((w) => w.id !== id);
    list.unshift({ id, name, at: Date.now() });
    localStorage.setItem('hpt_workspaces', JSON.stringify(list.slice(0, 12)));
  } catch { /* storage unavailable */ }
}
export function forgetWorkspace(id) {
  try {
    const list = JSON.parse(localStorage.getItem('hpt_workspaces') || '[]').filter((w) => w.id !== id);
    localStorage.setItem('hpt_workspaces', JSON.stringify(list));
  } catch { /* ignore */ }
}
export function rememberedWorkspaces() {
  try { return JSON.parse(localStorage.getItem('hpt_workspaces') || '[]'); } catch { return []; }
}

const newKey = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
const deviceOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** A failure that means "server unreachable", not "server said no". */
const isOfflineStatus = (s) => s === 502 || s === 503 || s === 504;

/** Human label for a queued change (shown in the sync banner). */
function describe(method, path, body) {
  const [coll] = path.split('/');
  if (coll === 'messages' && method === 'POST') return 'Chat message';
  if (coll === 'tasks') return method === 'POST' ? `New task “${body?.title || ''}”` : 'Task update';
  if (coll === 'hackathons' && path.endsWith('registration')) return 'Registration tick';
  if (coll === 'hackathons') return method === 'POST' ? `New hackathon “${body?.name || ''}”` : 'Hackathon edit';
  if (coll === 'ideas') return method === 'POST' && !path.includes('/') ? `New idea “${body?.title || ''}”` : 'Idea update';
  if (coll === 'projects') return method === 'POST' ? `New project “${body?.name || ''}”` : 'Project update';
  if (coll === 'announcements') return 'Call to action';
  return 'Change';
}

export function WorkspaceProvider({ wsId, children }) {
  const [snap, setSnap] = useState(null);
  const [error, setError] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [isOnline, setIsOnline] = useState(true);
  // Why we're not syncing: 'network' (device offline) or 'server' (slow/unreachable server)
  const [offlineReason, setOfflineReason] = useState(null);
  // Changes being sent right now, shown immediately (e.g. chat messages as "Sending…")
  const [inflight, setInflight] = useState([]);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [outbox, setOutbox] = useState([]);
  const revRef = useRef(null);
  const flushing = useRef(false);
  const outboxRef = useRef([]);

  const toast = useCallback((text, kind = 'ok') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);

  const saveOutbox = useCallback(async (list) => {
    outboxRef.current = list;
    setOutbox(list);
    await kvSet(`outbox:${wsId}`, list);
  }, [wsId]);

  const load = useCallback(async (force = false) => {
    try {
      const qs = !force && revRef.current ? `?since=${encodeURIComponent(revRef.current)}` : '';
      const res = await fetch(`/api/w/${wsId}/snapshot${qs}`, { cache: 'no-store' });
      if (res.status === 401) { setError('auth'); return; }
      if (res.status === 404) { setError('missing'); return; }
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = await res.json();
      setIsOnline(true);
      setOfflineReason(null);
      setLastSyncedAt(new Date().toISOString());
      if (data.unchanged) return;
      revRef.current = data.rev;
      setSnap(data);
      setError(null);
      rememberWorkspace(data.workspace.id, data.workspace.name);
      kvSet(`snap:${wsId}`, { snap: data, at: new Date().toISOString() });
    } catch {
      setIsOnline(false);
      setOfflineReason(deviceOffline() ? 'network' : 'server');
    }
  }, [wsId]);

  /** Replay queued changes in order. Stops at the first network failure. */
  const flush = useCallback(async () => {
    if (flushing.current || !outboxRef.current.length) return;
    flushing.current = true;
    let sent = 0;
    try {
      while (outboxRef.current.length) {
        const [job, ...rest] = outboxRef.current;
        let res;
        try {
          res = await fetch(`/api/w/${wsId}/${job.path}`, {
            method: job.method,
            headers: { ...(job.body ? { 'Content-Type': 'application/json' } : {}), 'Idempotency-Key': job.key || job.id },
            body: job.body ? JSON.stringify(job.body) : undefined,
          });
        } catch { setIsOnline(false); setOfflineReason(deviceOffline() ? 'network' : 'server'); break; }
        if (isOfflineStatus(res.status)) { setIsOnline(false); setOfflineReason('server'); break; }
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          toast(`Couldn’t sync “${job.label}”: ${data.error || res.status}`, 'error');
        } else sent += 1;
        await saveOutbox(rest);
      }
    } finally {
      flushing.current = false;
    }
    if (sent) { toast(`Synced ${sent} offline change${sent > 1 ? 's' : ''}`); await load(true); }
  }, [wsId, saveOutbox, load, toast]);

  // Boot: show cache instantly, then go to the network.
  useEffect(() => {
    let alive = true;
    (async () => {
      const [cached, box] = await Promise.all([kvGet(`snap:${wsId}`), kvGet(`outbox:${wsId}`)]);
      if (!alive) return;
      if (cached?.snap) {
        setSnap((cur) => cur || cached.snap);
        setLastSyncedAt((cur) => cur || cached.at);
      }
      if (Array.isArray(box) && box.length) { outboxRef.current = box; setOutbox(box); }
      await load(true);
    })();
    return () => { alive = false; };
  }, [wsId, load]);

  // Poll faster when visible + online; retry while offline.
  useEffect(() => {
    let timer;
    const tick = async () => {
      if (document.visibilityState === 'visible') {
        await load();
        if (outboxRef.current.length) await flush();
      }
      const busy = document.visibilityState === 'visible' && document.hasFocus();
      timer = setTimeout(tick, busy ? POLL_MS : IDLE_POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    const now = () => { load(); flush(); };
    window.addEventListener('focus', now);
    window.addEventListener('online', now);
    const off = () => { setIsOnline(false); setOfflineReason('network'); };
    window.addEventListener('offline', off);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', now);
      window.removeEventListener('online', now);
      window.removeEventListener('offline', off);
    };
  }, [load, flush]);

  /**
   * Mutations. When the server is unreachable the change is queued and the
   * call resolves `{ queued: true }` (callers must not expect an id then).
   */
  const api = useCallback(async (method, path, body) => {
    // One key per change, reused on every retry, so the server never applies it twice.
    const key = newKey();
    const queue = async (reason) => {
      if (method === 'GET') throw new Error('Offline');
      const job = { id: key, key, method, path, body: body || null, at: new Date().toISOString(), label: describe(method, path, body) };
      await saveOutbox([...outboxRef.current, job]);
      setIsOnline(false);
      setOfflineReason(reason);
      toast(reason === 'network' ? 'Saved offline. It will sync when you’re back online.' : 'The server is slow to respond. Your change is saved and will retry automatically.');
      return { queued: true };
    };
    // Keep order: once something is queued, queue the rest behind it.
    if (method !== 'GET' && outboxRef.current.length) return queue(deviceOffline() ? 'network' : 'server');
    const job = method === 'GET' ? null : { id: key, method, path, body: body || null, at: new Date().toISOString() };
    if (job) setInflight((l) => [...l, job]);
    let res;
    try {
      res = await fetch(`/api/w/${wsId}/${path}`, {
        method,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(job ? { 'Idempotency-Key': key } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      if (job) setInflight((l) => l.filter((x) => x.id !== key));
      return queue(deviceOffline() ? 'network' : 'server');
    }
    if (isOfflineStatus(res.status)) {
      if (job) setInflight((l) => l.filter((x) => x.id !== key));
      return queue('server');
    }
    let data = {};
    try { data = await res.json(); } catch { /* empty */ }
    if (!res.ok) {
      if (job) setInflight((l) => l.filter((x) => x.id !== key));
      const msg = data.error || 'Request failed';
      toast(msg, 'error');
      throw new Error(msg);
    }
    await load(true);
    if (job) setInflight((l) => l.filter((x) => x.id !== key));
    return data;
  }, [wsId, load, toast, saveOutbox]);

  const value = useMemo(() => {
    const base = {
      wsId, snap, error, api, toast, reload: load, toasts, isOnline, offlineReason, lastSyncedAt, outbox, inflight, flush,
    };
    if (!snap) return base;
    const memberById = Object.fromEntries(snap.members.map((m) => [m.id, m]));
    const hackById = Object.fromEntries(snap.hackathons.map((h) => [h.id, h]));
    const projectById = Object.fromEntries(snap.projects.map((p) => [p.id, p]));
    const isLead = snap.me.role === 'leader' || snap.me.role === 'admin';
    return {
      ...base, me: snap.me, isLead, memberById, hackById, projectById, actions: computeActions(snap, snap.me.id),
    };
  }, [snap, error, api, toast, load, toasts, wsId, isOnline, offlineReason, lastSyncedAt, outbox, inflight, flush]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace() {
  return useContext(Ctx);
}
