import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rawReleases } from "../../src/github.js";

// Faithful iff the fixture satisfies the SAME contract the live response does.
async function load() {
  if (process.env.SW_TARGET === "live") return await rawReleases("cli", "cli"); // live target
  return JSON.parse(readFileSync(new URL("../../fixtures/releases.cli-cli.json", import.meta.url)));
}

test("releases seam contract: fields the parser relies on", async () => {
  const items = await load();
  assert.ok(Array.isArray(items) && items.length > 0, "non-empty array of releases");
  for (const r of items) {
    assert.equal(typeof r.tag_name, "string", "tag_name is a string (real API field)");
    assert.ok(r.published_at === null || /^\d{4}-\d{2}-\d{2}T/.test(r.published_at), "published_at ISO8601 or null");
    assert.equal(typeof r.draft, "boolean", "draft boolean present");
    assert.equal(typeof r.prerelease, "boolean", "prerelease boolean present");
  }
});
