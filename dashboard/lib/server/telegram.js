/**
 * Telegram reminders (Pro): the same deadline pings as Discord/Slack, in the
 * team's Telegram group.
 *
 * Owner setup (once): create a bot with @BotFather, then set on the server
 *   TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME (without @),
 *   TELEGRAM_WEBHOOK_SECRET (any random string)
 * and press "Connect Telegram webhook" on /admin.
 *
 * Team setup: Settings → Telegram → "Add bot to your group" opens
 * t.me/<bot>?startgroup=<code>. Telegram then sends `/start <code>` from the
 * group to our webhook, which links that chat to the workspace.
 */
import { getDb } from './db.js';
import { HttpError, newSecret, safeEqual } from './service.js';
import { effectivePlan } from '../shared/plan.js';

const API = 'https://api.telegram.org';
export const telegramConfigured = () => !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_USERNAME);

async function tg(method, body) {
  const res = await fetch(`${API}/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.description || `Telegram ${res.status}`);
  return data.result;
}

/** Plain text (our reminder texts use **bold** for Discord: strip it). */
export async function sendTelegram(chatId, text) {
  await tg('sendMessage', { chat_id: chatId, text: String(text).replace(/\*\*/g, '').slice(0, 4000), disable_web_page_preview: true });
  return true;
}

/** One-day code the lead uses to add the bot to their group. */
export async function createTelegramLink(ws) {
  if (!telegramConfigured()) throw new HttpError(503, 'Telegram isn’t set up on this server yet');
  if (!effectivePlan(ws).isPro) throw new HttpError(402, 'Telegram reminders are a Pro feature. Join Founding Teams on the Home page to keep them.');
  const code = newSecret().replace(/[^A-Za-z0-9]/g, '').slice(0, 24);
  await getDb().put('telegramLinks', { id: code, workspaceId: ws.id, expiresAt: new Date(Date.now() + 864e5).toISOString() });
  return { url: `https://t.me/${process.env.TELEGRAM_BOT_USERNAME}?startgroup=${code}`, expiresAt: new Date(Date.now() + 864e5).toISOString() };
}

export async function disconnectTelegram(ws) {
  const settings = { ...(ws.settings || {}), telegramChatId: null, telegramChatTitle: null };
  await getDb().patch('workspaces', ws.id, { settings, rev: `${Date.now()}-tg` });
}

/** Telegram → us. Verifies Telegram's secret header, then links a chat. */
export async function handleTelegramUpdate(update, secretHeader) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !secretHeader || !safeEqual(secret, secretHeader)) throw new HttpError(401, 'Bad Telegram secret');
  const msg = update?.message;
  const text = String(msg?.text || '');
  const m = text.match(/^\/start(?:@\w+)?\s+([A-Za-z0-9]{8,64})\s*$/);
  if (!m || !msg?.chat?.id) return { ignored: true };
  const db = getDb();
  const link = await db.get('telegramLinks', m[1]);
  if (!link || new Date(link.expiresAt) < new Date()) {
    await sendTelegram(msg.chat.id, 'That Pipeline link has expired. Create a new one in Settings → Telegram.').catch(() => {});
    return { linked: false };
  }
  const ws = await db.get('workspaces', link.workspaceId);
  if (!ws) return { linked: false };
  const settings = { ...(ws.settings || {}), telegramChatId: msg.chat.id, telegramChatTitle: msg.chat.title || msg.chat.username || 'Telegram chat' };
  await db.patch('workspaces', ws.id, { settings, rev: `${Date.now()}-tg` });
  await db.del('telegramLinks', link.id);
  await sendTelegram(msg.chat.id, `✅ Connected to “${ws.name}”. Deadline reminders for your team will appear here.`).catch(() => {});
  return { linked: true, workspaceId: ws.id };
}

/** Owner: point the bot at this server's webhook. */
export async function setupTelegramWebhook(baseUrl) {
  if (!telegramConfigured() || !process.env.TELEGRAM_WEBHOOK_SECRET) {
    throw new HttpError(503, 'Set TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME and TELEGRAM_WEBHOOK_SECRET on the server first');
  }
  const url = `${baseUrl}/api/telegram/webhook`;
  await tg('setWebhook', { url, secret_token: process.env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ['message'] });
  return { ok: true, url };
}
