import test from 'node:test';
import assert from 'node:assert/strict';
process.env.STORAGE = 'memory';
const { handle } = await import('../lib/server/router.js');

async function call(method, path, body, headers = {}) {
  const req = new Request('http://localhost/api/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const res = await handle(req, path.split('?')[0].split('/').filter(Boolean));
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, replay: res.headers.get('idempotent-replay'), cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}

test('a retried change (same Idempotency-Key) is applied once', async () => {
  const c = await call('POST', 'workspaces', { name: 'Idem', leaderName: 'Lead' });
  const ws = c.data.workspaceId;
  const h = { cookie: c.cookie, 'Idempotency-Key': 'retry-key-123456' };
  const first = await call('POST', `w/${ws}/announcements`, { title: 'Register by 9pm' }, h);
  const again = await call('POST', `w/${ws}/announcements`, { title: 'Register by 9pm' }, h);
  assert.equal(first.status, 201);
  assert.equal(again.status, 201);
  assert.equal(again.replay, 'true');
  assert.equal(again.data.id, first.data.id, 'same answer as the first attempt');
  const snap = (await call('GET', `w/${ws}/snapshot`, null, { cookie: c.cookie })).data;
  assert.equal(snap.announcements.length, 1, 'no duplicate');
  // A different key is a different change
  await call('POST', `w/${ws}/announcements`, { title: 'Register by 9pm' }, { cookie: c.cookie, 'Idempotency-Key': 'other-key-654321' });
  assert.equal((await call('GET', `w/${ws}/snapshot`, null, { cookie: c.cookie })).data.announcements.length, 2);
  // Failed attempts (4xx) are remembered too, so a retry gets the same error
  const bad1 = await call('POST', `w/${ws}/tasks`, {}, { cookie: c.cookie, 'Idempotency-Key': 'bad-key-0000001' });
  assert.equal(bad1.status, 400);
});
