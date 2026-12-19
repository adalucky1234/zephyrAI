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
            const href = `index.html?d=${encodeURIComponent(it.domainId)}&ep=${encodeURIComponent(it.epId)}`;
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
