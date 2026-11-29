import Link from 'next/link';
import info from '@/public/downloads/extension.json';
import { Icon } from '@/components/ui';

export const metadata = {
  title: 'Get the extension — Pipeline',
  description: 'Install the Pipeline Chrome extension to capture hackathons from Devfolio, Devpost, Unstop and any website automatically.',
};

const STEPS = [
  ['Download and unzip', 'Unzip it into a folder you’ll keep, like Documents/pipeline-extension. Chrome loads it from there, so don’t delete it.'],
  ['Open chrome://extensions', 'Paste chrome://extensions into the address bar (Edge: edge://extensions, Brave: brave://extensions) and switch on Developer mode, top right.'],
  ['Load unpacked', 'Click “Load unpacked” and choose the unzipped folder. Pin Pipeline from the puzzle-piece menu so it’s one click away.'],
  ['Connect your workspace', 'In the dashboard go to Settings → Chrome extension → Create connection code, then paste it into the extension’s Settings tab.'],
];

export default function DownloadPage() {
  const kb = Math.round(info.size / 1024);
  return (
    <main className="min-h-dvh flex flex-col">
      <nav className="border-b border-line">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 font-semibold">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-48.png" alt="" width={26} height={26} className="rounded-md" />
            Pipeline
          </Link>
          <Link href="/" className="btn btn-sm btn-ghost">Open dashboard</Link>
        </div>
      </nav>

      <section className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <span className="badge badge-blue mb-4">Optional · for whoever browses hackathons</span>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">Capture hackathons while you browse</h1>
        <p className="text-muted text-base sm:text-lg mt-3 max-w-2xl">
          Open a hackathon on Devfolio, Devpost or Unstop and it lands in your team’s pipeline with its deadlines, without duplicates. On any other site, one click adds it.
        </p>

        <div className="card p-5 mt-8 flex flex-wrap items-center gap-4">
          <span className="w-12 h-12 rounded-xl bg-surface-3 text-accent inline-flex items-center justify-center"><Icon name="puzzle" size={24} /></span>
          <div className="flex-1 min-w-[200px]">
            <p className="font-semibold">Pipeline extension v{info.version}</p>
            <p className="text-[13px] text-muted">Chrome, Edge, Brave · {kb} KB · updated {new Date(info.builtAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p>
          </div>
          <a className="btn btn-primary h-10 px-5" href="/downloads/pipeline-extension.zip" download>
            <Icon name="archive" size={15} />Download .zip
          </a>
        </div>

        <div className="card p-4 mt-4 text-[13.5px] flex gap-3 items-start">
          <Icon name="users" className="text-accent mt-0.5" />
          <p><b>Teammates don’t need it.</b> <span className="text-muted">One person with the extension is enough. Everyone else joins your workspace with the invite link and can add hackathons from any link right inside the dashboard, on laptop or phone.</span></p>
        </div>

        <h2 className="section-title mt-12 mb-4">Install in 2 minutes</h2>
        <ol className="grid sm:grid-cols-2 gap-3">
          {STEPS.map(([title, body], i) => (
            <li key={title} className="card p-4 flex gap-3">
              <span className="w-7 h-7 shrink-0 rounded-full bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-accent font-bold text-[13px] inline-flex items-center justify-center">{i + 1}</span>
              <div>
                <p className="font-semibold">{title}</p>
                <p className="text-[13px] text-muted mt-0.5">{body}</p>
              </div>
            </li>
          ))}
        </ol>

        <h2 className="section-title mt-12 mb-4">Questions</h2>
        <div className="flex flex-col gap-2">
          {[
            ['Why isn’t it on the Chrome Web Store yet?', 'It will be. Until then, loading it yourself takes about two minutes and works the same way.'],
            ['What does it read?', 'Only hackathon pages on Devfolio, Devpost and Unstop, using the data those pages already load. On other sites it does nothing until you click “Add this page”. It never sends your browsing anywhere else.'],
            ['How do I update?', 'Download the new zip, replace the folder’s contents, then click the reload icon on Pipeline at chrome://extensions. Your connection and captures are kept.'],
            ['Something isn’t captured right?', 'Open the extension → Settings → Capture diagnostics → Copy report, and send it to us. It contains page paths and field names only.'],
          ].map(([q, a]) => (
            <details key={q} className="card p-4">
              <summary className="font-medium cursor-pointer">{q}</summary>
              <p className="text-[13px] text-muted mt-2">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </main>
  );
}
