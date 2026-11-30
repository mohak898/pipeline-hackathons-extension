/**
 * API router — every endpoint under /api/* is dispatched from here.
 * See README "API reference" for the full table.
 */
import * as svc from './service.js';
import { HttpError } from './service.js';
import { getDb } from './db.js';
import { runReminders, buildIcs, sendWebhook } from './notify.js';
import { unfurl } from './unfurl.js';
import { effectivePlan } from '../shared/plan.js';
import { dumpAll, encryptBackup, probeStorage } from './backup.js';
import { createTelegramLink, disconnectTelegram, handleTelegramUpdate, setupTelegramWebhook } from './telegram.js';
import * as community from './community.js';
import { assertAdmin, getExtRules, healthReport, recordHealth, setExtRules } from './capture.js';

const COOKIE_PREFIX = 'hpt_';
const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers });

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

function sessionCookie(req, wsId, value) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE_PREFIX}${wsId}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? 31536000 : 0}${secure}`;
}

function readCookie(req, name) {
  const raw = req.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

async function body(req) {
  try { return await req.json(); } catch { return {}; }
}

function baseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  const u = new URL(req.url);
  const proto = req.headers.get('x-forwarded-proto') || u.protocol.replace(':', '');
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || u.host;
  return `${proto}://${host}`;
}

const authed = (result, req, status = 200) => json(
  { workspaceId: result.workspace.id, workspaceName: result.workspace.name, member: { id: result.member.id, name: result.member.name, role: result.member.role } },
  status,
  { 'Set-Cookie': sessionCookie(req, result.workspace.id, result.session) },
);

/**
 * Idempotent writes: the dashboard sends `Idempotency-Key` with every change
 * and re-sends the SAME key when it retries a change that timed out. If the
 * first attempt actually succeeded, the stored answer is returned instead of
 * applying the change twice (no duplicate messages or announcements).
 */
async function withIdempotency(req, segments, run) {
  const key = req.headers.get('idempotency-key');
  if (!key || segments[0] !== 'w' || !segments[1] || req.method === 'GET' || !/^[A-Za-z0-9_-]{8,64}$/.test(key)) return run();
  const id = `${segments[1]}:${key}`;
  const db = getDb();
  const seen = await db.get('idempotency', id);
  if (seen) return new Response(seen.body, { status: seen.status, headers: { 'Content-Type': 'application/json', 'Idempotent-Replay': 'true' } });
  const res = await run();
  if (res.status < 500) {
    const body = await res.clone().text();
    if (body.length < 200000) {
      await db.put('idempotency', { id, workspaceId: segments[1], status: res.status, body, at: new Date().toISOString() });
    }
  }
  return res;
}

export async function handle(req, segments) {
  try {
    return await withIdempotency(req, segments, () => route(req, segments));
  } catch (e) {
    const isExt = segments[0] === 'ext';
    if (e instanceof HttpError) return json({ error: e.message }, e.status, isExt ? CORS : {});
    console.error('[api]', e);
    return json({ error: 'Something went wrong on the server' }, 500, isExt ? CORS : {});
  }
}

async function route(req, seg) {
  const m = req.method;
  const url = new URL(req.url);
  const [a, b, c, d] = seg;

  /* ---------- public ---------- */
  if (a === 'health') {
    let storageOk = false;
    try { storageOk = await probeStorage(); } catch { storageOk = false; }
    return json({ ok: storageOk, storage: process.env.STORAGE || 'file', at: new Date().toISOString() }, storageOk ? 200 : 503);
  }
  if (a === 'telegram' && b === 'webhook' && m === 'POST') {
    return json(await handleTelegramUpdate(await body(req), req.headers.get('x-telegram-bot-api-secret-token')));
  }
  if (a === 'export' && b === 'project' && c && d && m === 'GET') {
    return new Response(await svc.projectMarkdown(c, d.replace(/\.md$/, '')), { headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  if (a === 'workspaces' && m === 'POST') return authed(await svc.createWorkspace(await body(req)), req, 201);
  if (a === 'join' && b && m === 'GET') return json(await svc.joinInfo(b, url.searchParams.get('code')));
  if (a === 'join' && b && m === 'POST') return authed(await svc.joinWorkspace(b, await body(req)), req, 201);
  if (a === 'login' && m === 'POST') return authed(await svc.redeemLoginLink((await body(req)).code), req);
  if (a === 'public' && b === 'cv' && c && m === 'GET') return json(await community.hackathonCv(c));
  if (a === 'public' && b === 'feed' && !c && m === 'GET') {
    const q = url.searchParams;
    return json({ items: await community.listFeed({ q: q.get('q') || '', mode: q.get('mode') || '', platform: q.get('platform') || '', past: q.get('past') === '1' }) });
  }
  if (a === 'public' && b === 'feed' && c && m === 'GET') return json(await community.feedItem(c));
  if (a === 'public' && b === 'feed-submit' && m === 'POST') return json(await community.submitToFeed(await body(req)), 201);
  if (a === 'public' && b === 'takedown' && m === 'POST') return json(await community.requestTakedown(await body(req)), 201);
  if (a === 'public' && b && m === 'GET') return json(await svc.publicTimeline(b));
  if (a === 'cal' && b && c && m === 'GET') {
    const ws = await svc.getWorkspace(b);
    const key = c.replace(/\.ics$/, '');
    if (!svc.safeEqual(ws.calendarKey, key)) return json({ error: 'Invalid calendar link' }, 403);
    if (!effectivePlan(ws).isPro) return json({ error: 'Calendar sync is a Pro feature' }, 402);
    const hacks = await getDb().find('hackathons', { workspaceId: ws.id });
    return new Response(buildIcs(ws, hacks, baseUrl(req)), {
      headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `inline; filename="${ws.id}.ics"` },
    });
  }
  if (a === 'cron' && (b === 'reminders' || b === 'backup')) {
    const secret = process.env.CRON_SECRET;
    const given = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '') || url.searchParams.get('key');
    if (!secret || !given || !svc.safeEqual(secret, given)) return json({ error: 'Unauthorized' }, 401);
    if (b === 'backup') return json(encryptBackup(await dumpAll()), 200, { 'Cache-Control': 'no-store' });
    return json({ report: await runReminders() });
  }

  /* ---------- product owner (Bearer ADMIN_TOKEN) ---------- */
  if (a === 'admin') {
    assertAdmin(req);
    if (b === 'health' && m === 'GET') return json({ rows: await healthReport(Number(url.searchParams.get('days')) || 14) });
    if (b === 'rules' && m === 'GET') return json(await getExtRules());
    if (b === 'rules' && m === 'PUT') return json(await setExtRules(await body(req)));
    if (b === 'telegram' && c === 'setup' && m === 'POST') return json(await setupTelegramWebhook(baseUrl(req)));
    if (b === 'moderation' && m === 'GET') return json(await community.moderationQueue());
    if (b === 'moderate' && m === 'POST') return json(await community.moderate(await body(req)));
    if (b === 'workspaces' && !c && m === 'GET') return json({ workspaces: await svc.adminWorkspaces() });
    if (b === 'workspaces' && c && m === 'PATCH') return json(await svc.adminSetPlan(c, await body(req)));
    return json({ error: 'Unknown endpoint' }, 404);
  }

  /* ---------- extension (Bearer device token, CORS) ---------- */
  if (a === 'ext') {
    if (m === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const auth = await svc.memberFromDeviceToken(req.headers.get('authorization'));
    if (!auth) return json({ error: 'Extension is not connected (token invalid or revoked)' }, 401, CORS);
    const { workspace: ws, member: me } = auth;
    if (b === 'ping') {
      return json({ workspace: { id: ws.id, name: ws.name }, member: { id: me.id, name: me.name, role: me.role }, dashboardUrl: `${baseUrl(req)}/w/${ws.id}` }, 200, CORS);
    }
    if (b === 'rules' && m === 'GET') return json(await getExtRules(), 200, CORS);
    if (b === 'health' && m === 'POST') return json(await recordHealth((await body(req)).events), 200, CORS);
    if (b === 'hackathons' && m === 'GET') {
      const hacks = await getDb().find('hackathons', { workspaceId: ws.id });
      return json({ hackathons: hacks.filter((h) => !h.archived) }, 200, CORS);
    }
    if (b === 'hackathons' && m === 'POST') {
      const p = await body(req);
      const items = Array.isArray(p.items) ? p.items.slice(0, 50) : [p];
      const results = [];
      for (const it of items) {
        try {
          const r = await svc.upsertHackathon(ws, me, it, { source: it.source === 'manual' ? 'manual' : 'extension', registerSelf: !!it.registerSelf });
          results.push({ ok: true, id: r.hackathon.id, created: r.created, name: r.hackathon.name, stage: r.hackathon.stage });
        } catch (e) {
          results.push({ ok: false, error: e.message });
        }
      }
      return json({ results }, 200, CORS);
    }
    return json({ error: 'Unknown endpoint' }, 404, CORS);
  }

  /* ---------- workspace (session cookie) ---------- */
  if (a === 'w' && b) {
    const ws = await svc.getWorkspace(b);
    const me = await svc.memberFromSession(ws.id, readCookie(req, `${COOKIE_PREFIX}${ws.id}`));
    if (!me) return json({ error: 'You are not signed in to this workspace' }, 401);
    const id = d;
    const p = m === 'GET' || m === 'DELETE' ? {} : await body(req);

    switch (c) {
      case 'snapshot': return json(await svc.snapshot(ws, me, url.searchParams.get('since')));
      case 'workspace':
        if (m === 'PATCH') { await svc.updateWorkspace(ws, me, p); return json(await svc.snapshot(await svc.getWorkspace(ws.id), me)); }
        if (m === 'DELETE') {
          await svc.deleteWorkspace(ws, me);
          return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(req, ws.id, '') });
        }
        break;
      case 'c': return json(await communityRoute(ws, me, m, seg.slice(3), p, url));
      case 'telegram':
        if (!svc.isLeadMember(me)) return json({ error: 'Only the team lead can connect Telegram' }, 403);
        if (m === 'POST') return json(await createTelegramLink(ws));
        if (m === 'DELETE') { await disconnectTelegram(ws); return json({ ok: true }); }
        break;
      case 'waitlist':
        if (m === 'POST') return json(await svc.joinWaitlist(ws, me, p), 201);
        break;
      case 'logout': return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(req, ws.id, '') });
      case 'unfurl': return json(await unfurl(url.searchParams.get('url') || ''));
      case 'login-link': {
        const r = await svc.createLoginLink(ws, me, p.memberId);
        return json({ url: `${baseUrl(req)}/login?code=${encodeURIComponent(r.code)}`, expiresAt: r.expiresAt });
      }
      case 'test-webhook': {
        const hook = ws.settings?.webhookUrl;
        if (!hook) return json({ error: 'No webhook configured' }, 400);
        const ok = await sendWebhook(hook, `✅ **${ws.name}** is connected — deadline reminders will appear here.`).catch(() => false);
        return json({ ok }, ok ? 200 : 502);
      }
      case 'devices':
        if (m === 'POST' && !id) return json({ ...(await svc.createDevice(ws, me, p.label)), apiBase: baseUrl(req) }, 201);
        if (m === 'DELETE' && id) { await svc.revokeDevice(ws, me, id); return json({ ok: true }); }
        break;
      case 'members':
        if (m === 'PATCH' && id) return json(await svc.updateMember(ws, me, id, p));
        if (m === 'DELETE' && id) {
          await svc.removeMember(ws, me, id);
          return json({ ok: true }, 200, id === me.id ? { 'Set-Cookie': sessionCookie(req, ws.id, '') } : {});
        }
        break;
      case 'hackathons':
        if (m === 'POST' && !id) {
          const r = await svc.upsertHackathon(ws, me, p, { source: 'manual', registerSelf: !!p.registerSelf });
          return json(r, r.created ? 201 : 200);
        }
        if (m === 'POST' && id && seg[4] === 'registration') return json(await svc.setRegistration(ws, me, id, p));
        if (m === 'PATCH' && id) return json(await svc.updateHackathon(ws, me, id, p));
        if (m === 'DELETE' && id) { await svc.deleteHackathon(ws, me, id); return json({ ok: true }); }
        break;
      case 'messages':
        if (m === 'POST' && !id) return json(await svc.postMessage(ws, me, p), 201);
        if (m === 'DELETE' && id) { await svc.deleteEntity(ws, me, 'messages', id); return json({ ok: true }); }
        break;
      case 'ideas':
        if (m === 'POST' && id && seg[4] === 'vote') return json(await svc.voteIdea(ws, me, id, p.up !== false));
        if (m === 'POST' && id && seg[4] === 'promote') return json(await svc.promoteIdea(ws, me, id), 201);
      // falls through
      case 'announcements':
        if (c === 'announcements' && m === 'POST' && id && seg[4] === 'ack') return json(await svc.ackAnnouncement(ws, me, id));
      // falls through
      case 'projects':
        if (c === 'projects' && m === 'POST' && id && seg[4] === 'export-key') {
          const r = await svc.createProjectExportKey(ws, me, id);
          return json({ ...r, url: `${baseUrl(req)}/api/export/project/${r.projectId}/${r.key}.md` });
        }
      // falls through
      case 'tasks':
        if (m === 'POST' && !id) return json(await svc.createEntity(ws, me, c, p), 201);
        if (m === 'PATCH' && id) return json(await svc.updateEntity(ws, me, c, id, p));
        if (m === 'DELETE' && id) { await svc.deleteEntity(ws, me, c, id); return json({ ok: true }); }
        break;
      default: break;
    }
  }
  return json({ error: 'Unknown endpoint' }, 404);
}

/** /api/w/:ws/c/... — community features, signed in through the workspace. */
async function communityRoute(ws, me, m, seg, p, url) {
  const [x, y, z] = seg;
  const q = url.searchParams;
  if (x === 'overview' && m === 'GET') return community.overview(ws, me);
  if (x === 'profile' && m === 'PUT') return community.saveProfile(ws, me, p);
  if (x === 'posts' && !y && m === 'POST') return community.createTeamPost(ws, me, p);
  if (x === 'posts' && y && z === 'close' && m === 'POST') { await community.closeTeamPost(ws, me, y); return { ok: true }; }
  if (x === 'posts' && y && z === 'deck' && m === 'GET') return { items: await community.hackerDeck(ws, me, y) };
  if (x === 'deck' && m === 'GET') return { items: await community.teamDeck(ws, me, { hackathon: q.get('hackathon') || '', role: q.get('role') || '' }) };
  if (x === 'swipe' && m === 'POST') return community.swipe(ws, me, p);
  if (x === 'offers' && !y && m === 'GET') return { items: await community.myOffers(ws, me) };
  if (x === 'offers' && y && z === 'message' && m === 'POST') return community.offerMessage(ws, me, y, p.body);
  if (x === 'offers' && y && z === 'accept' && m === 'POST') return community.offerDecision(ws, me, y, true);
  if (x === 'offers' && y && z === 'decline' && m === 'POST') return community.offerDecision(ws, me, y, false);
  if (x === 'liked-me' && m === 'GET') return community.likedMe(ws, me);
  if (x === 'help' && !y && m === 'GET') return community.listHelp(ws, me, q.get('scope') || 'college');
  if (x === 'help' && !y && m === 'POST') return community.postHelp(ws, me, p);
  if (x === 'help' && y && !z && m === 'GET') return community.helpThread(ws, me, y);
  if (x === 'help' && y && z === 'replies' && m === 'POST') return community.replyHelp(ws, me, y, p);
  if (x === 'replies' && y && z === 'helpful' && m === 'POST') return community.markHelpful(ws, me, y);
  if (x === 'colleges' && m === 'GET') return community.collegeBoard(ws, q.get('month') || undefined);
  if (x === 'board-settings' && m === 'PATCH') return community.boardSettings(ws, me, p);
  if (x === 'publish' && y && m === 'POST') return community.publishToFeed(ws, me, y);
  if (x === 'report' && m === 'POST') return community.report(ws, me, p);
  throw new HttpError(404, 'Unknown endpoint');
}
