/**
 * Community layer: hacker profiles + Hackathon CV, the Match Room team
 * finder, help requests, college activity boards and the public discovery
 * feed. Everything here is reached through a workspace session
 * (/api/w/:ws/c/...) or the public endpoints (/api/public/...).
 *
 * Privacy rules (non-negotiable):
 *  - Nothing a workspace tracks is public unless someone explicitly
 *    publishes it. The public feed only holds hackathon FACTS (name, dates,
 *    link) and never who is tracking or participating.
 *  - Profiles have no photos. CV pages are opt-in (isPublic).
 *  - Team-finder chat only opens after a mutual match, is capped, and is
 *    18+ only.
 */
import { getDb } from './db.js';
import {
  HttpError, newId, newSecret, hash, getWorkspace, logActivity, touchWorkspace, createSession,
} from './service.js';
import { canonicalKey, detectPlatform, isSameHackathon, normalizeUrl, toIso } from '../shared/canonical.js';
import { effectivePlan } from '../shared/plan.js';
import { isLead } from '../shared/model.js';

const bad = (m) => new HttpError(400, m);
const forbidden = (m) => new HttpError(403, m);
const notFound = (m = 'Not found') => new HttpError(404, m);
const payment = (m) => new HttpError(402, m);
const now = () => new Date().toISOString();
const str = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));
const list = (v, maxItems = 12, max = 40) => (Array.isArray(v) ? v : String(v || '').split(','))
  .map((x) => String(x).trim().slice(0, max)).filter(Boolean).slice(0, maxItems);

export const ROLES = ['frontend', 'backend', 'fullstack', 'mobile', 'ml / ai', 'data', 'design', 'pitch / product', 'hardware', 'web3', 'devops', 'security'];
export const PROMPTS = [
  'My hackathon superpower is…',
  'I’m looking for a team that…',
  'The project I’m proudest of…',
  'At 3 AM during a hackathon you’ll find me…',
  'I’ll never stop arguing that…',
  'My ideal role in a team is…',
];
export const FREE = { likesPerDay: 20, globalHelpPerMonth: 3, feedPublishPerDay: 20 };
const OFFER_HOURS = 24;
const CHAT_CAP = 10;

/* ================================================================== */
/*  Profiles & Hackathon CV                                           */
/* ================================================================== */
async function myProfile(me) {
  const [p] = await getDb().find('profiles', { memberId: me.id });
  return p || null;
}
async function requireProfile(me) {
  const p = await myProfile(me);
  if (!p) throw bad('Create your hacker profile first (Community → Profile)');
  return p;
}

export async function saveProfile(ws, me, b) {
  const db = getDb();
  const cur = await myProfile(me);
  const handle = str(b.handle ?? cur?.handle, 24).toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(handle)) throw bad('Handle: 3–24 letters, numbers or _');
  const taken = (await db.find('profiles', { handle })).find((x) => x.id !== cur?.id);
  if (taken) throw bad('That handle is taken');
  const prompts = (Array.isArray(b.prompts) ? b.prompts : cur?.prompts || [])
    .filter((x) => x && PROMPTS.includes(x.q) && str(x.a, 300)).slice(0, 3).map((x) => ({ q: x.q, a: str(x.a, 300) }));
  const roles = list(b.roles ?? cur?.roles, 4).map((r) => r.toLowerCase()).filter((r) => ROLES.includes(r));
  const isAdult = b.isAdult ?? cur?.isAdult ?? false;
  const p = {
    id: cur?.id || newId(),
    workspaceId: ws.id,
    memberId: me.id,
    handle,
    displayName: str(b.displayName ?? cur?.displayName ?? me.name, 60) || me.name,
    headline: str(b.headline ?? cur?.headline, 120),
    college: str(b.college ?? cur?.college, 120),
    city: str(b.city ?? cur?.city, 60),
    roles,
    skills: list(b.skills ?? cur?.skills, 15),
    prompts,
    goal: ['win', 'learn', 'fun'].includes(b.goal) ? b.goal : (cur?.goal || 'learn'),
    availability: str(b.availability ?? cur?.availability, 120),
    links: {
      github: str(b.links?.github ?? cur?.links?.github, 200),
      linkedin: str(b.links?.linkedin ?? cur?.links?.linkedin, 200),
      portfolio: str(b.links?.portfolio ?? cur?.links?.portfolio, 200),
    },
    isPublic: !!(b.isPublic ?? cur?.isPublic ?? false),
    isAdult: !!isAdult,
    lookingForTeam: !!isAdult && !!(b.lookingForTeam ?? cur?.lookingForTeam ?? false),
    responded: cur?.responded || 0,
    ghosted: cur?.ghosted || 0,
    helped: cur?.helped || 0,
    banned: cur?.banned || false,
    createdAt: cur?.createdAt || now(),
    updatedAt: now(),
  };
  await db.put('profiles', p);
  await touchWorkspace(ws.id);
  return p;
}

/** What other users may see of a profile (never workspace data). */
function publicProfile(p) {
  return {
    id: p.id, handle: p.handle, displayName: p.displayName, headline: p.headline, college: p.college, city: p.city,
    roles: p.roles, skills: p.skills, prompts: p.prompts, goal: p.goal, availability: p.availability, links: p.links,
    helped: p.helped || 0, isResponsive: (p.responded || 0) >= 3 && (p.ghosted || 0) === 0,
  };
}

/** Public Hackathon CV (opt-in). History comes from the owner's workspace. */
export async function hackathonCv(handle) {
  const db = getDb();
  const [p] = await db.find('profiles', { handle: String(handle || '').toLowerCase() });
  if (!p || !p.isPublic || p.banned) throw notFound('This profile is private or doesn’t exist');
  const memberIds = new Set([p.memberId]);
  // A person may have joined other teams through the Match Room
  for (const m of await db.find('members', { profileId: p.id })) memberIds.add(m.id);
  const hacks = []; const projects = [];
  for (const mid of memberIds) {
    const m = await db.get('members', mid);
    if (!m || m.removed) continue;
    const [hs, ps] = await Promise.all([db.find('hackathons', { workspaceId: m.workspaceId }), db.find('projects', { workspaceId: m.workspaceId })]);
    const mine = ps.filter((x) => (x.memberIds || []).includes(mid));
    projects.push(...mine);
    for (const h of hs) {
      const took = h.registrations?.[mid] || mine.some((x) => x.hackathonId === h.id) || m.joinedForHackathonId === h.id;
      if (took && ['submitted', 'done'].includes(h.stage) && !h.archived) hacks.push(h);
    }
  }
  const results = hacks.map((h) => ({
    name: h.name, platform: h.platform, url: h.url || null, endedAt: h.endTime || h.submissionDeadline || null, result: h.result || 'participated',
    project: projects.find((x) => x.hackathonId === h.id)?.name || null,
  })).sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt)));
  return {
    profile: publicProfile(p),
    stats: {
      hackathons: results.length,
      wins: results.filter((r) => r.result === 'won').length,
      finals: results.filter((r) => r.result === 'finalist').length,
      projects: projects.filter((x) => ['submitted', 'shipped'].includes(x.status)).length,
      helped: p.helped || 0,
    },
    results,
    projects: projects.filter((x) => ['submitted', 'shipped', 'building'].includes(x.status)).map((x) => ({
      name: x.name, status: x.status, repoUrl: x.repoUrl || null, demoUrl: x.demoUrl || null, techStack: x.techStack || [],
    })),
  };
}

/* ================================================================== */
/*  Match Room — team finder                                          */
/* ================================================================== */
async function dailyCount(coll, field, value) {
  const since = new Date(Date.now() - 864e5).toISOString();
  return (await getDb().find(coll, { [field]: value })).filter((x) => x.at >= since).length;
}

export async function createTeamPost(ws, me, b) {
  if (!isLead(me)) throw forbidden('Only the team lead or a co-lead can post open seats');
  const db = getDb();
  const h = await db.get('hackathons', String(b.hackathonId || ''));
  if (!h || h.workspaceId !== ws.id) throw bad('Pick one of your hackathons');
  const seats = (Array.isArray(b.seats) ? b.seats : [])
    .map((s) => ({ role: String(s.role || '').toLowerCase(), count: Math.max(1, Math.min(5, Number(s.count) || 1)) }))
    .filter((s) => ROLES.includes(s.role)).slice(0, 5);
  if (!seats.length) throw bad('Add at least one open seat (role)');
  const lead = await myProfile(me);
  const post = {
    id: newId(), workspaceId: ws.id, createdBy: me.id, teamName: ws.name,
    hackathonId: h.id, hackathonName: h.name, hackathonKey: h.key || normalizeUrl(h.url || h.name), hackathonUrl: h.url || null,
    deadline: h.registrationDeadline || h.startTime || null,
    seats, filled: {}, pitch: str(b.pitch, 600), college: str(b.college ?? lead?.college, 120), city: str(b.city ?? lead?.city, 60),
    mode: h.mode || null, open: true, createdAt: now(),
  };
  await db.put('teamPosts', post);
  await logActivity(ws, me, 'posted', { type: 'hackathon', id: h.id }, `opened ${seats.reduce((n, s) => n + s.count, 0)} seat(s) for “${h.name}” in the Match Room`);
  await touchWorkspace(ws.id);
  return post;
}

export async function closeTeamPost(ws, me, postId) {
  const post = await getDb().get('teamPosts', postId);
  if (!post || post.workspaceId !== ws.id) throw notFound();
  if (!isLead(me)) throw forbidden();
  await getDb().patch('teamPosts', postId, { open: false });
  await touchWorkspace(ws.id);
}

const seatsLeft = (post) => post.seats.reduce((n, s) => n + Math.max(0, s.count - (post.filled?.[s.role] || 0)), 0);
const openRoles = (post) => post.seats.filter((s) => s.count > (post.filled?.[s.role] || 0)).map((s) => s.role);

async function hiddenFor(me) {
  const reps = await getDb().find('reports', { reporterMemberId: me.id });
  return new Set(reps.map((r) => `${r.targetType}:${r.targetId}`));
}

/** Hacker's deck: open seats on other teams. */
export async function teamDeck(ws, me, { hackathon = '', role = '' } = {}) {
  const prof = await requireProfile(me);
  if (!prof.isAdult) throw forbidden('The team finder is 18+ for now');
  const db = getDb();
  const [posts, likes, hidden] = await Promise.all([db.find('teamPosts', { open: true }), db.find('likes', { actor: `h:${prof.id}` }), hiddenFor(me)]);
  const seen = new Set(likes.map((l) => l.postId));
  const q = hackathon.toLowerCase();
  return posts
    .filter((p) => p.workspaceId !== ws.id && !seen.has(p.id) && !hidden.has(`post:${p.id}`) && seatsLeft(p) > 0)
    .filter((p) => !p.deadline || new Date(p.deadline) > new Date())
    .filter((p) => !q || p.hackathonName.toLowerCase().includes(q))
    .filter((p) => !role || openRoles(p).includes(role))
    .map((p) => ({ ...p, openRoles: openRoles(p), fit: openRoles(p).filter((r) => prof.roles.includes(r)).length }))
    .sort((a, b) => (b.fit - a.fit)
      || ((b.college && b.college === prof.college) - (a.college && a.college === prof.college))
      || String(a.deadline || '9').localeCompare(String(b.deadline || '9')))
    .slice(0, 30);
}

/** Team's deck for one post: hackers looking for a team. */
export async function hackerDeck(ws, me, postId) {
  const db = getDb();
  const post = await db.get('teamPosts', postId);
  if (!post || post.workspaceId !== ws.id) throw notFound();
  const [profiles, likes, hidden, members] = await Promise.all([
    db.find('profiles', { lookingForTeam: true }), db.find('likes', { actor: `p:${post.id}` }), hiddenFor(me), db.find('members', { workspaceId: ws.id }),
  ]);
  const inTeam = new Set(members.map((m) => m.id));
  const seen = new Set(likes.map((l) => l.profileId));
  const need = openRoles(post);
  return profiles
    .filter((p) => p.isAdult && !p.banned && !inTeam.has(p.memberId) && p.workspaceId !== ws.id && !seen.has(p.id) && !hidden.has(`profile:${p.id}`))
    .map((p) => ({ ...publicProfile(p), fit: p.roles.filter((r) => need.includes(r)).length, sameCollege: !!post.college && p.college === post.college }))
    .filter((p) => p.fit > 0)
    .sort((a, b) => (b.fit - a.fit) || (b.sameCollege - a.sameCollege) || (b.isResponsive - a.isResponsive))
    .slice(0, 30);
}

/**
 * A swipe. `side` is 'hacker' (my profile likes a post) or 'team' (a post
 * likes a profile). A like back from the other side creates an offer.
 */
export async function swipe(ws, me, b) {
  const db = getDb();
  const like = b.like !== false;
  const isPro = effectivePlan(ws).isPro;
  let postId; let profileId; let actor;
  if (b.side === 'hacker') {
    const prof = await requireProfile(me);
    if (!prof.isAdult || !prof.lookingForTeam) throw forbidden('Turn on “Looking for a team” in your profile first');
    postId = String(b.postId || ''); profileId = prof.id; actor = `h:${prof.id}`;
  } else {
    if (!isLead(me)) throw forbidden('Only the lead or a co-lead swipes for the team');
    const post = await db.get('teamPosts', String(b.postId || ''));
    if (!post || post.workspaceId !== ws.id) throw notFound();
    postId = post.id; profileId = String(b.profileId || ''); actor = `p:${post.id}`;
  }
  const post = await db.get('teamPosts', postId);
  const prof = await db.get('profiles', profileId);
  if (!post || !prof || !post.open) throw notFound('That card is no longer available');
  if (like && !isPro) {
    const used = await dailyCount('likes', b.side === 'hacker' ? 'actor' : 'workspaceId', b.side === 'hacker' ? actor : ws.id);
    if (used >= FREE.likesPerDay) throw payment(`Free plan: ${FREE.likesPerDay} likes a day. Pro has unlimited likes and shows who liked you.`);
  }
  const id = `${actor}|${b.side === 'hacker' ? postId : profileId}`;
  await db.put('likes', { id, actor, workspaceId: ws.id, side: b.side, postId, profileId, like, at: now() });
  if (!like) return { matched: false };
  const otherId = b.side === 'hacker' ? `p:${postId}|${profileId}` : `h:${profileId}|${postId}`;
  const other = await db.get('likes', otherId);
  if (!other?.like) return { matched: false };
  const existing = (await db.find('offers', { postId })).find((o) => o.profileId === profileId);
  if (existing) return { matched: true, offerId: existing.id };
  const roles = openRoles(post);
  const role = prof.roles.find((r) => roles.includes(r)) || roles[0];
  const deadline = post.deadline ? new Date(post.deadline).getTime() - 3600e3 : Infinity;
  const expires = Math.max(Date.now() + 2 * 3600e3, Math.min(Date.now() + OFFER_HOURS * 3600e3, deadline));
  const offer = {
    id: newId(), postId, teamWorkspaceId: post.workspaceId, teamName: post.teamName, hackathonName: post.hackathonName, hackathonKey: post.hackathonKey,
    profileId, profileMemberId: prof.memberId, profileWorkspaceId: prof.workspaceId, hackerName: prof.displayName, role,
    status: 'open', teamAccepted: false, hackerAccepted: false, messages: [], expiresAt: new Date(expires).toISOString(), createdAt: now(),
  };
  await db.put('offers', offer);
  await touchWorkspace(post.workspaceId);
  await touchWorkspace(prof.workspaceId);
  return { matched: true, offerId: offer.id };
}

/** Lazily expire stale offers and keep reliability counters honest. */
async function settle(offer) {
  if (['open'].includes(offer.status) && new Date(offer.expiresAt) < new Date()) {
    const db = getDb();
    await db.patch('offers', offer.id, { status: 'expired' });
    if (!offer.hackerAccepted) {
      const p = await db.get('profiles', offer.profileId);
      if (p) await db.patch('profiles', p.id, { ghosted: (p.ghosted || 0) + 1 });
    }
    return { ...offer, status: 'expired' };
  }
  return offer;
}

function sideOf(offer, ws, me) {
  if (offer.teamWorkspaceId === ws.id && isLead(me)) return 'team';
  if (offer.profileMemberId === me.id) return 'hacker';
  return null;
}

/** Offers involving me: as a hacker (my profile) or as my team's lead. */
export async function myOffers(ws, me) {
  const db = getDb();
  const prof = await myProfile(me);
  const mine = prof ? await db.find('offers', { profileId: prof.id }) : [];
  const team = isLead(me) ? await db.find('offers', { teamWorkspaceId: ws.id }) : [];
  const all = [...new Map([...mine, ...team].map((o) => [o.id, o])).values()];
  const out = [];
  for (const o of all) {
    const s = await settle(o);
    const side = sideOf(s, ws, me);
    if (!side) continue;
    const other = side === 'team' ? publicProfile((await db.get('profiles', s.profileId)) || {}) : await db.get('teamPosts', s.postId);
    out.push({ ...s, side, joinCode: side === 'hacker' ? s.joinCode || null : undefined, other });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Pro: who liked me / my team (without a like back yet). Free: just the count. */
export async function likedMe(ws, me) {
  const db = getDb();
  const isPro = effectivePlan(ws).isPro;
  const prof = await myProfile(me);
  const fromTeams = prof ? (await db.find('likes', { profileId: prof.id })).filter((l) => l.side === 'team' && l.like) : [];
  const myPosts = isLead(me) ? await db.find('teamPosts', { workspaceId: ws.id }) : [];
  const fromHackers = [];
  for (const p of myPosts) fromHackers.push(...(await db.find('likes', { postId: p.id })).filter((l) => l.side === 'hacker' && l.like));
  const count = fromTeams.length + fromHackers.length;
  if (!isPro) return { count, locked: true, items: [] };
  const items = [];
  for (const l of fromTeams) { const post = await db.get('teamPosts', l.postId); if (post?.open) items.push({ kind: 'team', post }); }
  for (const l of fromHackers) { const p = await db.get('profiles', l.profileId); if (p && !p.banned) items.push({ kind: 'hacker', postId: l.postId, profile: publicProfile(p) }); }
  return { count, locked: false, items };
}

export async function offerMessage(ws, me, offerId, body) {
  const db = getDb();
  const o = await settle((await db.get('offers', offerId)) || {});
  if (!o.id) throw notFound();
  const side = sideOf(o, ws, me);
  if (!side) throw forbidden();
  if (o.status !== 'open') throw bad('This offer is closed');
  const text = str(body, 500);
  if (!text) throw bad('Message is empty');
  if ((o.messages || []).length >= CHAT_CAP) throw bad(`The intro chat is capped at ${CHAT_CAP} messages: time to decide!`);
  const messages = [...(o.messages || []), { side, by: me.name, body: text, at: now() }];
  await db.patch('offers', o.id, { messages });
  await touchWorkspace(o.teamWorkspaceId); await touchWorkspace(o.profileWorkspaceId);
  return { ...o, messages };
}

export async function offerDecision(ws, me, offerId, accept) {
  const db = getDb();
  const o = await settle((await db.get('offers', offerId)) || {});
  if (!o.id) throw notFound();
  const side = sideOf(o, ws, me);
  if (!side) throw forbidden();
  if (o.status !== 'open') throw bad(`This offer is ${o.status}`);
  if (side === 'hacker') {
    const p = await db.get('profiles', o.profileId);
    if (p) await db.patch('profiles', p.id, { responded: (p.responded || 0) + 1 });
  }
  if (!accept) {
    await db.patch('offers', o.id, { status: 'declined', declinedBy: side });
    await touchWorkspace(o.teamWorkspaceId); await touchWorkspace(o.profileWorkspaceId);
    return { status: 'declined' };
  }
  const next = { ...o, [side === 'team' ? 'teamAccepted' : 'hackerAccepted']: true };
  if (!(next.teamAccepted && next.hackerAccepted)) {
    await db.patch('offers', o.id, { teamAccepted: next.teamAccepted, hackerAccepted: next.hackerAccepted });
    await touchWorkspace(o.teamWorkspaceId); await touchWorkspace(o.profileWorkspaceId);
    return { status: 'open', waitingFor: side === 'team' ? 'hacker' : 'team' };
  }
  return joinTeam(next);
}

/** Both said yes: seat the hacker in the team workspace, scoped to that hackathon. */
async function joinTeam(o) {
  const db = getDb();
  const post = await db.get('teamPosts', o.postId);
  if (!post || !openRoles(post).includes(o.role)) {
    await db.patch('offers', o.id, { status: 'filled' });
    return { status: 'filled' };
  }
  const ws = await getWorkspace(o.teamWorkspaceId);
  const prof = await db.get('profiles', o.profileId);
  const existing = await db.find('members', { workspaceId: ws.id });
  const member = {
    id: newId(), workspaceId: ws.id, name: prof.displayName, role: 'member',
    color: ['#22c55e', '#3b82f6', '#f59e0b', '#ec4899', '#a855f7', '#14b8a6'][existing.length % 6],
    scope: { hackathonId: post.hackathonId }, joinedForHackathonId: post.hackathonId, profileId: prof.id, viaOffer: o.id, createdAt: now(), lastSeenAt: now(),
  };
  await db.put('members', member);
  // One-time sign-in link the hacker uses to open the team's workspace
  const secret = newSecret();
  const link = { id: newId(), workspaceId: ws.id, memberId: member.id, secretHash: hash(secret), expiresAt: new Date(Date.now() + 14 * 864e5).toISOString(), used: false };
  await db.put('loginLinks', link);
  const filled = { ...(post.filled || {}), [o.role]: (post.filled?.[o.role] || 0) + 1 };
  const nowOpen = post.seats.some((s) => s.count > (filled[s.role] || 0));
  await db.patch('teamPosts', post.id, { filled, open: nowOpen });
  await db.patch('offers', o.id, { status: 'joined', teamAccepted: true, hackerAccepted: true, joinCode: `${link.id}.${secret}`, joinedMemberId: member.id });
  // Seat taken: close other open offers for that role if it's full; the hacker's other offers for this hackathon end too
  for (const other of await db.find('offers', { postId: post.id })) {
    if (other.id !== o.id && other.status === 'open' && (filled[other.role] || 0) >= (post.seats.find((s) => s.role === other.role)?.count || 0)) {
      await db.patch('offers', other.id, { status: 'filled' });
    }
  }
  for (const other of await db.find('offers', { profileId: prof.id })) {
    if (other.id !== o.id && other.status === 'open' && other.hackathonKey === o.hackathonKey) await db.patch('offers', other.id, { status: 'declined', declinedBy: 'auto' });
  }
  await logActivity(ws, member, 'joined', { type: 'member', id: member.id }, `joined from the Match Room as ${o.role} for “${post.hackathonName}”`);
  await touchWorkspace(ws.id); await touchWorkspace(prof.workspaceId);
  return { status: 'joined' };
}

/* ================================================================== */
/*  Help requests                                                     */
/* ================================================================== */
export async function listHelp(ws, me, scope = 'college') {
  const prof = await myProfile(me);
  const db = getDb();
  const hidden = await hiddenFor(me);
  const all = (await db.find('helpRequests', {})).filter((r) => !r.hidden && !hidden.has(`help:${r.id}`));
  const nowIso = now();
  const items = scope === 'global'
    ? all.filter((r) => r.scope === 'global')
    : all.filter((r) => prof?.college && r.college && r.college.toLowerCase() === prof.college.toLowerCase());
  return {
    college: prof?.college || null,
    items: items.sort((a, b) => ((b.boostedUntil > nowIso) - (a.boostedUntil > nowIso)) || (a.status === 'solved') - (b.status === 'solved') || b.createdAt.localeCompare(a.createdAt)).slice(0, 100),
  };
}

export async function postHelp(ws, me, b) {
  const prof = await requireProfile(me);
  if (!prof.college) throw bad('Add your college to your profile first');
  const scope = b.scope === 'global' ? 'global' : 'college';
  const db = getDb();
  const isPro = effectivePlan(ws).isPro;
  if (scope === 'global' && !isPro) {
    const month = now().slice(0, 7);
    const used = (await db.find('helpRequests', { workspaceId: ws.id })).filter((r) => r.scope === 'global' && r.createdAt.startsWith(month)).length;
    if (used >= FREE.globalHelpPerMonth) throw payment(`Free plan: ${FREE.globalHelpPerMonth} requests to other colleges a month (your own college is unlimited). Pro removes the cap.`);
  }
  const title = str(b.title, 160);
  if (!title) throw bad('Say what you need help with');
  const r = {
    id: newId(), workspaceId: ws.id, memberId: me.id, profileId: prof.id, authorName: prof.displayName, authorHandle: prof.handle,
    college: prof.college, scope, title, body: str(b.body, 3000), tags: list(b.tags, 6, 30), status: 'open', replies: 0,
    boostedUntil: isPro && b.boost ? new Date(Date.now() + 48 * 3600e3).toISOString() : '', createdAt: now(),
  };
  await db.put('helpRequests', r);
  return r;
}

export async function helpThread(ws, me, id) {
  const db = getDb();
  const r = await db.get('helpRequests', id);
  if (!r || r.hidden) throw notFound();
  const replies = (await db.find('helpReplies', { requestId: id })).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { request: r, replies, isMine: r.memberId === me.id };
}

export async function replyHelp(ws, me, id, b) {
  const prof = await requireProfile(me);
  const db = getDb();
  const r = await db.get('helpRequests', id);
  if (!r || r.hidden) throw notFound();
  const body = str(b.body, 3000);
  if (!body) throw bad('Reply is empty');
  const rep = { id: newId(), requestId: id, workspaceId: ws.id, memberId: me.id, profileId: prof.id, authorName: prof.displayName, authorHandle: prof.handle, college: prof.college, body, isHelpful: false, createdAt: now() };
  await db.put('helpReplies', rep);
  await db.patch('helpRequests', id, { replies: (r.replies || 0) + 1 });
  return rep;
}

export async function markHelpful(ws, me, replyId) {
  const db = getDb();
  const rep = await db.get('helpReplies', replyId);
  if (!rep) throw notFound();
  const r = await db.get('helpRequests', rep.requestId);
  if (!r || r.memberId !== me.id) throw forbidden('Only the person who asked can mark the helpful answer');
  if (!rep.isHelpful) {
    await db.patch('helpReplies', rep.id, { isHelpful: true });
    const p = await db.get('profiles', rep.profileId);
    if (p && p.memberId !== me.id) await db.patch('profiles', p.id, { helped: (p.helped || 0) + 1 });
  }
  await db.patch('helpRequests', r.id, { status: 'solved' });
  return { ok: true };
}

/* ================================================================== */
/*  College activity boards                                           */
/* ================================================================== */
/**
 * Celebrates shipping, never shames: team-level only, opt-in, top 10 plus
 * your own college, monthly reset, no bottom ranks or individual ranks.
 */
export async function collegeBoard(ws, month = now().slice(0, 7)) {
  const db = getDb();
  const all = (await db.find('workspaces', {})).filter((w) => w.showOnBoard && w.college);
  const rows = new Map();
  for (const w of all) {
    const [hs, ps] = await Promise.all([db.find('hackathons', { workspaceId: w.id }), db.find('projects', { workspaceId: w.id })]);
    const shipped = hs.filter((h) => ['submitted', 'done'].includes(h.stage) && String(h.updatedAt || '').startsWith(month)).length;
    const projects = ps.filter((p) => ['submitted', 'shipped'].includes(p.status) && String(p.updatedAt || '').startsWith(month)).length;
    const wins = hs.filter((h) => h.result === 'won' && String(h.updatedAt || '').startsWith(month)).length;
    const firstShip = shipped > 0 && hs.filter((h) => ['submitted', 'done'].includes(h.stage)).length === shipped;
    const key = w.college.trim().toLowerCase();
    const row = rows.get(key) || { college: w.college.trim(), teams: 0, shipped: 0, projects: 0, wins: 0, firstShips: 0 };
    if (shipped || projects) row.teams += 1;
    row.shipped += shipped; row.projects += projects; row.wins += wins; row.firstShips += firstShip ? 1 : 0;
    rows.set(key, row);
  }
  const ranked = [...rows.values()].filter((r) => r.shipped || r.projects).sort((a, b) => (b.shipped + b.projects) - (a.shipped + a.projects) || b.teams - a.teams);
  const mine = ws.college ? rows.get(ws.college.trim().toLowerCase()) || { college: ws.college, teams: 0, shipped: 0, projects: 0, wins: 0, firstShips: 0 } : null;
  return {
    month,
    top: ranked.slice(0, 10).map((r, i) => ({ ...r, place: i + 1 })),
    mine: mine ? { ...mine, inTop: ranked.slice(0, 10).some((r) => r.college.toLowerCase() === mine.college.toLowerCase()) } : null,
    optedIn: !!ws.showOnBoard,
  };
}

export async function boardSettings(ws, me, b) {
  if (!isLead(me)) throw forbidden();
  const patch = {};
  if (b.college != null) patch.college = str(b.college, 120);
  if (b.showOnBoard != null) patch.showOnBoard = !!b.showOnBoard;
  await getDb().patch('workspaces', ws.id, patch);
  await touchWorkspace(ws.id);
  return patch;
}

/* ================================================================== */
/*  Public discovery feed (facts only)                                */
/* ================================================================== */
const FEED_FIELDS = ['startTime', 'endTime', 'registrationDeadline', 'submissionDeadline'];
const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'hackathon';

function factsFrom(h) {
  return {
    name: str(h.name, 160), url: h.url ? normalizeUrl(h.url) : null, key: h.url ? canonicalKey(h.url) : null,
    platform: h.platform || (h.url ? detectPlatform(h.url) : 'web'),
    ...Object.fromEntries(FEED_FIELDS.map((k) => [k, toIso(h[k])])),
    mode: ['online', 'offline', 'hybrid'].includes(h.mode) ? h.mode : null,
    location: str(h.location, 120) || null, prize: str(h.prize, 80) || null, tags: list(h.tags, 6, 30),
  };
}

async function upsertFeed(facts, status, source) {
  if (!facts.name || !facts.url) throw bad('Name and link are required');
  if (!FEED_FIELDS.some((k) => facts[k])) throw bad('Add at least one date');
  const db = getDb();
  const all = await db.find('feedItems', {});
  const dup = all.find((x) => (facts.key && x.key === facts.key) || isSameHackathon(x, facts));
  if (dup) {
    // Keep the listing's identity (name, link) stable; take newer dates, fill gaps.
    const merged = { ...dup };
    for (const [k, v] of Object.entries(facts)) {
      if (!v || (Array.isArray(v) && !v.length)) continue;
      if (FEED_FIELDS.includes(k) || merged[k] == null || merged[k] === '' || (Array.isArray(merged[k]) && !merged[k].length)) merged[k] = v;
    }
    merged.updatedAt = now();
    if (dup.status === 'pending' && status === 'live') merged.status = 'live';
    await db.put('feedItems', merged);
    return { item: merged, created: false };
  }
  const item = { id: `${slugify(facts.name)}-${newId(3).toLowerCase()}`, ...facts, status, source, submittedAt: now(), updatedAt: now() };
  await db.put('feedItems', item);
  return { item, created: true };
}

/** A workspace member shares a hackathon's FACTS to the public feed. */
export async function publishToFeed(ws, me, hackathonId) {
  const db = getDb();
  const h = await db.get('hackathons', String(hackathonId));
  if (!h || h.workspaceId !== ws.id) throw notFound();
  if (!effectivePlan(ws).isPro && (await dailyCount('feedLog', 'workspaceId', ws.id)) >= FREE.feedPublishPerDay) throw payment('Daily publishing limit reached');
  await db.put('feedLog', { id: newId(), workspaceId: ws.id, at: now() });
  const r = await upsertFeed(factsFrom(h), 'live', 'community');
  await db.patch('hackathons', h.id, { feedId: r.item.id });
  await touchWorkspace(ws.id);
  return r;
}

/** Organisers (no account): goes to the owner's approval queue. */
export async function submitToFeed(b) {
  const email = str(b.contactEmail, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('A contact email is required');
  const r = await upsertFeed(factsFrom(b), 'pending', 'organizer');
  await getDb().patch('feedItems', r.item.id, { contactEmail: email, organizer: str(b.organizer, 120) });
  return { id: r.item.id, status: r.item.status };
}

const publicFacts = ({ contactEmail: _c, organizer: _o, source: _s, ...x }) => x;

export async function listFeed({ q = '', mode = '', platform = '', past = false } = {}) {
  const t = Date.now();
  const next = (x) => FEED_FIELDS.map((k) => x[k]).filter((v) => v && new Date(v).getTime() > t).sort()[0] || null;
  const items = (await getDb().find('feedItems', { status: 'live' }))
    .map((x) => ({ ...publicFacts(x), nextAt: next(x) }))
    .filter((x) => (past ? true : !!x.nextAt))
    .filter((x) => !q || `${x.name} ${x.location || ''} ${(x.tags || []).join(' ')}`.toLowerCase().includes(q.toLowerCase()))
    .filter((x) => !mode || x.mode === mode)
    .filter((x) => !platform || x.platform === platform)
    .sort((a, b) => String(a.nextAt || '9').localeCompare(String(b.nextAt || '9')));
  return items.slice(0, 200);
}

export async function feedItem(id) {
  const x = await getDb().get('feedItems', String(id));
  if (!x || x.status !== 'live') throw notFound('This hackathon isn’t listed');
  return publicFacts(x);
}

export async function requestTakedown(b) {
  const target = str(b.target, 300);
  const email = str(b.email, 120);
  if (!target || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('The page link and a contact email are required');
  const t = { id: newId(), target, email, reason: str(b.reason, 2000), status: 'open', createdAt: now() };
  await getDb().put('takedowns', t);
  return { ok: true };
}

/* ================================================================== */
/*  Safety: report & hide                                             */
/* ================================================================== */
export async function report(ws, me, b) {
  const targetType = ['profile', 'post', 'help'].includes(b.targetType) ? b.targetType : null;
  if (!targetType || !b.targetId) throw bad('What are you reporting?');
  await getDb().put('reports', {
    id: newId(), reporterMemberId: me.id, reporterWorkspaceId: ws.id, targetType, targetId: str(b.targetId, 40),
    reason: str(b.reason, 1000), status: 'open', createdAt: now(),
  });
  return { ok: true, hidden: true };
}

/* ================================================================== */
/*  Owner moderation                                                  */
/* ================================================================== */
export async function moderationQueue() {
  const db = getDb();
  const [feed, takedowns, reports] = await Promise.all([db.find('feedItems', {}), db.find('takedowns', {}), db.find('reports', {})]);
  return {
    pendingFeed: feed.filter((x) => x.status === 'pending'),
    liveFeed: feed.filter((x) => x.status === 'live').length,
    takedowns: takedowns.filter((x) => x.status === 'open'),
    reports: reports.filter((x) => x.status === 'open'),
  };
}

export async function moderate(b) {
  const db = getDb();
  const { kind, id, action } = b || {};
  if (kind === 'feed') {
    if (!['live', 'hidden'].includes(action)) throw bad('action: live | hidden');
    await db.patch('feedItems', String(id), { status: action });
  } else if (kind === 'takedown') {
    const t = await db.get('takedowns', String(id));
    if (!t) throw notFound();
    if (action === 'hide' && b.feedId) await db.patch('feedItems', String(b.feedId), { status: 'hidden' });
    await db.patch('takedowns', t.id, { status: 'closed', action });
  } else if (kind === 'report') {
    const r = await db.get('reports', String(id));
    if (!r) throw notFound();
    if (action === 'remove') {
      if (r.targetType === 'profile') await db.patch('profiles', r.targetId, { banned: true, lookingForTeam: false, isPublic: false });
      if (r.targetType === 'post') await db.patch('teamPosts', r.targetId, { open: false });
      if (r.targetType === 'help') await db.patch('helpRequests', r.targetId, { hidden: true });
    }
    await db.patch('reports', r.id, { status: 'closed', action });
  } else throw bad('kind: feed | takedown | report');
  return { ok: true };
}

/* ================================================================== */
/*  Overview for the Community hub                                    */
/* ================================================================== */
export async function overview(ws, me) {
  const db = getDb();
  const prof = await myProfile(me);
  const posts = await db.find('teamPosts', { workspaceId: ws.id });
  return {
    profile: prof,
    roles: ROLES, prompts: PROMPTS, free: FREE, isPro: effectivePlan(ws).isPro,
    myPosts: posts.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    board: { college: ws.college || '', showOnBoard: !!ws.showOnBoard },
  };
}

export { createSession };
