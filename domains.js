import { applyAccent } from "./theme.js?v=47";
// Shared: domain list + desktop pill bar + mobile quick-switcher (with 1-tap Home button on article pages) & topic drawer.
export const DOMAINS = await (await fetch("domains.json")).json();
const params = new URLSearchParams(location.search);
export let domain = DOMAINS.find((d) => d.id === params.get("d")) || DOMAINS[0];
applyAccent(domain.color);

const HOME_SVG = `<svg class="hm-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.8 10.6 12 3.8l8.2 6.8M6.2 9.3V19a1.2 1.2 0 0 0 1.2 1.2h9.2A1.2 1.2 0 0 0 17.8 19V9.3" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export function nextDomain(cur = domain) {
  const i = DOMAINS.findIndex((d) => d.id === cur.id);
  return DOMAINS[(i + 1) % DOMAINS.length];
}

export function setActiveDomain(next, page = "read.html") {
  domain = next;
  applyAccent(next.color);
  const old = document.getElementById("tabs");
  if (old) old.remove();
  renderTabs(page);
}

export function renderTabs(page, { home = false } = {}) {
  const curIdx = DOMAINS.findIndex((d) => d.id === domain.id);
  const prev = DOMAINS[(curIdx - 1 + DOMAINS.length) % DOMAINS.length];
  const next = DOMAINS[(curIdx + 1) % DOMAINS.length];

  const nav = document.createElement("nav");
  nav.id = "tabs";
  nav.setAttribute("aria-label", "Domains");
  nav.innerHTML =
    `<div class="tabs-mobile-bar">` +
      (home ? `` : `<a href="index.html" class="mobile-home-btn" aria-label="Back to Home">${HOME_SVG}<span>Home</span></a>`) +
      `<button type="button" id="all-topics-btn" class="topics-trigger" aria-expanded="false" aria-controls="topics-drawer">` +
        (home ? `<span class="topics-cur">${HOME_SVG}<span>Home</span></span>` : `<span class="t-dot" style="--c:${domain.color}"></span><span class="topics-cur">${domain.name}</span>`) +
        `<span class="topics-meta">${home ? `All ${DOMAINS.length} topics ▾` : `${DOMAINS.length} topics ▾`}</span>` +
      `</button>` +
      (home ? `` : `<div class="topics-step">` +
        `<a href="${page}?d=${prev.id}" aria-label="Previous topic: ${prev.name}" title="${prev.name}">‹</a>` +
        `<a href="${page}?d=${next.id}" aria-label="Next topic: ${next.name}" title="${next.name}">›</a>` +
      `</div>`) +
    `</div>` +
    `<div id="topics-drawer" class="topics-drawer" hidden>` +
      `<a href="index.html" class="drawer-item${home ? " on" : ""}">${HOME_SVG}<span>Home</span></a>` +
      DOMAINS.map((d) =>
        `<a href="${page}?d=${d.id}" class="drawer-item ${!home && d.id === domain.id ? "on" : ""}" style="--c:${d.color}">` +
          `<span class="t-dot"></span><span>${d.name}</span>` +
        `</a>`
      ).join("") +
    `</div>` +
    `<div class="tabs-rail"><div class="tabs-inner"><a href="index.html" class="tab-home${home ? " on" : ""}">${HOME_SVG}<span>Home</span></a>${DOMAINS.map((d) =>
      `<a href="${page}?d=${d.id}" class="${!home && d.id === domain.id ? "on" : ""}" style="--c:${d.color}"><span class="t-dot"></span>${d.name}</a>`
    ).join("")}</div></div>`;

  document.querySelector("header").after(nav);

  const btn = nav.querySelector("#all-topics-btn");
  const drawer = nav.querySelector("#topics-drawer");
  const closedLabel = home ? `All ${DOMAINS.length} topics ▾` : `${DOMAINS.length} topics ▾`;
  const setOpen = (open) => {
    drawer.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    btn.querySelector(".topics-meta").textContent = open ? "Close ▴" : closedLabel;
  };
  btn.onclick = () => setOpen(drawer.hidden);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !drawer.hidden) setOpen(false); });
  document.addEventListener("click", (e) => { if (!drawer.hidden && !nav.contains(e.target)) setOpen(false); });
}
