import { notFound } from 'next/navigation';
import PublicNav from '@/components/public/PublicNav';
import { hackathonCv } from '@/lib/server/community';
import { initials, roleLabel } from '@/lib/client/format';

export const dynamic = 'force-dynamic';

async function load(handle) {
  try { return await hackathonCv(handle); } catch { return null; }
}

export async function generateMetadata({ params }) {
  const { handle } = await params;
  const cv = await load(handle);
  if (!cv) return { title: 'Profile not found — Pipeline' };
  const s = cv.stats;
  const title = `${cv.profile.displayName}: Hackathon CV`;
  const description = `${s.hackathons} hackathons · ${s.wins} wins · ${s.finals} finals · ${s.projects} shipped projects${cv.profile.college ? ` · ${cv.profile.college}` : ''}`;
  return { title, description, openGraph: { title, description, images: [`/u/${handle}/card`] }, twitter: { card: 'summary_large_image', images: [`/u/${handle}/card`] } };
}

const RESULT = { won: ['badge-green', '🏆 Won'], finalist: ['badge-amber', 'Finalist'], participated: ['', 'Shipped'], dropped: ['', 'Dropped'], none: ['', 'Shipped'] };

export default async function CvPage({ params }) {
  const { handle } = await params;
  const cv = await load(handle);
  if (!cv) notFound();
  const p = cv.profile; const s = cv.stats;
  return (
    <main className="min-h-dvh flex flex-col">
      <PublicNav />
      <section className="max-w-3xl w-full mx-auto px-4 sm:px-6 py-10 flex flex-col gap-6">
        <div className="flex items-start gap-4">
          <span className="w-16 h-16 rounded-2xl bg-surface-3 text-accent font-bold text-xl inline-flex items-center justify-center shrink-0">{initials(p.displayName)}</span>
          <div>
            <h1 className="text-3xl font-bold tracking-tight">{p.displayName}</h1>
            <p className="text-muted">@{p.handle}{p.college ? ` · ${p.college}` : ''}{p.city ? ` · ${p.city}` : ''}</p>
            {p.headline && <p className="mt-1">{p.headline}</p>}
            <div className="flex flex-wrap gap-1.5 mt-2">{p.roles.map((r) => <span key={r} className="badge">{roleLabel(r)}</span>)}</div>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {[['Hackathons', s.hackathons], ['Wins', s.wins], ['Finals', s.finals], ['Shipped', s.projects], ['People helped', s.helped]].map(([l, n]) => (
            <div key={l} className="card p-3 text-center"><p className="mono text-2xl font-bold">{n}</p><p className="text-[11.5px] text-muted">{l}</p></div>
          ))}
        </div>
        {p.prompts?.map((q) => (
          <div key={q.q} className="card p-4"><p className="text-[12px] text-muted">{q.q}</p><p className="text-[17px] font-semibold mt-1">{q.a}</p></div>
        ))}
        <div>
          <p className="section-title mb-2">Hackathons</p>
          {cv.results.length === 0 ? <p className="text-muted text-[13px]">No finished hackathons yet.</p> : (
            <div className="card divide-y divide-[var(--border)]">
              {cv.results.map((r, i) => {
                const [cls, label] = RESULT[r.result] || RESULT.participated;
                return (
                  <div key={i} className="px-4 py-3 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{r.url ? <a className="hover:underline" href={r.url} target="_blank" rel="noopener noreferrer">{r.name}</a> : r.name}</p>
                      <p className="text-[12px] text-muted">{r.project ? `Built ${r.project}` : ''}{r.endedAt ? `${r.project ? ' · ' : ''}${new Date(r.endedAt).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}` : ''}</p>
                    </div>
                    <span className={`badge ${cls}`}>{label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {cv.projects.length > 0 && (
          <div>
            <p className="section-title mb-2">Projects</p>
            <div className="grid sm:grid-cols-2 gap-2">
              {cv.projects.map((x, i) => (
                <div key={i} className="card p-4">
                  <p className="font-semibold">{x.name}</p>
                  {x.techStack.length > 0 && <p className="text-[12px] text-muted">{x.techStack.join(' · ')}</p>}
                  <p className="text-[12.5px] mt-1 flex gap-3">{x.repoUrl && <a className="text-accent underline" href={x.repoUrl} target="_blank" rel="noopener noreferrer">Code</a>}{x.demoUrl && <a className="text-accent underline" href={x.demoUrl} target="_blank" rel="noopener noreferrer">Demo</a>}</p>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-3 text-[13px]">
          {p.links?.github && <a className="text-accent underline" href={p.links.github} target="_blank" rel="noopener noreferrer">GitHub</a>}
          {p.links?.linkedin && <a className="text-accent underline" href={p.links.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn</a>}
          {p.links?.portfolio && <a className="text-accent underline" href={p.links.portfolio} target="_blank" rel="noopener noreferrer">Portfolio</a>}
        </div>
      </section>
    </main>
  );
}
