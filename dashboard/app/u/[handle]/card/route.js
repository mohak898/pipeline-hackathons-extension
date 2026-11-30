import { ImageResponse } from 'next/og';
import { hackathonCv } from '@/lib/server/community';
import { roleLabel } from '@/lib/client/format';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 1200×630 share card for LinkedIn/X: name, college and the numbers. */
export async function GET(_req, { params }) {
  const { handle } = await params;
  let cv;
  try { cv = await hackathonCv(handle); } catch { return new Response('Not found', { status: 404 }); }
  const p = cv.profile; const s = cv.stats;
  const stat = (n, l) => (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', marginRight: 64 }}>
      <div style={{ fontSize: 88, fontWeight: 800, color: '#22c55e', lineHeight: 1 }}>{String(n)}</div>
      <div style={{ fontSize: 28, color: '#9aa2b1', marginTop: 8 }}>{l}</div>
    </div>
  );
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#0b0d10', padding: 72, color: '#e7e9ee', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 28, color: '#9aa2b1', letterSpacing: 4 }}>HACKATHON CV</div>
          <div style={{ fontSize: 72, fontWeight: 800, marginTop: 12 }}>{p.displayName}</div>
          <div style={{ fontSize: 32, color: '#9aa2b1', marginTop: 8 }}>{[`@${p.handle}`, p.college].filter(Boolean).join('  ·  ')}</div>
        </div>
        <div style={{ display: 'flex' }}>
          {stat(s.hackathons, 'hackathons')}
          {stat(s.wins, 'wins')}
          {stat(s.finals, 'finals')}
          {stat(s.projects, 'shipped')}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 26, color: '#6b7383' }}>
          <div style={{ display: 'flex' }}>{(p.roles || []).slice(0, 4).map(roleLabel).join('  ·  ')}</div>
          <div style={{ display: 'flex' }}>made with Pipeline</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
