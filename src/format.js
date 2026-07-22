// Render domain releases as a JSON array, newest first, top N (machine-readable).
export function formatJson(releases, limit = 10) {
  return JSON.stringify(releases.slice(0, limit), null, 2);
}

// Render domain releases as aligned "tag  name  date" lines, newest first, top N.
export function formatTags(releases, limit = 10) {
  const rows = releases.slice(0, limit);
  const w = Math.max(0, ...rows.map((r) => r.tag.length));
  return rows
    .map((r) => `${r.tag.padEnd(w)}  ${r.name}${r.publishedAt ? "  " + r.publishedAt.slice(0, 10) : ""}`)
    .join("\n");
}
