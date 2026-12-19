// Automatic Day / Night read mode:
// Default mode is "auto" — follows OS/browser dark mode live AND switches to night mode during local evening/night hours (7:00 PM – 6:30 AM).
// Clicking the header button cycles: Auto -> opposite manual theme -> other manual theme -> Auto.
const MODE_KEY = "zephyr_theme_mode";

function isLocalNight() {
  const now = new Date();
  const hr = now.getHours() + now.getMinutes() / 60;
  return hr >= 19 || hr < 6.5;
}

function resolveAutoTheme() {
  let osDark = false;
  try { osDark = matchMedia("(prefers-color-scheme: dark)").matches; } catch {}
  return osDark || isLocalNight() ? "dark" : "light";
}

export function getThemeMode() {
  try {
    const m = localStorage.getItem(MODE_KEY);
    if (m === "light" || m === "dark" || m === "auto") return m;
  } catch {}
  return "auto";
}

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

function paint() {
  const mode = getThemeMode();
  const dark = getTheme() === "dark";
  document.documentElement.dataset.themeMode = mode;
  document.querySelectorAll(".theme-btn").forEach((b) => {
    if (mode === "auto") {
      b.innerHTML = `<span aria-hidden="true">${dark ? "🌙" : "☀️"}</span><span class="th-lbl">Auto</span>`;
      b.title = `Auto day/night mode (currently ${dark ? "Night" : "Day"}) — click to switch manually`;
    } else if (mode === "dark") {
      b.innerHTML = `<span aria-hidden="true">🌙</span><span class="th-lbl">Night</span>`;
      b.title = "Night mode pinned — click for Day mode (or again for Auto)";
    } else {
      b.innerHTML = `<span aria-hidden="true">☀️</span><span class="th-lbl">Day</span>`;
      b.title = "Day mode pinned — click to return to Auto day/night";
    }
    b.setAttribute("aria-label", b.title);
    b.setAttribute("aria-pressed", String(dark));
  });
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#151513" : "#faf9f5");
  applyAccent();
}

export function applyCurrentMode(emit = false) {
  const mode = getThemeMode();
  const prev = document.documentElement.dataset.theme;
  const resolved = mode === "dark" ? "dark" : mode === "light" ? "light" : resolveAutoTheme();
  document.documentElement.dataset.theme = resolved;
  paint();
  if (emit || prev !== resolved) {
    window.dispatchEvent(new CustomEvent("zephyr:theme", { detail: { theme: resolved, mode } }));
  }
}

export function setThemeMode(mode) {
  const valid = mode === "dark" || mode === "light" ? mode : "auto";
  try { localStorage.setItem(MODE_KEY, valid); } catch {}
  applyCurrentMode(true);
}

function cycleThemeMode() {
  const mode = getThemeMode();
  const autoNow = resolveAutoTheme();
  const opposite = autoNow === "dark" ? "light" : "dark";
  // Cycle: auto -> opposite of auto (immediate visual flip) -> same as auto (pinned) -> back to auto
  if (mode === "auto") setThemeMode(opposite);
  else if (mode === opposite) setThemeMode(autoNow);
  else setThemeMode("auto");
}

document.querySelectorAll(".theme-btn").forEach((b) => { b.onclick = cycleThemeMode; });

try {
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (getThemeMode() === "auto") applyCurrentMode(true);
  });
} catch {}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && getThemeMode() === "auto") applyCurrentMode(false);
});
setInterval(() => {
  if (getThemeMode() === "auto") applyCurrentMode(false);
}, 60 * 1000)?.unref?.();

applyCurrentMode(false);
