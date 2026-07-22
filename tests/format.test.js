import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReleases } from "../src/github.js";
import { formatTags, formatJson } from "../src/format.js";

test("parse maps real API fields and drops drafts", () => {
  const parsed = parseReleases([
    { tag_name: "v2", name: "two", published_at: "2024-02-01T00:00:00Z", draft: false, prerelease: false },
    { tag_name: "wip", name: "d", published_at: null, draft: true, prerelease: false },
    { tag_name: "v1", name: "one", published_at: "2024-01-01T00:00:00Z", draft: false, prerelease: false },
  ]);
  assert.deepEqual(parsed.map(r => r.tag), ["v2", "v1"], "drafts dropped, newest first");
});
test("format lists tag and name", () => {
  const out = formatTags([{ tag: "v2", name: "two", publishedAt: "2024-02-01T00:00:00Z" }], 5);
  assert.match(out, /v2\s+two/);
});

test("formatJson emits a JSON array of {tag,name,publishedAt}", () => {
  const out = formatJson([{ tag: "v2", name: "two", publishedAt: "2024-02-01T00:00:00Z" }], 5);
  assert.deepEqual(JSON.parse(out), [{ tag: "v2", name: "two", publishedAt: "2024-02-01T00:00:00Z" }]);
});
