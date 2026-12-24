// Day / Night screen mode with 1-tap Header Sun/Moon toggle:
// Defaults to automatic local time-of-day (6:30 AM – 7:00 PM Day light mode,
// 7:00 PM – 6:30 AM Night dark mode), while allowing instant 1-tap Light <-> Dark
// switching persisted across pages for a 12-hour reading session.
const PREF_KEY = "zephyr_theme_pref";
const PREF_TTL_MS = 12 * 3600 * 1000;

function isLocalNight() {
  const now = new Date();
  const hr = now.getHours() + now.getMinutes() / 60;
  return hr >= 19 || hr < 6.5;
}

function resolveAutoTheme() {
  return isLocalNight() ? "dark" : "light";
}

function readSavedTheme() {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (p && (p.theme === "light" || p.theme === "dark") && Number(p.exp) > Date.now()) {
      return p.theme;
    }
    localStorage.removeItem(PREF_KEY);
  } catch {}
  return null;
}

export const getThemeMode = () => (readSavedTheme() ? "manual" : "auto");
export const getTheme = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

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

function syncToggleButtonA11y(theme) {
  const isDark = theme === "dark";
  const label = isDark ? "Switch to light mode" : "Switch to dark mode";
  document.querySelectorAll("#theme-toggle, .theme-icon-btn").forEach((btn) => {
    btn.setAttribute("aria-label", label);
    btn.setAttribute("title", label);
    btn.setAttribute("aria-pressed", String(isDark));
  });
}

export function applyCurrentMode(emit = false) {
  const prev = document.documentElement.dataset.theme;
  const saved = readSavedTheme();
  const resolved = saved || resolveAutoTheme();
  const mode = saved ? "manual" : "auto";
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themeMode = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", resolved === "dark" ? "#151513" : "#ffffff");
  syncToggleButtonA11y(resolved);
  applyAccent();
  if (emit || prev !== resolved) {
    window.dispatchEvent(new CustomEvent("zephyr:theme", { detail: { theme: resolved, mode } }));
  }
}

export function toggleTheme() {
  const next = getTheme() === "dark" ? "light" : "dark";
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify({ theme: next, exp: Date.now() + PREF_TTL_MS }));
  } catch {}
  applyCurrentMode(true);
}

export function setThemeMode(mode) {
  if (mode === "light" || mode === "dark") {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({ theme: mode, exp: Date.now() + PREF_TTL_MS }));
    } catch {}
  } else {
    try { localStorage.removeItem(PREF_KEY); } catch {}
  }
  applyCurrentMode(true);
}

document.addEventListener("click", (e) => {
  const btn = e.target?.closest?.("#theme-toggle, .theme-icon-btn");
  if (!btn) return;
  e.preventDefault();
  toggleTheme();
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") applyCurrentMode(false);
});
setInterval(() => applyCurrentMode(false), 60 * 1000)?.unref?.();

import "./search.js?v=59";

applyCurrentMode(false);
