import ExploreClient from './ExploreClient';
import PublicNav from '@/components/public/PublicNav';
import { listFeed } from '@/lib/server/community';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Explore upcoming hackathons — Pipeline',
  description: 'Every upcoming hackathon in one place, from Devfolio, Devpost, Unstop and independent sites, sorted by the next deadline.',
};

export default async function ExplorePage() {
  const items = await listFeed({});
  return (
    <main className="min-h-dvh flex flex-col">
      <PublicNav />
      <ExploreClient initial={items} />
      <footer className="mt-auto border-t border-line">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap gap-4 text-[12px] text-faint justify-between">
          <span>Facts only. Register on each hackathon’s own site.</span>
          <span><a className="underline" href="/submit">List your hackathon</a> · <a className="underline" href="/takedown">Request removal</a></span>
        </div>
      </footer>
    </main>
  );
}
