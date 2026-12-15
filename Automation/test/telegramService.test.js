import assert from "node:assert/strict";
import test from "node:test";
import { createTelegramService } from "../src/services/telegram.js";

test("local polling startup can remove an existing webhook without dropping updates", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return { json: async () => ({ ok: true, result: true }) };
  };
  try {
    const telegram = createTelegramService({ token: "test-token", log: { log() {}, error() {} } });
    await telegram.deleteWebhook();
    assert.match(request.url, /\/bottest-token\/deleteWebhook$/u);
    assert.deepEqual(JSON.parse(request.options.body), { drop_pending_updates: false });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
