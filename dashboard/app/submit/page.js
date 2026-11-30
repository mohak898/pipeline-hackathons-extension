'use client';

import { useState } from 'react';
import PublicNav from '@/components/public/PublicNav';
import { Field } from '@/components/ui';
import { fromLocalInput } from '@/lib/client/format';

export default function SubmitPage() {
  const [f, setF] = useState({ name: '', url: '', registrationDeadline: '', startTime: '', submissionDeadline: '', endTime: '', mode: '', location: '', prize: '', organizer: '', contactEmail: '' });
  const [state, setState] = useState('');
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault(); setErr('');
    const body = { ...f };
    for (const k of ['registrationDeadline', 'startTime', 'submissionDeadline', 'endTime']) body[k] = fromLocalInput(f[k]);
    const res = await fetch('/api/public/feed-submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || 'Something went wrong'); return; }
    setState('done');
  }
  return (
    <main className="min-h-dvh flex flex-col">
      <PublicNav />
      <section className="max-w-2xl w-full mx-auto px-4 sm:px-6 py-10">
        <h1 className="text-3xl font-bold tracking-tight">List your hackathon</h1>
        <p className="text-muted mt-1 mb-6">Free. Teams discover it on Explore and register on your own page. We review each listing before it goes live.</p>
        {state === 'done' ? <div className="card p-6"><p className="font-semibold">Thanks! Your hackathon is in review.</p><p className="text-muted text-[13px] mt-1">It usually goes live within a day.</p></div> : (
          <form onSubmit={submit} className="card p-5 grid sm:grid-cols-2 gap-3">
            <Field label="Hackathon name" className="sm:col-span-2"><input className="input" required value={f.name} onChange={set('name')} /></Field>
            <Field label="Registration page link" className="sm:col-span-2"><input className="input" required value={f.url} onChange={set('url')} placeholder="https://…" /></Field>
            <Field label="Registration closes"><input type="datetime-local" className="input" value={f.registrationDeadline} onChange={set('registrationDeadline')} /></Field>
            <Field label="Hacking starts"><input type="datetime-local" className="input" value={f.startTime} onChange={set('startTime')} /></Field>
            <Field label="Submission due"><input type="datetime-local" className="input" value={f.submissionDeadline} onChange={set('submissionDeadline')} /></Field>
            <Field label="Event ends"><input type="datetime-local" className="input" value={f.endTime} onChange={set('endTime')} /></Field>
            <Field label="Mode"><select className="input" value={f.mode} onChange={set('mode')}><option value="">Choose…</option><option value="online">Online</option><option value="offline">In person</option><option value="hybrid">Hybrid</option></select></Field>
            <Field label="City / venue"><input className="input" value={f.location} onChange={set('location')} /></Field>
            <Field label="Prize pool"><input className="input" value={f.prize} onChange={set('prize')} /></Field>
            <Field label="Organiser"><input className="input" value={f.organizer} onChange={set('organizer')} /></Field>
            <Field label="Contact email (not shown publicly)" className="sm:col-span-2"><input type="email" className="input" required value={f.contactEmail} onChange={set('contactEmail')} /></Field>
            {err && <p className="text-danger text-[13px] sm:col-span-2" role="alert">{err}</p>}
            <button className="btn btn-primary w-fit">Submit for review</button>
          </form>
        )}
      </section>
    </main>
  );
}
