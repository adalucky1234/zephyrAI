// Global Instant 18-Domain Briefing Search (Spotlight / Cmd+K + Mobile Header Search)
// Indexes all 1,450+ briefings across all 18 domains client-side ($0 API cost, 0ms keystroke latency).

const esc = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SVG_SEARCH = `<svg class="gs-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="1.85"/><path d="m16.3 16.3 4.1 4.1" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"/></svg>`;
const SVG_CLEAR = `<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M7.5 7.5 16.5 16.5M16.5 7.5 7.5 16.5" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"/></svg>`;

const QUICK_TOPICS = ["Quantum", "AI Agents", "ASML", "Starship", "CRISPR", "GLP-1", "Superconductor", "Wall Street"];

let indexPromise = null;
let allDocs = [];
let domainList = [];
let modalEl = null;
let activeDomainFilter = "all";
let activeIdx = 0;
let currentResults = [];

function parseTs(item) {
  const t = Date.parse(item.generatedAt || "");
  if (!Number.isNaN(t)) return t;
  const m = String(item.id || "").match(/^(\d{4}-\d{2}-\d{2})T(\d{2})(?:-(\d{2}))?/);
  return m ? Date.parse(`${m[1]}T${m[2]}:${m[3] || "00"}:00Z`) : 0;
}

function fmtAgo(t) {
  if (!t) return "";
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 14) return `${d}d ago`;
  return new Date(t).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric" });
}

function splitSource(src) {
  const parts = String(src || "").split(" — ");
  return {
    srcTitle: parts[0] || "",
    pub: parts.length > 1 ? parts[parts.length - 1] : "",
  };
}

async function ensureSearchIndex() {
  if (indexPromise) return indexPromise;
  indexPromise = (async () => {
    const domRes = await fetch("domains.json");
    domainList = domRes.ok ? await domRes.json() : [];
    const perDomain = await Promise.all(
      domainList.map(async (d) => {
        try {
          const r = await fetch(`episodes/${d.id}/index.json`);
          if (!r.ok) return [];
          const list = await r.json();
          const seen = new Set();
          const docs = [];
          for (const item of list) {
            const vk = String(item?.url || item?.headline || item?.id || "").toLowerCase();
            if (vk && seen.has(vk)) continue;
            if (vk) seen.add(vk);
            const { srcTitle, pub } = splitSource(item.source);
            const t = parseTs(item);
            docs.push({
              d,
              id: item.id,
              headline: String(item.headline || ""),
              srcTitle,
              pub,
              image: item.image || "",
              ts: t,
              headLower: String(item.headline || "").toLowerCase(),
              srcLower: `${srcTitle} ${pub}`.toLowerCase(),
              domLower: `${d.name} ${d.id}`.toLowerCase(),
            });
          }
          return docs;
        } catch {
          return [];
        }
      })
    );
    allDocs = perDomain.flat().sort((a, b) => b.ts - a.ts);
    return allDocs;
  })();
  return indexPromise;
}

function highlightText(text, tokens) {
  const raw = String(text || "");
  if (!tokens.length || !raw) return esc(raw);
  const valid = tokens.filter((t) => t.length >= 2).sort((a, b) => b.length - a.length);
  if (!valid.length) return esc(raw);
  const re = new RegExp(`(${valid.map(escRe).join("|")})`, "gi");
  return raw
    .split(re)
    .map((part, idx) => (idx % 2 === 1 ? `<mark class="gs-hl">${esc(part)}</mark>` : esc(part)))
    .join("");
}

function queryDocs(rawQuery) {
  const q = String(rawQuery || "").trim().toLowerCase();
  if (!q) {
    // Latest 18 (1 freshest per domain, or top 18 overall)
    const filtered = activeDomainFilter === "all"
      ? allDocs
      : allDocs.filter((doc) => doc.d.id === activeDomainFilter);
    return { tokens: [], total: filtered.length, domainCounts: new Map(), items: filtered.slice(0, 24) };
  }

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored = [];
  const domainCounts = new Map();

  for (const doc of allDocs) {
    let score = 0;
    let matchedAll = true;

    for (const tok of tokens) {
      const inHead = doc.headLower.includes(tok);
      const inDom = doc.domLower.includes(tok);
      const inSrc = doc.srcLower.includes(tok);
      if (!inHead && !inDom && !inSrc) {
        matchedAll = false;
        break;
      }
      if (inHead) {
        score += 24;
        if (new RegExp(`(?:^|[^a-z0-9])${escRe(tok)}`).test(doc.headLower)) score += 10;
      }
      if (inDom) score += 14;
      if (inSrc) score += 9;
    }

    if (!matchedAll) continue;
    if (tokens.length > 1 && doc.headLower.includes(q)) score += 28;
    // Slight recency boost (up to +8 for stories within the past 48h)
    const ageHours = Math.max(0, (Date.now() - doc.ts) / 3600000);
    if (ageHours < 48) score += Math.round((1 - ageHours / 48) * 8);

    domainCounts.set(doc.d.id, (domainCounts.get(doc.d.id) || 0) + 1);
    if (activeDomainFilter === "all" || doc.d.id === activeDomainFilter) {
      scored.push({ doc, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.doc.ts - a.doc.ts);
  return {
    tokens,
    total: [...domainCounts.values()].reduce((s, n) => s + n, 0),
    domainCounts,
    items: scored.slice(0, 40).map((x) => x.doc),
  };
}

function ensureHeaderSearchButton() {
  if (document.getElementById("search-btn")) return;
  const hr = document.querySelector(".header-right");
  if (!hr) return;
  const btn = document.createElement("button");
  btn.id = "search-btn";
  btn.className = "ghost-btn search-trigger";
  btn.type = "button";
  btn.setAttribute("aria-label", "Search briefings");
  btn.setAttribute("title", "Search briefings (⌘K or /)");
  btn.innerHTML =
    `${SVG_SEARCH}` +
    `<span class="search-btn-lbl">Search…</span>` +
    `<kbd class="search-btn-kbd">⌘K</kbd>`;
  hr.prepend(btn);
}

function buildModal() {
  if (modalEl) return modalEl;
  modalEl = document.createElement("div");
  modalEl.id = "gsearch-modal";
  modalEl.className = "gs-backdrop";
  modalEl.hidden = true;
  modalEl.setAttribute("role", "dialog");
  modalEl.setAttribute("aria-modal", "true");
  modalEl.setAttribute("aria-label", "Search all frontier briefings");
  modalEl.innerHTML =
    `<div class="gs-panel">` +
      `<div class="gs-top">` +
        `<span class="gs-top-ico">${SVG_SEARCH}</span>` +
        `<input id="gs-input" class="gs-input" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="Search 1,450+ briefings by topic, company, paper, or domain…">` +
        `<button type="button" id="gs-clear" class="gs-clear-btn" aria-label="Clear search" hidden>${SVG_CLEAR}</button>` +
        `<button type="button" id="gs-close" class="gs-close-btn" aria-label="Close search">Close</button>` +
      `</div>` +
      `<div id="gs-subbar" class="gs-subbar"></div>` +
      `<div id="gs-results" class="gs-results" role="listbox"></div>` +
    `</div>`;
  document.body.appendChild(modalEl);

  const input = modalEl.querySelector("#gs-input");
  const clearBtn = modalEl.querySelector("#gs-clear");
  const closeBtn = modalEl.querySelector("#gs-close");

  modalEl.addEventListener("click", (e) => {
    if (e.target === modalEl) closeSearch();
  });
  closeBtn.addEventListener("click", closeSearch);
  clearBtn.addEventListener("click", () => {
    input.value = "";
    activeDomainFilter = "all";
    activeIdx = 0;
    renderResults();
    input.focus();
  });
  input.addEventListener("input", () => {
    activeIdx = 0;
    renderResults();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (currentResults.length) {
        activeIdx = (activeIdx + 1) % currentResults.length;
        syncActiveRow();
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (currentResults.length) {
        activeIdx = (activeIdx - 1 + currentResults.length) % currentResults.length;
        syncActiveRow();
      }
    } else if (e.key === "Enter") {
      if (currentResults[activeIdx]) {
        e.preventDefault();
        const hit = currentResults[activeIdx];
        location.href = `read.html?d=${encodeURIComponent(hit.d.id)}&ep=${encodeURIComponent(hit.id)}`;
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeSearch();
    }
  });

  return modalEl;
}

function syncActiveRow() {
  if (!modalEl) return;
  const rows = modalEl.querySelectorAll(".gs-row");
  rows.forEach((r, idx) => {
    const on = idx === activeIdx;
    r.classList.toggle("is-active", on);
    if (on) r.scrollIntoView({ block: "nearest" });
  });
}

function renderResults() {
  if (!modalEl) return;
  const input = modalEl.querySelector("#gs-input");
  const clearBtn = modalEl.querySelector("#gs-clear");
  const subbar = modalEl.querySelector("#gs-subbar");
  const box = modalEl.querySelector("#gs-results");
  const q = input.value;
  clearBtn.hidden = !q.length;

  if (!allDocs.length) {
    subbar.innerHTML = `<span class="gs-status">Indexing all 18 frontier domains…</span>`;
    box.innerHTML = `<div class="gs-empty">Loading briefing index…</div>`;
    return;
  }

  const { tokens, total, domainCounts, items } = queryDocs(q);
  currentResults = items;
  if (activeIdx >= items.length) activeIdx = 0;

  if (!q.trim()) {
    subbar.innerHTML =
      `<div class="gs-chips">` +
        `<span class="gs-chip-label">Quick search:</span>` +
        QUICK_TOPICS.map((t) => `<button type="button" class="gs-topic-chip" data-q="${esc(t)}">${esc(t)}</button>`).join("") +
      `</div>`;
    subbar.querySelectorAll(".gs-topic-chip").forEach((b) => {
      b.onclick = () => {
        input.value = b.dataset.q || "";
        activeDomainFilter = "all";
        activeIdx = 0;
        renderResults();
        input.focus();
      };
    });
  } else {
    // Domain filter chips with hit counts
    const matchingDomains = domainList
      .filter((d) => (domainCounts.get(d.id) || 0) > 0)
      .sort((a, b) => (domainCounts.get(b.id) || 0) - (domainCounts.get(a.id) || 0));

    if (activeDomainFilter !== "all" && !domainCounts.get(activeDomainFilter)) {
      activeDomainFilter = "all";
    }

    subbar.innerHTML =
      `<div class="gs-chips">` +
        `<button type="button" class="gs-dom-chip${activeDomainFilter === "all" ? " active" : ""}" data-dom="all">All (${total})</button>` +
        matchingDomains
          .slice(0, 8)
          .map(
            (d) =>
              `<button type="button" class="gs-dom-chip${activeDomainFilter === d.id ? " active" : ""}" data-dom="${esc(d.id)}">` +
              `<span class="t-dot" style="--c:${esc(d.color)}"></span>${esc(d.name)} (${domainCounts.get(d.id)})</button>`
          )
          .join("") +
      `</div>`;
    subbar.querySelectorAll(".gs-dom-chip").forEach((b) => {
      b.onclick = () => {
        activeDomainFilter = b.dataset.dom || "all";
        activeIdx = 0;
        renderResults();
      };
    });
  }

  if (!items.length) {
    box.innerHTML =
      `<div class="gs-empty">` +
        `<p>No briefings found matching <strong>“${esc(q.trim())}”</strong>.</p>` +
        `<p class="gs-empty-sub">Try a broader keyword like <em>quantum</em>, <em>NVIDIA</em>, <em>CRISPR</em>, <em>Starship</em>, or a domain name.</p>` +
      `</div>`;
    return;
  }

  const sectionLabel = q.trim()
    ? `<div class="gs-sec-head">${items.length < total && activeDomainFilter === "all" ? `Top ${items.length} of ${total} matches` : `${items.length} ${items.length === 1 ? "match" : "matches"}`}</div>`
    : `<div class="gs-sec-head">Latest across ${domainList.length || 18} domains · ${allDocs.length.toLocaleString()} searchable briefings</div>`;

  box.innerHTML =
    sectionLabel +
    items
      .map((doc, idx) => {
        const href = `read.html?d=${encodeURIComponent(doc.d.id)}&ep=${encodeURIComponent(doc.id)}`;
        const showSub = doc.srcTitle && doc.srcTitle.toLowerCase() !== doc.headline.trim().toLowerCase();
        const thumb = doc.image
          ? `<div class="gs-orb" style="--c:${esc(doc.d.color)}"><img src="${esc(doc.image)}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>`
          : `<div class="gs-orb gs-orb-fb" style="--c:${esc(doc.d.color)}">${esc(doc.d.emoji || "◆")}</div>`;
        return (
          `<a class="gs-row${idx === activeIdx ? " is-active" : ""}" href="${href}" role="option">` +
            `<div class="gs-row-body">` +
              `<div class="gs-row-meta">` +
                `<span class="gs-dom"><span class="t-dot" style="--c:${esc(doc.d.color)}"></span>${highlightText(doc.d.name, tokens)}</span>` +
                `<span class="ed-dot-sep">·</span>` +
                `<span class="gs-time">${esc(fmtAgo(doc.ts))}</span>` +
                (doc.pub ? `<span class="ed-dot-sep">·</span><span class="gs-pub">${highlightText(doc.pub, tokens)}</span>` : "") +
              `</div>` +
              `<div class="gs-row-h">${highlightText(doc.headline, tokens)}</div>` +
              (showSub ? `<div class="gs-row-sub">${highlightText(doc.srcTitle, tokens)}</div>` : "") +
            `</div>` +
            thumb +
          `</a>`
        );
      })
      .join("");
}

export async function openSearch(initialQuery = "") {
  const modal = buildModal();
  modal.hidden = false;
  document.body.classList.add("gs-open");
  const input = modal.querySelector("#gs-input");
  if (initialQuery) input.value = initialQuery;
  activeIdx = 0;
  renderResults();
  requestAnimationFrame(() => {
    input.focus();
    input.select();
  });
  await ensureSearchIndex();
  if (!modal.hidden) renderResults();
}

export function closeSearch() {
  if (!modalEl || modalEl.hidden) return;
  modalEl.hidden = true;
  document.body.classList.remove("gs-open");
}

ensureHeaderSearchButton();

document.addEventListener("click", (e) => {
  const btn = e.target?.closest?.("#search-btn, .search-trigger");
  if (!btn) return;
  e.preventDefault();
  openSearch();
});

document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (modalEl && !modalEl.hidden) closeSearch();
    else openSearch();
    return;
  }
  if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const tag = document.activeElement?.tagName;
    const isEditable = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.activeElement?.isContentEditable;
    if (!isEditable && (!modalEl || modalEl.hidden)) {
      e.preventDefault();
      openSearch();
    }
  }
});
