'use client';

import { useState } from 'react';
import { useWorkspace } from '@/lib/client/workspace';
import { Countdown, Empty, Icon } from '@/components/ui';
import { ProfileCard, useCommunity, Notice } from './shared';
import { roleLabel } from '@/lib/client/format';

const STATUS = {
  open: ['badge-amber', 'Deciding'],
  joined: ['badge-green', 'Joined'],
  declined: ['', 'Declined'],
  expired: ['', 'Expired'],
  filled: ['', 'Seat filled'],
};

export default function MatchRoomTab() {
  const { data, error, reload } = useCommunity('offers');
  if (error) return <Notice tone="warn">{error}</Notice>;
  if (!data) return <p className="text-muted text-[13px]">Loading…</p>;
  const open = data.items.filter((o) => o.status === 'open');
  const closed = data.items.filter((o) => o.status !== 'open');
  return (
    <div className="flex flex-col gap-5 max-w-3xl">
      <Notice>
        <b>How the Match Room works:</b> a mutual like opens a room with a short intro chat (10 messages). Each side has until the timer runs out to accept.
        Once both accept, the hacker joins the team’s workspace for <b>that hackathon only</b>. Taking one team declines your other rooms for the same hackathon.
      </Notice>
      {data.items.length === 0 && <Empty icon="users" title="No matches yet">Swipe in the Team finder. When both sides are interested, the room appears here.</Empty>}
      {open.map((o) => <Room key={o.id} o={o} reload={reload} />)}
      {closed.length > 0 && <p className="section-title mt-2">Earlier</p>}
      {closed.map((o) => <Room key={o.id} o={o} reload={reload} />)}
    </div>
  );
}

function Room({ o, reload }) {
  const { api, toast } = useWorkspace();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const mineAccepted = o.side === 'team' ? o.teamAccepted : o.hackerAccepted;
  const theirsAccepted = o.side === 'team' ? o.hackerAccepted : o.teamAccepted;
  const [cls, label] = STATUS[o.status] || ['', o.status];
  async function act(kind) {
    setBusy(true);
    try {
      const r = await api('POST', `c/offers/${o.id}/${kind}`, {});
      if (r.status === 'joined') toast('Done. You’re on the team!');
      if (r.status === 'filled') toast('That seat was just filled.', 'error');
      reload();
    } catch { /* toast */ }
    setBusy(false);
  }
  async function send(e) {
    e.preventDefault();
    if (!text.trim()) return;
    try { await api('POST', `c/offers/${o.id}/message`, { body: text }); setText(''); reload(); } catch { /* toast */ }
  }
  return (
    <section className="card overflow-hidden">
      <div className="p-4 flex flex-wrap items-center gap-3 border-b border-line">
        <div className="flex-1 min-w-[200px]">
          <p className="font-semibold">{o.side === 'team' ? `${o.hackerName} · ${roleLabel(o.role)}` : `${o.teamName} wants you as ${roleLabel(o.role)}`}</p>
          <p className="text-[12.5px] text-muted">for {o.hackathonName}</p>
        </div>
        <span className={`badge ${cls}`}>{label}</span>
        {o.status === 'open' && <span className="text-[12.5px] text-muted flex items-center gap-1.5"><Icon name="clock" size={13} /><Countdown at={o.expiresAt} className="text-[12.5px]" /></span>}
      </div>

      {o.side === 'team' && o.other?.handle && <div className="p-4 pb-0"><ProfileCard p={o.other} compact /></div>}
      {o.side === 'hacker' && o.other?.pitch && <p className="px-4 pt-4 text-[14px]">{o.other.pitch}</p>}

      <div className="p-4 flex flex-col gap-2">
        {(o.messages || []).map((m, i) => (
          <div key={i} className={`max-w-[80%] rounded-[12px] px-3 py-2 text-[13.5px] ${m.side === o.side ? 'self-end bg-[color-mix(in_srgb,var(--accent)_14%,var(--surface-2))]' : 'self-start bg-surface-2'}`}>
            <p className="text-[11px] text-faint">{m.by}</p>{m.body}
          </div>
        ))}
        {o.status === 'open' && (
          <form onSubmit={send} className="flex gap-2 mt-1">
            <input className="input" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder={(o.messages || []).length >= 10 ? 'Chat limit reached. Time to decide!' : 'Say hi, ask about the idea…'} disabled={(o.messages || []).length >= 10} />
            <button className="btn" disabled={!text.trim()}><Icon name="send" size={14} /></button>
          </form>
        )}
        {o.status === 'open' && <p className="text-[11.5px] text-faint">{(o.messages || []).length}/10 intro messages</p>}
      </div>

      <div className="border-t border-line p-3 flex flex-wrap items-center gap-2">
        {o.status === 'open' && (
          <>
            <span className="text-[12.5px] text-muted flex-1">
              {mineAccepted ? `You accepted. Waiting for the ${o.side === 'team' ? 'hacker' : 'team'}.` : theirsAccepted ? `The ${o.side === 'team' ? 'hacker' : 'team'} already accepted!` : 'Neither side has accepted yet.'}
            </span>
            <button className="btn" disabled={busy} onClick={() => act('decline')}>Decline</button>
            {!mineAccepted && <button className="btn btn-primary" disabled={busy} onClick={() => act('accept')}><Icon name="check" size={14} />Accept</button>}
          </>
        )}
        {o.status === 'joined' && o.side === 'hacker' && o.joinCode && (
          <a className="btn btn-primary" href={`/login?code=${encodeURIComponent(o.joinCode)}`}><Icon name="external" size={14} />Open {o.teamName}’s workspace</a>
        )}
        {o.status === 'joined' && o.side === 'team' && <span className="text-[12.5px] text-muted">{o.hackerName} joined as a hackathon guest. Make them a full member from the Team page anytime.</span>}
      </div>
    </section>
  );
}
