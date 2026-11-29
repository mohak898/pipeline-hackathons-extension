/**
 * Builds the downloadable Chrome extension:
 *   ../ (extension sources)  →  public/downloads/pipeline-extension.zip
 *
 * - Bundles + minifies the service worker, popup and content scripts
 *   (esbuild), so the zip is small and not a copy of the source tree.
 * - Only extension files go in: never dashboard/, tests or docs.
 * - Writes public/downloads/extension.json (version, size, build time),
 *   which the /download page reads.
 *
 * Run: npm run build:extension   (also runs before `npm run build`)
 * Skips gracefully when the extension sources aren't present (e.g. a host
 * that only checks out dashboard/), keeping the committed zip.
 */
import { build, transform } from 'esbuild';
import { zipSync, strToU8 } from 'fflate';
import { promises as fs, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const out = path.resolve(here, '..', 'public', 'downloads');

if (!existsSync(path.join(root, 'manifest.json'))) {
  console.log('[build-extension] extension sources not found next to dashboard/ — keeping the committed zip.');
  process.exit(0);
}

const manifest = JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
const files = {};
const add = (name, data) => { files[name] = typeof data === 'string' ? strToU8(data) : data; };

async function bundle(entry, format) {
  const r = await build({
    entryPoints: [path.join(root, entry)], bundle: true, minify: true, write: false,
    format, target: 'chrome114', legalComments: 'none', charset: 'utf8',
  });
  return r.outputFiles[0].text;
}

add('manifest.json', JSON.stringify(manifest, null, 2));
add('background/service-worker.js', await bundle('background/service-worker.js', 'esm'));
add('popup/popup.js', await bundle('popup/popup.js', 'esm'));
for (const cs of ['content/network-hook.js', 'content/extractor.js']) add(cs, await bundle(cs, 'iife'));
add('popup/popup.html', await fs.readFile(path.join(root, 'popup/popup.html'), 'utf8'));
add('popup/popup.css', (await transform(await fs.readFile(path.join(root, 'popup/popup.css'), 'utf8'), { loader: 'css', minify: true })).code);
for (const icon of await fs.readdir(path.join(root, 'icons'))) {
  if (icon.endsWith('.png')) add(`icons/${icon}`, new Uint8Array(await fs.readFile(path.join(root, 'icons', icon))));
}
add('README.txt', `Pipeline — Hackathon Tracker extension v${manifest.version}

Install (Chrome, Edge, Brave):
1. Unzip this file to a folder you will keep (don't delete it later).
2. Open chrome://extensions and turn on "Developer mode" (top right).
3. Click "Load unpacked" and choose the unzipped folder.
4. Pin the extension, open it, go to Settings and paste the connection
   code from your dashboard (Settings > Chrome extension).

Updating: download the new zip, replace the folder's contents, then click
the reload icon on the extension at chrome://extensions.
`);

await fs.mkdir(out, { recursive: true });
const zip = zipSync(files, { level: 9 });
await fs.writeFile(path.join(out, 'pipeline-extension.zip'), zip);
await fs.writeFile(path.join(out, 'extension.json'), JSON.stringify({
  version: manifest.version, size: zip.length, files: Object.keys(files).length, builtAt: new Date().toISOString(),
}, null, 2));
console.log(`[build-extension] v${manifest.version}: ${Object.keys(files).length} files, ${(zip.length / 1024).toFixed(1)} KB → public/downloads/pipeline-extension.zip`);
