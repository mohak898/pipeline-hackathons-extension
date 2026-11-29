'use client';

/**
 * "Panic kit": the whole workspace as readable Markdown + re-importable JSON,
 * built in the browser from the cached snapshot, so it works offline too.
 */
import { STAGES, hackathonDeadlines } from '@/lib/shared/model';

const fmt = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export function workspaceMarkdown(snap) {
  const m = Object.fromEntries(snap.members.map((x) => [x.id, x.name]));
  const L = [];
  L.push(`# ${snap.workspace.name} — workspace export`, '', `Exported ${fmt(new Date().toISOString())}. Members: ${snap.members.map((x) => `${x.name} (${x.role})`).join(', ')}.`, '');
  L.push('## Upcoming deadlines', '');
  const all = snap.hackathons.filter((h) => !h.archived).flatMap((h) => hackathonDeadlines(h).map((d) => ({ ...d, name: h.name })))
    .filter((d) => new Date(d.at) > new Date()).sort((a, b) => new Date(a.at) - new Date(b.at));
  if (!all.length) L.push('_None._');
  for (const d of all) L.push(`- **${fmt(d.at)}**: ${d.label}, ${d.name}`);
  L.push('');
  for (const st of STAGES) {
    const list = snap.hackathons.filter((h) => h.stage === st.id && !h.archived);
    if (!list.length) continue;
    L.push(`## Hackathons: ${st.label}`, '');
    for (const h of list) {
      L.push(`### ${h.name}`, '');
      if (h.url) L.push(`- Link: ${h.url}`);
      for (const d of hackathonDeadlines(h)) L.push(`- ${d.label}: ${fmt(d.at)}`);
      const regs = snap.members.map((x) => `${x.name} ${h.registrations?.[x.id] ? '✅' : '❌'}`).join(', ');
      L.push(`- Registered: ${regs}`);
      if (h.notes) L.push('', h.notes);
      const tasks = snap.tasks.filter((t) => t.hackathonId === h.id && !t.projectId);
      if (tasks.length) { L.push('', '**Tasks**'); for (const t of tasks) L.push(`- [${t.status === 'done' ? 'x' : ' '}] ${t.title}${t.assigneeId ? ` (${m[t.assigneeId] || '?'})` : ''}${t.dueAt ? `, due ${fmt(t.dueAt)}` : ''}`); }
      const ideas = snap.ideas.filter((i) => i.hackathonId === h.id);
      if (ideas.length) { L.push('', '**Ideas**'); for (const i of ideas) L.push(`- ${i.title} (${i.votes?.length || 0} votes, ${i.status})`); }
      L.push('');
    }
  }
  if (snap.projects.length) {
    L.push('## Projects', '');
    for (const p of snap.projects) {
      L.push(`### ${p.name} [${p.status}]`, '');
      for (const [k, label] of [['repoUrl', 'Repo'], ['demoUrl', 'Demo'], ['pitchUrl', 'Pitch']]) if (p[k]) L.push(`- ${label}: ${p[k]}`);
      if (p.description) L.push('', p.description);
      const tasks = snap.tasks.filter((t) => t.projectId === p.id);
      if (tasks.length) { L.push('', '**Tasks**'); for (const t of tasks) L.push(`- [${t.status === 'done' ? 'x' : ' '}] ${t.title}${t.assigneeId ? ` (${m[t.assigneeId] || '?'})` : ''}`); }
      const msgs = snap.messages.filter((x) => x.threadType === 'project' && x.threadId === p.id);
      if (msgs.length) { L.push('', '**Discussion**'); for (const x of msgs) L.push(`- ${m[x.authorId] || '?'}: ${x.body.replace(/\n/g, ' ')}`); }
      L.push('');
    }
  }
  const chat = snap.messages.filter((x) => x.threadType === 'general');
  if (chat.length) { L.push('## Team chat', ''); for (const x of chat) L.push(`- ${fmt(x.createdAt)}, ${m[x.authorId] || '?'}: ${x.body.replace(/\n/g, ' ')}`); }
  return L.join('\n');
}

export function download(filename, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function exportPanicKit(snap) {
  const slug = snap.workspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';
  const day = new Date().toISOString().slice(0, 10);
  download(`${slug}-${day}.md`, workspaceMarkdown(snap), 'text/markdown');
  setTimeout(() => download(`${slug}-${day}.json`, JSON.stringify(snap, null, 2), 'application/json'), 400);
}
