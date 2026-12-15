import assert from "node:assert/strict";
import test from "node:test";
import { allowedTelegramUserIds, isTelegramUserAllowed } from "../src/security/telegramAllowlist.js";

test("single-user allowlist rejects other Telegram users", () => {
  const env = { TELEGRAM_ALLOWED_USER_ID: "12345" };
  assert.equal(isTelegramUserAllowed("12345", env), true);
  assert.equal(isTelegramUserAllowed("99999", env), false);
  assert.deepEqual([...allowedTelegramUserIds(env)], ["12345"]);
});

test("plural allowlist cannot grant access", () => {
  assert.equal(isTelegramUserAllowed("456", { TELEGRAM_ALLOWED_USER_IDS: "123,456" }), false);
});
