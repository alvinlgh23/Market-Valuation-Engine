import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadEnv } from "../src/utils/env.js";

test("runner environment overrides Automation dot-env values", async () => {
  const previousCwd = process.cwd();
  const previousValue = process.env.CFO_SNAPSHOT_PATH;
  const directory = await mkdtemp(join(tmpdir(), "automation-env-"));
  await writeFile(join(directory, ".env"), "CFO_SNAPSHOT_PATH=/wrong/from-dot-env.json\n");
  process.env.CFO_SNAPSHOT_PATH = "/correct/from-runner.json";
  process.chdir(directory);
  try {
    assert.equal(loadEnv().CFO_SNAPSHOT_PATH, "/correct/from-runner.json");
  } finally {
    process.chdir(previousCwd);
    if (previousValue === undefined) delete process.env.CFO_SNAPSHOT_PATH;
    else process.env.CFO_SNAPSHOT_PATH = previousValue;
  }
});
