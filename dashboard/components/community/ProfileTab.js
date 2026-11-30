'use client';

import { useState } from 'react';
import { useWorkspace } from '@/lib/client/workspace';
import { CopyButton, Field, Icon } from '@/components/ui';
import { useOrigin } from '@/lib/client/hooks';
import { ProfileCard } from './shared';
import { roleLabel } from '@/lib/client/format';

export default function ProfileTab({ overview, reload }) {
  const { api, toast, me } = useWorkspace();
  const origin = useOrigin();
  const p = overview.profile;
  const [f, setF] = useState(() => ({
    handle: p?.handle || '', displayName: p?.displayName || me.name, headline: p?.headline || '', college: p?.college || '', city: p?.city || '',
    roles: p?.roles || [], skills: (p?.skills || []).join(', '), goal: p?.goal || 'learn', availability: p?.availability || '',
    prompts: p?.prompts?.length ? p.prompts : [{ q: overview.prompts[0], a: '' }],
    github: p?.links?.github || '', linkedin: p?.links?.linkedin || '', portfolio: p?.links?.portfolio || '',
    isAdult: !!p?.isAdult, lookingForTeam: !!p?.lookingForTeam, isPublic: !!p?.isPublic,
  }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const toggleRole = (r) => setF((x) => ({ ...x, roles: x.roles.includes(r) ? x.roles.filter((y) => y !== r) : x.roles.length >= 4 ? x.roles : [...x.roles, r] }));

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('PUT', 'c/profile', {
        ...f, links: { github: f.github, linkedin: f.linkedin, portfolio: f.portfolio },
        prompts: f.prompts.filter((x) => x.a.trim()),
      });
      toast('Profile saved');
      reload();
    } catch { /* toast */ }
    setBusy(false);
  }

  const cvUrl = p?.handle ? `${origin}/u/${p.handle}` : '';
  const preview = { ...f, links: { github: f.github, linkedin: f.linkedin, portfolio: f.portfolio }, skills: f.skills.split(',').map((x) => x.trim()).filter(Boolean), prompts: f.prompts.filter((x) => x.a.trim()) };

  return (
    <div className="grid lg:grid-cols-[1fr_380px] gap-6 items-start">
      <form onSubmit={save} className="card p-5 flex flex-col gap-4">
        <div>
          <p className="font-semibold">Your hacker profile</p>
          <p className="text-[13px] text-muted">No photos, on purpose. Teams pick you for what you build, not how you look.</p>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Handle" hint="Your public link: /u/handle"><input className="input" required value={f.handle} onChange={set('handle')} placeholder="riya_ml" /></Field>
          <Field label="Display name"><input className="input" required value={f.displayName} onChange={set('displayName')} /></Field>
          <Field label="Headline" className="sm:col-span-2"><input className="input" maxLength={120} value={f.headline} onChange={set('headline')} placeholder="ML engineer who ships demos judges remember" /></Field>
          <Field label="College / organisation"><input className="input" value={f.college} onChange={set('college')} placeholder="IIT Delhi" /></Field>
          <Field label="City"><input className="input" value={f.city} onChange={set('city')} placeholder="Delhi" /></Field>
        </div>
        <div>
          <span className="label">Roles (up to 4)</span>
          <div className="flex flex-wrap gap-2">
            {overview.roles.map((r) => (
              <button type="button" key={r} aria-pressed={f.roles.includes(r)} onClick={() => toggleRole(r)} className={`badge cursor-pointer ${f.roles.includes(r) ? 'badge-green' : ''}`}>{roleLabel(r)}</button>
            ))}
          </div>
        </div>
        <Field label="Skills" hint="Comma separated"><input className="input" value={f.skills} onChange={set('skills')} placeholder="python, pytorch, next.js" /></Field>
        <div className="flex flex-col gap-3">
          <span className="label">Prompts (up to 3). These are what teams read first.</span>
          {f.prompts.map((q, i) => (
            <div key={i} className="rounded-[12px] border border-line p-3 flex flex-col gap-2">
              <div className="flex gap-2">
                <select className="input" value={q.q} onChange={(e) => setF({ ...f, prompts: f.prompts.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)) })}>
                  {overview.prompts.map((t) => <option key={t}>{t}</option>)}
                </select>
                <button type="button" className="btn btn-ghost btn-icon" aria-label="Remove prompt" onClick={() => setF({ ...f, prompts: f.prompts.filter((_, j) => j !== i) })}><Icon name="x" size={14} /></button>
              </div>
              <textarea className="input min-h-[60px]" maxLength={300} value={q.a} onChange={(e) => setF({ ...f, prompts: f.prompts.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)) })} placeholder="Your answer…" />
            </div>
          ))}
          {f.prompts.length < 3 && <button type="button" className="btn btn-sm w-fit" onClick={() => setF({ ...f, prompts: [...f.prompts, { q: overview.prompts.find((t) => !f.prompts.some((x) => x.q === t)), a: '' }] })}><Icon name="plus" size={13} />Add a prompt</button>}
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Goal">
            <select className="input" value={f.goal} onChange={set('goal')}><option value="win">Here to win</option><option value="learn">Here to learn</option><option value="fun">Here for fun</option></select>
          </Field>
          <Field label="Availability"><input className="input" value={f.availability} onChange={set('availability')} placeholder="Weekends, online or Delhi NCR" /></Field>
          <Field label="GitHub"><input className="input" value={f.github} onChange={set('github')} placeholder="https://github.com/…" /></Field>
          <Field label="LinkedIn"><input className="input" value={f.linkedin} onChange={set('linkedin')} placeholder="https://linkedin.com/in/…" /></Field>
          <Field label="Portfolio" className="sm:col-span-2"><input className="input" value={f.portfolio} onChange={set('portfolio')} /></Field>
        </div>
        <div className="flex flex-col gap-2 text-[13px]">
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.isAdult} onChange={(e) => setF({ ...f, isAdult: e.target.checked, lookingForTeam: e.target.checked && f.lookingForTeam })} />I’m 18 or older (required for the team finder)</label>
          <label className={`flex items-center gap-2 ${f.isAdult ? '' : 'opacity-50'}`}><input type="checkbox" disabled={!f.isAdult} checked={f.lookingForTeam} onChange={(e) => setF({ ...f, lookingForTeam: e.target.checked })} />Looking for a team (show me to teams in the Match Room)</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.isPublic} onChange={(e) => setF({ ...f, isPublic: e.target.checked })} />Public Hackathon CV page (shows your finished hackathons, wins and projects)</label>
        </div>
        <button className="btn btn-primary w-fit" disabled={busy}>{busy ? 'Saving…' : p ? 'Save profile' : 'Create profile'}</button>
      </form>

      <div className="flex flex-col gap-4 lg:sticky lg:top-6">
        <p className="section-title">Preview: how teams see you</p>
        <ProfileCard p={{ ...preview, displayName: f.displayName || me.name, handle: f.handle || 'handle' }} />
        {p?.isPublic && cvUrl && (
          <div className="card p-4 flex flex-col gap-2">
            <p className="font-semibold">Your Hackathon CV</p>
            <div className="flex gap-2"><input readOnly className="input mono text-[11.5px]" value={cvUrl} /><CopyButton text={cvUrl} /></div>
            <div className="flex flex-wrap gap-2">
              <a className="btn btn-sm" href={cvUrl} target="_blank" rel="noopener noreferrer"><Icon name="external" size={13} />Open</a>
              <a className="btn btn-sm" href={`/u/${p.handle}/card`} target="_blank" rel="noopener noreferrer"><Icon name="archive" size={13} />Share image</a>
              <a className="btn btn-sm" href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(cvUrl)}`} target="_blank" rel="noopener noreferrer">Share on LinkedIn</a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
