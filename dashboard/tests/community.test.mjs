import test from 'node:test';
import assert from 'node:assert/strict';
process.env.STORAGE = 'memory';
process.env.ADMIN_TOKEN = 'owner-secret-123';
const { handle } = await import('../lib/server/router.js');
const { getDb } = await import('../lib/server/db.js');

async function call(method, path, body, headers = {}) {
  const req = new Request('http://localhost/api/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const res = await handle(req, path.split('?')[0].split('/').filter(Boolean));
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const ADMIN = { authorization: 'Bearer owner-secret-123' };
async function newTeam(name, lead) {
  const c = await call('POST', 'workspaces', { name, leaderName: lead });
  return { ws: c.data.workspaceId, ck: { cookie: c.cookie } };
}

test('profiles, Match Room, guests, CV', async () => {
  const team = await newTeam('Builders', 'Lead');
  const solo = await newTeam('Riya solo', 'Riya');
  // Profiles
  assert.equal((await call('PUT', `w/${solo.ws}/c/profile`, { handle: 'x' }, solo.ck)).status, 400);
  const prof = await call('PUT', `w/${solo.ws}/c/profile`, {
    handle: 'riya_ml', displayName: 'Riya', college: 'IIT Delhi', roles: ['ml / ai', 'backend'], skills: 'python, pytorch',
    prompts: [{ q: 'My hackathon superpower is…', a: 'Shipping models at 3am' }], isAdult: true, lookingForTeam: true, isPublic: true,
  }, solo.ck);
  assert.equal(prof.status, 200);
  assert.equal((await call('PUT', `w/${team.ws}/c/profile`, { handle: 'riya_ml' }, team.ck)).status, 400, 'handle unique');
  await call('PUT', `w/${team.ws}/c/profile`, { handle: 'lead_dev', college: 'IIT Delhi', roles: ['frontend'], isAdult: true }, team.ck);

  // Team posts seats for its hackathon
  const h = (await call('POST', `w/${team.ws}/hackathons`, { name: 'ETHIndia', url: 'https://ethindia.devfolio.co', registrationDeadline: new Date(Date.now() + 5 * 864e5).toISOString() }, team.ck)).data.hackathon;
  await call('POST', `w/${team.ws}/hackathons`, { name: 'Secret other hack', registrationDeadline: new Date(Date.now() + 9 * 864e5).toISOString() }, team.ck);
  await call('POST', `w/${team.ws}/messages`, { body: 'private team chatter' }, team.ck);
  const post = (await call('POST', `w/${team.ws}/c/posts`, { hackathonId: h.id, seats: [{ role: 'ml / ai', count: 1 }], pitch: 'ZK + ML' }, team.ck)).data;

  // Decks
  const deck = (await call('GET', `w/${solo.ws}/c/deck`, null, solo.ck)).data.items;
  assert.equal(deck.length, 1);
  assert.equal(deck[0].fit, 1);
  const hackers = (await call('GET', `w/${team.ws}/c/posts/${post.id}/deck`, null, team.ck)).data.items;
  assert.equal(hackers.length, 1);
  assert.equal(hackers[0].handle, 'riya_ml');
  assert.equal(hackers[0].memberId, undefined, 'no internal ids leak');

  // Swipes → mutual → offer
  assert.equal((await call('POST', `w/${solo.ws}/c/swipe`, { side: 'hacker', postId: post.id }, solo.ck)).data.matched, false);
  const liked = (await call('GET', `w/${team.ws}/c/liked-me`, null, team.ck)).data;
  assert.equal(liked.count, 1);
  assert.equal(liked.locked, false, 'trial = Pro: can see who liked');
  const m = (await call('POST', `w/${team.ws}/c/swipe`, { side: 'team', postId: post.id, profileId: prof.data.id }, team.ck)).data;
  assert.equal(m.matched, true);
  const offerId = m.offerId;

  // Capped intro chat
  for (let i = 0; i < 10; i += 1) assert.equal((await call('POST', `w/${solo.ws}/c/offers/${offerId}/message`, { body: `hi ${i}` }, solo.ck)).status, 200);
  assert.equal((await call('POST', `w/${solo.ws}/c/offers/${offerId}/message`, { body: 'one more' }, solo.ck)).status, 400);
  // Outsider can't touch the offer
  const out = await newTeam('Outsider', 'O');
  assert.equal((await call('POST', `w/${out.ws}/c/offers/${offerId}/accept`, {}, out.ck)).status, 403);

  // Both accept → joined as a guest scoped to ETHIndia
  assert.equal((await call('POST', `w/${team.ws}/c/offers/${offerId}/accept`, {}, team.ck)).data.waitingFor, 'hacker');
  assert.equal((await call('POST', `w/${solo.ws}/c/offers/${offerId}/accept`, {}, solo.ck)).data.status, 'joined');
  const mine = (await call('GET', `w/${solo.ws}/c/offers`, null, solo.ck)).data.items[0];
  assert.equal(mine.status, 'joined');
  assert.ok(mine.joinCode);
  const login = await call('POST', 'login', { code: mine.joinCode });
  assert.equal(login.data.workspaceId, team.ws);
  const guest = { cookie: login.cookie };
  const gsnap = (await call('GET', `w/${team.ws}/snapshot`, null, guest)).data;
  assert.deepEqual(gsnap.hackathons.map((x) => x.name), ['ETHIndia'], 'guest sees only the hackathon they joined');
  assert.equal(gsnap.messages.length, 0, 'no general chat');
  assert.equal(gsnap.activity.length, 0);
  assert.equal((await call('POST', `w/${team.ws}/hackathons`, { name: 'Nope' }, guest)).status, 403);
  assert.equal((await call('POST', `w/${team.ws}/messages`, { body: 'hi all' }, guest)).status, 403);
  assert.equal((await call('POST', `w/${team.ws}/messages`, { threadType: 'hackathon', threadId: h.id, body: 'hi team' }, guest)).status, 201);
  // Seat filled → post closed
  assert.equal((await getDb().get('teamPosts', post.id)).open, false);
  // Lead promotes the guest
  const lsnap = (await call('GET', `w/${team.ws}/snapshot`, null, team.ck)).data;
  const g = lsnap.members.find((x) => x.scope);
  await call('PATCH', `w/${team.ws}/members/${g.id}`, { scope: null }, team.ck);
  assert.equal((await call('GET', `w/${team.ws}/snapshot`, null, guest)).data.hackathons.length, 2);

  // Public CV includes the hackathon after submission
  await call('PATCH', `w/${team.ws}/hackathons/${h.id}`, { stage: 'done', result: 'won' }, team.ck);
  const cv = (await call('GET', 'public/cv/riya_ml')).data;
  assert.equal(cv.stats.wins, 1);
  assert.equal(cv.results[0].name, 'ETHIndia');
  assert.equal((await call('GET', 'public/cv/lead_dev')).status, 404, 'private by default');
});

test('free limits: likes per day, cross-college help', async () => {
  const t = await newTeam('Free team', 'F');
  await getDb().patch('workspaces', t.ws, { plan: 'free' });
  await call('PUT', `w/${t.ws}/c/profile`, { handle: 'free_one', college: 'NIT Trichy', roles: ['design'], isAdult: true, lookingForTeam: true }, t.ck);
  // Seed 25 open posts from another team
  const other = await newTeam('Poster', 'P');
  const h = (await call('POST', `w/${other.ws}/hackathons`, { name: 'Big Hack', registrationDeadline: new Date(Date.now() + 864e5 * 3).toISOString() }, other.ck)).data.hackathon;
  const posts = [];
  for (let i = 0; i < 21; i += 1) posts.push((await call('POST', `w/${other.ws}/c/posts`, { hackathonId: h.id, seats: [{ role: 'design', count: 1 }] }, other.ck)).data.id);
  for (let i = 0; i < 20; i += 1) assert.equal((await call('POST', `w/${t.ws}/c/swipe`, { side: 'hacker', postId: posts[i] }, t.ck)).status, 200);
  assert.equal((await call('POST', `w/${t.ws}/c/swipe`, { side: 'hacker', postId: posts[20] }, t.ck)).status, 402);
  assert.equal((await call('POST', `w/${t.ws}/c/swipe`, { side: 'hacker', postId: posts[20], like: false }, t.ck)).status, 200, 'passing is always free');
  assert.equal((await call('GET', `w/${t.ws}/c/liked-me`, null, t.ck)).data.locked, true);
  // Help: own college unlimited, 3 cross-college a month
  for (let i = 0; i < 5; i += 1) assert.equal((await call('POST', `w/${t.ws}/c/help`, { title: `Local ${i}` }, t.ck)).status, 200);
  for (let i = 0; i < 3; i += 1) assert.equal((await call('POST', `w/${t.ws}/c/help`, { title: `Global ${i}`, scope: 'global' }, t.ck)).status, 200);
  assert.equal((await call('POST', `w/${t.ws}/c/help`, { title: 'Global 4', scope: 'global' }, t.ck)).status, 402);
});

test('help answers build karma; college board; public feed + moderation', async () => {
  const a = await newTeam('Asker', 'A'); const b = await newTeam('Helper', 'B');
  await call('PUT', `w/${a.ws}/c/profile`, { handle: 'asker1', college: 'BITS Pilani' }, a.ck);
  await call('PUT', `w/${b.ws}/c/profile`, { handle: 'helper1', college: 'IIIT Hyderabad', isPublic: true }, b.ck);
  const r = (await call('POST', `w/${a.ws}/c/help`, { title: 'Stuck on Solidity reentrancy', scope: 'global' }, a.ck)).data;
  assert.equal((await call('GET', `w/${b.ws}/c/help?scope=global`, null, b.ck)).data.items.some((x) => x.id === r.id), true);
  assert.equal((await call('GET', `w/${b.ws}/c/help?scope=college`, null, b.ck)).data.items.some((x) => x.id === r.id), false, 'other college does not see it locally');
  const rep = (await call('POST', `w/${b.ws}/c/help/${r.id}/replies`, { body: 'Use checks-effects-interactions' }, b.ck)).data;
  assert.equal((await call('POST', `w/${b.ws}/c/replies/${rep.id}/helpful`, {}, b.ck)).status, 403, 'only the asker marks helpful');
  await call('POST', `w/${a.ws}/c/replies/${rep.id}/helpful`, {}, a.ck);
  assert.equal((await call('GET', 'public/cv/helper1')).data.stats.helped, 1);

  // College board: opt-in only, celebrates shipping
  await call('PATCH', `w/${b.ws}/c/board-settings`, { college: 'IIIT Hyderabad', showOnBoard: true }, b.ck);
  const hh = (await call('POST', `w/${b.ws}/hackathons`, { name: 'ShipIt', registrationDeadline: new Date(Date.now() + 864e5).toISOString() }, b.ck)).data.hackathon;
  await call('PATCH', `w/${b.ws}/hackathons/${hh.id}`, { stage: 'submitted' }, b.ck);
  const board = (await call('GET', `w/${b.ws}/c/colleges`, null, b.ck)).data;
  assert.equal(board.top[0].college, 'IIIT Hyderabad');
  assert.equal(board.top[0].firstShips, 1);
  assert.equal(board.mine.inTop, true);
  assert.equal((await call('GET', `w/${a.ws}/c/colleges`, null, a.ck)).data.top.some((x) => x.college === 'BITS Pilani'), false, 'not opted in');

  // Feed: publish facts, dedupe, no workspace data
  const fh = (await call('POST', `w/${a.ws}/hackathons`, { name: 'Smart India Hackathon', url: 'https://unstop.com/hackathons/sih-2026-1234567', registrationDeadline: new Date(Date.now() + 4 * 864e5).toISOString(), notes: 'our secret plan' }, a.ck)).data.hackathon;
  const pub = (await call('POST', `w/${a.ws}/c/publish/${fh.id}`, {}, a.ck)).data;
  assert.equal(pub.created, true);
  const again = await call('POST', `w/${b.ws}/hackathons`, { name: 'SIH 2026', url: 'https://unstop.com/o/sih-2026-new-slug-1234567', registrationDeadline: new Date(Date.now() + 4 * 864e5).toISOString() }, b.ck);
  assert.equal((await call('POST', `w/${b.ws}/c/publish/${again.data.hackathon.id}`, {}, b.ck)).data.created, false, 'same event merges');
  const feed = (await call('GET', 'public/feed')).data.items;
  assert.equal(feed.length, 1);
  const s = JSON.stringify(feed);
  assert.ok(!s.includes('secret plan') && !s.includes(a.ws) && !s.includes('registrations'), 'facts only');
  assert.equal((await call('GET', `public/feed/${feed[0].id}`)).data.name, 'Smart India Hackathon');

  // Organizer submission waits for approval; takedown + moderation
  assert.equal((await call('POST', 'public/feed-submit', { name: 'OrgHack', url: 'https://orghack.dev', startTime: new Date(Date.now() + 7 * 864e5).toISOString() })).status, 400, 'email required');
  const sub = (await call('POST', 'public/feed-submit', { name: 'OrgHack', url: 'https://orghack.dev', startTime: new Date(Date.now() + 7 * 864e5).toISOString(), contactEmail: 'org@orghack.dev' })).data;
  assert.equal(sub.status, 'pending');
  assert.equal((await call('GET', 'public/feed')).data.items.length, 1);
  assert.equal((await call('GET', 'admin/moderation')).status, 401);
  const q = (await call('GET', 'admin/moderation', null, ADMIN)).data;
  assert.equal(q.pendingFeed.length, 1);
  await call('POST', 'admin/moderate', { kind: 'feed', id: sub.id, action: 'live' }, ADMIN);
  assert.equal((await call('GET', 'public/feed')).data.items.length, 2);
  assert.equal((await call('POST', 'public/takedown', { target: `/h/${sub.id}`, email: 'legal@platform.com', reason: 'ours' })).status, 201);
  const tq = (await call('GET', 'admin/moderation', null, ADMIN)).data.takedowns[0];
  await call('POST', 'admin/moderate', { kind: 'takedown', id: tq.id, action: 'hide', feedId: sub.id }, ADMIN);
  assert.equal((await call('GET', `public/feed/${sub.id}`)).status, 404);

  // Report hides for the reporter; owner can remove
  const r2 = (await call('POST', `w/${a.ws}/c/help`, { title: 'spam spam', scope: 'global' }, a.ck)).data;
  await call('POST', `w/${b.ws}/c/report`, { targetType: 'help', targetId: r2.id, reason: 'spam' }, b.ck);
  assert.equal((await call('GET', `w/${b.ws}/c/help?scope=global`, null, b.ck)).data.items.some((x) => x.id === r2.id), false);
  const rep2 = (await call('GET', 'admin/moderation', null, ADMIN)).data.reports[0];
  await call('POST', 'admin/moderate', { kind: 'report', id: rep2.id, action: 'remove' }, ADMIN);
  assert.equal((await call('GET', `w/${a.ws}/c/help?scope=global`, null, a.ck)).data.items.some((x) => x.id === r2.id), false);
});

test('backups include community data; deleting a workspace removes its community content', async () => {
  const { COLLECTIONS } = await import('../lib/server/backup.js');
  for (const c of ['profiles', 'teamPosts', 'offers', 'helpRequests', 'feedItems']) assert.ok(COLLECTIONS.includes(c), c);
  const t = await newTeam('Temp', 'T');
  await call('PUT', `w/${t.ws}/c/profile`, { handle: 'temp_user', college: 'X' }, t.ck);
  await call('POST', `w/${t.ws}/c/help`, { title: 'temp q' }, t.ck);
  await call('DELETE', `w/${t.ws}/workspace`, null, t.ck);
  assert.equal((await getDb().find('profiles', { workspaceId: t.ws })).length, 0);
  assert.equal((await getDb().find('helpRequests', { workspaceId: t.ws })).length, 0);
});
