'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { rememberedWorkspaces } from '@/lib/client/workspace';
import { Icon } from '@/components/ui';

export default function AddClient({ link }) {
  const router = useRouter();
  const [list, setList] = useState(null);

  useEffect(() => {
    const ws = rememberedWorkspaces();
    if (ws.length === 1) {
      router.replace(`/w/${ws[0].id}/hackathons?add=1${link ? `&url=${encodeURIComponent(link)}` : ''}`);
      return;
    }
    setList(ws); // eslint-disable-line react-hooks/set-state-in-effect -- reads browser storage once on mount
  }, [link, router]);

  return (
    <main className="min-h-dvh flex items-center justify-center p-4">
      <div className="card w-full max-w-md p-6 flex flex-col gap-4">
        <div>
          <p className="section-title">Add to pipeline</p>
          <p className="font-semibold text-lg mt-1 break-all">{link || 'No link found in what you shared'}</p>
        </div>
        {list === null && <p className="text-muted text-[13px]">Opening…</p>}
        {list && list.length === 0 && (
          <p className="text-muted text-[13px]">You haven’t opened a workspace on this device yet. Open your team’s invite link or sign-in link first, then share again.</p>
        )}
        {list && list.length > 1 && (
          <>
            <p className="text-[13px] text-muted">Which workspace?</p>
            <div className="flex flex-col gap-2">
              {list.map((w) => (
                <Link key={w.id} className="card-hover rounded-[10px] border border-line px-3 py-2.5 flex items-center justify-between"
                  href={`/w/${w.id}/hackathons?add=1${link ? `&url=${encodeURIComponent(link)}` : ''}`}>
                  <span className="font-medium">{w.name}</span><Icon name="up" className="rotate-90 text-faint" />
                </Link>
              ))}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
