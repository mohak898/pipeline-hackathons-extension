/**
 * Restore an encrypted backup made by /api/cron/backup.
 *
 *   node scripts/restore-backup.mjs <backup.json> <BACKUP_KEY>            # dry run: shows what's inside
 *   node scripts/restore-backup.mjs <backup.json> <BACKUP_KEY> --apply    # writes into the configured STORAGE
 *   node scripts/restore-backup.mjs <backup.json> <BACKUP_KEY> --out plain.json   # decrypt to a file
 *
 * --apply uses the same env vars as the app (STORAGE, DATA_DIR,
 * FIREBASE_SERVICE_ACCOUNT). Documents are upserted by id; nothing is deleted.
 */
import { promises as fs } from 'node:fs';
import { decryptBackup, restoreAll } from '../lib/server/backup.js';

const [file, key, ...rest] = process.argv.slice(2);
if (!file || !key) {
  console.error('Usage: node scripts/restore-backup.mjs <backup.json> <BACKUP_KEY> [--apply | --out plain.json]');
  process.exit(1);
}
let dump;
try {
  dump = decryptBackup(JSON.parse(await fs.readFile(file, 'utf8')), key);
} catch (e) {
  console.error(`Could not decrypt: ${/auth|unable|bad decrypt/i.test(e.message) ? 'wrong BACKUP_KEY or a corrupted file' : e.message}`);
  process.exit(1);
}
console.log(`Backup from ${dump.createdAt}:`);
for (const [c, docs] of Object.entries(dump.collections)) console.log(`  ${c.padEnd(16)} ${docs.length}`);
const outIdx = rest.indexOf('--out');
if (outIdx !== -1 && rest[outIdx + 1]) {
  await fs.writeFile(rest[outIdx + 1], JSON.stringify(dump, null, 2));
  console.log(`Decrypted copy written to ${rest[outIdx + 1]} (keep it private!)`);
}
if (rest.includes('--apply')) {
  const n = await restoreAll(dump);
  console.log(`Restored ${n} documents into STORAGE=${process.env.STORAGE || 'file'}.`);
} else if (outIdx === -1) {
  console.log('Dry run. Add --apply to write these into the configured storage.');
}
