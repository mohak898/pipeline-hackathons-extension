'use client';

import { useState } from 'react';
import { useWorkspace } from '@/lib/client/workspace';
import { Empty, Field, Icon, Modal, RichText, Segmented, TimeAgo } from '@/components/ui';
import { ReportButton, useCommunity, Notice } from './shared';

export default function HelpTab({ overview }) {
  const [scope, setScope] = useState('college');
  const [asking, setAsking] = useState(false);
  const [openId, setOpenId] = useState(null);
  const { data, error, reload } = useCommunity(`help?scope=${scope}`, [scope]);
  if (!overview.profile) return <Notice>Create your profile first (Profile tab) so people know who’s asking or answering.</Notice>;
  return (
    <div className="flex flex-col gap-4 max-w-3xl">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={scope} onChange={setScope} options={[{ value: 'college', label: overview.profile.college ? `My college` : 'My college (set in profile)' }, { value: 'global', label: 'All colleges' }]} />
        <span className="flex-1" />
        <button className="btn btn-primary" onClick={() => setAsking(true)}><Icon name="plus" size={14} />Ask for help</button>
      </div>
      <p className="text-[12.5px] text-muted">Stuck on a bug, an API, a pitch? Ask other hackers. Answering is always free, and helpful answers show on your Hackathon CV.</p>
      {error && <Notice tone="warn">{error}</Notice>}
      {data && data.items.length === 0 && <Empty icon="chat" title="No requests here yet">Be the first to ask, or switch to All colleges.</Empty>}
      {(data?.items || []).map((r) => (
        <button key={r.id} onClick={() => setOpenId(r.id)} className="card card-hover p-4 text-left">
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <p className="font-semibold">{r.title}</p>
              <p className="text-[12.5px] text-muted mt-0.5">{r.authorName} · {r.college} · <TimeAgo at={r.createdAt} /></p>
              {r.tags?.length > 0 && <div className="flex flex-wrap gap-1.5 mt-2">{r.tags.map((t) => <span key={t} className="badge">#{t}</span>)}</div>}
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              {r.status === 'solved' ? <span className="badge badge-green">Solved</span> : <span className="badge">{r.replies} repl{r.replies === 1 ? 'y' : 'ies'}</span>}
              {r.scope === 'global' && <span className="badge badge-blue">All colleges</span>}
              {r.boostedUntil > new Date().toISOString() && <span className="badge badge-violet">Boosted</span>}
            </div>
          </div>
        </button>
      ))}
      {asking && <AskModal overview={overview} onClose={() => { setAsking(false); reload(); }} />}
      {openId && <Thread id={openId} onClose={() => { setOpenId(null); reload(); }} />}
    </div>
  );
}

function AskModal({ overview, onClose }) {
  const { api, toast } = useWorkspace();
  const [f, setF] = useState({ title: '', body: '', tags: '', scope: 'college', boost: false });
  async function submit(e) {
    e.preventDefault();
    try { const r = await api('POST', 'c/help', f); if (r?.id) toast('Posted'); onClose(); } catch { /* toast */ }
  }
  return (
    <Modal open onClose={onClose} title="Ask for help" footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="ask-form">Post</button></>}>
      <form id="ask-form" onSubmit={submit} className="flex flex-col gap-3">
        <Field label="What do you need?"><input className="input" required maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Firebase auth works locally but not on Vercel" /></Field>
        <Field label="Details"><textarea className="input min-h-[110px]" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="What you tried, error messages, links…" /></Field>
        <Field label="Tags" hint="Comma separated"><input className="input" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} placeholder="firebase, nextjs" /></Field>
        <Field label="Who can see it">
          <select className="input" value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}>
            <option value="college">My college ({overview.profile.college || 'set it in your profile'}), unlimited</option>
            <option value="global">All colleges{overview.isPro ? '' : ` (${overview.free.globalHelpPerMonth} a month on Free)`}</option>
          </select>
        </Field>
        {overview.isPro && <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={f.boost} onChange={(e) => setF({ ...f, boost: e.target.checked })} />Boost to the top for 48 hours (Pro)</label>}
      </form>
    </Modal>
  );
}

function Thread({ id, onClose }) {
  const { api, toast } = useWorkspace();
  const { data, reload } = useCommunity(`help/${id}`, [id]);
  const [text, setText] = useState('');
  async function reply(e) {
    e.preventDefault();
    if (!text.trim()) return;
    try { await api('POST', `c/help/${id}/replies`, { body: text }); setText(''); reload(); } catch { /* toast */ }
  }
  const r = data?.request;
  return (
    <Modal open wide onClose={onClose} title={r?.title || 'Help request'}>
      {!data ? <p className="text-muted">Loading…</p> : (
        <div className="flex flex-col gap-4">
          <div>
            <p className="text-[12.5px] text-muted">{r.authorName} (@{r.authorHandle}) · {r.college} · <TimeAgo at={r.createdAt} /></p>
            {r.body && <RichText text={r.body} className="text-[14px] mt-2" />}
          </div>
          <div className="flex flex-col gap-2">
            {data.replies.map((x) => (
              <div key={x.id} className={`rounded-[12px] p-3 ${x.isHelpful ? 'border border-accent bg-[color-mix(in_srgb,var(--accent)_8%,transparent)]' : 'bg-surface-2'}`}>
                <p className="text-[12px] text-muted">{x.authorName} · {x.college} · <TimeAgo at={x.createdAt} />{x.isHelpful && <span className="badge badge-green ml-2">Helpful</span>}</p>
                <RichText text={x.body} className="text-[13.5px] mt-1" />
                {data.isMine && !x.isHelpful && <button className="btn btn-sm mt-2" onClick={async () => { await api('POST', `c/replies/${x.id}/helpful`, {}); toast('Marked helpful. Thanks for crediting them!'); reload(); }}><Icon name="check" size={13} />This solved it</button>}
              </div>
            ))}
            {data.replies.length === 0 && <p className="text-[13px] text-muted">No replies yet.</p>}
          </div>
          <form onSubmit={reply} className="flex flex-col gap-2">
            <textarea className="input min-h-[80px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="Share what worked for you…" />
            <div className="flex justify-between">
              {!data.isMine ? <ReportButton targetType="help" targetId={id} onDone={onClose} /> : <span />}
              <button className="btn btn-primary" disabled={!text.trim()}>Reply</button>
            </div>
          </form>
        </div>
      )}
    </Modal>
  );
}
