import Link from 'next/link';

export default function PublicNav({ right = null }) {
  return (
    <nav className="border-b border-line">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
        <Link href="/" className="flex items-center gap-2.5 font-semibold">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-48.png" alt="" width={26} height={26} className="rounded-md" />
          Pipeline
        </Link>
        <div className="flex items-center gap-1.5">
          <Link href="/explore" className="btn btn-ghost btn-sm">Explore</Link>
          {right || <Link href="/" className="btn btn-sm">Open dashboard</Link>}
        </div>
      </div>
    </nav>
  );
}
