'use client';

import { useCallback, useEffect, useState } from 'react';
import { useWorkspace } from '@/lib/client/workspace';
import { Icon } from '@/components/ui';
import { initials, roleLabel } from '@/lib/client/format';

/** GET a community endpoint without triggering a workspace reload. */
export function useCommunity(path, deps = []) {
  const { wsId, snap } = useWorkspace();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/w/${wsId}/c/${path}`, { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error || 'Couldn’t load'); return; }
      setError(''); setData(d);
    } catch { setError('You’re offline. Community needs a connection.'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsId, path, ...deps]);
  // Refresh when the workspace changes (another device acted) or the path changes.
  useEffect(() => { load(); }, [load, snap?.rev]);
  return { data, error, reload: load, setData };
}

const GOAL = { win: 'Here to win', learn: 'Here to learn', fun: 'Here for fun' };

/** Hinge-style, photo-free profile card: prompts first, then skills. */
export function ProfileCard({ p, fit, actions = null, compact = false }) {
  if (!p) return null;
  return (
    <article className="card overflow-hidden">
      <div className="p-5 pb-4 flex items-start gap-4">
        <span className="w-14 h-14 rounded-2xl bg-[color-mix(in_srgb,var(--accent)_14%,var(--surface-2))] text-accent font-bold text-lg inline-flex items-center justify-center shrink-0" aria-hidden="true">
          {initials(p.displayName)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-bold text-lg leading-tight">{p.displayName} <span className="text-faint font-normal text-[13px]">@{p.handle}</span></p>
          {p.headline && <p className="text-[13.5px] mt-0.5">{p.headline}</p>}
          <p className="text-[12.5px] text-muted mt-1">{[p.college, p.city].filter(Boolean).join(' · ') || 'College not set'}</p>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {p.goal && <span className="badge badge-blue">{GOAL[p.goal]}</span>}
            {p.isResponsive && <span className="badge badge-green">⚡ Responsive</span>}
            {p.helped > 0 && <span className="badge badge-violet">Helped {p.helped}</span>}
            {fit > 0 && <span className="badge badge-amber">Fits {fit} open role{fit > 1 ? 's' : ''}</span>}
          </div>
        </div>
      </div>
      {p.roles?.length > 0 && (
        <div className="px-5 pb-3 flex flex-wrap gap-1.5">{p.roles.map((r) => <span key={r} className="badge">{roleLabel(r)}</span>)}</div>
      )}
      {!compact && (p.prompts || []).map((q) => (
        <div key={q.q} className="mx-5 mb-3 rounded-[12px] bg-surface-2 p-4">
          <p className="text-[12px] text-muted">{q.q}</p>
          <p className="text-[17px] font-semibold leading-snug mt-1">{q.a}</p>
        </div>
      ))}
      {!compact && p.skills?.length > 0 && <p className="px-5 pb-3 text-[12.5px] text-muted"><b className="text-ink">Skills:</b> {p.skills.join(', ')}</p>}
      {!compact && p.availability && <p className="px-5 pb-3 text-[12.5px] text-muted"><b className="text-ink">Availability:</b> {p.availability}</p>}
      {!compact && (p.links?.github || p.links?.linkedin || p.links?.portfolio) && (
        <div className="px-5 pb-4 flex flex-wrap gap-3 text-[12.5px]">
          {p.links.github && <a className="text-accent underline" href={p.links.github} target="_blank" rel="noopener noreferrer">GitHub</a>}
          {p.links.linkedin && <a className="text-accent underline" href={p.links.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn</a>}
          {p.links.portfolio && <a className="text-accent underline" href={p.links.portfolio} target="_blank" rel="noopener noreferrer">Portfolio</a>}
        </div>
      )}
      {actions && <div className="border-t border-line p-3 flex gap-2 justify-end">{actions}</div>}
    </article>
  );
}

export function ReportButton({ targetType, targetId, onDone }) {
  const { api, toast } = useWorkspace();
  return (
    <button className="btn btn-ghost btn-sm" title="Report and hide" onClick={async () => {
      const reason = prompt('What’s wrong? (spam, abuse, fake…) It will be hidden for you and reviewed.');
      if (reason == null) return;
      try { await api('POST', 'c/report', { targetType, targetId, reason }); toast('Reported and hidden'); onDone?.(); } catch { /* toast */ }
    }}><Icon name="x" size={13} />Report</button>
  );
}

export function Notice({ children, tone = 'info' }) {
  return <div className={`card p-4 text-[13px] ${tone === 'warn' ? 'urgency-soon' : ''}`}>{children}</div>;
}
