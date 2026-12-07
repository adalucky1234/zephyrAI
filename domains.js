// Shared: domain list + tab bar. Current domain comes from ?d=<id> (default "ai").
const DOMAINS = await (await fetch("domains.json")).json();
const params = new URLSearchParams(location.search);
export const domain = DOMAINS.find((d) => d.id === params.get("d")) || DOMAINS[0];
document.documentElement.style.setProperty("--accent", domain.color);

export function renderTabs(page) {
  const nav = document.createElement("nav");
  nav.id = "tabs";
  nav.setAttribute("aria-label", "Domains");
  nav.innerHTML = `<div class="tabs-inner">${DOMAINS.map((d) =>
    `<a href="${page}?d=${d.id}" class="${d.id === domain.id ? "on" : ""}" style="--c:${d.color}"><span class="t-dot"></span>${d.name}</a>`).join("")}</div>`;
  document.querySelector("header").after(nav);
}
