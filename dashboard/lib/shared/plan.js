/**
 * Plans — shared by the server (enforcement) and the UI (badges, upsell).
 *
 *   trial     every new workspace: full Pro for TRIAL_DAYS ("reverse trial")
 *   free      after the trial: the core promise, with limits
 *   pro       paid
 *   founding  early supporters: Pro, price locked for life
 *
 * No payment provider yet: the product owner sets `pro` / `founding` from
 * /admin after a team pays (e.g. via UPI). A workspace without a `plan`
 * field (created before plans existed) is treated as a trial from its
 * creation date, so nobody is downgraded the day this ships.
 */

export const TRIAL_DAYS = 14;
export const FREE_ACTIVE_HACKATHONS = 3;
export const ACTIVE_STAGES_FOR_LIMIT = ['shortlisted', 'registered', 'building'];
export const PLAN_IDS = ['trial', 'free', 'pro', 'founding'];

/** Features that are Pro-only, with the copy the UI shows. */
export const PRO_FEATURES = {
  unlimitedHackathons: `More than ${FREE_ACTIVE_HACKATHONS} active hackathons at once`,
  webhookReminders: 'Discord / Slack reminders that name who hasn’t registered',
  calendarFeed: 'Calendar sync to every teammate’s phone',
  publicTimeline: 'Public showcase timeline',
};

export function trialEndsAt(ws) {
  if (ws?.trialEndsAt) return ws.trialEndsAt;
  const created = new Date(ws?.createdAt || 0).getTime();
  return new Date(created + TRIAL_DAYS * 864e5).toISOString();
}

/** The plan in force right now: { id, isPro, label, trialEndsAt, daysLeft } */
export function effectivePlan(ws, now = Date.now()) {
  const stored = PLAN_IDS.includes(ws?.plan) ? ws.plan : 'trial';
  const ends = trialEndsAt(ws);
  const msLeft = new Date(ends).getTime() - now;
  const daysLeft = Math.max(0, Math.ceil(msLeft / 864e5));
  if (stored === 'pro') return { id: 'pro', isPro: true, label: 'Pro', trialEndsAt: null, daysLeft: null };
  if (stored === 'founding') return { id: 'founding', isPro: true, label: 'Founding Team', trialEndsAt: null, daysLeft: null };
  if (stored === 'trial' && msLeft > 0) return { id: 'trial', isPro: true, label: 'Pro trial', trialEndsAt: ends, daysLeft };
  return { id: 'free', isPro: false, label: 'Free', trialEndsAt: ends, daysLeft: 0 };
}

export function countsTowardLimit(h) {
  return !h.archived && ACTIVE_STAGES_FOR_LIMIT.includes(h.stage);
}
