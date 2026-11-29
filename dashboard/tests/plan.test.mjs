import test from 'node:test';
import assert from 'node:assert/strict';
process.env.STORAGE = 'memory';
process.env.ADMIN_TOKEN = 'owner-secret-123';
const { handle } = await import('../lib/server/router.js');
const { getDb } = await import('../lib/server/db.js');
const { effectivePlan } = await import('../lib/shared/plan.js');

async function call(method, path, body, headers = {}) {
  const req = new Request('http://localhost/api/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const res = await handle(req, path.split('?')[0].split('/').filter(Boolean));
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const ADMIN = { authorization: 'Bearer owner-secret-123' };

test('effectivePlan: reverse trial, legacy workspaces, paid plans', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  assert.equal(effectivePlan({ createdAt: '2026-11-25T00:00:00Z' }, now).id, 'trial', 'legacy workspace gets a trial from creation');
  assert.equal(effectivePlan({ createdAt: '2026-11-25T00:00:00Z' }, now).daysLeft, 8);
  assert.equal(effectivePlan({ createdAt: '2026-10-01T00:00:00Z' }, now).id, 'free');
  assert.equal(effectivePlan({ plan: 'founding', createdAt: '2020-01-01' }, now).isPro, true);
});

test('free limits are enforced on the server; owner can grant plans', async () => {
  const c = await call('POST', 'workspaces', { name: 'Free team', leaderName: 'A' });
  const ws = c.data.workspaceId; const ck = { cookie: c.cookie };
  let snap = (await call('GET', `w/${ws}/snapshot`, null, ck)).data;
  assert.equal(snap.workspace.plan.id, 'trial');
  assert.equal(snap.workspace.plan.daysLeft, 14);

  // Expire the trial
  await getDb().patch('workspaces', ws, { trialEndsAt: new Date(Date.now() - 1000).toISOString() });
  for (const n of [1, 2, 3]) assert.equal((await call('POST', `w/${ws}/hackathons`, { name: `Hack ${n}` }, ck)).status, 201);
  const fourth = await call('POST', `w/${ws}/hackathons`, { name: 'Hack 4' }, ck);
  assert.equal(fourth.status, 402);
  assert.match(fourth.data.error, /3 active hackathons/);
  // Inbox items don't count; promoting one past the limit is blocked
  const inbox = (await call('POST', `w/${ws}/hackathons`, { name: 'Inbox one', stage: 'discovered' }, ck)).data.hackathon;
  assert.equal((await call('PATCH', `w/${ws}/hackathons/${inbox.id}`, { stage: 'shortlisted' }, ck)).status, 402);
  // Archiving one frees a slot
  snap = (await call('GET', `w/${ws}/snapshot`, null, ck)).data;
  await call('PATCH', `w/${ws}/hackathons/${snap.hackathons[0].id}`, { archived: true }, ck);
  assert.equal((await call('PATCH', `w/${ws}/hackathons/${inbox.id}`, { stage: 'shortlisted' }, ck)).status, 200);
  // Pro-only features
  assert.equal((await call('PATCH', `w/${ws}/workspace`, { settings: { webhookUrl: 'https://discord.com/api/webhooks/1/x' } }, ck)).status, 402);
  assert.equal((await call('PATCH', `w/${ws}/workspace`, { publicShare: true }, ck)).status, 402);
  assert.equal((await call('GET', `cal/${ws}/${snap.workspace.calendarKey}.ics`)).status, 402);

  // Waitlist
  assert.equal((await call('POST', `w/${ws}/waitlist`, { price: 'lots' }, ck)).status, 400);
  assert.equal((await call('POST', `w/${ws}/waitlist`, { price: '199', teamSize: 4, wants: ['Discord reminders'] }, ck)).status, 201);
  snap = (await call('GET', `w/${ws}/snapshot`, null, ck)).data;
  assert.equal(snap.workspace.waitlist.price, '199');

  // Owner sees it and grants Founding
  assert.equal((await call('GET', 'admin/workspaces')).status, 401);
  const list = (await call('GET', 'admin/workspaces', null, ADMIN)).data.workspaces;
  const row = list.find((w) => w.id === ws);
  assert.equal(row.waitlist.price, '199');
  assert.equal(row.plan.id, 'free');
  assert.equal((await call('PATCH', `admin/workspaces/${ws}`, { plan: 'gold' }, ADMIN)).status, 400);
  assert.equal((await call('PATCH', `admin/workspaces/${ws}`, { plan: 'founding' }, ADMIN)).data.id, 'founding');
  assert.equal((await call('POST', `w/${ws}/hackathons`, { name: 'Hack 5' }, ck)).status, 201, 'limit lifted');
  assert.equal((await call('PATCH', `w/${ws}/workspace`, { publicShare: true }, ck)).status, 200);
  // Extend a trial
  const t = (await call('PATCH', `admin/workspaces/${ws}`, { extendTrialDays: 7 }, ADMIN)).data;
  assert.equal(t.id, 'trial');
});
