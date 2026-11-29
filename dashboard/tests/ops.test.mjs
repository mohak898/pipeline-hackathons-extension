import test from 'node:test';
import assert from 'node:assert/strict';
process.env.STORAGE = 'memory';
process.env.CRON_SECRET = 'cron-secret-123';
process.env.BACKUP_KEY = 'backup-key-very-secret-123';
process.env.ADMIN_TOKEN = 'owner-secret-123';
process.env.TELEGRAM_BOT_TOKEN = '123:abc';
process.env.TELEGRAM_BOT_USERNAME = 'pipeline_test_bot';
process.env.TELEGRAM_WEBHOOK_SECRET = 'tg-secret-xyz';

// Capture outgoing Telegram API calls instead of hitting the network
const sentTg = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith('https://api.telegram.org/')) {
    sentTg.push({ method: String(url).split('/').pop(), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ ok: true, result: true }), { headers: { 'Content-Type': 'application/json' } });
  }
  return realFetch(url, init);
};

const { handle } = await import('../lib/server/router.js');
const { getDb } = await import('../lib/server/db.js');
const { decryptBackup } = await import('../lib/server/backup.js');
const { runReminders } = await import('../lib/server/notify.js');

async function call(method, path, body, headers = {}) {
  const req = new Request('http://localhost/api/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const res = await handle(req, path.split('?')[0].split('/').filter(Boolean));
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}

test('health probes storage', async () => {
  const h = await call('GET', 'health');
  assert.equal(h.status, 200);
  assert.equal(h.data.ok, true);
});

test('encrypted backup round-trip; no plaintext leaks', async () => {
  const c = await call('POST', 'workspaces', { name: 'Secret Squad', leaderName: 'Asha' });
  assert.equal((await call('GET', 'cron/backup')).status, 401);
  const b = await call('GET', 'cron/backup', null, { authorization: 'Bearer cron-secret-123' });
  assert.equal(b.status, 200);
  assert.equal(b.data.format, 'hpt-backup');
  assert.ok(!JSON.stringify(b.data).includes('Secret Squad'), 'backup must be encrypted');
  const dump = decryptBackup(b.data, 'backup-key-very-secret-123');
  assert.ok(dump.collections.workspaces.some((w) => w.id === c.data.workspaceId));
  assert.throws(() => decryptBackup(b.data, 'wrong-key-wrong-key-123'));
});

test('telegram: link a group, reminders delivered there', async () => {
  const c = await call('POST', 'workspaces', { name: 'TG Team', leaderName: 'Lead' });
  const ws = c.data.workspaceId; const ck = { cookie: c.cookie };
  const link = await call('POST', `w/${ws}/telegram`, {}, ck);
  assert.equal(link.status, 200);
  const code = link.data.url.split('startgroup=')[1];
  assert.match(link.data.url, /^https:\/\/t\.me\/pipeline_test_bot\?startgroup=/);
  // Forged update without the secret header is rejected
  assert.equal((await call('POST', 'telegram/webhook', { message: { text: `/start ${code}`, chat: { id: -100 } } })).status, 401);
  const ok = await call('POST', 'telegram/webhook', { message: { text: `/start@pipeline_test_bot ${code}`, chat: { id: -1001, title: 'Hack squad' } } }, { 'x-telegram-bot-api-secret-token': 'tg-secret-xyz' });
  assert.equal(ok.data.linked, true);
  assert.match(sentTg.at(-1).body.text, /Connected to “TG Team”/);
  // Code is single-use
  assert.equal((await call('POST', 'telegram/webhook', { message: { text: `/start ${code}`, chat: { id: -1002 } } }, { 'x-telegram-bot-api-secret-token': 'tg-secret-xyz' })).data.linked, false);
  // Reminder goes to the linked chat
  await call('POST', `w/${ws}/hackathons`, { name: 'TG Hack', registrationDeadline: new Date(Date.now() + 2 * 3600e3).toISOString() }, ck);
  const before = sentTg.length;
  await runReminders();
  const msg = sentTg.slice(before).find((x) => x.body.chat_id === -1001);
  assert.ok(msg, 'reminder sent to telegram');
  assert.match(msg.body.text, /TG Hack/);
  assert.ok(!msg.body.text.includes('**'), 'markdown stripped');
  // Members can't connect Telegram
  const snap = (await call('GET', `w/${ws}/snapshot`, null, ck)).data;
  const j = await call('POST', `join/${ws}`, { code: snap.workspace.inviteCode, name: 'Mem' });
  assert.equal((await call('POST', `w/${ws}/telegram`, {}, { cookie: j.cookie })).status, 403);
});

test('project export to the team repo (HACKATHON.md)', async () => {
  const c = await call('POST', 'workspaces', { name: 'Repo Team', leaderName: 'Lead' });
  const ws = c.data.workspaceId; const ck = { cookie: c.cookie };
  const h = (await call('POST', `w/${ws}/hackathons`, { name: 'HackRepo', submissionDeadline: '2026-12-20T10:00:00Z' }, ck)).data.hackathon;
  const p = (await call('POST', `w/${ws}/projects`, { name: 'ZK Passport', hackathonId: h.id, description: 'Private identity' }, ck)).data;
  await call('POST', `w/${ws}/tasks`, { title: 'Write circuit', projectId: p.id }, ck);
  const k = (await call('POST', `w/${ws}/projects/${p.id}/export-key`, {}, ck)).data;
  const path = new URL(k.url).pathname.replace('/api/', '');
  const md = await call('GET', path);
  assert.equal(md.status, 200);
  assert.match(md.data, /# ZK Passport/);
  assert.match(md.data, /Submission due: 2026-12-20 10:00 UTC/);
  assert.match(md.data, /- \[ \] Write circuit/);
  assert.equal((await call('GET', `export/project/${p.id}/wrongkey.md`)).status, 404);
  // Rotating the key kills the old URL
  await call('POST', `w/${ws}/projects/${p.id}/export-key`, {}, ck);
  assert.equal((await call('GET', path)).status, 404);
});
