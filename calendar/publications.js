// Match only unambiguous plans, without writing derived URLs over manual records.
function key(row) {
  return (
    row[2].trim().toLowerCase() +
    "\n" +
    row[1].normalize("NFKC").trim().replace(/\s+/gu, " ")
  );
}
function uniqueByTitle(rows) {
  const byTitle = new Map();
  for (const row of rows) {
    const id = key(row);
    byTitle.set(id, byTitle.has(id) ? null : row);
  }
  return byTitle;
}
function identity(url) {
  return url.split(/[?#]/)[0].replace(/\/$/, "").toLowerCase();
}
export function resolvePlans(records, posts, adventRows = []) {
  const urls = new Map();
  for (const row of [...posts, ...adventRows]) {
    if (
      !Array.isArray(row) ||
      row.length < 4 ||
      !row.every((v) => typeof v === "string")
    )
      continue;
    const [date, title, platform, url] = row;
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !title.trim()) continue;
    if (
      !(
        platform === "Qiita" &&
        /^https:\/\/qiita\.com\/Sabakan0123\/items\/[0-9a-f]{20}$/i.test(url)
      ) &&
      !(
        platform === "Zenn" &&
        /^https:\/\/zenn\.dev\/sabakan1\/articles\/[a-z0-9_-]+$/i.test(url)
      )
    )
      continue;
    urls.set(identity(url), row);
  }
  const candidates = uniqueByTitle(urls.values());
  const plans = uniqueByTitle(records.filter((r) => !r[3]));
  const assigned = new Set(
    records.filter((r) => r[3]).map((r) => identity(r[3])),
  );
  return records.map((row) => {
    if (row[3] || plans.get(key(row)) !== row) return row;
    const post = candidates.get(key(row));
    if (!post || assigned.has(identity(post[3]))) return row;
    const resolved = post.slice(0, 4);
    if (row[4]) resolved.push(row[4]);
    return resolved;
  });
}
