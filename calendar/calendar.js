import { resolvePlans } from "./publications.js";
let publicPosts = [],
  resolvedRows = [];
function updateCalendar() {
  resolvedRows = resolvePlans(records, publicPosts, feed?.rows);
  data = mergeAdvent(resolvedRows, feed);
}
import { articleId, loadAdvent, mergeAdvent } from "./advent.js";
let records = [],
  feed = null;
const $ = (id) => document.getElementById(id),
  modal = $("modal");
// The public endpoint is also pinned by connect-src in the page's CSP.
const api = new URL($("calendar-api").href).origin;
let data = [],
  month = new Date(),
  archive = false,
  author = false,
  session = "",
  sha = "",
  canEdit = false,
  busy = false;
month.setDate(1);
const status = (msg) => ($("status").textContent = msg);
const random = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
let expiryTimer,
  pendingLogout = "";
async function call(path, body, credential = session, signal) {
  const r = await fetch(api + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(credential ? { Authorization: "Bearer " + credential } : {}),
    },
    body: JSON.stringify(body),
    redirect: "error",
    credentials: "omit",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(13000)])
      : AbortSignal.timeout(20000),
  });
  if (!r.ok) throw r.status;
  return r.json();
}
function lock() {
  clearTimeout(expiryTimer);
  session = "";
  canEdit = false;
  sha = "";
  collectionSha = "";
  clearStock();
  $("auth").textContent = "GitHubでログイン";
  document.body.classList.add("reader");
  modal.close();
  render();
}
async function logout() {
  if (session) pendingLogout = session;
  lock();
  $("auth").disabled = true;
  $("auth").textContent = "ログアウト中…";
  status("編集セッションを終了しています…");
  try {
    const result = await call("/logout", {}, pendingLogout);
    if (!result.revoked) throw Error();
    pendingLogout = "";
  } catch (error) {
    if (error === 401) pendingLogout = "";
  } finally {
    $("auth").disabled = false;
    $("auth").textContent = pendingLogout
      ? "ログアウトを再試行"
      : "GitHubでログイン";
    status(
      pendingLogout
        ? "この画面での編集を停止しました。サーバーでの失効を確認できません。接続を確認し、再試行してください。"
        : "ログアウトしました。",
    );
  }
}
$("auth").onclick = async () => {
  if (canEdit || pendingLogout) return logout();
  $("auth").disabled = true;
  try {
    const config = await fetch(api + "/oauth-config", {
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!config.ok) throw Error();
    const { clientId } = await config.json();
    if (typeof clientId !== "string" || !clientId) throw Error();
    const state = random(),
      verifier = random();
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(verifier),
    );
    const challenge = btoa(String.fromCharCode(...new Uint8Array(bytes)))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", "");
    sessionStorage.setItem(
      "calendar-login",
      JSON.stringify({
        state,
        verifier,
        time: Date.now(),
        view: location.hash,
      }),
    );
    location.assign(
      "https://github.com/login/oauth/authorize?" +
        new URLSearchParams({
          client_id: clientId,
          redirect_uri: "https://sabakan0123.github.io/calendar/",
          state,
          code_challenge: challenge,
          code_challenge_method: "S256",
          allow_signup: "false",
        }),
    );
    return true;
  } catch {
    $("auth").disabled = false;
    status(
      "ログインを開始できません。通信状況とブラウザのストレージ設定をご確認ください。",
    );
  }
};
async function init() {
  const loginRequested = location.hash === "#login" && !location.search;
  if (loginRequested) {
    history.replaceState(null, "", location.pathname);
    status("GitHubで本人確認を行います…");
    if (await $("auth").onclick()) return;
  }
  const loadingFeed = loadAdvent(api);
  const loadingPublications = fetch(api + "/publications", {
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(2600),
  })
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}));
  const callback = location.hash.startsWith("#oauth:");
  const params = new URLSearchParams(
    callback ? location.hash.slice(7) : location.search,
  );
  const code = params.get("code");
  if (callback || location.search)
    history.replaceState(
      null,
      "",
      location.pathname + (callback ? "" : location.hash),
    );
  readView();
  $("auth").disabled = true;
  document.body.classList.add("reader");
  try {
    if (code) {
      const pending = JSON.parse(
        sessionStorage.getItem("calendar-login") || "null",
      );
      sessionStorage.removeItem("calendar-login");
      if (
        !pending ||
        pending.state !== params.get("state") ||
        !Number.isSafeInteger(pending.time) ||
        pending.time > Date.now() ||
        Date.now() - pending.time > 600000
      )
        throw 401;
      const result = await call("/login", {
        code,
        verifier: pending.verifier,
        collections: true,
        stock: true,
      });
      if (!result.collections || !result.collectionSha) throw 502;
      if (
        !Array.isArray(result.stock?.ideas) ||
        !Number.isInteger(result.stock.version)
      )
        throw 502;
      ideas = result.stock.ideas;
      stockVersion = result.stock.version;
      stockOpen = true;
      collections = result.collections;
      collectionSha = result.collectionSha;
      if (
        ["#favorites", "#articles", "#recommendations"].includes(pending.view)
      )
        history.replaceState(null, "", pending.view);
      session = result.session;
      sha = result.sha;
      records = result.rows;
      canEdit = true;
      document.body.classList.remove("reader");
      $("auth").textContent = "ログアウト";
      status(
        "Sabakan として編集中 ・ カレンダーに登録した予定は公開されます。",
      );
      expiryTimer = setTimeout(function expire() {
        if (busy) {
          expiryTimer = setTimeout(expire, 1000);
          return;
        }
        if (canEdit) {
          lock();
          status("編集時間が終了しました。再ログインしてください。");
        }
      }, 1800000);
    } else if (!loginRequested) {
      status(params.has("error") ? "ログインをキャンセルしました。" : "");
    }
  } catch (e) {
    status(
      e === 429
        ? "ログイン回数の上限に達しました。60秒後にもう一度お試しください。"
        : e === 403
          ? "本人のみ編集できます。"
          : "ログインできませんでした。もう一度お試しください。",
    );
  }
  const listsReady = canEdit ? null : loadLists();
  if (!canEdit)
    try {
      const res = await fetch("/calendar/articles.json", { cache: "no-store" });
      if (!res.ok) throw Error();
      records = await res.json();
    } catch {
      status("記事を取得できません。ページを再読み込みしてください。");
    }
  await listsReady;
  const publications = await loadingPublications;
  likes = publications.counts || {};
  publicPosts = Array.isArray(publications.rows) ? publications.rows : [];
  feed = await loadingFeed;
  updateCalendar();
  $("auth").disabled = false;
  readView();
  render();
  if (author && location.hash !== "#profile")
    profileSection()?.scrollIntoView();
}
const dateKey = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
const today = dateKey(new Date()),
  esc = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
const displayDate = (row) => row[4] || row[0];
let collections = { picks: [], favorites: [] },
  collectionSha = "",
  likes = {},
  listsUnavailable = false;

async function loadLists() {
  try {
    const r = await fetch("/calendar/collections.json", { cache: "no-store" });
    if (!r.ok) throw Error();
    const value = await r.json();
    if (!Array.isArray(value.picks) || !Array.isArray(value.favorites))
      throw Error();
    collections = value;
  } catch {
    listsUnavailable = true;
    status("リストを取得できませんでした。再読み込みしてください。");
  }
}

async function saveLists(changes) {
  if (!canEdit || !collectionSha || busy) return;
  const next = { ...collections, ...changes };
  busy = true;
  const controls = [
    ...document.querySelectorAll(
      "header button, #content button,dialog button,dialog input,dialog textarea",
    ),
  ].filter((el) => !el.disabled);
  controls.forEach((b) => (b.disabled = true));
  modal.oncancel = (e) => e.preventDefault();
  status("GitHubに保存しています…");
  try {
    const result = await call("/save", {
      kind: "collections",
      sha: collectionSha,
      collections: next,
    });
    collectionSha = result.sha;
    collections = next;
    modal.close();
    render();
    status("保存しました。公開ページへの反映には少し時間がかかります。");
  } catch (e) {
    const message =
      e === 409 || e === 422
        ? "別の更新があります。入力内容を控えて再ログインしてください。"
        : e === 401 || e === 403
          ? "編集時間が終了しました。入力内容を控えて再ログインしてください。"
          : e === 429
            ? "60秒後にもう一度お試しください。"
            : "保存できませんでした。URLと入力内容を確認してください。";
    status(message);
    alert(message);
  } finally {
    modal.oncancel = null;
    controls.forEach((b) => (b.disabled = false));
    busy = false;
  }
}
function safeUrl(input) {
  try {
    const url = new URL(input.trim());
    if (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {}
  return "";
}
let favoriteOrder = "new";
const addedDate = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function showFavorites() {
  const favorites = collections.favorites;
  const visible = favorites.map((item, i) => ({ item, i }));
  const sign = favoriteOrder === "new" ? -1 : 1;
  visible.sort(
    (a, b) =>
      sign * ((a.item.addedAt ?? 0) - (b.item.addedAt ?? 0) || b.i - a.i),
  );
  const sortButtons = Object.entries({
    new: "New",
    old: "Old",
  })
    .map(
      ([key, label]) =>
        `<button data-fav-sort="${key}" aria-pressed="${key === favoriteOrder}">${label}</button>`,
    )
    .join("");
  $("heading").innerHTML = "Reading <i>List</i>";
  $("subtitle").textContent = "好きな記事";
  document.title = "Sabakan. — Reading List";
  $("content").innerHTML =
    `<div class="rec-head fav-heading"><h2>Favorites <span>${favorites.length}</span></h2><div class="sorter" role="group" aria-label="好きな記事の並び順">${sortButtons}</div>${canEdit ? '<button class="primary" id="newFav">＋ 記事を追加</button>' : ""}</div>` +
    (listsUnavailable
      ? ""
      : favorites.length
        ? '<div class="fav-list">' +
          visible
            .map(
              ({ item, i }) => `<article class="favorite">
 <a href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">
 <span class="fav-art" aria-hidden="true"></span>
 <span class="fav-body"><small>${esc(new URL(item.url).hostname)}${item.addedAt ? `　·　${addedDate.format(item.addedAt)} 追加` : ""}</small><strong>${esc(item.title)}</strong>${item.note ? `<span class="fav-note">${esc(item.note)}</span>` : ""}</span><span aria-hidden="true">↗</span></a>
 ${canEdit ? `<div class="fav-buttons"><button data-editfav="${i}">編集</button></div>` : ""}</article>`,
            )
            .join("") +
          "</div>"
        : '<div class="empty-fav"><span class="book" aria-hidden="true"><svg viewBox="0 0 48 48" width="46" height="46" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M24 13Q14 7 4 10v26q10-3 20 3 10-6 20-3V10q-10-3-20 3v26M34 9v14l-4-3-4 3V12"/></svg></span>まだ記事がありません</div>');
  document.querySelectorAll("[data-fav-sort]").forEach(
    (button) =>
      (button.onclick = () => {
        favoriteOrder = button.dataset.favSort;
        showFavorites();
        document
          .querySelector('[data-fav-sort="' + favoriteOrder + '"]')
          .focus({ preventScroll: true });
      }),
  );
  if (!canEdit) return;
  $("newFav").onclick = () => editFavorite(-1);
  document
    .querySelectorAll("[data-editfav]")
    .forEach((b) => (b.onclick = () => editFavorite(+b.dataset.editfav)));
}
function connectTitle() {
  const field = $("favURL"),
    title = $("favTitle"),
    hint = $("lookupHint"),
    retry = $("lookupAgain");
  let task,
    timer,
    auto = "",
    revision = 0;
  function schedule(force = false) {
    clearTimeout(timer);
    task?.abort();
    const url = safeUrl(field.value),
      id = ++revision;
    if (!force && title.value === auto) title.value = "";
    auto = "";
    hint.textContent = "";
    retry.hidden = true;
    if (!url) return;
    if (!force && title.value.trim()) {
      retry.hidden = false;
      return;
    }
    const initial = title.value;
    hint.textContent = "タイトルを取得中…";
    timer = setTimeout(
      async () => {
        task = new AbortController();
        try {
          if (!canEdit || !modal.open || !field.isConnected) return;
          const { title: value } = await call(
            "/title",
            { url },
            session,
            task.signal,
          );
          if (!value) throw Error();
          if (id !== revision || title.value !== initial || !modal.open) return;
          title.value = auto = value;
          title.style.height = "auto";
          title.style.height = Math.min(title.scrollHeight + 3, 170) + "px";
          hint.textContent = "タイトルを取得しました";
          retry.hidden = false;
        } catch (e) {
          if (id !== revision) return;
          hint.textContent =
            e === 429
              ? "60秒後に再取得できます。"
              : "取得できませんでした。手入力できます。";
          retry.hidden = false;
        }
      },
      force ? 0 : 520,
    );
  }
  field.oninput = () => schedule();

  title.oninput = () => {
    revision++;
    clearTimeout(timer);
    task?.abort();
    auto = "";
    hint.textContent = "";
    retry.hidden = !safeUrl(field.value);
  };
  retry.hidden = !field.value;
  retry.onclick = () => schedule(true);
  modal.addEventListener(
    "close",
    () => {
      revision++;
      clearTimeout(timer);
      task?.abort();
    },
    { once: true },
  );
}

function editFavorite(index) {
  if (!canEdit || busy) return;
  const favorites = collections.favorites.slice();
  const item = favorites[index] || { title: "", url: "", note: "" };
  popup(
    index < 0 ? "好きな記事を追加" : "好きな記事を編集",
    `<form id="favForm">
 <label>記事URL<input id="favURL" type="url" maxlength="2048" placeholder="https://" required value="${esc(item.url)}"></label>
 <div class="lookup"><span id="lookupHint" role="status"></span><button id="lookupAgain" type="button">再取得</button></div><label>タイトル<textarea id="favTitle" required maxlength="250" rows="2" placeholder="URLから自動取得">${esc(item.title)}</textarea></label>
 <label>ひとこと（任意）<textarea rows="3" id="favNote" maxlength="400">${esc(item.note)}</textarea></label>
 <p class="hint">ひとことを含めて公開されます。</p><p role="alert" class="danger" id="favError"></p><div class="actions">${index >= 0 ? '<button type="button" class="danger" id="removeFav">削除</button>' : ""}<button class="primary right">保存</button></div></form>`,
  );
  connectTitle();
  if (index >= 0)
    $("removeFav").onclick = () => {
      if (canEdit && confirm("好きな記事から削除しますか？")) {
        saveLists({ favorites: favorites.filter((_, i) => i !== index) });
      }
    };
  $("favForm").onsubmit = (e) => {
    e.preventDefault();
    if (!canEdit || busy) return;
    const url = safeUrl($("favURL").value),
      title = $("favTitle").value.trim(),
      note = $("favNote").value.trim();
    if (!url || !title) {
      $("favError").textContent =
        "http または https のURLとタイトルを入力してください。";
      return;
    }
    if (favorites.some((x, i) => i !== index && x.url === url)) {
      $("favError").textContent = "このURLは登録済みです。";
      return;
    }
    const next = favorites.slice();
    if (index < 0) next.unshift({ title, url, note, addedAt: Date.now() });
    else next[index] = { ...item, title, url, note };
    saveLists({ favorites: next });
  };
}
let order = "new",
  marked = null;
const published = () =>
  data
    .filter((r) => r[3])
    .sort(
      (a, b) =>
        b[0].localeCompare(a[0]) ||
        displayDate(b).localeCompare(displayDate(a)),
    );
function popularity(r) {
  const id =
    articleId(r[3]) ??
    r[3].match(/^https:\/\/zenn\.dev\/sabakan1\/articles\/([\w-]+)/)?.[1];
  return Number.isSafeInteger(likes[id]) ? likes[id] : null;
}
let recommended = false;
function selectedPosts() {
  return collections.picks
    .map((url) => published().find((r) => r[3] === url))
    .filter(Boolean);
}
function compare(a, b) {
  if (order === "likes" && popularity(a) !== popularity(b))
    return (popularity(b) ?? -1) - (popularity(a) ?? -1);
  const diff =
    a[0].localeCompare(b[0]) || displayDate(a).localeCompare(displayDate(b));
  return order === "old" ? diff : -diff;
}
function sorter() {
  return (
    '<div class="sorter" role="group" aria-label="記事の並び順">' +
    Object.entries({ new: "New", old: "Old", likes: "Likes" })
      .map(
        ([k, label]) =>
          `<button data-sort="${k}" aria-pressed="${order === k}">${label}</button>`,
      )
      .join("") +
    "</div>"
  );
}
function jumpLinks() {
  const rows = published();
  if (!rows.length) return "";
  return (
    '<div class="ends">' +
    [rows[0], rows.at(-1)]
      .map(
        (r, i) =>
          `<button data-jump="${data.indexOf(r)}"><span>${i ? "Old" : "New"}</span><time>${r[0].replaceAll("-", ".")}</time><strong>${esc(r[1])}</strong><b aria-hidden="true">→</b></button>`,
      )
      .join("") +
    "</div>"
  );
}
function recommendations() {
  const picks = selectedPosts();
  if (!picks.length && !canEdit) return "";
  return `<section class="recommend"><div class="rec-head"><h2>Recommendations <small>読んでほしい記事</small></h2>${canEdit ? '<button id="choose">おすすめを編集</button>' : ""}</div><div class="picks">${picks.map((r, i) => `<button class="pick" data-id="${data.indexOf(r)}"><span class="painting"><span>${esc(r[2] === "NTT docomo Business Engineers' Blog" ? "NTT docomo Business" : r[2])}</span>${popularity(r) != null ? `<span aria-label="${popularity(r)}いいね">♥ ${popularity(r)}</span>` : ""}</span><span class="pick-body"><small>${r[0].replaceAll("-", ".")}</small><strong>${esc(r[1])}</strong><b aria-hidden="true">↗</b></span></button>`).join("")}</div></section>`;
}
function choose() {
  if (!canEdit || busy) return;
  const draft = selectedPosts();
  popup(
    "おすすめを編集",
    '<div class="chooser"></div><div class="pick-actions"><button id="defaults">変更を戻す</button><button id="apply" class="primary"></button></div>',
  );
  function paint() {
    const box = modal.querySelector(".chooser"),
      scroll = box.scrollTop;
    box.innerHTML = [...draft, ...published().filter((r) => !draft.includes(r))]
      .map(
        (r, i) =>
          `<div class="option"><button data-pick="${data.indexOf(r)}" aria-pressed="${draft.includes(r)}"><span>${draft.includes(r) ? draft.indexOf(r) + 1 : ""}</span><span><small>${esc(r[2])}　${r[0]} ${popularity(r) != null ? "　♥ " + popularity(r) : ""}</small>${esc(r[1])}</span></button>${i < draft.length ? `<button data-move="-1" aria-label="上へ" ${i === 0 ? "disabled" : ""}>↑</button><button data-move="1" aria-label="下へ" ${i === draft.length - 1 ? "disabled" : ""}>↓</button>` : ""}</div>`,
      )
      .join("");
    box.scrollTop = scroll;
    $("apply").textContent = "決定（" + draft.length + "件）";
    box.onclick = (e) => {
      const el = e.target.closest(".option")?.querySelector("[data-pick]");
      if (!el) return;
      const r = data[+el.dataset.pick];
      if (e.target.dataset.move) {
        const from = draft.indexOf(r),
          to = from + Number(e.target.dataset.move);
        [draft[from], draft[to]] = [draft[to], draft[from]];
      } else if (draft.includes(r)) draft.splice(draft.indexOf(r), 1);
      else draft.push(r);
      paint();
      box
        .querySelector('[data-pick="' + el.dataset.pick + '"]')
        .focus({ preventScroll: true });
    };
  }
  paint();
  $("defaults").onclick = () => {
    draft.splice(0, draft.length, ...selectedPosts());
    paint();
  };
  $("apply").onclick = () => {
    const unavailable = collections.picks.filter(
      (url) => !published().some((r) => r[3] === url),
    );
    saveLists({ picks: [...draft.map((r) => r[3]), ...unavailable] });
  };
}
function bindTools() {
  if (archive && canEdit) $("choose").onclick = choose;

  document.querySelectorAll("[data-sort]").forEach(
    (b) =>
      (b.onclick = () => {
        order = b.dataset.sort;
        render();
        document
          .querySelector('[data-sort="' + order + '"]')
          .focus({ preventScroll: true });
      }),
  );
  document.querySelectorAll("[data-jump]").forEach(
    (b) =>
      (b.onclick = () => {
        marked = data[+b.dataset.jump];
        month = new Date(displayDate(marked).slice(0, 7) + "-01T00:00");
        render();
        const target = document.querySelector(
          '.grid [data-id="' + data.indexOf(marked) + '"]',
        );
        target.closest(".day").classList.add("marked");
        target.scrollIntoView({ block: "center" });
        details(data.indexOf(marked));
      }),
  );
}

function entries(arr) {
  return (
    '<div class="list">' +
    arr
      .map(
        (r) =>
          '<button class="item" data-id="' +
          data.indexOf(r) +
          '"><time>' +
          r[0] +
          '</time><small><i class="dot ' +
          (r[3] ? "" : "gold") +
          '"></i> ' +
          esc(r[2]) +
          (r[4] ? " ・ アドカレ" : "") +
          (r[3] ? "" : "・予定") +
          "</small><strong>" +
          esc(r[1]) +
          '</strong><span class="right">' +
          (popularity(r) != null
            ? '<span class="heart" aria-label="' +
              popularity(r) +
              'いいね">♥ ' +
              popularity(r) +
              "</span>"
            : "") +
          "→</span></button>",
      )
      .join("") +
    "</div>"
  );
}
function profileSection() {
  const target = document.getElementById(location.hash.slice(1));
  return target?.closest("#bio section") ? target : null;
}
function readView() {
  author = location.hash === "#profile" || Boolean(profileSection());
  recommended = ["#favorites", "#recommendations"].includes(location.hash);
  archive = location.hash === "#articles" || location.hash === "#information";
}
let ideas = [],
  stockVersion = 0;
function clearStock() {
  ideas = [];
  stockVersion = 0;
  stockOpen = false;
  draftTitle = "";
  ideaSort = "new";
  modal.replaceChildren();
  $("stockBox")?.remove();
}
async function writeStock(next) {
  const result = await call("/ideas", { ideas: next, version: stockVersion });
  ideas = next;
  stockVersion = result.version;
}
async function saveIdeas(next, adding = false) {
  if (!canEdit || busy) return;
  busy = true;
  const controls = [
    ...document.querySelectorAll(
      "#auth,#stockBox input,#stockBox button,dialog input,dialog button",
    ),
  ].filter((b) => !b.disabled);
  controls.forEach((b) => (b.disabled = true));
  modal.oncancel = (e) => e.preventDefault();
  try {
    await writeStock(next);
    modal.close();
    stockOpen = true;
    if (adding) draftTitle = "";
    render();
    if (adding) $("ideaTitle")?.focus();
    status("書く予定を保存しました。");
  } catch (e) {
    if (e === 401 || e === 403) {
      lock();
      status("編集時間が終了しました。再ログインしてください。");
      return;
    }
    const message =
      e === 409
        ? "別の画面で更新されました。入力内容を控えて再ログインしてください。"
        : e === 429
          ? "60秒後にもう一度お試しください。"
          : "書く予定を保存できませんでした。";
    status(message);
    alert(message);
  } finally {
    busy = false;
    controls.forEach((b) => (b.disabled = false));
    modal.oncancel = null;
  }
}
function scheduleIdea(index, day, title, site) {
  if (!canEdit || busy) return;
  if (records.some((r) => r[0] === day && r[1] === title && r[2] === site))
    return alert("同じ予定が登録済みです。");
  save(day, [...records, [day, title, site, ""]], index);
}
let stockOpen = false,
  ideaSort = "new",
  draftTitle = "";
function drawStock() {
  if (!canEdit || author || archive || recommended) return;
  const items = ideas.map((x, i) => ({ x, i }));
  if (ideaSort === "old") items.reverse();
  const box = document.createElement("details");
  box.id = "stockBox";
  box.open = stockOpen;
  box.ontoggle = () => {
    if (box.isConnected) stockOpen = box.open;
  };
  box.innerHTML = `<summary>書く予定 <span class="stock-count">${ideas.length}</span><span class="stock-private"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>自分のみ</span></summary>
 <div id="stockPanel"><form id="quick" class="quick"><input id="ideaTitle" maxlength="250" required value="${esc(draftTitle)}" placeholder="書きたい記事のタイトル" aria-label="書きたい記事のタイトル" autocomplete="off"><button class="primary">＋ ストック</button></form>
 ${ideas.length > 1 ? `<div class="stock-toolbar"><div class="sorter" aria-label="追加順" role="group"><button data-order="new" aria-pressed="${ideaSort === "new"}">New</button><button data-order="old" aria-pressed="${ideaSort === "old"}">Old</button></div></div>` : ""}
 <div class="stockRows">${items.map(({ x, i }) => `<article class="stockRow"><div><small>${addedDate.format(x.time)} 追加</small><strong>${esc(x.title)}</strong></div><div class="stockTools"><button data-revise="${i}">編集</button><button class="box" data-plan="${i}">日付を決める →</button></div></article>`).join("")}</div></div>`;
  $("content").querySelector(".grid").before(box);
  $("ideaTitle").oninput = (e) => (draftTitle = e.target.value);
  $("quick").onsubmit = (e) => {
    e.preventDefault();
    const title = $("ideaTitle").value.trim();
    if (!title || !canEdit || busy) return;
    saveIdeas([{ title, time: Date.now() }, ...ideas], true);
  };
  box.querySelectorAll("[data-order]").forEach(
    (b) =>
      (b.onclick = () => {
        ideaSort = b.dataset.order;
        stockOpen = true;
        render();
      }),
  );
  box
    .querySelectorAll("[data-revise]")
    .forEach((b) => (b.onclick = () => editIdea(+b.dataset.revise, false)));
  box
    .querySelectorAll("[data-plan]")
    .forEach((b) => (b.onclick = () => editIdea(+b.dataset.plan, true)));
}
function editIdea(index, plan) {
  if (!canEdit || busy) return;
  const item = ideas[index];
  popup(
    plan ? "カレンダーに登録" : "タイトルを編集",
    `<form id="ideaForm"><label>タイトル<input id="draftName" autocomplete="off" value="${esc(item.title)}" required maxlength="250"></label>
 ${plan ? `<label>執筆予定日<input type="date" min="1000-01-01" max="9999-12-31" id="planDate" value="${dateKey(month).slice(0, 7) === today.slice(0, 7) ? today : dateKey(month)}" required></label><label>投稿先<input list="platforms" id="planSite" value="Qiita" required maxlength="80"><datalist id="platforms"><option>Qiita</option><option>Zenn</option><option>note</option><option>個人サイト</option></datalist></label>` : ""}
 ${plan ? '<p class="hint">タイトル・日付・投稿先を公開カレンダーとGitHubに保存します。</p>' : ""}<div class="actions">${plan ? "" : '<button class="danger" type="button" id="removeIdea">削除</button>'}<button class="primary right">${plan ? "予定を公開" : "保存"}</button></div></form>`,
  );
  if (!plan)
    $("removeIdea").onclick = () => {
      if (canEdit && confirm("このストックを削除しますか？")) {
        saveIdeas(ideas.filter((_, i) => i !== index));
      }
    };
  $("ideaForm").onsubmit = (e) => {
    e.preventDefault();
    const title = $("draftName").value.trim();
    if (!canEdit || !title) return;
    if (plan) {
      const day = $("planDate").value,
        site = $("planSite").value.trim();
      if (!site) return;
      scheduleIdea(index, day, title, site);
    } else {
      saveIdeas(ideas.map((x, i) => (i === index ? { ...x, title } : x)));
    }
  };
}

function render() {
  const currentView = recommended
    ? "recommended"
    : author
      ? "author"
      : archive
        ? "all"
        : "cal";
  for (const id of ["cal", "all", "recommended", "author"]) {
    $(id).classList.toggle("active", id === currentView);
    $(id).setAttribute("aria-pressed", String(id === currentView));
  }
  $("cover").hidden = author;
  $("heading").innerHTML = archive
    ? "Writing <i>Archive</i>"
    : "Writing <i>Calendar</i>";
  $("subtitle").textContent = archive
    ? "Sabakan の公開記事"
    : "Sabakan の技術記事と執筆予定";
  $("bio").hidden = !author;
  if (author) scheduleHighlight();
  $("content").hidden = author;
  document.title = author
    ? "Sabakan. — Portfolio"
    : archive
      ? "Sabakan. — Writing Archive"
      : "Sabakan. — Writing Calendar";
  if (recommended) {
    showFavorites();
    return;
  }
  if (author) {
    $("content").replaceChildren();
    return;
  }
  const y = month.getFullYear(),
    m = month.getMonth(),
    start = (month.getDay() + 6) % 7,
    n = Math.ceil((start + new Date(y, m + 1, 0).getDate()) / 7) * 7;
  const sorted = data.slice().sort(compare),
    posts = sorted.filter((r) => r[3]),
    current = sorted.filter((r) =>
      displayDate(r).startsWith(dateKey(month).slice(0, 7)),
    );
  let html =
    (archive ? recommendations() : jumpLinks()) +
    '<div class="bar">' +
    (archive
      ? "<h2>Articles <span>" + posts.length + "</span></h2>" + sorter()
      : "<h2>" +
        month.toLocaleString("en-US", { month: "long" }) +
        "<span>" +
        y +
        '</span></h2><button class="box arrow" id="prev" aria-label="前月">‹</button><button class="box arrow" id="next" aria-label="翌月">›</button><button class="box" id="now">今日</button><div class="right legend"><span><i class="dot"></i>公開済み ' +
        current.filter((r) => r[3]).length +
        '</span><span><i class="dot gold"></i>執筆予定 ' +
        current.filter((r) => !r[3]).length +
        "</span></div>") +
    '<button class="primary" id="add" aria-label="記事を追加"><span>＋</span>記事を追加</button></div>';
  if (archive) html += entries(posts);
  else {
    html +=
      '<div class="grid">' +
      "MON TUE WED THU FRI SAT SUN"
        .split(" ")
        .map((s) => '<div class="weekday">' + s + "</div>")
        .join("");
    for (let i = 0; i < n; i++) {
      let d = new Date(y, m, i - start + 1),
        k = dateKey(d),
        items = data.filter((r) => displayDate(r) === k);
      html +=
        '<div class="day ' +
        (d.getMonth() !== m ? "off " : "") +
        (k === today ? "today" : "") +
        '" data-day="' +
        k +
        '"><button class="num" aria-label="' +
        k +
        ' に追加">' +
        d.getDate() +
        "</button>";
      for (let r of items)
        html +=
          '<button class="entry ' +
          (r[3] ? "" : "plan") +
          '" data-id="' +
          data.indexOf(r) +
          '" title="' +
          esc(r[1]) +
          '" aria-label="' +
          esc(r[1]) +
          '"><span class="meta">' +
          esc(r[2]) +
          "<span>" +
          (r[3] ? "↗" : "予定") +
          '</span></span><span class="title">' +
          esc(r[1]) +
          "</span></button>";
      html += "</div>";
    }
    html +=
      '</div><div class="month-list"><div class="legend"><span><i class="dot"></i>公開済み</span><span><i class="dot gold"></i>執筆予定</span></div><div class="subbar"><h3>' +
      (m + 1) +
      "月の記事と予定</h3>" +
      sorter() +
      "</div>" +
      (current.length
        ? entries(current)
        : '<p class="hint">この月の記事と予定はありません。</p>') +
      "</div>";
  }
  $("content").innerHTML = html;
  bindTools();
  drawStock();
  if (!archive) {
    $("prev").onclick = () => {
      month.setMonth(m - 1);
      render();
    };
    $("next").onclick = () => {
      month.setMonth(m + 1);
      render();
    };
    $("now").onclick = () => {
      month = new Date(today.slice(0, 7) + "-01T00:00");
      render();
    };
  }
  if (!canEdit) {
    $("add").remove();
    document.querySelectorAll(".num").forEach((n) => {
      n.disabled = true;
      n.style.pointerEvents = "none";
      n.style.color = "inherit";
      n.removeAttribute("aria-label");
    });
  } else
    $("add").onclick = () =>
      edit(
        -1,
        archive || today.startsWith(dateKey(month).slice(0, 7))
          ? today
          : dateKey(month),
      );
}
function popup(title, body) {
  modal.innerHTML =
    '<div class="spread"><h2>' +
    title +
    '</h2><button id="close" class="close" aria-label="閉じる">×</button></div>' +
    body;
  $("close").onclick = () => modal.close();
  if (!modal.open) modal.showModal();
}
function details(i) {
  let [d, t, p, u, advent] = data[i];
  popup(
    advent ? "アドカレ " + advent : d,
    '<p class="hint">' +
      esc(p) +
      " ・ " +
      (u ? "公開済み" : "執筆予定") +
      (advent && u ? " ・ 公開日 " + d : "") +
      '</p><p class="detail-title">' +
      esc(t) +
      '</p><div class="actions">' +
      (/^https?:\/\//i.test(u)
        ? '<a class="primary" target="_blank" rel="noopener noreferrer" href="' +
          esc(u) +
          '">' +
          esc(p) +
          "で読む ↗</a>"
        : "") +
      '<button id="edit" class="box">' +
      (u ? "編集" : "予定を編集・URLを登録") +
      "</button></div>",
  );
  if (!canEdit) $("edit").remove();
  else if (feed?.rows.includes(data[i])) {
    $("edit").textContent = "Qiitaで編集";
    $("edit").onclick = () =>
      window.open(
        "https://qiita.com/drafts/" + articleId(u) + "/edit",
        "_blank",
        "noopener,noreferrer",
      );
  } else $("edit").onclick = () => edit(i, d);
}
function edit(i, d) {
  if (!canEdit) return;
  const index =
    i < 0
      ? -1
      : resolvedRows.includes(data[i])
        ? resolvedRows.indexOf(data[i])
        : records.findIndex((r) => r[3] && r[3] === data[i][3]);
  if (i >= 0 && index < 0) return;
  let [, t, p, u] = data[i] || [d, "", "Qiita", ""];
  popup(
    i < 0 ? "記事を追加" : "記事を編集",
    '<form id="form"><label>公開日・予定日<input id="date" type="date" min="1000-01-01" max="9999-12-31" required value="' +
      d +
      '"></label><label>アドカレ担当日（任意）<input id="advent" type="date" min="1000-12-01" max="9999-12-25" value="' +
      (data[i]?.[4] || "") +
      '"></label><label>タイトル<input id="title" required maxlength="250" value="' +
      esc(t) +
      '"></label><label>投稿先<input id="platform" required list="sites" maxlength="80" value="' +
      esc(p) +
      '"><datalist id="sites"><option>Qiita</option><option>Zenn</option><option>note</option><option>GitHub</option><option>個人サイト</option></datalist></label><label>記事URL<input id="url" type="url" placeholder="https://" value="' +
      esc(u) +
      '"></label><p class="hint">URLが空欄なら執筆予定です。Qiita・Zennは同じタイトルの公開記事を自動で反映します。予定も公開されます。</p><div class="actions">' +
      (i >= 0
        ? '<button type="button" id="del" class="danger">削除</button>'
        : "") +
      '<button class="primary right">保存して公開</button></div></form>',
  );
  if (i >= 0)
    $("del").onclick = () => {
      if (confirm("このカレンダーから削除しますか？")) {
        save(
          displayDate(data[i]),
          records.filter((_, idx) => idx !== index),
        );
      }
    };
  $("form").onsubmit = (e) => {
    e.preventDefault();
    let row = ["date", "title", "platform", "url"].map((k) =>
      $(k).value.trim(),
    );
    if (!row[1] || !row[2])
      return alert("タイトルと投稿先を入力してください。");
    if (row[3] && !/^https?:\/\//i.test(row[3]))
      return alert("http または https のURLを入力してください。");
    if (feed?.rows.some((r) => articleId(r[3]) === articleId(row[3])))
      return alert("このURLはQiitaから同期済みです。");
    if (row[3] && resolvedRows.some((r, j) => j !== index && r[3] === row[3]))
      return alert("このURLは登録済みです。");
    const advent = $("advent").value;
    if (advent) {
      if (!/^\d{4}-12-(0[1-9]|1\d|2[0-5])$/.test(advent))
        return alert("アドカレ担当日は12月1日〜25日を選んでください。");
      row.push(advent);
    }
    const next = records.slice();
    next[index < 0 ? records.length : index] = row;
    save(displayDate(row), next);
  };
}

async function save(d, rows, ideaIndex = -1) {
  if (!canEdit || busy) return;
  busy = true;
  $("auth").disabled = true;
  const controls = modal.querySelectorAll("input,button");
  controls.forEach((b) => (b.disabled = true));
  modal.oncancel = (e) => e.preventDefault();
  status("GitHubに保存しています…");
  try {
    const result = await call("/save", { sha, rows });
    sha = result.sha;
    records = rows;
    let removalFailed = false;
    if (ideaIndex >= 0) {
      try {
        await writeStock(ideas.filter((_, i) => i !== ideaIndex));
        stockOpen = false;
      } catch {
        removalFailed = true;
      }
    }
    updateCalendar();
    modal.close();
    month = new Date(d.slice(0, 7) + "-01T00:00");
    recommended = author = archive = false;
    history.replaceState(null, "", "/");
    render();
    status(
      removalFailed
        ? "予定は公開済みです。ストックの削除に失敗しました。再ログインして確認してください。"
        : "保存しました。公開ページへの反映には少し時間がかかります。",
    );
  } catch (e) {
    const msg =
      e === 429
        ? "保存回数の上限に達しました。入力内容は残っています。60秒後に保存してください。"
        : e === 409 || e === 422
          ? "別の更新があります。入力内容を控え、再ログインして最新の状態をご確認ください。"
          : e === 401 || e === 403
            ? "認証が切れました。入力内容を控えて再ログインしてください。"
            : e === 400
              ? "タイトル・投稿先・URLを確認してください。"
              : "保存を確認できません。再ログインして最新の状態をご確認ください。";
    status(msg);
    alert(msg);
  } finally {
    busy = false;
    controls.forEach((b) => (b.disabled = false));
    $("auth").disabled = false;
    modal.oncancel = null;
  }
}
$("content").onclick = (e) => {
  let item = e.target.closest("[data-id]"),
    day = e.target.closest("[data-day]");
  if (item) details(+item.dataset.id);
  else if (day) {
    let d = day.dataset.day,
      rows = data.filter((r) => displayDate(r) === d);
    if (rows.length && matchMedia("(max-width:820px)").matches) {
      popup(
        d,
        entries(rows) +
          '<br><button class="box" id="more">＋ 記事を追加</button>',
      );
      if (canEdit) $("more").onclick = () => edit(-1, d);
      else $("more").remove();
    } else if (canEdit) edit(-1, d);
  }
};
modal.onclick = (e) => {
  let item = e.target.closest("[data-id]");
  if (item) details(+item.dataset.id);
};
function showView(hash) {
  if (hash !== location.hash) history.pushState(null, "", hash || "/");
  readView();
  render();
  window.scrollTo(0, 0);
}
$("cal").onclick = () => showView("");
$("recommended").onclick = () => showView("#favorites");
$("all").onclick = () => showView("#articles");
$("author").onclick = () => showView("#profile");
document.querySelector(".logo").onclick = (event) => {
  event.preventDefault();
  showView("");
};
document.querySelector('footer a[href="#top"]').onclick = (event) => {
  event.preventDefault();
  window.scrollTo(0, 0);
  document.querySelector(".logo").focus({ preventScroll: true });
};
window.addEventListener("popstate", () => {
  readView();
  render();
  if (author && location.hash !== "#profile")
    profileSection()?.scrollIntoView();
});
const jumpBar = document.querySelector(".jump");
const shortcuts = Array.from(jumpBar.querySelectorAll("a"));
const sections = shortcuts.map((a) => document.querySelector(a.hash));
let highlightFrame;
function scheduleHighlight() {
  if (!author || highlightFrame) return;
  highlightFrame = requestAnimationFrame(() => {
    highlightFrame = null;
    const threshold = jumpBar.getBoundingClientRect().bottom + 65;
    let current = sections.findLastIndex(
      (section) => section.getBoundingClientRect().top <= threshold,
    );
    if (
      window.scrollY + innerHeight >=
      document.documentElement.scrollHeight - 2
    ) {
      const target = sections.findIndex(
        (section) =>
          "#" + section.id === location.hash &&
          section.getBoundingClientRect().top >= threshold - 65,
      );
      current = target < 0 ? sections.length - 1 : target;
    }
    shortcuts.forEach((link, i) => {
      if (i === current) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  });
}
shortcuts.forEach((link, i) =>
  link.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, "", link.hash);
    const section = sections[i];
    section.tabIndex = -1;
    section.focus({ preventScroll: true });
    section.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
    scheduleHighlight();
  }),
);
window.addEventListener("scroll", scheduleHighlight, { passive: true });
window.addEventListener("resize", scheduleHighlight);
init();
window.addEventListener("pagehide", () => {
  if (canEdit) clearStock();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
