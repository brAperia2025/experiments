import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Target e2e for #1. Stays RED until #4 (fetch+format+cli) lands. Declared
// not-implemented signature: nonzero exit and no tag lines (a legible "not built").
test("e2e: `list cli/cli` prints latest release tags", () => {
  const r = spawnSync("node", ["src/cli.js", "list", "cli/cli", "--fixture", "fixtures/releases.cli-cli.json"], { encoding: "utf8" });
  assert.equal(r.status, 0, "cli exits 0");
  assert.match(r.stdout, /v2\.62\.0/, "lists the newest tag");
  assert.match(r.stdout, /v2\.61\.0/, "lists the next tag");
});
