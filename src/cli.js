// repo-releases CLI: `list <owner/repo> [--fixture path] [--limit N]`.
// Uses a local cache over the releases seam; with --fixture it reads a canned
// upstream response instead of the network (the fast/offline path).
import { readFileSync } from "node:fs";
import { rawReleases, parseReleases } from "./github.js";
import { ReleaseCache } from "./cache.js";
import { formatTags } from "./format.js";

const cache = new ReleaseCache({ ttlMs: 60_000 });

async function list(slug, { fixture, limit }) {
  const [owner, repo] = String(slug).split("/");
  if (!owner || !repo) throw new Error(`expected <owner/repo>, got "${slug}"`);
  const key = `${owner}/${repo}`;
  let parsed = cache.get(key);
  if (!parsed) {
    const raw = fixture
      ? JSON.parse(readFileSync(fixture, "utf8"))
      : await rawReleases(owner, repo);
    parsed = parseReleases(raw);
    cache.put(key, parsed);
  }
  return formatTags(parsed, limit);
}

function parseArgs(argv) {
  const [cmd, slug, ...rest] = argv;
  const opts = { limit: 10 };
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--fixture") opts.fixture = rest[++i];
    else if (rest[i] === "--limit") opts.limit = Number(rest[++i]);
  }
  return { cmd, slug, opts };
}

const { cmd, slug, opts } = parseArgs(process.argv.slice(2));
if (cmd !== "list" || !slug) {
  process.stderr.write("usage: repo-releases list <owner/repo> [--fixture path] [--limit N]\n");
  process.exit(2);
}
list(slug, opts)
  .then((out) => process.stdout.write(out + "\n"))
  .catch((err) => {
    process.stderr.write(String(err.message || err) + "\n");
    process.exit(1);
  });
