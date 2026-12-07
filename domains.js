// Shared: domain list + desktop pill bar + mobile quick-switcher & topic drawer.
export const DOMAINS = await (await fetch("domains.json")).json();
const params = new URLSearchParams(location.search);
export let domain = DOMAINS.find((d) => d.id === params.get("d")) || DOMAINS[0];
document.documentElement.style.setProperty("--accent", domain.color);

export function nextDomain(cur = domain) {
  const i = DOMAINS.findIndex((d) => d.id === cur.id);
  return DOMAINS[(i + 1) % DOMAINS.length];
}

export function setActiveDomain(next, page = "index.html") {
  domain = next;
  document.documentElement.style.setProperty("--accent", next.color);
  const old = document.getElementById("tabs");
  if (old) old.remove();
  renderTabs(page);
}

export function renderTabs(page) {
  const curIdx = DOMAINS.findIndex((d) => d.id === domain.id);
  const prev = DOMAINS[(curIdx - 1 + DOMAINS.length) % DOMAINS.length];
  const next = DOMAINS[(curIdx + 1) % DOMAINS.length];

  const nav = document.createElement("nav");
  nav.id = "tabs";
  nav.setAttribute("aria-label", "Domains");
  nav.innerHTML =
    `<div class="tabs-mobile-bar">` +
      `<button type="button" id="all-topics-btn" class="topics-trigger" aria-expanded="false" aria-controls="topics-drawer">` +
        `<span class="t-dot" style="--c:${domain.color}"></span>` +
        `<span class="topics-cur">${domain.name}</span>` +
        `<span class="topics-meta">All ${DOMAINS.length} topics ▾</span>` +
      `</button>` +
      `<div class="topics-step">` +
        `<a href="${page}?d=${prev.id}" aria-label="Previous topic: ${prev.name}" title="${prev.name}">‹</a>` +
        `<a href="${page}?d=${next.id}" aria-label="Next topic: ${next.name}" title="${next.name}">›</a>` +
      `</div>` +
    `</div>` +
    `<div id="topics-drawer" class="topics-drawer" hidden>` +
      DOMAINS.map((d) =>
        `<a href="${page}?d=${d.id}" class="drawer-item ${d.id === domain.id ? "on" : ""}" style="--c:${d.color}">` +
          `<span class="t-dot"></span><span>${d.name}</span>` +
        `</a>`
      ).join("") +
    `</div>` +
    `<div class="tabs-rail"><div class="tabs-inner">${DOMAINS.map((d) =>
      `<a href="${page}?d=${d.id}" class="${d.id === domain.id ? "on" : ""}" style="--c:${d.color}"><span class="t-dot"></span>${d.name}</a>`
    ).join("")}</div></div>`;

  document.querySelector("header").after(nav);

  const btn = nav.querySelector("#all-topics-btn");
  const drawer = nav.querySelector("#topics-drawer");
  const setOpen = (open) => {
    drawer.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    btn.querySelector(".topics-meta").textContent = open ? "Close ▴" : `All ${DOMAINS.length} topics ▾`;
  };
  btn.onclick = () => setOpen(drawer.hidden);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !drawer.hidden) setOpen(false); });
  document.addEventListener("click", (e) => { if (!drawer.hidden && !nav.contains(e.target)) setOpen(false); });

  // Center the active tab horizontally without shifting vertical page scroll
  const inner = nav.querySelector(".tabs-inner");
  const active = nav.querySelector(".tabs-inner a.on");
  if (inner && active) {
    requestAnimationFrame(() => {
      inner.scrollTo({ left: Math.max(0, active.offsetLeft - (inner.clientWidth - active.offsetWidth) / 2), behavior: "smooth" });
    });
  }
}
