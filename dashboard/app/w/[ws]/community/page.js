'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useWorkspace } from '@/lib/client/workspace';
import { Segmented, Spinner } from '@/components/ui';
import { useCommunity, Notice } from '@/components/community/shared';
import ProfileTab from '@/components/community/ProfileTab';
import FinderTab from '@/components/community/FinderTab';
import MatchRoomTab from '@/components/community/MatchRoomTab';
import HelpTab from '@/components/community/HelpTab';
import CollegesTab from '@/components/community/CollegesTab';

const TABS = [
  { value: 'finder', label: 'Team finder' }, { value: 'room', label: 'Match Room' }, { value: 'help', label: 'Help' },
  { value: 'colleges', label: 'Colleges' }, { value: 'profile', label: 'Profile' },
];

export default function CommunityPage() {
  const params = useSearchParams();
  const { me } = useWorkspace();
  const { data, error, reload } = useCommunity('overview');
  const [tab, setTab] = useState(() => params.get('tab') || 'finder');
  if (me.scope) return <Notice>You joined this team for one hackathon, so the Community features live in your own workspace.</Notice>;
  if (error) return <Notice tone="warn">{error}</Notice>;
  if (!data) return <Spinner label="Loading community…" />;
  const current = !data.profile && tab !== 'colleges' ? 'profile' : tab;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Community</h1>
          <p className="text-muted text-[13px]">Find teammates, get unstuck, and celebrate what your college ships.</p>
        </div>
        <div className="scroll-x max-w-full"><Segmented value={current} onChange={setTab} options={TABS} /></div>
      </div>
      {!data.profile && current === 'profile' && tab !== 'profile' && <Notice>Start with your profile. It powers the team finder, help requests and your Hackathon CV.</Notice>}
      {current === 'profile' && <ProfileTab overview={data} reload={reload} />}
      {current === 'finder' && <FinderTab overview={data} reload={reload} />}
      {current === 'room' && <MatchRoomTab />}
      {current === 'help' && <HelpTab overview={data} />}
      {current === 'colleges' && <CollegesTab overview={data} reload={reload} />}
    </div>
  );
}
