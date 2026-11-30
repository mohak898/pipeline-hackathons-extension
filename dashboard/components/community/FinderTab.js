'use client';

import { useState } from 'react';
import { useWorkspace } from '@/lib/client/workspace';
import { Countdown, Empty, Field, Icon, Segmented } from '@/components/ui';
import { fmtDate, roleLabel } from '@/lib/client/format';
import { ProfileCard, ReportButton, useCommunity, Notice } from './shared';

export default function FinderTab({ overview, reload }) {
  const { isLead } = useWorkspace();
  const [mode, setMode] = useState(isLead && !overview.profile?.lookingForTeam ? 'teammates' : 'team');
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={mode} onChange={setMode} options={[
          { value: 'team', label: 'Find a team' },
          ...(isLead ? [{ value: 'teammates', label: 'Find teammates' }] : []),
          { value: 'liked', label: 'Liked you' },
        ]} />
        <p className="text-[12.5px] text-muted">Like or pass. When both sides like each other, you meet in the Match Room.</p>
      </div>
      {mode === 'team' && <TeamDeck overview={overview} />}
      {mode === 'teammates' && <Teammates overview={overview} reload={reload} />}
      {mode === 'liked' && <LikedYou />}
    </div>
  );
}

/* ---------------- hacker: swipe on teams' open seats ---------------- */
function TeamDeck({ overview }) {
  const { api, toast } = useWorkspace();
  const [hackathon, setHackathon] = useState('');
  const [role, setRole] = useState('');
  const { data, error, setData } = useCommunity(`deck?hackathon=${encodeURIComponent(hackathon)}&role=${encodeURIComponent(role)}`, [hackathon, role]);
  const p = overview.profile;
  if (!p) return <Notice>Create your profile first (Profile tab). Teams see your prompts, roles and skills, never a photo.</Notice>;
  if (!p.isAdult || !p.lookingForTeam) return <Notice>Turn on <b>“Looking for a team”</b> in your profile to see open seats. The team finder is 18+.</Notice>;
  const items = data?.items || [];
  const card = items[0];
  async function act(like) {
    const post = card;
    setData({ items: items.slice(1) });
    try {
      const r = await api('POST', 'c/swipe', { side: 'hacker', postId: post.id, like });
      if (r.matched) toast(`It’s a match with ${post.teamName}! Head to the Match Room.`);
    } catch { setData({ items }); }
  }
  return (
    <div className="grid lg:grid-cols-[1fr_320px] gap-6 items-start">
      <div className="flex flex-col gap-3 max-w-xl">
        {error && <Notice tone="warn">{error}</Notice>}
        {!data && !error && <p className="text-muted text-[13px]">Loading…</p>}
        {data && !card && <Empty icon="users" title="No more open seats right now">Check back later, or widen your filters. Teams post seats as hackathons get closer.</Empty>}
        {card && (
          <article className="card overflow-hidden">
            <div className="p-5">
              <p className="section-title">Team for {card.hackathonName}</p>
              <p className="text-xl font-bold mt-1">{card.teamName}</p>
              <p className="text-[12.5px] text-muted">{[card.college, card.city, card.mode].filter(Boolean).join(' · ')}</p>
              {card.pitch && <p className="mt-3 text-[15px] leading-snug">{card.pitch}</p>}
              <div className="flex flex-wrap gap-1.5 mt-3">
                {card.openRoles.map((r) => <span key={r} className={`badge ${p.roles.includes(r) ? 'badge-green' : ''}`}>Needs {roleLabel(r)}</span>)}
              </div>
              {card.deadline && <p className="text-[12.5px] text-muted mt-3">Registration closes {fmtDate(card.deadline)} · <Countdown at={card.deadline} className="text-[12.5px]" /></p>}
              {card.hackathonUrl && <a className="text-[12.5px] text-accent underline" href={card.hackathonUrl} target="_blank" rel="noopener noreferrer">About the hackathon</a>}
            </div>
            <div className="border-t border-line p-3 flex gap-2 justify-between">
              <ReportButton targetType="post" targetId={card.id} onDone={() => setData({ items: items.slice(1) })} />
              <div className="flex gap-2">
                <button className="btn" onClick={() => act(false)}><Icon name="x" size={15} />Pass</button>
                <button className="btn btn-primary" onClick={() => act(true)}><Icon name="check" size={15} />Interested</button>
              </div>
            </div>
          </article>
        )}
        {items.length > 1 && <p className="text-[12px] text-faint">{items.length - 1} more after this</p>}
      </div>
      <aside className="card p-4 flex flex-col gap-3">
        <p className="font-semibold">Filters</p>
        <Field label="Hackathon"><input className="input" value={hackathon} onChange={(e) => setHackathon(e.target.value)} placeholder="e.g. ETHIndia" /></Field>
        <Field label="Role">
          <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">Any role</option>{overview.roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
          </select>
        </Field>
        {!overview.isPro && <p className="text-[12px] text-faint">Free plan: {overview.free.likesPerDay} “Interested” a day. Passing is unlimited.</p>}
      </aside>
    </div>
  );
}

/* ---------------- lead: open seats + swipe on hackers ---------------- */
function Teammates({ overview, reload }) {
  const { snap, api, toast } = useWorkspace();
  const [f, setF] = useState({ hackathonId: '', pitch: '', seats: [{ role: overview.roles[0], count: 1 }] });
  const [active, setActive] = useState(overview.myPosts.find((p) => p.open)?.id || '');
  const hacks = snap.hackathons.filter((h) => !h.archived && ['discovered', 'shortlisted', 'registered', 'building'].includes(h.stage));

  async function create(e) {
    e.preventDefault();
    try {
      const post = await api('POST', 'c/posts', f);
      if (post?.id) { toast('Seats posted. Hackers can find you now.'); setActive(post.id); reload(); }
    } catch { /* toast */ }
  }

  return (
    <div className="grid lg:grid-cols-[360px_1fr] gap-6 items-start">
      <div className="flex flex-col gap-4">
        <form onSubmit={create} className="card p-4 flex flex-col gap-3">
          <p className="font-semibold">Post open seats</p>
          <Field label="For hackathon">
            <select className="input" required value={f.hackathonId} onChange={(e) => setF({ ...f, hackathonId: e.target.value })}>
              <option value="">Choose…</option>{hacks.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </Field>
          {f.seats.map((s, i) => (
            <div key={i} className="flex gap-2">
              <select className="input" value={s.role} aria-label="Role" onChange={(e) => setF({ ...f, seats: f.seats.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)) })}>
                {overview.roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
              </select>
              <input className="input w-20" type="number" min={1} max={5} value={s.count} aria-label="Seats" onChange={(e) => setF({ ...f, seats: f.seats.map((x, j) => (j === i ? { ...x, count: e.target.value } : x)) })} />
              {f.seats.length > 1 && <button type="button" className="btn btn-ghost btn-icon" aria-label="Remove" onClick={() => setF({ ...f, seats: f.seats.filter((_, j) => j !== i) })}><Icon name="x" size={14} /></button>}
            </div>
          ))}
          {f.seats.length < 5 && <button type="button" className="btn btn-sm w-fit" onClick={() => setF({ ...f, seats: [...f.seats, { role: overview.roles[1], count: 1 }] })}><Icon name="plus" size={13} />Another role</button>}
          <Field label="Pitch to hackers"><textarea className="input min-h-[70px]" maxLength={600} value={f.pitch} onChange={(e) => setF({ ...f, pitch: e.target.value })} placeholder="What you’re building, why it can win, what the role does." /></Field>
          <button className="btn btn-primary">Post seats</button>
          <p className="text-[12px] text-faint">Joiners see <b>only this hackathon</b> in your workspace until you make them full members.</p>
        </form>
        {overview.myPosts.length > 0 && (
          <div className="card p-3 flex flex-col gap-1.5">
            <p className="section-title px-1 pb-1">Your posts</p>
            {overview.myPosts.map((p) => (
              <button key={p.id} onClick={() => setActive(p.id)} className={`text-left rounded-[10px] px-3 py-2 border ${active === p.id ? 'border-accent' : 'border-line'} ${p.open ? '' : 'opacity-60'}`}>
                <p className="font-medium text-[13.5px]">{p.hackathonName}</p>
                <p className="text-[12px] text-muted">{p.seats.map((s) => `${roleLabel(s.role)} ${p.filled?.[s.role] || 0}/${s.count}`).join(' · ')}{p.open ? '' : ' · closed'}</p>
              </button>
            ))}
          </div>
        )}
      </div>
      {active ? <HackerDeck postId={active} onClose={reload} /> : <Empty icon="users" title="Post seats to start">Then swipe through hackers whose roles fit.</Empty>}
    </div>
  );
}

function HackerDeck({ postId, onClose }) {
  const { api, toast } = useWorkspace();
  const { data, error, setData } = useCommunity(`posts/${postId}/deck`, [postId]);
  const items = data?.items || [];
  const card = items[0];
  async function act(like) {
    setData({ items: items.slice(1) });
    try {
      const r = await api('POST', 'c/swipe', { side: 'team', postId, profileId: card.id, like });
      if (r.matched) toast(`It’s a match with ${card.displayName}! Head to the Match Room.`);
    } catch { setData({ items }); }
  }
  return (
    <div className="flex flex-col gap-3 max-w-xl">
      <div className="flex justify-between items-center">
        <p className="section-title">Hackers who fit</p>
        <button className="btn btn-ghost btn-sm" onClick={async () => { if (confirm('Close this post? No new matches will come in.')) { await api('POST', `c/posts/${postId}/close`, {}); onClose(); } }}>Close post</button>
      </div>
      {error && <Notice tone="warn">{error}</Notice>}
      {!data && !error && <p className="text-muted text-[13px]">Loading…</p>}
      {data && !card && <Empty icon="users" title="No more hackers right now">New people join every day. Check back later.</Empty>}
      {card && (
        <ProfileCard p={card} fit={card.fit} actions={<>
          <ReportButton targetType="profile" targetId={card.id} onDone={() => setData({ items: items.slice(1) })} />
          <span className="flex-1" />
          <button className="btn" onClick={() => act(false)}><Icon name="x" size={15} />Pass</button>
          <button className="btn btn-primary" onClick={() => act(true)}><Icon name="check" size={15} />Interested</button>
        </>} />
      )}
    </div>
  );
}

function LikedYou() {
  const { data } = useCommunity('liked-me');
  if (!data) return <p className="text-muted text-[13px]">Loading…</p>;
  if (data.locked) {
    return (
      <div className="card p-6 text-center max-w-lg">
        <p className="text-4xl font-bold mono">{data.count}</p>
        <p className="font-semibold mt-1">{data.count === 1 ? 'person or team likes you' : 'people and teams like you'}</p>
        <p className="text-[13px] text-muted mt-2">See exactly who, and like them back instantly, with Pro. Join Founding Teams on Home to unlock it.</p>
      </div>
    );
  }
  if (!data.items.length) return <Empty icon="sparkle" title="No pending likes">When someone likes you first, they show up here.</Empty>;
  return (
    <div className="flex flex-col gap-3 max-w-xl">
      <p className="text-[13px] text-muted">Like them back in the deck (Find a team / Find teammates) to open a Match Room.</p>
      {data.items.map((it, i) => it.kind === 'team'
        ? <div key={i} className="card p-4"><p className="font-semibold">{it.post.teamName}</p><p className="text-[13px] text-muted">for {it.post.hackathonName}</p></div>
        : <ProfileCard key={i} p={it.profile} compact />)}
    </div>
  );
}
