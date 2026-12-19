// Day / night read mode. The early inline snippet in each page's <head> sets data-theme before paint;
// this module wires the toggle button, persists the choice and keeps the accent readable on dark.
const KEY = "zephyr_theme";

export const getTheme = () => document.documentElement.dataset.theme === "dark" ? "dark" : "light";

function mix(hex, pct) {
  const m = String(hex || "").match(/^#?([0-9a-f]{6})$/i);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * pct));
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
}

let accentBase = null;
export function applyAccent(color) {
  if (color) accentBase = color;
  if (!accentBase) return;
  document.documentElement.style.setProperty("--accent", getTheme() === "dark" ? mix(accentBase, 0.28) : accentBase);
}

function paint() {
  const dark = getTheme() === "dark";
  document.querySelectorAll(".theme-btn").forEach((b) => {
    b.textContent = dark ? "☀️" : "🌙";
    b.title = dark ? "Switch to day mode" : "Switch to night mode";
    b.setAttribute("aria-label", b.title);
    b.setAttribute("aria-pressed", String(dark));
  });
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#151513" : "#faf9f5");
  applyAccent();
}

export function setTheme(t, persist = true) {
  document.documentElement.dataset.theme = t === "dark" ? "dark" : "light";
  if (persist) { try { localStorage.setItem(KEY, t); } catch {} }
  paint();
  window.dispatchEvent(new CustomEvent("zephyr:theme", { detail: { theme: t } }));
}

document.querySelectorAll(".theme-btn").forEach((b) => { b.onclick = () => setTheme(getTheme() === "dark" ? "light" : "dark"); });
// Follow the OS setting until the reader makes an explicit choice
try {
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    if (!localStorage.getItem(KEY)) setTheme(e.matches ? "dark" : "light", false);
  });
} catch {}
paint();
