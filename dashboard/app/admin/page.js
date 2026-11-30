'use client';

/**
 * Product-owner console (not workspace leads): capture health across every
 * connected extension, and the field-mapping overrides extensions download.
 * Protected by the ADMIN_TOKEN env var; the token stays in this tab only.
 */
import { useCallback, useEffect, useState } from 'react';
import { Field, Icon } from '@/components/ui';

const EXAMPLE = `{
  "platforms": {
    "unstop": { "regEnd": ["regn_close_ts"] }
  }
}`;

export default function AdminPage() {
  const [token, setToken] = useState('');
  const [authed, setAuthed] = useState(false);
  const [rows, setRows] = useState([]);
  const [teams, setTeams] = useState([]);
  const [mod, setMod] = useState(null);
  const [rules, setRules] = useState(null);
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const call = useCallback(async (method, path, body, tok = token) => {
    const res = await fetch(`/api/admin/${path}`, {
      method, headers: { Authorization: `Bearer ${tok}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    return data;
  }, [token]);

  const load = useCallback(async (tok = token) => {
    setErr('');
    try {
      const [h, r, t] = await Promise.all([call('GET', 'health?days=14', null, tok), call('GET', 'rules', null, tok), call('GET', 'workspaces', null, tok)]);
      setRows(h.rows); setRules(r); setTeams(t.workspaces);
      setMod(await call('GET', 'moderation', null, tok));
      setDraft(JSON.stringify({ platforms: r.platforms }, null, 2));
      setAuthed(true);
      try { sessionStorage.setItem('hpt_admin', tok); } catch { /* ignore */ }
    } catch (e) { setErr(e.message); setAuthed(false); }
  }, [call, token]);

  useEffect(() => {
    let saved = '';
    try { saved = sessionStorage.getItem('hpt_admin') || ''; } catch { /* ignore */ }
    if (saved) { setToken(saved); load(saved); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveRules() {
    setMsg(''); setErr('');
    let parsed;
    try { parsed = JSON.parse(draft); } catch { setErr('That is not valid JSON.'); return; }
    try {
      const r = await call('PUT', 'rules', parsed);
      setRules(r); setMsg(`Saved as v${r.version}. Connected extensions pick it up at their next sync (≤15 min, or Refresh in the popup).`);
    } catch (e) { setErr(e.message); }
  }

  if (!authed) {
    return (
      <main className="min-h-dvh flex items-center justify-center p-4">
        <form className="card w-full max-w-sm p-6 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); load(); }}>
          <p className="font-semibold text-lg">Owner console</p>
          <p className="text-muted text-[13px]">Capture health and field mappings for every connected extension. Enter the server’s <span className="kbd">ADMIN_TOKEN</span>.</p>
          <Field label="Admin token"><input className="input" type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" /></Field>
          <button className="btn btn-primary">Open</button>
          {err && <p className="text-danger text-[13px]" role="alert">{err}</p>}
        </form>
      </main>
    );
  }

  async function setPlan(id, body) {
    setErr('');
    try { await call('PATCH', `workspaces/${id}`, body); await load(); } catch (e) { setErr(e.message); }
  }

  const byPlatform = ['devfolio', 'devpost', 'unstop'].map((p) => {
    const mine = rows.filter((r) => r.platform === p);
    const total = mine.reduce((n, r) => n + r.count, 0);
    const bad = mine.filter((r) => r.outcome !== 'ok').reduce((n, r) => n + r.count, 0);
    return { p, total, bad };
  });

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Owner console</h1>
          <p className="text-muted text-[13px]">Problems reported by extensions in the last 14 days. Clean captures aren’t reported, so this list is a breakage radar.</p>
        </div>
        <button className="btn" onClick={() => load()}><Icon name="clock" size={14} />Refresh</button>
      </div>

      <div className="grid sm:grid-cols-3 gap-3">
        {byPlatform.map(({ p, bad }) => (
          <div key={p} className={`card p-4 ${bad ? 'urgency-critical' : ''}`}>
            <p className="capitalize font-semibold">{p}</p>
            <p className={`mono text-2xl font-bold ${bad ? 'text-danger' : 'text-accent'}`}>{bad}</p>
            <p className="text-[12px] text-muted">{bad ? 'problem captures reported' : 'no problems reported'}</p>
          </div>
        ))}
      </div>

      <section>
        <p className="section-title mb-2">Reports</p>
        {rows.length === 0 ? <p className="text-muted text-[13px]">Nothing reported. Either everything works or nobody has captured yet.</p> : (
          <div className="card scroll-x">
            <table className="w-full text-[12.5px]">
              <thead><tr className="text-left text-muted">{['Day', 'Platform', 'Outcome', 'Count', 'Missing', 'API path', 'Fields seen (names only)'].map((h) => <th key={h} className="p-2.5 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-line align-top">
                    <td className="p-2.5 whitespace-nowrap">{r.day}</td>
                    <td className="p-2.5 capitalize">{r.platform}</td>
                    <td className="p-2.5"><span className={`badge ${r.outcome === 'partial' ? 'badge-amber' : 'badge-red'}`}>{r.outcome}</span></td>
                    <td className="p-2.5 mono">{r.count}</td>
                    <td className="p-2.5">{(r.lastMissing || []).join(', ') || '—'}</td>
                    <td className="p-2.5 mono text-[11.5px]">{r.lastApiPath || '—'}</td>
                    <td className="p-2.5 mono text-[11.5px] max-w-[320px]">{(r.lastKeys || []).join(', ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[12px] text-faint mt-2">
          <b>partial</b>: captured but a deadline field wasn’t found. <b>nomatch</b>: the response didn’t match the page’s hackathon. <b>nocandidate</b>: no hackathon-shaped data, so the platform probably renamed its fields.
        </p>
      </section>

      <TeamsSection teams={teams} setPlan={setPlan} />

      <Moderation mod={mod} act={async (b) => { setErr(''); try { await call('POST', 'moderate', b); await load(); } catch (e) { setErr(e.message); } }} />

      <section className="card p-5 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[240px]">
          <p className="font-semibold">Telegram bot</p>
          <p className="text-muted text-[13px]">After setting TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME and TELEGRAM_WEBHOOK_SECRET on the server, connect the bot to this site once.</p>
        </div>
        <button className="btn" onClick={async () => { setMsg(''); setErr(''); try { const r = await call('POST', 'telegram/setup', {}); setMsg(`Telegram webhook set to ${r.url}`); } catch (e) { setErr(e.message); } }}>Connect Telegram webhook</button>
      </section>

      <section className="card p-5 flex flex-col gap-3">
        <div>
          <p className="font-semibold">Field mappings <span className="badge ml-1">v{rules?.version || 0}</span></p>
          <p className="text-muted text-[13px] mt-1">
            When a platform renames a field (see “Fields seen” above), add the new name here. Names are tried first, then the built-in defaults, so you can only add, never break the defaults.
            Fields: <span className="kbd">name</span> <span className="kbd">id</span> <span className="kbd">slug</span> <span className="kbd">start</span> <span className="kbd">end</span> <span className="kbd">regEnd</span> <span className="kbd">subEnd</span> <span className="kbd">nested</span>.
          </p>
        </div>
        <textarea className="input mono text-[12.5px] min-h-[220px]" value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} placeholder={EXAMPLE} />
        <div className="flex flex-wrap gap-2 items-center">
          <button className="btn btn-primary" onClick={saveRules}>Save & publish</button>
          <button className="btn btn-ghost" onClick={() => setDraft(EXAMPLE)}>Insert example</button>
          {rules?.updatedAt && <span className="text-[12px] text-faint">Last published {new Date(rules.updatedAt).toLocaleString()}</span>}
        </div>
        {msg && <p className="text-accent text-[13px]">{msg}</p>}
        {err && <p className="text-danger text-[13px]" role="alert">{err}</p>}
      </section>
    </main>
  );
}

function TeamsSection({ teams, setPlan }) {
  const signups = teams.filter((t) => t.waitlist);
  const prices = signups.map((t) => Number(t.waitlist.price));
  const wouldPay = prices.filter((p) => p >= 99).length;
  const activeWeek = teams.filter((t) => t.actionsThisWeek > 0).length;
  const paid = teams.filter((t) => t.plan.id === 'pro' || t.plan.id === 'founding').length;
  return (
    <section className="flex flex-col gap-3">
      <p className="section-title">Teams & demand</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[['Workspaces', teams.length], ['Active this week', activeWeek], ['Founding signups', signups.length], ['Would pay ₹99+', wouldPay]].map(([l, n]) => (
          <div key={l} className="card p-4"><p className="mono text-2xl font-bold">{n}</p><p className="text-[12px] text-muted">{l}</p></div>
        ))}
      </div>
      <p className="text-[12px] text-faint">Paid / founding: {paid}. Grant a plan after a team pays you (e.g. by UPI). It takes effect immediately.</p>
      {teams.length === 0 ? <p className="text-muted text-[13px]">No workspaces yet.</p> : (
        <div className="card scroll-x">
          <table className="w-full text-[12.5px]">
            <thead><tr className="text-left text-muted">{['Team', 'Plan', 'Members', 'Active', 'Actions (7d)', 'Last active', 'Waitlist', 'Set plan'].map((h) => <th key={h} className="p-2.5 font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>
              {teams.map((t) => (
                <tr key={t.id} className="border-t border-line align-top">
                  <td className="p-2.5"><p className="font-medium">{t.name}</p><p className="text-faint mono text-[11px]">{t.id}</p></td>
                  <td className="p-2.5 whitespace-nowrap"><span className={`badge ${t.plan.isPro ? 'badge-violet' : ''}`}>{t.plan.label}</span>{t.plan.id === 'trial' && <span className="text-faint"> {t.plan.daysLeft}d</span>}</td>
                  <td className="p-2.5 mono">{t.members}</td>
                  <td className="p-2.5 mono">{t.active}/{t.hackathons}</td>
                  <td className="p-2.5 mono">{t.actionsThisWeek}</td>
                  <td className="p-2.5 whitespace-nowrap">{t.lastActivityAt ? new Date(t.lastActivityAt).toLocaleDateString() : '—'}</td>
                  <td className="p-2.5 max-w-[260px]">{t.waitlist ? (
                    <>
                      <p><b>₹{t.waitlist.price}</b>/mo · {t.waitlist.teamSize} ppl{t.waitlist.perSemester ? ` · ${t.waitlist.perSemester}/sem` : ''}</p>
                      {t.waitlist.college && <p className="text-muted">{t.waitlist.college}</p>}
                      {t.waitlist.wants?.length > 0 && <p className="text-muted">{t.waitlist.wants.join(', ')}</p>}
                      {t.waitlist.note && <p className="text-faint italic">“{t.waitlist.note}”</p>}
                    </>
                  ) : <span className="text-faint">—</span>}</td>
                  <td className="p-2.5">
                    <div className="flex flex-col gap-1.5">
                      <select className="input h-8 w-auto" value={t.storedPlan || 'trial'} onChange={(e) => setPlan(t.id, { plan: e.target.value })} aria-label={`Plan for ${t.name}`}>
                        <option value="trial">Trial</option><option value="free">Free</option><option value="pro">Pro</option><option value="founding">Founding</option>
                      </select>
                      <button className="btn btn-sm" onClick={() => setPlan(t.id, { extendTrialDays: 7 })}>+7 days trial</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Moderation({ mod, act }) {
  if (!mod) return null;
  const empty = !mod.pendingFeed.length && !mod.takedowns.length && !mod.reports.length;
  return (
    <section className="flex flex-col gap-3">
      <p className="section-title">Moderation <span className="normal-case font-normal">· {mod.liveFeed} live on Explore</span></p>
      {empty && <p className="text-muted text-[13px]">Nothing waiting. Organiser listings, takedown requests and user reports show up here.</p>}
      {mod.pendingFeed.map((x) => (
        <div key={x.id} className="card p-4 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[220px]">
            <p className="font-semibold">{x.name} <span className="badge ml-1">Organiser listing</span></p>
            <p className="text-[12.5px] text-muted break-all">{x.url} · {x.contactEmail}{x.organizer ? ` · ${x.organizer}` : ''}</p>
          </div>
          <button className="btn btn-sm btn-primary" onClick={() => act({ kind: 'feed', id: x.id, action: 'live' })}>Approve</button>
          <button className="btn btn-sm" onClick={() => act({ kind: 'feed', id: x.id, action: 'hidden' })}>Reject</button>
        </div>
      ))}
      {mod.takedowns.map((t) => {
        const slug = (t.target.match(/\/h\/([^/?#]+)/) || [])[1];
        return (
          <div key={t.id} className="card p-4 flex flex-wrap items-center gap-3 urgency-soon">
            <div className="flex-1 min-w-[220px]">
              <p className="font-semibold">Takedown request <span className="text-faint font-normal text-[12px]">from {t.email}</span></p>
              <p className="text-[12.5px] text-muted break-all">{t.target}</p>
              {t.reason && <p className="text-[12.5px] mt-1">“{t.reason}”</p>}
            </div>
            {slug && <button className="btn btn-sm btn-danger" onClick={() => act({ kind: 'takedown', id: t.id, action: 'hide', feedId: slug })}>Hide listing</button>}
            <button className="btn btn-sm" onClick={() => act({ kind: 'takedown', id: t.id, action: 'dismiss' })}>Dismiss</button>
          </div>
        );
      })}
      {mod.reports.map((r) => (
        <div key={r.id} className="card p-4 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[220px]">
            <p className="font-semibold">Report: {r.targetType} <span className="mono text-[11px] text-faint">{r.targetId}</span></p>
            {r.reason && <p className="text-[12.5px] text-muted">“{r.reason}”</p>}
          </div>
          <button className="btn btn-sm btn-danger" onClick={() => act({ kind: 'report', id: r.id, action: 'remove' })}>Remove content</button>
          <button className="btn btn-sm" onClick={() => act({ kind: 'report', id: r.id, action: 'dismiss' })}>Dismiss</button>
        </div>
      ))}
    </section>
  );
}
