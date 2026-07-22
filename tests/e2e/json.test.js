import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

test("e2e: `list --json` emits valid JSON with the newest tag", () => {
  const r = spawnSync("node", ["src/cli.js", "list", "cli/cli", "--json", "--fixture", "fixtures/releases.cli-cli.json"], { encoding: "utf8" });
  assert.equal(r.status, 0, "cli exits 0");
  const arr = JSON.parse(r.stdout);
  assert.equal(arr[0].tag, "v2.62.0", "newest tag first");
});
