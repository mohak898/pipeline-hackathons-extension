/**
 * Whole-database backups, encrypted before they leave the server.
 *
 * GET /api/cron/backup (Bearer CRON_SECRET) returns an encrypted, gzipped
 * JSON snapshot of every collection. The GitHub Action
 * `.github/workflows/backup.yml` calls it nightly and keeps the file as a
 * workflow artifact (free, 30-day retention). The repo is public, so the
 * file MUST be unreadable without BACKUP_KEY, which only lives in Vercel
 * and your password manager.
 *
 * Restore: `node scripts/restore-backup.mjs <file> <BACKUP_KEY>` (dry run),
 * add `--apply` to write into the configured STORAGE.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { getDb } from './db.js';
import { HttpError } from './service.js';

export const COLLECTIONS = [
  'workspaces', 'members', 'sessions', 'loginLinks', 'devices', 'hackathons', 'projects', 'tasks', 'ideas',
  'messages', 'announcements', 'activity', 'sentReminders', 'waitlist', 'captureHealth', 'config', 'telegramLinks',
  'profiles', 'teamPosts', 'likes', 'offers', 'helpRequests', 'helpReplies', 'feedItems', 'feedLog', 'takedowns', 'reports',
];

function keyFrom(secret, salt) {
  if (!secret || secret.length < 16) throw new HttpError(503, 'Backups are disabled: set BACKUP_KEY (16+ chars) on the server');
  return scryptSync(secret, salt, 32);
}

export async function dumpAll() {
  const db = getDb();
  const out = {};
  for (const c of COLLECTIONS) out[c] = await db.find(c, {});
  return { version: 1, createdAt: new Date().toISOString(), collections: out };
}

export function encryptBackup(obj, secret = process.env.BACKUP_KEY) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret, salt), iv);
  const data = Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(obj)))), cipher.final()]);
  return {
    format: 'hpt-backup', v: 1, alg: 'aes-256-gcm+scrypt+gzip', createdAt: obj.createdAt,
    salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

export function decryptBackup(file, secret) {
  if (file?.format !== 'hpt-backup') throw new Error('Not a Pipeline backup file');
  const salt = Buffer.from(file.salt, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret, salt), Buffer.from(file.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(file.tag, 'base64'));
  const plain = Buffer.concat([decipher.update(Buffer.from(file.data, 'base64')), decipher.final()]);
  return JSON.parse(gunzipSync(plain).toString('utf8'));
}

export async function restoreAll(dump) {
  const db = getDb();
  let n = 0;
  for (const [c, docs] of Object.entries(dump.collections || {})) {
    if (!COLLECTIONS.includes(c)) continue;
    for (const d of docs) { if (d?.id) { await db.put(c, d); n += 1; } }
  }
  return n;
}

/** Storage round-trip for the health check. */
export async function probeStorage() {
  const db = getDb();
  const at = new Date().toISOString();
  await db.put('config', { id: 'health-probe', at });
  const back = await db.get('config', 'health-probe');
  return back?.at === at;
}
