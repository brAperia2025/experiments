// GitHub releases seam. `rawReleases` returns the upstream array unchanged (the live
// probe target); `parseReleases` maps the raw upstream shape to the domain shape the
// rest of the app uses. The contract suite pins the raw fields both must agree on.

const API = "https://api.github.com";

export async function rawReleases(owner, repo, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl(`${API}/repos/${owner}/${repo}/releases?per_page=10`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "repo-releases" },
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${owner}/${repo}`);
  return await res.json();
}

// Map raw upstream releases -> domain releases: drop drafts, newest-first by
// published_at. Depends on the real API fields tag_name / published_at (pinned by
// the contract suite).
export function parseReleases(raw) {
  return raw
    .filter((r) => r.draft !== true)
    .map((r) => ({ tag: r.tag_name, name: r.name ?? "", publishedAt: r.published_at }))
    .sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
}
