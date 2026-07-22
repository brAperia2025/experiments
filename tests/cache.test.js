import { test } from "node:test";
import assert from "node:assert/strict";
import { ReleaseCache } from "../src/cache.js";

test("cache returns a fresh entry within TTL", () => {
  let now = 1000;
  const c = new ReleaseCache({ ttlMs: 500, clock: () => now });
  c.put("k", [1, 2]);
  now = 1400;
  assert.deepEqual(c.get("k"), [1, 2]);
});
test("cache expires an entry past TTL", () => {
  let now = 1000;
  const c = new ReleaseCache({ ttlMs: 500, clock: () => now });
  c.put("k", [1]);
  now = 1600;
  assert.equal(c.get("k"), undefined);
});
