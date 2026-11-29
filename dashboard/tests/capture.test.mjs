import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
process.env.STORAGE = 'memory';
process.env.ADMIN_TOKEN = 'owner-secret-123';
const { handle } = await import('../lib/server/router.js');
const { getDb } = await import('../lib/server/db.js');
const { runReminders } = await import('../lib/server/notify.js');

async function call(method, path, body, headers = {}) {
  const req = new Request('http://localhost/api/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const res = await handle(req, path.split('?')[0].split('/').filter(Boolean));
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}

test('platform-id dedup, remote rules, health telemetry, admin auth', async () => {
  const c = await call('POST', 'workspaces', { name: 'T', leaderName: 'A' });
  const ws = c.data.workspaceId;
  const dev = (await call('POST', `w/${ws}/devices`, {}, { cookie: c.cookie })).data;
  const auth = { authorization: `Bearer ${dev.token}` };

  // Same Unstop event, URL slug changed between visits but platform id is stable
  const r = await call('POST', 'ext/hackathons', { items: [
    { name: 'Code Clash', url: 'https://unstop.com/hackathons/code-clash-iit-1111111', extId: 'unstop:998877' },
    { name: 'Code Clash 2.0 (renamed)', url: 'https://unstop.com/o/totally-new-slug-2222222', extId: 'unstop:998877' },
  ] }, auth);
  assert.deepEqual(r.data.results.map((x) => x.created), [true, false]);

  // Rules: default empty, admin can set, extension can read
  assert.equal((await call('GET', 'ext/rules', null, auth)).data.version, 0);
  assert.equal((await call('PUT', 'admin/rules', { platforms: {} })).status, 401);
  assert.equal((await call('PUT', 'admin/rules', { platforms: { unstop: { name: ['bad key!'] } } }, { authorization: 'Bearer owner-secret-123' })).status, 400);
  assert.equal((await call('PUT', 'admin/rules', { platforms: { evil: {} } }, { authorization: 'Bearer owner-secret-123' })).status, 400);
  const put = await call('PUT', 'admin/rules', { platforms: { unstop: { regEnd: ['regn_close_ts', 'end_regn_dt'] } } }, { authorization: 'Bearer owner-secret-123' });
  assert.equal(put.status, 200);
  const got = (await call('GET', 'ext/rules', null, auth)).data;
  assert.equal(got.version, 1);
  assert.deepEqual(got.platforms.unstop.regEnd, ['regn_close_ts', 'end_regn_dt']);
  assert.equal((await call('GET', 'ext/rules')).status, 401, 'rules need a device token');

  // Health: anonymous counters, junk dropped, ids stripped
  await call('POST', 'ext/health', { events: [
    { platform: 'unstop', outcome: 'partial', missing: ['regEnd'], keys: ['title', 'id', '<script>'], apiPath: '/api/public/opportunity/1234567' },
    { platform: 'unstop', outcome: 'partial', missing: ['regEnd'] },
    { platform: 'hacker.com', outcome: 'ok' },
  ] }, auth);
  const rows = (await call('GET', 'admin/health', null, { authorization: 'Bearer owner-secret-123' })).data.rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].count, 2);
  assert.deepEqual(rows[0].lastMissing, ['regEnd']);
});

test('reminders really POST to the webhook (end to end)', async () => {
  const got = [];
  const server = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { got.push(JSON.parse(b)); res.end('ok'); }); });
  await new Promise((r) => server.listen(0, r));
  const hook = `http://127.0.0.1:${server.address().port}/hook`;
  const db = getDb();
  const ws = { id: 'wsR', name: 'R', plan: 'pro', settings: { webhookUrl: hook, reminderOffsets: [24] } };
  await db.put('workspaces', ws);
  await db.put('members', { id: 'm1', workspaceId: 'wsR', name: 'Asha' });
  await db.put('hackathons', { id: 'h1', workspaceId: 'wsR', name: 'HackX', stage: 'shortlisted', registrationDeadline: new Date(Date.now() + 5 * 3600e3).toISOString(), registrations: {} });
  const r1 = await runReminders();
  const r2 = await runReminders();
  server.close();
  assert.equal(r1.find((x) => x.workspace === 'wsR').sent, 1);
  assert.equal(got.length, 1, 'second run must not resend');
  assert.match(got[0].content, /HackX/);
  assert.match(got[0].content, /Asha/);
  assert.equal(r2.find((x) => x.workspace === 'wsR'), undefined);
});
