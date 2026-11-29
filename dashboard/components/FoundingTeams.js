'use client';

import { useState } from 'react';
import { useWorkspace } from '@/lib/client/workspace';
import { Field, Icon, Modal } from '@/components/ui';
import { PRO_FEATURES } from '@/lib/shared/plan';

const PRICES = [['0', '₹0, wouldn’t pay'], ['99', '₹99'], ['199', '₹199'], ['499', '₹499'], ['999', '₹999+']];
const WANTS = ['Unlimited active hackathons', 'Discord / Slack reminders', 'Calendar sync', 'Team finder', 'Hacker profile / CV', 'AI idea & pitch help', 'College community'];

/** Home-page card + form. Hidden for paid teams; becomes a thank-you once joined. */
export function FoundingTeamsCard() {
  const { snap } = useWorkspace();
  const [open, setOpen] = useState(false);
  const plan = snap.workspace.plan;
  if (plan?.id === 'pro' || plan?.id === 'founding') return null;
  const joined = snap.workspace.waitlist;
  return (
    <section className="card p-4 sm:p-5 relative overflow-hidden">
      <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]" aria-hidden="true" />
      <div className="relative flex flex-wrap items-center gap-4">
        <div className="flex-1 min-w-[240px]">
          <p className="section-title text-accent">Founding Teams</p>
          {joined ? (
            <>
              <p className="font-semibold mt-1">You’re on the list 🎉</p>
              <p className="text-muted text-[13px]">We’ll reach out before Pro launches. Founding Teams get Pro free for 2 months, then 50% off for life.</p>
            </>
          ) : (
            <>
              <p className="font-semibold mt-1">Pipeline Pro is coming. Lock in founding perks.</p>
              <p className="text-muted text-[13px]">Pro free for your first 2 months, then 50% off for life. Takes 20 seconds, no payment now.</p>
            </>
          )}
        </div>
        <button className={`btn ${joined ? '' : 'btn-primary'}`} onClick={() => setOpen(true)}>{joined ? 'Update answers' : 'Join Founding Teams'}</button>
      </div>
      {open && <FoundingForm onClose={() => setOpen(false)} />}
    </section>
  );
}

function FoundingForm({ onClose }) {
  const { snap, api, toast } = useWorkspace();
  const [f, setF] = useState({ price: '', teamSize: snap.members.length || 1, perSemester: '', college: '', wants: [], note: '' });
  const [busy, setBusy] = useState(false);
  const toggle = (w) => setF((x) => ({ ...x, wants: x.wants.includes(w) ? x.wants.filter((y) => y !== w) : [...x.wants, w] }));
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api('POST', 'waitlist', f);
      if (!r.queued) toast('Welcome to Founding Teams!');
      onClose();
    } catch { /* toast */ }
    setBusy(false);
  }
  return (
    <Modal open onClose={onClose} title="Join Founding Teams" footer={<>
      <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" form="ft-form" disabled={busy || !f.price}>{busy ? 'Saving…' : 'Join'}</button></>}>
      <form id="ft-form" onSubmit={submit} className="flex flex-col gap-4">
        <div>
          <span className="label">What would your team honestly pay per month for Pro?</span>
          <div className="flex flex-wrap gap-2">
            {PRICES.map(([v, l]) => (
              <button type="button" key={v} onClick={() => setF({ ...f, price: v })} aria-pressed={f.price === v}
                className={`btn btn-sm ${f.price === v ? 'btn-primary' : ''}`}>{l}</button>
            ))}
          </div>
          <p className="text-[12px] text-faint mt-1.5">Per team, not per person. There’s no wrong answer: this decides the price.</p>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Team size"><input className="input" type="number" min={1} max={50} value={f.teamSize} onChange={(e) => setF({ ...f, teamSize: e.target.value })} /></Field>
          <Field label="Hackathons per semester">
            <select className="input" value={f.perSemester} onChange={(e) => setF({ ...f, perSemester: e.target.value })}>
              <option value="">Choose…</option><option>1</option><option>2–3</option><option>4–6</option><option>7+</option>
            </select>
          </Field>
        </div>
        <Field label="College / organisation (optional)"><input className="input" value={f.college} onChange={(e) => setF({ ...f, college: e.target.value })} /></Field>
        <div>
          <span className="label">What would make Pro worth it?</span>
          <div className="flex flex-wrap gap-2">
            {WANTS.map((w) => (
              <button type="button" key={w} onClick={() => toggle(w)} aria-pressed={f.wants.includes(w)} className={`badge cursor-pointer ${f.wants.includes(w) ? 'badge-green' : ''}`}>{w}</button>
            ))}
          </div>
        </div>
        <Field label="Anything else? (optional)"><textarea className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="What’s missing, what annoys you, what you’d love…" /></Field>
      </form>
    </Modal>
  );
}

/** Small "Pro" lock shown next to gated settings. */
export function ProBadge() {
  return <span className="badge badge-violet ml-2 align-middle"><Icon name="sparkle" size={11} />Pro</span>;
}

/** Settings card: current plan, trial status, what Free/Pro include. */
export function PlanCard() {
  const { snap } = useWorkspace();
  const plan = snap.workspace.plan;
  const active = snap.hackathons.filter((h) => !h.archived && ['shortlisted', 'registered', 'building'].includes(h.stage)).length;
  return (
    <section id="plan" className="card p-5 scroll-mt-6">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold">Plan</p>
        <span className={`badge ${plan.isPro ? 'badge-violet' : ''}`}>{plan.label}</span>
        {plan.id === 'trial' && <span className="text-[12.5px] text-muted">{plan.daysLeft} day{plan.daysLeft === 1 ? '' : 's'} left</span>}
      </div>
      <p className="text-muted text-[13px] mt-1 mb-4">
        {plan.id === 'trial' && 'Every new workspace gets the full Pro experience for 14 days. After that, the core stays free forever.'}
        {plan.id === 'free' && `Free plan: everything your team needs to never miss a deadline, with up to 3 active hackathons (${active}/3 in use). Archive or finish one to free a slot.`}
        {plan.isPro && plan.id !== 'trial' && 'Thanks for backing Pipeline. Everything is unlocked.'}
      </p>
      <div className="grid sm:grid-cols-2 gap-3 text-[13px]">
        <div className="rounded-[12px] border border-line p-3">
          <p className="font-semibold mb-1.5">Free, forever</p>
          <ul className="text-muted flex flex-col gap-1">
            <li>✓ Unlimited teammates</li><li>✓ Board, registrations, ideas, projects, tasks, chat</li>
            <li>✓ Action center + desktop alerts</li><li>✓ Extension capture, any-link import</li>
            <li>✓ Offline mode + backups</li><li>· Up to 3 active hackathons</li>
          </ul>
        </div>
        <div className="rounded-[12px] border border-line p-3">
          <p className="font-semibold mb-1.5">Pro</p>
          <ul className="text-muted flex flex-col gap-1">
            {Object.values(PRO_FEATURES).map((t) => <li key={t}>✓ {t}</li>)}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** Banner shown when the trial ends within 3 days (Home). */
export function TrialNotice() {
  const { snap } = useWorkspace();
  const plan = snap.workspace.plan;
  if (plan.id !== 'trial' || plan.daysLeft > 3) return null;
  return (
    <div className="card urgency-soon px-4 py-3 text-[13px] flex flex-wrap items-center gap-3">
      <span className="flex-1 min-w-[220px]"><b>Your Pro trial ends in {plan.daysLeft} day{plan.daysLeft === 1 ? '' : 's'}.</b> <span className="text-muted">After that: max 3 active hackathons; Discord reminders, calendar sync and the public timeline pause. Join Founding Teams to keep them.</span></span>
    </div>
  );
}
