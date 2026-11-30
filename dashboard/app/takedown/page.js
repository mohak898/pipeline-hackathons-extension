'use client';

import { useState } from 'react';
import PublicNav from '@/components/public/PublicNav';
import { Field } from '@/components/ui';

export default function TakedownPage() {
  const [f, setF] = useState({ target: '', email: '', reason: '' });
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault(); setErr('');
    const res = await fetch('/api/public/takedown', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || 'Something went wrong'); return; }
    setDone(true);
  }
  return (
    <main className="min-h-dvh flex flex-col">
      <PublicNav />
      <section className="max-w-xl w-full mx-auto px-4 sm:px-6 py-10">
        <h1 className="text-3xl font-bold tracking-tight">Correction or removal</h1>
        <p className="text-muted mt-1 mb-6">Organisers and platforms can ask us to correct or remove a listing. We list public facts only and act on requests quickly, usually within 24 hours.</p>
        {done ? <div className="card p-6"><p className="font-semibold">Request received.</p><p className="text-muted text-[13px] mt-1">We’ll review it and reply by email.</p></div> : (
          <form onSubmit={submit} className="card p-5 flex flex-col gap-3">
            <Field label="Link to the listing (or the hackathon)"><input className="input" required value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} placeholder="https://…/h/…" /></Field>
            <Field label="Your email"><input type="email" className="input" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="What should we change or remove, and why?"><textarea className="input min-h-[110px]" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
            {err && <p className="text-danger text-[13px]" role="alert">{err}</p>}
            <button className="btn btn-primary w-fit">Send request</button>
          </form>
        )}
      </section>
    </main>
  );
}
