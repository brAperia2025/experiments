// Render domain releases as aligned "tag  name  date" lines, newest first, top N.
export function formatTags(releases, limit = 10) {
  const rows = releases.slice(0, limit);
  const w = Math.max(0, ...rows.map((r) => r.tag.length));
  return rows
    .map((r) => `${r.tag.padEnd(w)}  ${r.name}${r.publishedAt ? "  " + r.publishedAt.slice(0, 10) : ""}`)
    .join("\n");
}
