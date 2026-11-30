'use client';

import { useState } from 'react';
import { useWorkspace } from '@/lib/client/workspace';
import { Empty, Field } from '@/components/ui';
import { useCommunity, Notice } from './shared';

export default function CollegesTab({ overview, reload }) {
  const { isLead, api, toast } = useWorkspace();
  const { data } = useCommunity('colleges');
  const [college, setCollege] = useState(overview.board.college || overview.profile?.college || '');
  const month = new Date().toLocaleString(undefined, { month: 'long', year: 'numeric' });
  return (
    <div className="grid lg:grid-cols-[1fr_340px] gap-6 items-start">
      <div className="flex flex-col gap-4">
        <div>
          <p className="font-semibold text-lg">Shipped this month · {month}</p>
          <p className="text-[13px] text-muted">Colleges whose teams submitted hackathons and shipped projects. It counts teams only, never individuals, shows the top 10, and resets every month. Teams join by choice.</p>
        </div>
        {!data ? <p className="text-muted text-[13px]">Loading…</p> : data.top.length === 0 ? (
          <Empty icon="trophy" title="Nothing shipped yet this month">Submit a hackathon and your college can be the first on the board.</Empty>
        ) : (
          <div className="card divide-y divide-[var(--border)]">
            {data.top.map((r) => (
              <div key={r.college} className="flex items-center gap-3 px-4 py-3">
                <span className={`w-8 h-8 rounded-full inline-flex items-center justify-center font-bold text-[13px] ${r.place <= 3 ? 'bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-accent' : 'bg-surface-3 text-muted'}`}>{r.place}</span>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate">{r.college}</p>
                  <p className="text-[12px] text-muted">{r.teams} team{r.teams === 1 ? '' : 's'} shipping{r.firstShips ? ` · ${r.firstShips} first-time team${r.firstShips > 1 ? 's' : ''} 🎉` : ''}{r.wins ? ` · ${r.wins} win${r.wins > 1 ? 's' : ''} 🏆` : ''}</p>
                </div>
                <div className="text-right"><p className="mono font-bold">{r.shipped + r.projects}</p><p className="text-[11px] text-faint">shipped</p></div>
              </div>
            ))}
          </div>
        )}
        {data?.mine && !data.mine.inTop && (
          <Notice>Your college, <b>{data.mine.college}</b>: {data.mine.shipped + data.mine.projects} shipped this month across {data.mine.teams} team{data.mine.teams === 1 ? '' : 's'}. Every submission counts. Keep going!</Notice>
        )}
      </div>
      <aside className="card p-4 flex flex-col gap-3">
        <p className="font-semibold">Your team on the board</p>
        {isLead ? (
          <>
            <Field label="College"><input className="input" value={college} onChange={(e) => setCollege(e.target.value)} placeholder="IIT Delhi" /></Field>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={!!overview.board.showOnBoard} onChange={async (e) => { await api('PATCH', 'c/board-settings', { college, showOnBoard: e.target.checked }); toast(e.target.checked ? 'Your team counts toward your college now' : 'Removed from the board'); reload(); }} />
              Count our shipped hackathons for our college
            </label>
            <button className="btn btn-sm w-fit" onClick={async () => { await api('PATCH', 'c/board-settings', { college }); toast('Saved'); reload(); }}>Save college</button>
            <p className="text-[12px] text-faint">Only counts appear (how many shipped), never your hackathons, members or plans.</p>
          </>
        ) : <p className="text-[13px] text-muted">{overview.board.showOnBoard ? `Your team counts for ${overview.board.college}.` : 'Your lead can add your team to the college board.'}</p>}
      </aside>
    </div>
  );
}
