/**
 * Generic hackathon extractor — SHARED between server (link unfurl) and the
 * Chrome extension ("Track this page" on ANY website).
 *
 * SOURCE OF TRUTH: dashboard/lib/shared/extract.js
 * (copied to the extension's utils/shared/ by `npm run sync-shared`).
 *
 * Input is a bag of primitives that can be collected either from a live DOM
 * (extension) or from raw HTML (server):
 *   { url, title, metas: {name|property: content}, jsonLd: [string], text }
 *
 * Output is a best-effort hackathon draft. Every field may be null — the UI
 * always lets a human confirm/edit before saving.
 */

import { canonicalKey, detectPlatform, nameTokens, normalizeUrl, slugHint, toIso } from './canonical.js';

const EVENT_TYPES = ['Event', 'Hackathon', 'SocialEvent', 'BusinessEvent', 'EducationEvent', 'CourseInstance'];

export function extractHackathon(input) {
  const { url = '', title = '', metas = {}, jsonLd = [], text = '', jsonBlobs = [] } = input || {};
  const draft = {
    url: normalizeUrl(url),
    key: canonicalKey(url),
    platform: detectPlatform(url),
    name: null,
    description: null,
    image: null,
    startTime: null,
    endTime: null,
    registrationDeadline: null,
    submissionDeadline: null,
    mode: null,
    location: null,
    confidence: {},
  };

  // 1. JSON-LD (most reliable when present)
  for (const raw of jsonLd) {
    let data;
    try { data = JSON.parse(raw); } catch { continue; }
    const ev = findEvent(data);
    if (ev) {
      draft.name = clean(ev.name || ev.headline);
      draft.description = clean(ev.description)?.slice(0, 500) || null;
      draft.startTime = toIso(ev.startDate);
      draft.endTime = toIso(ev.endDate);
      draft.image = pickImage(ev.image);
      const mode = String(ev.eventAttendanceMode || '');
      if (/Online/i.test(mode)) draft.mode = 'online';
      else if (/Offline/i.test(mode)) draft.mode = 'offline';
      else if (/Mixed/i.test(mode)) draft.mode = 'hybrid';
      const loc = Array.isArray(ev.location) ? ev.location[0] : ev.location;
      if (loc && typeof loc === 'object') {
        const addr = loc.address;
        draft.location = clean(loc.name || (typeof addr === 'string' ? addr : addr?.addressLocality)) || null;
      }
      draft.confidence.jsonld = true;
      break;
    }
  }

  // 2. Meta tags / title
  const m = lowerKeys(metas);
  draft.blocked = isChallengePage(title, text);
  const embedded = draft.blocked ? null : findEmbeddedHackathon(jsonBlobs, url);
  if (embedded) {
    draft.name = draft.name || embedded.name;
    draft.startTime = draft.startTime || embedded.startTime;
    draft.endTime = draft.endTime || embedded.endTime;
    draft.registrationDeadline = draft.registrationDeadline || embedded.registrationDeadline;
    draft.submissionDeadline = draft.submissionDeadline || embedded.submissionDeadline;
    draft.confidence.embedded = true;
  }
  if (!draft.blocked) {
    draft.name = draft.name
      || usableName(m['og:title'] || m['twitter:title'], url)
      || usableName(title, url);
  }
  draft.name = draft.name || nameFromUrl(url);
  if (!draft.blocked && !draft.description) {
    const desc = clean(m['og:description'] || m.description)?.slice(0, 500) || null;
    // Platform pages often carry the platform's own marketing blurb: keep a
    // description only when it actually mentions this hackathon.
    draft.description = desc && (draft.platform === 'web' || mentions(desc, draft.name)) ? desc : null;
  }
  draft.image = draft.image || m['og:image'] || m['twitter:image'] || null;
  draft.startTime = draft.startTime || toIso(m['event:start_time'] || m['startdate']);
  draft.endTime = draft.endTime || toIso(m['event:end_time'] || m['enddate']);

  // 3. Keyword-anchored dates in visible text
  const found = draft.blocked ? {} : findKeywordDates(text);
  draft.registrationDeadline = draft.registrationDeadline || found.registration || null;
  draft.submissionDeadline = draft.submissionDeadline || found.submission || null;
  draft.startTime = draft.startTime || found.start || null;
  draft.endTime = draft.endTime || found.end || null;
  if (!draft.mode) {
    if (/\b(hybrid)\b/i.test(text)) draft.mode = 'hybrid';
    else if (/\b(in[- ]person|offline|on[- ]site)\b/i.test(text)) draft.mode = 'offline';
    else if (/\b(online|virtual|remote)\b/i.test(text)) draft.mode = 'online';
  }
  draft.confidence.textDates = Object.keys(found).length;

  draft.datesFound = ['startTime', 'endTime', 'registrationDeadline', 'submissionDeadline'].filter((k) => draft[k]).length;
  draft.looksLikeHackathon = /hack(athon|fest|days?)?\b|buildathon|ideathon|datathon|codefest|devfest/i.test(`${draft.name} ${title} ${draft.description || ''} ${text.slice(0, 3000)}`);
  return draft;
}

function findEvent(data, depth = 0) {
  if (!data || depth > 5) return null;
  if (Array.isArray(data)) {
    for (const d of data) { const r = findEvent(d, depth + 1); if (r) return r; }
    return null;
  }
  if (typeof data !== 'object') return null;
  if (data['@graph']) return findEvent(data['@graph'], depth + 1);
  const t = data['@type'];
  const types = Array.isArray(t) ? t : [t];
  if (types.some((x) => EVENT_TYPES.includes(x)) && (data.name || data.headline) && (data.startDate || data.endDate)) {
    return data;
  }
  for (const v of Object.values(data)) {
    if (v && typeof v === 'object') { const r = findEvent(v, depth + 1); if (r) return r; }
  }
  return null;
}

function pickImage(img) {
  if (!img) return null;
  if (typeof img === 'string') return img;
  if (Array.isArray(img)) return pickImage(img[0]);
  return img.url || null;
}

function lowerKeys(o) {
  const out = {};
  for (const [k, v] of Object.entries(o || {})) out[String(k).toLowerCase()] = v;
  return out;
}

function clean(s) {
  if (s == null) return null;
  const v = String(s).replace(/\s+/g, ' ').trim();
  return v || null;
}

const GENERIC_NAMES = new Set([
  'devfolio', 'devpost', 'unstop', 'mlh', 'major league hacking', 'hackerearth', 'hack2skill', 'luma', 'dorahacks', 'ethglobal',
  'home', 'hackathons', 'hackathon', 'events', 'competitions', 'login', 'log in', 'sign in', 'sign up', 'register', 'page not found', '404',
  'just a moment', 'attention required', 'access denied', 'error', 'loading',
]);
const SITE_PREFIX = /^(devfolio|devpost|unstop|dare2compete|mlh|major league hacking|hackerearth|hack2skill|dorahacks|ethglobal)\s*([|·:–—-]|$)/i;
const SITE_SUFFIX = /\s+[|·–—-]\s+(devfolio|devpost|unstop|mlh|major league hacking|hackerearth|hack2skill|luma|dorahacks|ethglobal|dare2compete)(\b.*)?$/i;

/** Bot-protection / challenge interstitials (Cloudflare & co). */
export function isChallengePage(title, text) {
  const t = String(title || '');
  if (/just a moment|attention required|checking your browser|verify you are human|access denied|ddos protection|please enable (javascript|cookies)/i.test(t)) return true;
  const body = String(text || '').slice(0, 3000);
  return /(checking (if the site connection is secure|your browser)|enable javascript and cookies to continue|verify you are human)/i.test(body);
}

/** A page/og title made fit for a hackathon name, or null if it's generic. */
export function usableName(raw, url) {
  let v = clean(raw);
  if (!v) return null;
  // "Unstop - Competitions, Quizzes, Hackathons…": the platform's own title, not the event's
  if (SITE_PREFIX.test(v)) return null;
  v = v.replace(SITE_SUFFIX, '').trim();
  // "Name | Something" → keep the first part when the rest is a site/tagline
  const parts = v.split(/\s+[|·]\s+/);
  if (parts.length > 1) v = parts[0].trim();
  const n = v.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n || GENERIC_NAMES.has(n)) return null;
  const host = (() => { try { return new URL(/^https?:/i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, '').split('.')[0]; } catch { return ''; } })();
  if (host && n === host.toLowerCase() && detectPlatform(url) !== 'web') return null;
  return v.slice(0, 160);
}

/** Last resort: a readable name from the link itself. */
export function nameFromUrl(url) {
  let u;
  try { u = new URL(/^https?:/i.test(url) ? url : `https://${url}`); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const parts = u.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p).toLowerCase());
  let slug = null;
  const sub = host.match(/^([a-z0-9-]+)\.(devfolio\.co|devpost\.com)$/);
  if (sub && !['www', 'api', 'org', 'secure', 'help'].includes(sub[1])) slug = sub[1];
  else if (detectPlatform(url) === 'unstop') slug = parts.find((p) => /-\d{5,}$/.test(p)) || null;
  else slug = [...parts].reverse().find((p) => !/^(register|registration|apply|prizes|schedule|overview|about|details|index|home|events?|hackathons?)$/.test(p) && !/^\d+$/.test(p)) || null;
  if (!slug) slug = slugHint(url);
  if (!slug || /^\d+$/.test(slug)) return null;
  const words = slug.replace(/-\d{4,}$/, '').replace(/\.[a-z]{2,5}$/, '').split(/[-_.]+/).filter(Boolean);
  if (!words.length) return null;
  return words.map((w) => (/^\d+$/.test(w) ? w : w[0].toUpperCase() + w.slice(1))).join(' ').slice(0, 160);
}

function mentions(text, name) {
  const toks = nameTokens(name).filter((t) => t.length > 2);
  if (!toks.length) return false;
  const low = String(text).toLowerCase();
  return toks.some((t) => low.includes(t));
}

/* ---------- data embedded in the HTML by JS frameworks ---------- */
const E_NAME = ['name', 'title', 'hackathon_name', 'opportunity_title'];
const E_START = ['starts_at', 'start_date', 'startDate', 'start_time', 'startTime', 'start'];
const E_END = ['ends_at', 'end_date', 'endDate', 'end_time', 'endTime', 'end'];
const E_REG = ['reg_ends_at', 'end_regn_dt', 'regn_end_date', 'registration_deadline', 'registrationEndTime', 'application_deadline', 'applications_close_at'];
const E_SUB = ['submission_deadline', 'submissions_close_at', 'submission_end_date'];
const E_NEST = ['hackathon_setting', 'settings', 'regnRequirements', 'regn_requirements', 'dates', 'timeline'];

function pick(o, keys) {
  for (const k of keys) {
    const v = o?.[k];
    if (v != null && v !== '' && typeof v !== 'object') return v;
  }
  return null;
}
function pickNested(o, keys) {
  const d = pick(o, keys);
  if (d != null) return d;
  for (const n of E_NEST) { const v = pick(o?.[n], keys); if (v != null) return v; }
  return null;
}

/**
 * Next.js (__NEXT_DATA__), Angular (serverApp-state) and similar pages embed
 * the hackathon as JSON. Find the object that best matches the URL's slug.
 */
export function findEmbeddedHackathon(blobs, url) {
  const hint = (slugHint(url) || '').toLowerCase();
  const compactHint = hint.replace(/[^a-z0-9]/g, '');
  let best = null;
  for (const raw of (blobs || []).slice(0, 8)) {
    let data;
    try { data = JSON.parse(raw); } catch { continue; }
    const seen = new Set();
    let visited = 0;
    (function walk(node, depth) {
      if (!node || typeof node !== 'object' || depth > 9 || visited > 20000 || seen.has(node)) return;
      seen.add(node); visited += 1;
      if (Array.isArray(node)) { node.forEach((x) => walk(x, depth + 1)); return; }
      const name = pick(node, E_NAME);
      if (typeof name === 'string' && name.length > 2 && name.length < 200) {
        const d = {
          name: name.trim(),
          startTime: toIso(pickNested(node, E_START)),
          endTime: toIso(pickNested(node, E_END)),
          registrationDeadline: toIso(pickNested(node, E_REG)),
          submissionDeadline: toIso(pickNested(node, E_SUB)),
        };
        const dates = [d.startTime, d.endTime, d.registrationDeadline, d.submissionDeadline].filter(Boolean).length;
        if (dates) {
          let score = dates;
          const slugs = ['slug', 'subdomain', 'public_url', 'seo_url', 'url', 'id'].map((k) => node[k]).filter((v) => v != null && typeof v !== 'object').map((v) => String(v).toLowerCase());
          if (hint && slugs.some((v) => v === hint || v.includes(hint))) score += 20;
          const cn = nameTokens(d.name).join('');
          if (compactHint && cn && (compactHint.startsWith(cn) || cn.startsWith(compactHint))) score += 10;
          if (!best || score > best.score) best = { ...d, score };
        }
      }
      for (const v of Object.values(node)) if (v && typeof v === 'object') walk(v, depth + 1);
    })(data, 0);
  }
  if (!best || best.score < 10) return null; // not confidently about THIS hackathon
  const { score: _s, ...draft } = best;
  return draft;
}

/* ------------------------------------------------------------------ */
/*  Date finding                                                       */
/* ------------------------------------------------------------------ */

const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8,
  september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
};
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const TIME = '(?:[,\\s]+(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|AM|PM)?)?';

const DATE_PATTERNS = [
  // March 5, 2026 [, 11:59 PM]   |  Mar 5th 2026
  { re: new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})${TIME}`, 'gi'), order: 'mdy' },
  // 5 March 2026 | 5th Mar, 2026
  { re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\.?,?\\s+(\\d{4})${TIME}`, 'gi'), order: 'dmy' },
  // 2026-03-05[T| ]11:59
  { re: /\b(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?/g, order: 'iso' },
  // March 5 (no year) — assume next occurrence
  { re: new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!,?\\s*\\d{4})${TIME}`, 'gi'), order: 'md' },
];

const KEYWORDS = {
  registration: /(registrations?|register|sign[- ]?ups?|applications?|apply)\b[^.\n]{0,40}?\b(close|closes|closing|ends?|deadline|due|last date|till|until|by|before)|\b(last date|deadline)\b[^.\n]{0,25}(registration|register|apply|application)/i,
  submission: /(submissions?|submit|project|final round|prototype|ppt)\b[^.\n]{0,40}?\b(close|closes|closing|ends?|deadline|due|by|till|until)|\bsubmission deadline\b/i,
  start: /\b(starts?|begins?|kick[- ]?off|opens?|hacking starts|event starts|commences?|start date)\b/i,
  end: /\b(ends?|closing ceremony|hacking ends|event ends|end date|concludes?)\b/i,
};

export function findDates(text, now = new Date()) {
  const out = [];
  const src = String(text || '');
  for (const { re, order } of DATE_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      const d = buildDate(m, order, now);
      if (d) out.push({ index: m.index, length: m[0].length, iso: d.toISOString() });
    }
  }
  // De-overlap: keep the longest match at any position
  out.sort((a, b) => a.index - b.index || b.length - a.length);
  const res = [];
  let end = -1;
  for (const d of out) {
    if (d.index >= end) { res.push(d); end = d.index + d.length; }
  }
  return res;
}

function buildDate(m, order, now) {
  let y; let mo; let d; let h = null; let mi = 0; let ap = null;
  if (order === 'mdy') { mo = MONTHS[m[1].toLowerCase().replace('.', '')]; d = +m[2]; y = +m[3]; h = m[4]; mi = m[5]; ap = m[6]; }
  else if (order === 'dmy') { d = +m[1]; mo = MONTHS[m[2].toLowerCase().replace('.', '')]; y = +m[3]; h = m[4]; mi = m[5]; ap = m[6]; }
  else if (order === 'iso') { y = +m[1]; mo = +m[2] - 1; d = +m[3]; h = m[4]; mi = m[5]; }
  else if (order === 'md') {
    mo = MONTHS[m[1].toLowerCase().replace('.', '')]; d = +m[2]; h = m[3]; mi = m[4]; ap = m[5];
    y = now.getFullYear();
    const tentative = new Date(y, mo, d);
    if (tentative.getTime() < now.getTime() - 60 * 86400000) y += 1;
  }
  if (mo == null || Number.isNaN(mo) || !d || d > 31 || !y || y < 2000 || y > 2100) return null;
  let hour = h != null && h !== undefined && h !== '' ? +h : 23;
  let minute = mi != null && mi !== undefined && mi !== '' ? +mi : (h != null && h !== '' ? 0 : 59);
  if (ap) {
    const p = ap.toLowerCase();
    if (p === 'pm' && hour < 12) hour += 12;
    if (p === 'am' && hour === 12) hour = 0;
  }
  if (hour > 23 || minute > 59) { hour = 23; minute = 59; }
  const date = new Date(y, mo, d, hour, minute);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Look at the ~90 characters before each date for a keyword that tells us
 * what the date means. First match per category wins.
 */
export function findKeywordDates(text, now = new Date()) {
  const src = String(text || '').slice(0, 60000);
  const dates = findDates(src, now);
  const result = {};
  for (const d of dates) {
    const ctx = src.slice(Math.max(0, d.index - 90), d.index);
    // Prefer the keyword closest to the date: test the last line/sentence first
    const near = ctx.split(/[\n.]/).slice(-2).join(' ');
    for (const cat of ['registration', 'submission', 'start', 'end']) {
      if (result[cat]) continue;
      if (KEYWORDS[cat].test(near)) { result[cat] = d.iso; break; }
    }
  }
  // Date ranges like "March 5 - March 7, 2026" without keywords
  if (!result.start && !result.end && dates.length >= 2) {
    const a = dates[0]; const b = dates[1];
    const between = src.slice(a.index + a.length, b.index);
    if (/^\s*(-|–|—|to|till|until)\s*$/i.test(between)) {
      result.start = a.iso;
      result.end = b.iso;
    }
  }
  return result;
}

/* ------------------------------------------------------------------ */
/*  Raw-HTML collector (server side, no DOM available)                 */
/* ------------------------------------------------------------------ */

export function collectFromHtml(html, url) {
  const src = String(html || '');
  const title = decodeEntities((src.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  const metas = {};
  const metaRe = /<meta\s+[^>]*>/gi;
  let m;
  while ((m = metaRe.exec(src)) !== null) {
    const tag = m[0];
    const key = (tag.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i) || [])[1];
    const content = (tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i) || [])[1];
    if (key && content != null && !(key.toLowerCase() in metas)) metas[key.toLowerCase()] = decodeEntities(content);
  }
  const jsonBlobs = [];
  const blobRe = /<script[^>]*\btype\s*=\s*["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  while ((m = blobRe.exec(src)) !== null && jsonBlobs.length < 8) {
    let body = m[1].trim();
    if (!body || body.length > 3_000_000) continue;
    // Angular TransferState escapes: &q; &a; &s; &l; &g;
    if (/&[qaslg];/.test(body) && !body.trim().startsWith('{"')) {
      body = body.replace(/&q;/g, '"').replace(/&s;/g, "'").replace(/&l;/g, '<').replace(/&g;/g, '>').replace(/&a;/g, '&');
    }
    jsonBlobs.push(body);
  }
  const jsonLd = [];
  const ldRe = /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  while ((m = ldRe.exec(src)) !== null) jsonLd.push(m[1]);
  const text = decodeEntities(
    src
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n\s*\n+/g, '\n'),
  ).slice(0, 60000);
  return { url, title, metas, jsonLd, text, jsonBlobs };
}

function decodeEntities(s) {
  return String(s)
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}
