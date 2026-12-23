// Shared Favorites (Pin Article), Reading Progress (%), Daily Reading Streak & Cloud Sync snapshots.
const FAV_KEY = "zephyr_favorites_v1";
const FAV_TOMB_KEY = "zephyr_fav_tombstones_v1";
const PROG_KEY = "zephyr_progress_v1";
const STREAK_KEY = "zephyr_streak_v1";
const MILESTONES = [3, 7, 14, 30, 60, 100, 365];
const RW_KEY = "zephyr_rewards_v1";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

// Universal capture-phase image error handler across Home, Reader, Archive & Saved drawer
// so iOS Safari never displays a broken '[?]' icon if an illustration fails to load or decode.
if (typeof window !== "undefined") {
  window.addEventListener("error", (ev) => {
    const img = ev?.target;
    if (!img || img.tagName !== "IMG") return;
    const orb = img.closest(".ed-orb");
    if (orb) {
      orb.classList.add("ed-orb-fallback");
      const span = document.createElement("span");
      span.className = "ed-orb-emoji";
      span.textContent = orb.dataset.emoji || "◆";
      img.replaceWith(span);
      return;
    }
    const cover = img.closest("#cover");
    if (cover) {
      cover.hidden = true;
      cover.innerHTML = "";
      document.getElementById("hero")?.classList.remove("has-art");
      return;
    }
    const storyThumb = img.closest(".story-thumb");
    if (storyThumb) {
      storyThumb.remove();
      return;
    }
    if (img.classList.contains("ep-thumb") || img.classList.contains("saved-thumb")) {
      img.remove();
    }
  }, true);
}

function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch { return {}; }
}
function writeJson(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
}

export const artKey = (domainId, epId) => `${domainId}:${epId}`;

// ---- Favorites / Pin Article ----
export function isPinned(domainId, epId) {
  if (!domainId || !epId) return false;
  return Boolean(readJson(FAV_KEY)[artKey(domainId, epId)]);
}

export function getPinnedList() {
  return Object.values(readJson(FAV_KEY))
    .filter((x) => x && typeof x === "object" && x.domainId && x.epId)
    .sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0));
}

export function togglePin(item) {
  if (!item?.domainId || !item?.epId) return false;
  const map = readJson(FAV_KEY);
  const tombs = readJson(FAV_TOMB_KEY);
  const k = artKey(item.domainId, item.epId);
  let nowPinned = false;
  const now = Date.now();
  if (map[k]) {
    delete map[k];
    tombs[k] = now;
  } else {
    map[k] = {
      domainId: item.domainId,
      domainName: item.domainName || item.domainId,
      domainColor: item.domainColor || "#c96442",
      epId: item.epId,
      headline: item.headline || "Untitled briefing",
      source: item.source || "",
      image: item.image || "",
      pinnedAt: now,
    };
    delete tombs[k];
    nowPinned = true;
  }
  writeJson(FAV_KEY, map);
  writeJson(FAV_TOMB_KEY, tombs);
  window.dispatchEvent(new CustomEvent("zephyr:pins", { detail: { key: k, pinned: nowPinned } }));
  return nowPinned;
}

// ---- Reading Progress (%) ----
export function getProgress(domainId, epId) {
  if (!domainId || !epId) return { pct: 0, chapters: [], status: "Unread" };
  const entry = readJson(PROG_KEY)[artKey(domainId, epId)];
  const pct = Math.min(100, Math.max(0, Math.round(Number(entry?.pct) || 0)));
  const status = pct >= 100 ? "Completed" : pct > 0 ? "In progress" : "Unread";
  return { pct, chapters: entry?.chapters || [], status };
}

export function recordProgress(domainId, epId, { chapterIdx = 0, totalChapters = 3, chapterDepth = 0.45, forcePct = null } = {}) {
  if (!domainId || !epId) return getProgress(domainId, epId);
  const map = readJson(PROG_KEY);
  const k = artKey(domainId, epId);
  const prev = map[k] || { pct: 0, chapters: {}, updatedAt: 0 };
  const chMap = typeof prev.chapters === "object" && !Array.isArray(prev.chapters) ? { ...prev.chapters } : {};

  let pct;
  if (typeof forcePct === "number") {
    pct = Math.min(100, Math.max(0, Math.round(forcePct)));
    if (pct === 100) {
      for (let i = 0; i < totalChapters; i++) chMap[i] = 1;
    } else if (pct === 0) {
      for (const c of Object.keys(chMap)) delete chMap[c];
    }
  } else {
    const clampedDepth = Math.min(1, Math.max(0.42, Number(chapterDepth) || 0.42));
    chMap[chapterIdx] = Math.max(Number(chMap[chapterIdx]) || 0, clampedDepth);
    const total = Math.max(1, Number(totalChapters) || 3);
    let sum = 0;
    for (let i = 0; i < total; i++) sum += Math.min(1, Number(chMap[i]) || 0);
    const computed = Math.round((sum / total) * 100);
    const snapped = computed >= 95 ? 100 : computed;
    pct = Math.max(Number(prev.pct) || 0, snapped);
  }

  if (pct !== prev.pct || JSON.stringify(chMap) !== JSON.stringify(prev.chapters)) {
    map[k] = { pct, chapters: chMap, updatedAt: Date.now() };
    writeJson(PROG_KEY, map);
    window.dispatchEvent(new CustomEvent("zephyr:progress", { detail: { key: k, domainId, epId, pct } }));
  }
  if (pct >= 33) markReadToday(k);
  const status = pct >= 100 ? "Completed" : pct > 0 ? "In progress" : "Unread";
  return { pct, chapters: chMap, status };
}

export function renderProgressBadgeHtml(pct) {
  const p = Math.min(100, Math.max(0, Math.round(Number(pct) || 0)));
  const cls = p >= 100 ? "prog-done" : p > 0 ? "prog-active" : "prog-zero";
  const label = p >= 100 ? "100% · Read ✓" : p > 0 ? `${p}% read` : "0% · Unread";
  return (
    `<span class="prog-badge ${cls}" title="Reading progress: ${p}%">` +
      `<span class="prog-mini-track"><span class="prog-mini-fill" style="width:${p}%"></span></span>` +
      `<span class="prog-lbl">${label}</span>` +
    `</span>`
  );
}

export function renderHeroRingSvg(pct) {
  const p = Math.min(100, Math.max(0, Math.round(Number(pct) || 0)));
  const r = 7.5, c = +(2 * Math.PI * r).toFixed(2);
  const off = +(c * (1 - p / 100)).toFixed(2);
  return (
    `<svg class="prog-ring" width="19" height="19" viewBox="0 0 20 20" aria-hidden="true">` +
      `<circle cx="10" cy="10" r="${r}" fill="none" stroke="currentColor" stroke-opacity="0.2" stroke-width="2.2"/>` +
      `<circle cx="10" cy="10" r="${r}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 10 10)"/>` +
    `</svg>`
  );
}

// ---- Shared Header Saved/Pinned Drawer ----
export function mountSavedDrawer({ onSelectArticle } = {}) {
  const btn = document.getElementById("saved-btn");
  if (!btn) return;

  let drawer = document.getElementById("saved-drawer");
  if (!drawer) {
    drawer = document.createElement("section");
    drawer.id = "saved-drawer";
    drawer.className = "saved-drawer";
    drawer.hidden = true;
    drawer.setAttribute("aria-label", "Pinned & saved articles");
    document.querySelector("header").after(drawer);
  }

  function renderDrawer() {
    const items = getPinnedList();
    btn.innerHTML = `<span class="pin-star">${items.length ? "★" : "☆"}</span> Saved <span class="saved-cnt">${items.length}</span>`;
    btn.classList.toggle("has-pins", items.length > 0);

    if (drawer.hidden) return;
    const inner = items.length
      ? `<div class="saved-grid">` +
          items.map((it) => {
            const { pct } = getProgress(it.domainId, it.epId);
            const href = `read.html?d=${encodeURIComponent(it.domainId)}&ep=${encodeURIComponent(it.epId)}`;
            const thumb = it.image ? `<img class="saved-thumb" src="${esc(it.image)}" alt="" loading="lazy">` : "";
            return (
              `<div class="saved-item">` +
                `<a class="saved-link" href="${href}" data-d="${esc(it.domainId)}" data-ep="${esc(it.epId)}">` +
                  thumb +
                  `<div class="saved-copy">` +
                    `<div class="saved-meta"><span class="t-dot" style="--c:${esc(it.domainColor)}"></span><b>${esc(it.domainName)}</b> · ${renderProgressBadgeHtml(pct)}</div>` +
                    `<div class="saved-h">${esc(it.headline)}</div>` +
                  `</div>` +
                `</a>` +
                `<button type="button" class="unpin-btn" data-d="${esc(it.domainId)}" data-ep="${esc(it.epId)}" aria-label="Unpin article" title="Unpin">✕</button>` +
              `</div>`
            );
          }).join("") +
        `</div>`
      : `<p class="saved-empty">No pinned articles yet. Tap <b>☆ Pin article</b> on any briefing to save it here for quick reading.</p>`;

    drawer.innerHTML =
      `<div class="saved-inner">` +
        `<div class="saved-head">` +
          `<div><b>★ Pinned Articles</b><span class="saved-sub">${items.length} saved${window.__zbAuthUser ? " · synced to account" : " in this browser"}</span></div>` +
          `<button type="button" class="ghost-btn" id="saved-close">Close</button>` +
        `</div>` +
        inner +
      `</div>`;

    drawer.querySelector("#saved-close").onclick = () => {
      drawer.hidden = true;
      btn.setAttribute("aria-expanded", "false");
    };
    drawer.querySelectorAll(".unpin-btn").forEach((ub) => {
      ub.onclick = (e) => {
        e.stopPropagation();
        togglePin({ domainId: ub.dataset.d, epId: ub.dataset.ep });
      };
    });
    if (typeof onSelectArticle === "function") {
      drawer.querySelectorAll(".saved-link").forEach((a) => {
        a.onclick = (e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          drawer.hidden = true;
          btn.setAttribute("aria-expanded", "false");
          onSelectArticle(a.dataset.d, a.dataset.ep);
        };
      });
    }
  }

  btn.onclick = () => {
    drawer.hidden = !drawer.hidden;
    btn.setAttribute("aria-expanded", String(!drawer.hidden));
    renderDrawer();
  };

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !drawer.hidden) {
      drawer.hidden = true;
      btn.setAttribute("aria-expanded", "false");
    }
  });

  window.addEventListener("zephyr:pins", renderDrawer);
  window.addEventListener("zephyr:auth", renderDrawer);
  window.addEventListener("zephyr:progress", () => { if (!drawer.hidden) renderDrawer(); });
  renderDrawer();
}

// ---- Reading Streak (a day counts once you read at least one chapter, i.e. reach 33% of any briefing) ----
const pad = (n) => String(n).padStart(2, "0");
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function addDays(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + n));
}
function loadStreak() {
  const st = readJson(STREAK_KEY);
  st.days = st.days || {};
  if (!st.seeded) {
    for (const e of Object.values(readJson(PROG_KEY))) {
      if (e && e.pct >= 33 && e.updatedAt) {
        const k = dayKey(new Date(e.updatedAt));
        st.days[k] = st.days[k] || ["legacy"];
      }
    }
    st.seeded = true;
    writeJson(STREAK_KEY, st);
  }
  return st;
}
function streakFrom(days, today, frozen = {}) {
  const real = (d) => Array.isArray(days[d]) && days[d].length > 0;
  const cov = (d) => real(d) || Boolean(frozen[d]);
  let cursor = cov(today) ? today : addDays(today, -1);
  let n = 0;
  while (cov(cursor)) {
    if (real(cursor)) n++; // a frozen day keeps the chain alive but doesn't add to the count
    cursor = addDays(cursor, -1);
  }
  return n;
}
export function getStreakInfo() {
  const st = loadStreak();
  const today = dayKey();
  const rw = loadRewards();
  settleFreezes(st, rw);
  const readToday = Boolean(st.days[today]?.length);
  const streak = streakFrom(st.days, today, rw.fz.used);
  const best = Math.max(Number(st.best) || 0, streak);
  const labels = ["S", "M", "T", "W", "T", "F", "S"];
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const key = addDays(today, -i);
    const [y, m, d] = key.split("-").map(Number);
    week.push({ key, label: labels[new Date(y, m - 1, d).getDay()], read: Boolean(st.days[key]?.length), frozen: Boolean(rw.fz.used[key]) && !st.days[key]?.length, isToday: i === 0 });
  }
  const totalDays = Object.values(st.days).filter((v) => Array.isArray(v) && v.length > 0).length;
  const next = MILESTONES.find((m) => m > streak) || null;
  return { streak, best, readToday, atRisk: streak > 0 && !readToday, week, totalDays, nextMilestone: next, toNext: next ? next - streak : 0, freezes: freezeBank(rw) };
}
export function markReadToday(articleKey) {
  const st = loadStreak();
  const today = dayKey();
  const list = Array.isArray(st.days[today]) ? st.days[today] : [];
  if (list.includes(articleKey)) return;
  const first = list.length === 0;
  list.push(articleKey);
  st.days[today] = list;
  const streak = streakFrom(st.days, today, loadRewards().fz.used);
  st.best = Math.max(Number(st.best) || 0, streak);
  const cutoff = addDays(today, -500);
  for (const k of Object.keys(st.days)) if (k < cutoff) delete st.days[k];
  writeJson(STREAK_KEY, st);
  window.dispatchEvent(new CustomEvent("zephyr:streak", { detail: { streak, first, milestone: first && MILESTONES.includes(streak) } }));
}

export function mountStreakChip() {
  const chip = document.getElementById("streak-chip");
  if (!chip) return;
  const paint = () => {
    const info = getStreakInfo();
    chip.innerHTML = `<span class="streak-fl">🔥</span> <b>${info.streak}</b>` + (info.freezes ? ` <span class="streak-fz" title="${info.freezes} streak freeze${info.freezes > 1 ? "s" : ""} banked">❄️${info.freezes > 1 ? info.freezes : ""}</span>` : "");
    chip.classList.toggle("is-zero", info.streak === 0);
    chip.classList.toggle("done", info.readToday && info.streak > 0);
    chip.classList.toggle("at-risk", info.atRisk);
    chip.title = info.streak === 0
      ? "Read one chapter of any briefing to start your streak"
      : info.readToday
        ? `${info.streak}-day reading streak — today's chapter is done`
        : `${info.streak}-day streak — read one chapter today to keep it alive`;
    if (info.freezes) chip.title += ` · ❄️ ${info.freezes} freeze${info.freezes > 1 ? "s" : ""} will cover a missed day`;
  };
  paint();
  initRewards();
  window.addEventListener("zephyr:rewards", paint);
  window.addEventListener("zephyr:streak", paint);
  window.addEventListener("zephyr:progress", paint);
  window.addEventListener("zephyr:auth", paint);
}

export function renderStreakCard(host) {
  if (!host) return;
  const paint = () => {
    const i = getStreakInfo();
    const user = window.__zbAuthUser || null;
    const msg = i.streak === 0
      ? "Read one chapter of any briefing today to start your streak."
      : i.readToday
        ? `Today's chapter is done. Come back tomorrow to make it ${i.streak + 1} days.`
        : `Read one chapter today to keep your ${i.streak}-day streak alive.`;
    const pct = i.nextMilestone ? Math.min(100, Math.round((i.streak / i.nextMilestone) * 100)) : 100;
    const syncRow = user
      ? `<div class="streak-sync is-authed"><span class="sync-dot"></span><span>Synced to <b>${esc(user.displayName || user.email)}</b> across devices</span><button type="button" class="ghost-btn streak-auth-btn" data-open-auth="account">Account</button></div>`
      : `<div class="streak-sync"><span>☁️ Sign in so your daily streak & saved briefings carry across phone and laptop.</span><button type="button" class="ghost-btn streak-auth-btn" data-open-auth="signup">Sign up / Log in →</button></div>`;
    host.className = `streak-card${i.readToday ? " is-done" : ""}${i.atRisk ? " is-risk" : ""}`;
    host.innerHTML =
      `<div class="streak-main">` +
        `<div class="streak-flame" aria-hidden="true">🔥</div>` +
        `<div><div class="streak-num">${i.streak}</div><div class="streak-lbl">day streak</div></div>` +
      `</div>` +
      `<div class="streak-body">` +
        `<div class="streak-week" role="list" aria-label="Last 7 days">${i.week.map((d) =>
          `<div class="sw-day${d.read ? " read" : ""}${d.frozen ? " frozen" : ""}${d.isToday ? " today" : ""}" role="listitem" title="${d.key}${d.read ? " — read" : d.frozen ? " — covered by a streak freeze" : ""}"><span class="sw-dot">${d.read ? "✓" : ""}</span><span class="sw-lbl">${d.label}</span></div>`
        ).join("")}</div>` +
        `<p class="streak-msg">${esc(msg)}</p>` +
        `<div class="streak-meta">` +
          `<span>Best <b>${i.best}</b></span><span>Days read <b>${i.totalDays}</b></span>` +
          (i.nextMilestone ? `<span class="streak-next">${i.toNext} day${i.toNext === 1 ? "" : "s"} to the ${i.nextMilestone}-day badge</span>` : "") +
        `</div>` +
        (i.nextMilestone ? `<div class="streak-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>` : "") +
        syncRow +
      `</div>`;
    host.querySelectorAll("[data-open-auth]").forEach((b) => {
      b.onclick = () => window.__zbOpenAuth?.(b.dataset.openAuth);
    });
  };
  paint();
  window.addEventListener("zephyr:streak", paint);
  window.addEventListener("zephyr:progress", paint);
  window.addEventListener("zephyr:auth", paint);
}

// ---- Cloud Sync Snapshot, Union-Merge & Logout Reset Helpers ----
export function exportReaderSnapshot() {
  const favItems = readJson(FAV_KEY);
  const tombs = readJson(FAV_TOMB_KEY);
  return {
    streak: { ...loadStreak(), rw: loadRewards() },
    favorites: { ...favItems, __tombstones: tombs },
    progress: readJson(PROG_KEY),
  };
}

export function applyMergedCloudState(remote = {}, { mergeLocal = true } = {}) {
  const localSnap = mergeLocal
    ? exportReaderSnapshot()
    : { streak: { seeded: true, best: 0, days: {}, rw: null }, favorites: { __tombstones: {} }, progress: {} };

  const rStreak = remote?.streak && typeof remote.streak === "object" ? remote.streak : {};
  const rDays = rStreak.days && typeof rStreak.days === "object" ? rStreak.days : {};
  const lDays = localSnap.streak?.days || {};
  const mergedDays = {};
  for (const k of new Set([...Object.keys(rDays), ...Object.keys(lDays)])) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
    const union = [...new Set([...(Array.isArray(rDays[k]) ? rDays[k] : []), ...(Array.isArray(lDays[k]) ? lDays[k] : [])])];
    if (union.length) mergedDays[k] = union;
  }
  const today = dayKey();
  const mergedRw = mergeRewards(localSnap.streak?.rw, rStreak.rw);
  const curStreak = streakFrom(mergedDays, today, mergedRw.fz.used);
  const mergedStreak = {
    seeded: true,
    best: Math.max(Number(localSnap.streak?.best) || 0, Number(rStreak.best) || 0, curStreak),
    days: mergedDays,
    rw: mergedRw,
  };

  // Merge favorites respecting latest pin vs unpin tombstone timestamp
  const rFavRaw = remote?.favorites && typeof remote.favorites === "object" ? remote.favorites : {};
  const rTombs = rFavRaw.__tombstones && typeof rFavRaw.__tombstones === "object" ? rFavRaw.__tombstones : {};
  const lTombs = localSnap.favorites.__tombstones || {};
  const mergedTombs = {};
  for (const k of new Set([...Object.keys(rTombs), ...Object.keys(lTombs)])) {
    mergedTombs[k] = Math.max(Number(rTombs[k]) || 0, Number(lTombs[k]) || 0);
  }
  const mergedFavs = {};
  for (const k of new Set([...Object.keys(rFavRaw), ...Object.keys(localSnap.favorites)])) {
    if (k === "__tombstones") continue;
    const rIt = rFavRaw[k], lIt = localSnap.favorites[k];
    const best = (Number(lIt?.pinnedAt) || 0) >= (Number(rIt?.pinnedAt) || 0) ? (lIt || rIt) : (rIt || lIt);
    if (!best || typeof best !== "object" || !best.domainId || !best.epId) continue;
    const tombTs = Number(mergedTombs[k]) || 0;
    if (tombTs > (Number(best.pinnedAt) || 0)) continue;
    mergedFavs[k] = best;
    delete mergedTombs[k];
  }

  // Merge reading progress (keep max pct & per-chapter max depth)
  const rProg = remote?.progress && typeof remote.progress === "object" ? remote.progress : {};
  const lProg = localSnap.progress || {};
  const mergedProg = {};
  for (const k of new Set([...Object.keys(rProg), ...Object.keys(lProg)])) {
    const a = rProg[k] || {}, b = lProg[k] || {};
    const chA = typeof a.chapters === "object" && a.chapters ? a.chapters : {};
    const chB = typeof b.chapters === "object" && b.chapters ? b.chapters : {};
    const ch = {};
    for (const c of new Set([...Object.keys(chA), ...Object.keys(chB)])) {
      ch[c] = Math.max(Number(chA[c]) || 0, Number(chB[c]) || 0);
    }
    const pct = Math.min(100, Math.max(0, Number(a.pct) || 0, Number(b.pct) || 0));
    if (pct > 0 || Object.keys(ch).length) {
      mergedProg[k] = {
        pct,
        chapters: ch,
        updatedAt: Math.max(Number(a.updatedAt) || 0, Number(b.updatedAt) || 0, Date.now()),
      };
    }
  }

  const { rw: _rw, ...streakOnly } = mergedStreak;
  writeJson(STREAK_KEY, streakOnly);
  writeJson(RW_KEY, mergedRw);
  writeJson(FAV_KEY, mergedFavs);
  writeJson(FAV_TOMB_KEY, mergedTombs);
  writeJson(PROG_KEY, mergedProg);

  window.dispatchEvent(new CustomEvent("zephyr:pins", { detail: { fromSync: true } }));
  window.dispatchEvent(new CustomEvent("zephyr:progress", { detail: { fromSync: true } }));
  window.dispatchEvent(new CustomEvent("zephyr:streak", { detail: { streak: curStreak, first: false, fromSync: true } }));

  return {
    streak: mergedStreak,
    favorites: { ...mergedFavs, __tombstones: mergedTombs },
    progress: mergedProg,
  };
}

export function clearLocalReaderState() {
  writeJson(STREAK_KEY, { seeded: true, best: 0, days: {} });
  writeJson(RW_KEY, {});
  writeJson(FAV_KEY, {});
  writeJson(FAV_TOMB_KEY, {});
  writeJson(PROG_KEY, {});
  window.dispatchEvent(new CustomEvent("zephyr:pins", { detail: { fromSync: true } }));
  window.dispatchEvent(new CustomEvent("zephyr:progress", { detail: { fromSync: true } }));
  window.dispatchEvent(new CustomEvent("zephyr:streak", { detail: { streak: 0, first: false, fromSync: true } }));
}

// ============================================================================
// Rewards: XP & levels, badges, streak freezes and a weekly goal.
// Everything is *derived* from facts (progress, read days) or stored as idempotent keyed awards, so it is
// conflict-free to union-merge across devices (see mergeRewards) and can never double-pay.
// ============================================================================
const WEEK_GOAL = 5;
const MAX_FREEZES = 2;
export const LEVELS = [
  { at: 0, name: "Curious Reader", icon: "🌱" },
  { at: 100, name: "Regular", icon: "📖" },
  { at: 250, name: "Explorer", icon: "🧭" },
  { at: 500, name: "Insider", icon: "🔭" },
  { at: 900, name: "Analyst", icon: "🧠" },
  { at: 1500, name: "Strategist", icon: "♟️" },
  { at: 2500, name: "Frontier Fellow", icon: "🚀" },
  { at: 4000, name: "Sage", icon: "🦉" },
];
export const BADGES = [
  { id: "s3", icon: "🔥", name: "Spark", hint: "Read 3 days in a row", test: (c) => c.best >= 3 },
  { id: "s7", icon: "⚡", name: "On a roll", hint: "7-day streak", test: (c) => c.best >= 7 },
  { id: "s14", icon: "🌙", name: "Two-week orbit", hint: "14-day streak", test: (c) => c.best >= 14 },
  { id: "s30", icon: "🏅", name: "Habit formed", hint: "30-day streak", test: (c) => c.best >= 30 },
  { id: "s60", icon: "🏆", name: "Unstoppable", hint: "60-day streak", test: (c) => c.best >= 60 },
  { id: "s100", icon: "💎", name: "Centurion", hint: "100-day streak", test: (c) => c.best >= 100 },
  { id: "s365", icon: "👑", name: "Year of the frontier", hint: "365-day streak", test: (c) => c.best >= 365 },
  { id: "r1", icon: "📖", name: "First briefing", hint: "Read your first chapter", test: (c) => c.started >= 1 },
  { id: "r10", icon: "📚", name: "Bookworm", hint: "Start 10 briefings", test: (c) => c.started >= 10 },
  { id: "r50", icon: "🧠", name: "Deep reader", hint: "Start 50 briefings", test: (c) => c.started >= 50 },
  { id: "c10", icon: "✅", name: "Finisher", hint: "Finish 10 briefings (100%)", test: (c) => c.completed >= 10 },
  { id: "d5", icon: "🧭", name: "Explorer", hint: "Read in 5 different topics", test: (c) => c.domains >= 5 },
  { id: "d10", icon: "🔭", name: "Polymath", hint: "Read in 10 different topics", test: (c) => c.domains >= 10 },
  { id: "d18", icon: "🌍", name: "Whole frontier", hint: "Read in all 18 topics", test: (c) => c.domains >= 18 },
  { id: "w1", icon: "🎯", name: "Goal getter", hint: `Read ${WEEK_GOAL} days in one week`, test: (c) => c.weeks >= 1 },
  { id: "w4", icon: "🗓️", name: "Month of weeks", hint: "Hit the weekly goal 4 times", test: (c) => c.weeks >= 4 },
  { id: "a1", icon: "👏", name: "First applause", hint: "Clap for a briefing", test: (c) => c.claps >= 1 },
  { id: "sh1", icon: "📣", name: "Spread the word", hint: "Share a briefing", test: (c) => c.shares >= 1 },
  { id: "p5", icon: "⭐", name: "Curator", hint: "Save 5 briefings", test: (c) => c.pins >= 5 },
];

function loadRewards() {
  const rw = readJson(RW_KEY);
  for (const k of ["xp", "badges"]) if (!rw[k] || typeof rw[k] !== "object") rw[k] = {};
  rw.fz = rw.fz && typeof rw.fz === "object" ? rw.fz : {};
  for (const k of ["earned", "used", "skip", "seen"]) if (!rw.fz[k] || typeof rw.fz[k] !== "object") rw.fz[k] = {};
  return rw;
}
const saveRewards = (rw) => writeJson(RW_KEY, rw);
const freezeBank = (rw) => Math.max(0, Object.keys(rw.fz.earned).length - Object.keys(rw.fz.used).length);
const totalXp = (rw) => Object.values(rw.xp).reduce((a, b) => a + (Number(b) || 0), 0);
function weekStart(key) {
  const [y, m, d] = key.split("-").map(Number);
  return addDays(key, -((new Date(y, m - 1, d).getDay() + 6) % 7));
}
export function levelFor(xp) {
  let idx = 0;
  LEVELS.forEach((l, i) => { if (xp >= l.at) idx = i; });
  return idx;
}

export function mergeRewards(a, b) {
  const out = { init: Boolean(a?.init || b?.init), xp: {}, badges: {}, fz: { earned: {}, used: {}, skip: {}, seen: {} } };
  for (const src of [a, b]) {
    if (!src || typeof src !== "object") continue;
    for (const [k, v] of Object.entries(src.xp || {})) out.xp[k] = Math.max(Number(out.xp[k]) || 0, Number(v) || 0);
    for (const [k, v] of Object.entries(src.badges || {})) if (!out.badges[k] || String(v) < out.badges[k]) out.badges[k] = String(v);
    for (const part of ["earned", "used", "skip", "seen"]) Object.assign(out.fz[part], src.fz?.[part] || {});
  }
  return out;
}

// Auto-spend banked freezes on a missed stretch (only if the whole gap is coverable and a real streak existed).
function settleFreezes(st, rw) {
  const today = dayKey();
  const real = (d) => Array.isArray(st.days[d]) && st.days[d].length > 0;
  const uncovered = [];
  let last = null;
  for (let i = 1; i <= 400; i++) {
    const d = addDays(today, -i);
    if (real(d)) { last = d; break; }
    if (!rw.fz.used[d]) uncovered.push(d);
  }
  if (!last || !uncovered.length) return 0;
  const chain = streakFrom(st.days, last, rw.fz.used);
  if (chain < 2 || uncovered.length > freezeBank(rw)) return 0;
  for (const d of uncovered) rw.fz.used[d] = dayKey();
  saveRewards(rw);
  return uncovered.length;
}

function rewardCtx(st, prog, rw) {
  const keys = Object.keys(rw.xp);
  let started = 0, completed = 0;
  const doms = new Set();
  for (const [k, e] of Object.entries(prog)) {
    const pct = Number(e?.pct) || 0;
    if (pct >= 33) { started++; doms.add(k.split(":")[0]); }
    if (pct >= 100) completed++;
  }
  return {
    best: Math.max(Number(st.best) || 0, streakFrom(st.days, dayKey(), rw.fz.used)),
    started, completed, domains: doms.size,
    weeks: keys.filter((k) => k.startsWith("week:")).length,
    claps: keys.filter((k) => k.startsWith("clap:")).length,
    shares: keys.filter((k) => k.startsWith("share:")).length,
    pins: keys.filter((k) => k.startsWith("pin:")).length,
  };
}

let evalBusy = false;
export function evaluateRewards(extraAwards = []) {
  if (evalBusy) return null;
  evalBusy = true;
  try {
    const st = loadStreak(), prog = readJson(PROG_KEY), rw = loadRewards();
    const today = dayKey();
    const silent = !rw.init;
    const xpBefore = totalXp(rw), lvlBefore = levelFor(xpBefore);
    const gained = [];
    const award = (k, amt, label) => { if (rw.xp[k] == null) { rw.xp[k] = amt; gained.push({ k, amt, label }); } };

    settleFreezes(st, rw);
    const unseenUsed = Object.keys(rw.fz.used).filter((k) => !rw.fz.seen[k]);
    for (const k of unseenUsed) rw.fz.seen[k] = 1;
    const usedNow = silent ? 0 : unseenUsed.length;
    for (const [k, e] of Object.entries(prog)) {
      const pct = Number(e?.pct) || 0;
      if (pct >= 33) award(`read:${k}`, 10, "Chapter read");
      if (pct >= 100) award(`done:${k}`, 15, "Briefing finished");
    }
    const byWeek = {};
    for (const [d, list] of Object.entries(st.days)) {
      if (!Array.isArray(list) || !list.length) continue;
      award(`day:${d}`, 10, "Daily read");
      (byWeek[weekStart(d)] ||= []).push(d);
    }
    for (const x of extraAwards) award(x.k, x.amt, x.label);

    // Streak freezes: earned only going forward (never retroactively), capped at MAX_FREEZES.
    const tryFreeze = (id, qualifies, label) => {
      if (!qualifies || rw.fz.earned[id] || rw.fz.skip[id]) return;
      if (silent || freezeBank(rw) >= MAX_FREEZES) { rw.fz.skip[id] = 1; return; }
      rw.fz.earned[id] = today;
      gained.push({ k: `fz:${id}`, amt: 0, label, freeze: true });
    };
    const best = Math.max(Number(st.best) || 0, streakFrom(st.days, today, rw.fz.used));
    for (const [ws, days] of Object.entries(byWeek)) {
      if (days.length >= WEEK_GOAL) {
        award(`week:${ws}`, 50, "Weekly goal hit");
        tryFreeze(`w${ws}`, true, "Weekly goal reward");
      }
    }
    for (const m of MILESTONES) {
      if (best >= m) award(`ms:${m}`, m * 8, `${m}-day streak`);
      if (m >= 7) tryFreeze(`s${m}`, best >= m, `${m}-day streak reward`);
    }
    if (silent && !rw.fz.earned.welcome) rw.fz.earned.welcome = today; // welcome gift

    const ctx = rewardCtx(st, prog, rw);
    const newBadges = [];
    for (const b of BADGES) {
      if (!rw.badges[b.id] && b.test(ctx)) {
        rw.badges[b.id] = today;
        if (!silent) newBadges.push(b);
      }
    }
    const xpAfter = totalXp(rw), lvlAfter = levelFor(xpAfter);
    const wasInit = rw.init;
    rw.init = true;
    saveRewards(rw);
    const res = {
      silent, xpGain: xpAfter - xpBefore, gained, newBadges,
      levelUp: !silent && lvlAfter > lvlBefore ? LEVELS[lvlAfter] : null,
      freezeEarned: gained.some((g) => g.freeze), freezeUsed: usedNow,
    };
    if (wasInit && (res.xpGain || res.newBadges.length || res.freezeEarned || res.freezeUsed)) {
      window.dispatchEvent(new CustomEvent("zephyr:rewards", { detail: res }));
    } else if (!wasInit) {
      window.dispatchEvent(new CustomEvent("zephyr:rewards", { detail: { ...res, silent: true } }));
    }
    return res;
  } finally { evalBusy = false; }
}

export function getRewardsInfo() {
  const st = loadStreak(), rw = loadRewards();
  settleFreezes(st, rw);
  const xp = totalXp(rw), li = levelFor(xp);
  const cur = LEVELS[li], next = LEVELS[li + 1] || null;
  const today = dayKey(), ws = weekStart(today);
  const weekDays = [];
  const names = ["M", "T", "W", "T", "F", "S", "S"];
  let weekCount = 0;
  for (let i = 0; i < 7; i++) {
    const k = addDays(ws, i), read = Boolean(st.days[k]?.length);
    if (read) weekCount++;
    weekDays.push({ key: k, label: names[i], read, frozen: !read && Boolean(rw.fz.used[k]), isToday: k === today, future: k > today });
  }
  const ctx = rewardCtx(st, readJson(PROG_KEY), rw);
  return {
    xp, level: cur, levelIdx: li, next,
    pctToNext: next ? Math.min(100, Math.round(((xp - cur.at) / (next.at - cur.at)) * 100)) : 100,
    toNext: next ? next.at - xp : 0,
    freezes: freezeBank(rw), maxFreezes: MAX_FREEZES,
    weekDays, weekCount, weekGoal: WEEK_GOAL,
    badges: BADGES.map((b) => ({ ...b, got: rw.badges[b.id] || null })),
    ctx,
  };
}

// ---- Celebrations & XP pops ----
let celebQ = [], celebBusy = false;
function confetti() {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const wrap = document.createElement("div");
  wrap.className = "rw-conf-wrap";
  const colors = ["#c96442", "#d49b38", "#4d7f7e", "#8a5cc2", "#3d6b59", "#e3b7a4"];
  for (let i = 0; i < 34; i++) {
    const p = document.createElement("i");
    p.className = "rw-conf";
    p.style.cssText = `--x:${(Math.random() * 2 - 1) * 46}vw;--y:${40 + Math.random() * 46}vh;--r:${Math.round(Math.random() * 720 - 360)}deg;--d:${1100 + Math.random() * 900}ms;background:${colors[i % colors.length]};left:50%;`;
    wrap.append(p);
  }
  document.body.append(wrap);
  setTimeout(() => wrap.remove(), 2300);
}
function nextCeleb() {
  const c = celebQ.shift();
  if (!c) { celebBusy = false; return; }
  celebBusy = true;
  const el = document.createElement("div");
  el.className = `rw-celeb ${c.kind || ""}`;
  el.setAttribute("role", "status");
  el.innerHTML = `<div class="rw-celeb-ic">${esc(c.icon)}</div><div class="rw-celeb-t"><span class="rw-celeb-k">${esc(c.kicker || "Unlocked")}</span><b>${esc(c.title)}</b><span>${esc(c.sub || "")}</span></div><button type="button" aria-label="Dismiss">✕</button>`;
  document.body.append(el);
  confetti();
  const close = () => { el.classList.add("out"); setTimeout(() => { el.remove(); nextCeleb(); }, 280); };
  el.querySelector("button").onclick = close;
  setTimeout(close, 5400);
}
export function celebrate(c) { celebQ.push(c); if (!celebBusy) nextCeleb(); }
function xpPop(text) {
  document.querySelector(".rw-pop")?.remove();
  const el = document.createElement("div");
  el.className = "rw-pop";
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.classList.add("out"), 1900);
  setTimeout(() => el.remove(), 2300);
}

let rwInit = false;
function initRewards() {
  if (rwInit) return;
  rwInit = true;
  let t = null;
  const queue = (extra) => { clearTimeout(t); t = setTimeout(() => evaluateRewards(extra), 250); };
  window.addEventListener("zephyr:progress", () => queue());
  window.addEventListener("zephyr:streak", () => queue());
  window.addEventListener("zephyr:pins", () => queue());
  window.addEventListener("zephyr:action", (e) => {
    const { type, key } = e.detail || {};
    if (!key) return;
    if (type === "clap") queue([{ k: `clap:${key}`, amt: 2, label: "Applause" }]);
    else if (type === "share") queue([{ k: `share:${key}`, amt: 5, label: "Shared a briefing" }]);
    else if (type === "pin") queue([{ k: `pin:${key}`, amt: 2, label: "Saved a briefing" }]);
  });
  window.addEventListener("zephyr:rewards", (e) => {
    const r = e.detail || {};
    if (r.silent) return;
    if (r.freezeUsed) celebrate({ icon: "❄️", kind: "ice", kicker: "Streak saved", title: `A freeze covered ${r.freezeUsed} missed day${r.freezeUsed > 1 ? "s" : ""}`, sub: "Your streak is safe. Read today to keep it going." });
    for (const b of r.newBadges || []) celebrate({ icon: b.icon, kicker: "Badge unlocked", title: b.name, sub: b.hint });
    if (r.freezeEarned) celebrate({ icon: "❄️", kind: "ice", kicker: "Reward", title: "You earned a streak freeze", sub: `It auto-covers one missed day (you can hold ${MAX_FREEZES}).` });
    if (r.levelUp) celebrate({ icon: r.levelUp.icon, kicker: "Level up", title: r.levelUp.name, sub: "Keep reading to unlock the next rank." });
    const pts = (r.gained || []).filter((g) => g.amt > 0);
    if (pts.length && !r.newBadges?.length && !r.levelUp) {
      const total = pts.reduce((a, g) => a + g.amt, 0);
      xpPop(`+${total} XP · ${pts[0].label}`);
    }
  });
  evaluateRewards();
}
export function bootRewards() { initRewards(); }

export function renderRewardsCard(host) {
  if (!host) return;
  initRewards();
  const paint = () => {
    const r = getRewardsInfo(), s = getStreakInfo();
    const got = r.badges.filter((b) => b.got).length;
    const goalLeft = Math.max(0, r.weekGoal - r.weekCount);
    const freezeHtml = Array.from({ length: r.maxFreezes }, (_, i) => `<span class="rwd-fz${i < r.freezes ? " on" : ""}" title="${i < r.freezes ? "Banked streak freeze" : "Empty slot"}">❄️</span>`).join("");
    host.className = "rewards-card";
    host.innerHTML =
      `<div class="rwd-top">` +
        `<div class="rwd-level"><span class="rwd-lv-ic">${r.level.icon}</span><div><span class="rwd-k">Your rank</span><b>${esc(r.level.name)}</b><span class="rwd-xp">${r.xp} XP${r.next ? ` · ${r.toNext} to ${esc(r.next.name)}` : " · max rank"}</span></div></div>` +
        `<button type="button" class="ghost-btn rwd-share" id="rwd-share-streak">Share my streak ↗</button>` +
      `</div>` +
      `<div class="rwd-bar" aria-hidden="true"><span style="width:${r.pctToNext}%"></span></div>` +
      `<div class="rwd-grid">` +
        `<div class="rwd-box"><span class="rwd-k">This week's goal</span>` +
          `<div class="rwd-wk">${r.weekDays.map((d) => `<span class="rwd-wd${d.read ? " read" : ""}${d.frozen ? " frozen" : ""}${d.isToday ? " today" : ""}${d.future ? " future" : ""}"><i>${d.read ? "✓" : d.frozen ? "❄" : ""}</i>${d.label}</span>`).join("")}</div>` +
          `<p>${goalLeft === 0 ? "Goal hit! +50 XP and a streak freeze earned 🎉" : `Read on <b>${goalLeft} more day${goalLeft > 1 ? "s" : ""}</b> this week for <b>+50 XP</b> and a free streak freeze.`}</p></div>` +
        `<div class="rwd-box"><span class="rwd-k">Streak freezes</span><div class="rwd-fzs">${freezeHtml}</div>` +
          `<p>${r.freezes ? "A freeze automatically covers one missed day so your streak survives." : "No freezes banked. Earn one with a 7-day streak or by hitting your weekly goal."}</p></div>` +
        `<div class="rwd-box"><span class="rwd-k">How you earn XP</span>` +
          `<ul class="rwd-ways"><li><b>+10</b> read a chapter</li><li><b>+15</b> finish a briefing</li><li><b>+10</b> first read each day</li><li><b>+2–5</b> clap, save or share</li></ul></div>` +
      `</div>` +
      `<div class="rwd-badges-h"><span class="rwd-k">Badges · ${got}/${r.badges.length}</span></div>` +
      `<div class="rwd-badges">${r.badges.map((b) => `<div class="rwd-badge${b.got ? " got" : ""}" title="${esc(b.got ? `${b.name} — unlocked ${b.got}` : `${b.name} — ${b.hint}`)}"><span class="rwd-b-ic">${b.got ? b.icon : "🔒"}</span><b>${esc(b.name)}</b><span>${esc(b.got ? "Unlocked" : b.hint)}</span></div>`).join("")}</div>`;
    host.querySelector("#rwd-share-streak").onclick = async () => {
      const txt = s.streak > 0 ? `I'm on a ${s.streak}-day reading streak on zephyrbrief 🔥 — fresh frontier science & tech briefings, explained clearly.` : "I'm reading frontier science & tech briefings on zephyrbrief — explained clearly.";
      const url = "https://zephyrbrief.com";
      try { if (navigator.share) { await navigator.share({ title: "zephyrbrief", text: txt, url }); return; } } catch (e) { if (e?.name === "AbortError") return; }
      try { await navigator.clipboard.writeText(`${txt} ${url}`); window.__zbToast?.("Streak message copied — paste it anywhere ✓"); } catch {}
    };
  };
  paint();
  for (const ev of ["zephyr:rewards", "zephyr:streak", "zephyr:progress", "zephyr:auth"]) window.addEventListener(ev, paint);
}
