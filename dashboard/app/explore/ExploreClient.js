'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Countdown, PlatformBadge, Segmented } from '@/components/ui';
import { fmtDate, PLATFORM_META } from '@/lib/client/format';

const LABEL = { registrationDeadline: 'Registration closes', startTime: 'Starts', submissionDeadline: 'Submission due', endTime: 'Ends' };
function nextLabel(x) {
  const t = Date.now();
  return Object.keys(LABEL).map((k) => [k, x[k]]).filter(([, v]) => v && new Date(v).getTime() > t).sort((a, b) => new Date(a[1]) - new Date(b[1]))[0];
}

export default function ExploreClient({ initial }) {
  const [q, setQ] = useState('');
  const [mode, setMode] = useState('');
  const items = useMemo(() => initial
    .filter((x) => !q || `${x.name} ${x.location || ''} ${(x.tags || []).join(' ')}`.toLowerCase().includes(q.toLowerCase()))
    .filter((x) => !mode || x.mode === mode), [initial, q, mode]);
  return (
    <section className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-10 flex flex-col gap-5">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Upcoming hackathons</h1>
        <p className="text-muted mt-1">From Devfolio, Devpost, Unstop and independent sites, sorted by what closes next. Add any of them to your team’s pipeline in one click.</p>
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <input className="input max-w-xs" placeholder="Search name, city, tag…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search hackathons" />
        <Segmented value={mode} onChange={setMode} options={[{ value: '', label: 'All' }, { value: 'online', label: 'Online' }, { value: 'offline', label: 'In person' }, { value: 'hybrid', label: 'Hybrid' }]} />
        <span className="text-[12.5px] text-faint ml-auto">{items.length} listed</span>
      </div>
      {items.length === 0 && <div className="card p-8 text-center text-muted">No upcoming hackathons match. <Link className="text-accent underline" href="/submit">List one</Link></div>}
      <div className="grid sm:grid-cols-2 gap-3">
        {items.map((x) => {
          const nl = nextLabel(x);
          return (
            <Link key={x.id} href={`/h/${x.id}`} className="card card-hover p-4 flex gap-3">
              <PlatformBadge platform={x.platform} size={40} />
              <div className="min-w-0 flex-1">
                <p className="font-semibold leading-snug">{x.name}</p>
                <p className="text-[12.5px] text-muted">{PLATFORM_META[x.platform]?.label || 'Website'}{x.mode ? ` · ${x.mode === 'offline' ? 'In person' : x.mode}` : ''}{x.location ? ` · ${x.location}` : ''}</p>
                {nl && <p className="text-[12.5px] mt-1.5">{LABEL[nl[0]]} · {fmtDate(nl[1], { weekday: false })} · <Countdown at={nl[1]} className="text-[12px]" /></p>}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
