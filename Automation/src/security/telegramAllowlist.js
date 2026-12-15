export function allowedTelegramUserIds(env = {}) {
  return new Set([env.TELEGRAM_ALLOWED_USER_ID].map((id) => String(id || "").trim()).filter(Boolean));
}
export function isTelegramUserAllowed(userId, env = {}) { return allowedTelegramUserIds(env).has(String(userId)); }
