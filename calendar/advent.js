export const articleId = (url) =>
  url
    .match(
      /^https:\/\/qiita\.com\/Sabakan0123\/items\/([a-f0-9]{20})(?:[?#].*)?$/i,
    )?.[1]
    .toLowerCase();

export async function loadAdvent(api) {
  try {
    const response = await fetch(api + "/advent", {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return null;
    const feed = await response.json();
    if (
      !Array.isArray(feed.known) ||
      !Array.isArray(feed.rows) ||
      !feed.rows.length ||
      !feed.rows.every(
        (r) =>
          Array.isArray(r) &&
          r.length === 5 &&
          r.every((v) => typeof v === "string") &&
          /^\d{4}-\d\d-\d\d$/.test(r[0]) &&
          r[1].trim() &&
          r[2] === "Qiita" &&
          articleId(r[3]) &&
          /^2026-12-(0[1-9]|1\d|2[0-5])$/.test(r[4]),
      )
    )
      return null;
    return feed;
  } catch {
    return null;
  }
}

// Keep the GitHub records separate so a manual save never copies the feed.
export function mergeAdvent(records, feed) {
  if (!feed) return records.slice();
  const active = new Map(feed.rows.map((r) => [articleId(r[3]), r]));
  const known = new Set(feed.known);
  const rows = [];
  for (const r of records) {
    const id = articleId(r[3]);
    if (active.has(id)) continue;
    rows.push(
      known.has(id) && r[4]?.startsWith("2026-12-") ? r.slice(0, 4) : r,
    );
  }
  return rows.concat([...active.values()]);
}
