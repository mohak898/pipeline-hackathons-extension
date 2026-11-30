import Link from 'next/link';
import { notFound } from 'next/navigation';
import PublicNav from '@/components/public/PublicNav';
import { Countdown, Icon, PlatformBadge } from '@/components/ui';
import { feedItem } from '@/lib/server/community';
import { PLATFORM_META } from '@/lib/client/format';

export const dynamic = 'force-dynamic';

async function load(slug) {
  try { return await feedItem(slug); } catch { return null; }
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const x = await load(slug);
  if (!x) return { title: 'Hackathon not found — Pipeline' };
  const when = x.registrationDeadline ? `Registration closes ${new Date(x.registrationDeadline).toDateString()}` : '';
  return {
    title: `${x.name}: deadlines, dates and registration — Pipeline`,
    description: [when, x.mode && `${x.mode} hackathon`, x.location].filter(Boolean).join(' · ') || `${x.name} hackathon dates and deadlines.`,
  };
}

const ROWS = [['registrationDeadline', 'Registration closes'], ['startTime', 'Hacking starts'], ['submissionDeadline', 'Submission due'], ['endTime', 'Event ends']];

export default async function HackathonPublicPage({ params }) {
  const { slug } = await params;
  const x = await load(slug);
  if (!x) notFound();
  const platform = PLATFORM_META[x.platform]?.label || 'the official site';
  const fmt = (iso) => new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) + ' IST';
  return (
    <main className="min-h-dvh flex flex-col">
      <PublicNav />
      <section className="max-w-3xl w-full mx-auto px-4 sm:px-6 py-10 flex flex-col gap-6">
        <div className="flex items-start gap-4">
          <PlatformBadge platform={x.platform} size={52} />
          <div>
            <h1 className="text-3xl font-bold tracking-tight">{x.name}</h1>
            <p className="text-muted mt-1">{[x.mode && (x.mode === 'offline' ? 'In person' : x.mode), x.location, x.prize && `Prizes: ${x.prize}`].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          {ROWS.filter(([k]) => x[k]).map(([k, label]) => (
            <div key={k} className={`card p-4 ${new Date(x[k]) < new Date() ? 'opacity-55' : ''}`}>
              <p className="text-[12.5px] text-muted">{label}</p>
              <p className="font-semibold">{fmt(x[k])}</p>
              {new Date(x[k]) > new Date() && <Countdown at={x[k]} className="text-[13px]" />}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {x.url && <a className="btn btn-primary h-10 px-5" href={x.url} target="_blank" rel="noopener noreferrer"><Icon name="external" size={15} />Register on {platform}</a>}
          {x.url && <Link className="btn h-10" href={`/add?url=${encodeURIComponent(x.url)}`}><Icon name="plus" size={15} />Add to my team’s pipeline</Link>}
        </div>
        <p className="text-[12px] text-faint">
          Pipeline lists public facts only and isn’t affiliated with {platform}. Dates can change, so always check the official page.
          Organiser? <Link className="underline" href="/takedown">Request a correction or removal</Link>.
        </p>
      </section>
    </main>
  );
}
