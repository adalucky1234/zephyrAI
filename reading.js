// Shared Favorites (Pin Article) + Reading Progress (%) persistence & header Saved Drawer.
const FAV_KEY = "zephyr_favorites_v1";
const PROG_KEY = "zephyr_progress_v1";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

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
  return Object.values(readJson(FAV_KEY)).sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0));
}

export function togglePin(item) {
  if (!item?.domainId || !item?.epId) return false;
  const map = readJson(FAV_KEY);
  const k = artKey(item.domainId, item.epId);
  let nowPinned = false;
  if (map[k]) {
    delete map[k];
  } else {
    map[k] = {
      domainId: item.domainId,
      domainName: item.domainName || item.domainId,
      domainColor: item.domainColor || "#c96442",
      epId: item.epId,
      headline: item.headline || "Untitled briefing",
      source: item.source || "",
      image: item.image || "",
      pinnedAt: Date.now(),
    };
    nowPinned = true;
  }
  writeJson(FAV_KEY, map);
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
          `<div><b>★ Pinned Articles</b><span class="saved-sub">${items.length} saved in this browser</span></div>` +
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
  window.addEventListener("zephyr:progress", () => { if (!drawer.hidden) renderDrawer(); });
  renderDrawer();
}


// ---- Reading Streak (a day counts once you read at least one chapter, i.e. reach 33% of any briefing) ----
const STREAK_KEY = "zephyr_streak_v1";
const MILESTONES = [3, 7, 14, 30, 60, 100, 365];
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
    // One-time backfill from past reading progress so existing readers don't start from zero.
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
function streakFrom(days, today) {
  let cursor = days[today] ? today : addDays(today, -1);
  let n = 0;
  while (days[cursor]) { n++; cursor = addDays(cursor, -1); }
  return n;
}
export function getStreakInfo() {
  const st = loadStreak();
  const today = dayKey();
  const readToday = Boolean(st.days[today]);
  const streak = streakFrom(st.days, today);
  const best = Math.max(Number(st.best) || 0, streak);
  const labels = ["S", "M", "T", "W", "T", "F", "S"];
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const key = addDays(today, -i);
    const [y, m, d] = key.split("-").map(Number);
    week.push({ key, label: labels[new Date(y, m - 1, d).getDay()], read: Boolean(st.days[key]), isToday: i === 0 });
  }
  const next = MILESTONES.find((m) => m > streak) || null;
  return { streak, best, readToday, atRisk: streak > 0 && !readToday, week, totalDays: Object.keys(st.days).length, nextMilestone: next, toNext: next ? next - streak : 0 };
}
export function markReadToday(articleKey) {
  const st = loadStreak();
  const today = dayKey();
  const list = Array.isArray(st.days[today]) ? st.days[today] : [];
  if (list.includes(articleKey)) return;
  const first = list.length === 0;
  list.push(articleKey);
  st.days[today] = list;
  const streak = streakFrom(st.days, today);
  st.best = Math.max(Number(st.best) || 0, streak);
  // prune very old days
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
    chip.innerHTML = `<span class="streak-fl">🔥</span> <b>${info.streak}</b>`;
    chip.classList.toggle("is-zero", info.streak === 0);
    chip.classList.toggle("done", info.readToday && info.streak > 0);
    chip.classList.toggle("at-risk", info.atRisk);
    chip.title = info.streak === 0
      ? "Read one chapter of any briefing to start your streak"
      : info.readToday
        ? `${info.streak}-day reading streak — today's chapter is done`
        : `${info.streak}-day streak — read one chapter today to keep it alive`;
  };
  paint();
  window.addEventListener("zephyr:streak", paint);
  window.addEventListener("zephyr:progress", paint);
}

export function renderStreakCard(host) {
  if (!host) return;
  const paint = () => {
    const i = getStreakInfo();
    const msg = i.streak === 0
      ? "Read one chapter of any briefing today to start your streak."
      : i.readToday
        ? `Today's chapter is done. Come back tomorrow to make it ${i.streak + 1} days.`
        : `Read one chapter today to keep your ${i.streak}-day streak alive.`;
    const pct = i.nextMilestone ? Math.min(100, Math.round((i.streak / i.nextMilestone) * 100)) : 100;
    host.className = `streak-card${i.readToday ? " is-done" : ""}${i.atRisk ? " is-risk" : ""}`;
    host.innerHTML =
      `<div class="streak-main">` +
        `<div class="streak-flame" aria-hidden="true">🔥</div>` +
        `<div><div class="streak-num">${i.streak}</div><div class="streak-lbl">day streak</div></div>` +
      `</div>` +
      `<div class="streak-body">` +
        `<div class="streak-week" role="list" aria-label="Last 7 days">${i.week.map((d) =>
          `<div class="sw-day${d.read ? " read" : ""}${d.isToday ? " today" : ""}" role="listitem" title="${d.key}${d.read ? " — read" : ""}"><span class="sw-dot">${d.read ? "✓" : ""}</span><span class="sw-lbl">${d.label}</span></div>`
        ).join("")}</div>` +
        `<p class="streak-msg">${esc(msg)}</p>` +
        `<div class="streak-meta">` +
          `<span>Best <b>${i.best}</b></span><span>Days read <b>${i.totalDays}</b></span>` +
          (i.nextMilestone ? `<span class="streak-next">${i.toNext} day${i.toNext === 1 ? "" : "s"} to the ${i.nextMilestone}-day badge</span>` : "") +
        `</div>` +
        (i.nextMilestone ? `<div class="streak-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>` : "") +
      `</div>`;
  };
  paint();
  window.addEventListener("zephyr:streak", paint);
  window.addEventListener("zephyr:progress", paint);
}
