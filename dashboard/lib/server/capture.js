/**
 * Capture resilience: server-controlled field mappings + anonymous
 * capture-health telemetry from the extension.
 *
 * Platforms (Unstop, Devfolio, Devpost…) change their URLs, UI and API
 * shapes often. Instead of shipping a new extension for every change, the
 * product owner edits the field mappings on /admin and every connected
 * extension picks them up at its next sync. Only DATA crosses the wire
 * (lists of JSON field names) — never code, which MV3 forbids.
 *
 * Health events carry no personal data: platform, outcome, the API path with
 * ids stripped, which fields were missing and the key NAMES of the best
 * candidate object (never values).
 */
import { getDb } from './db.js';
import { HttpError, safeEqual } from './service.js';

export const RULE_PLATFORMS = ['devfolio', 'devpost', 'unstop'];
export const RULE_FIELDS = ['name', 'slug', 'id', 'start', 'end', 'regEnd', 'subEnd', 'nested'];
const FIELD_RE = /^[A-Za-z0-9_$.-]{1,60}$/;
const OUTCOMES = ['ok', 'partial', 'nomatch', 'nocandidate', 'error'];
const RULES_ID = 'ext-rules';

/** The current overrides `{ version, updatedAt, platforms: { unstop: { name: [...] } } }`. */
export async function getExtRules() {
  const doc = await getDb().get('config', RULES_ID);
  return doc ? { version: doc.version, updatedAt: doc.updatedAt, platforms: doc.platforms } : { version: 0, updatedAt: null, platforms: {} };
}

/** Validate + store overrides. Throws 400 with a precise reason. */
export async function setExtRules(body) {
  const platforms = body?.platforms;
  if (!platforms || typeof platforms !== 'object' || Array.isArray(platforms)) throw new HttpError(400, '`platforms` must be an object');
  const clean = {};
  for (const [p, fields] of Object.entries(platforms)) {
    if (!RULE_PLATFORMS.includes(p)) throw new HttpError(400, `Unknown platform “${p}” (allowed: ${RULE_PLATFORMS.join(', ')})`);
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new HttpError(400, `${p} must be an object of field lists`);
    clean[p] = {};
    for (const [f, list] of Object.entries(fields)) {
      if (!RULE_FIELDS.includes(f)) throw new HttpError(400, `Unknown field “${p}.${f}” (allowed: ${RULE_FIELDS.join(', ')})`);
      if (!Array.isArray(list) || list.length > 40 || !list.every((k) => typeof k === 'string' && FIELD_RE.test(k))) {
        throw new HttpError(400, `${p}.${f} must be a list of up to 40 JSON key names`);
      }
      clean[p][f] = [...new Set(list)];
    }
  }
  const prev = await getExtRules();
  const doc = { id: RULES_ID, version: (prev.version || 0) + 1, updatedAt: new Date().toISOString(), platforms: clean };
  await getDb().put('config', doc);
  return { version: doc.version, updatedAt: doc.updatedAt, platforms: clean };
}

function cleanList(v, max = 30) {
  return (Array.isArray(v) ? v : []).filter((k) => typeof k === 'string' && FIELD_RE.test(k)).slice(0, max);
}

/** Aggregate a batch of health events into per-day counters. */
export async function recordHealth(events) {
  const db = getDb();
  const day = new Date().toISOString().slice(0, 10);
  let stored = 0;
  for (const ev of (Array.isArray(events) ? events : []).slice(0, 50)) {
    const platform = String(ev?.platform || '');
    const outcome = String(ev?.outcome || '');
    if (!RULE_PLATFORMS.includes(platform) || !OUTCOMES.includes(outcome)) continue;
    const id = `${day}:${platform}:${outcome}`;
    const cur = await db.get('captureHealth', id);
    const apiPath = String(ev.apiPath || '').replace(/\d{3,}/g, ':id').replace(/[^\w/:.-]/g, '').slice(0, 120);
    await db.put('captureHealth', {
      id, day, platform, outcome,
      count: (cur?.count || 0) + 1,
      lastAt: new Date().toISOString(),
      rulesVersion: Number(ev.rulesVersion) || 0,
      lastApiPath: apiPath || cur?.lastApiPath || null,
      lastMissing: cleanList(ev.missing, 10),
      lastKeys: cleanList(ev.keys, 40),
    });
    stored += 1;
  }
  return { stored };
}

/** Last `days` of health rows, newest first. */
export async function healthReport(days = 14) {
  const rows = await getDb().find('captureHealth', {});
  const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  return rows.filter((r) => r.day >= since).sort((a, b) => (b.day + b.platform + b.outcome).localeCompare(a.day + a.platform + a.outcome));
}

/** Owner-only endpoints: `Authorization: Bearer $ADMIN_TOKEN`. Disabled when unset. */
export function assertAdmin(req) {
  const secret = process.env.ADMIN_TOKEN;
  const given = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!secret || secret.length < 12) throw new HttpError(403, 'Admin is disabled — set ADMIN_TOKEN (12+ chars) on the server');
  if (!given || !safeEqual(secret, given)) throw new HttpError(401, 'Wrong admin token');
}
