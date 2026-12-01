// Finds the Telegram chat id for TELEGRAM_CHAT_ID.
// 1. Create a bot with @BotFather and copy its token.
// 2. Send any message to the bot from your own Telegram account.
// 3. Run (from frontend/):  TELEGRAM_BOT_TOKEN=<token> node scripts/telegram-chat-id.mjs
// It prints each chat's id, type and first name or title. The token is never printed.
const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
if (!token) {
  console.error("Set TELEGRAM_BOT_TOKEN in the environment first (see the comment at the top of this file).");
  process.exit(1);
}
try {
  const response = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, { signal: AbortSignal.timeout(15_000) });
  const body = await response.json();
  if (!body.ok) throw new Error(`Telegram said: ${body.description ?? response.status}`);
  const chats = new Map();
  for (const update of body.result ?? []) {
    const chat = (update.message ?? update.edited_message ?? update.channel_post ?? update.my_chat_member)?.chat;
    if (chat) chats.set(chat.id, chat);
  }
  if (!chats.size) {
    console.log("No chats yet. Send any message to your bot in Telegram, then run this again.");
  }
  for (const chat of chats.values()) console.log(`id: ${chat.id}   type: ${chat.type}   name: ${chat.first_name ?? chat.title ?? chat.username ?? "?"}`);
} catch (error) {
  console.error(`Could not read updates: ${String(error instanceof Error ? error.message : error).split(token).join("***")}`);
  process.exit(1);
}
