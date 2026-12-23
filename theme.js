// Automatic Day / Night screen mode:
// Automatically adapts between bright warm-paper Day mode (6:30 AM – 7:00 PM local time)
// and low-glare Night mode (7:00 PM – 6:30 AM local time), with no manual toggle required.
const MODE_KEY = "zephyr_theme_mode";

function isLocalNight() {
  const now = new Date();
  const hr = now.getHours() + now.getMinutes() / 60;
  return hr >= 19 || hr < 6.5;
}

function resolveAutoTheme() {
  return isLocalNight() ? "dark" : "light";
}

export const getThemeMode = () => "auto";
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

export function applyCurrentMode(emit = false) {
  try { localStorage.removeItem(MODE_KEY); } catch {}
  const prev = document.documentElement.dataset.theme;
  const resolved = resolveAutoTheme();
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themeMode = "auto";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", resolved === "dark" ? "#151513" : "#faf9f5");
  applyAccent();
  if (emit || prev !== resolved) {
    window.dispatchEvent(new CustomEvent("zephyr:theme", { detail: { theme: resolved, mode: "auto" } }));
  }
}

export function setThemeMode() {
  applyCurrentMode(true);
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") applyCurrentMode(false);
});
setInterval(() => applyCurrentMode(false), 60 * 1000)?.unref?.();

applyCurrentMode(false);
