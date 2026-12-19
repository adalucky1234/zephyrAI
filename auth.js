// zephyrbrief Account Sign Up / Log In & Cloud Sync (Supabase Auth + isolated public.zb_reader_state table).
import {
  getStreakInfo,
  getPinnedList,
  exportReaderSnapshot,
  applyMergedCloudState,
  clearLocalReaderState,
} from "./reading.js";

const SUPABASE_URL = "https://eaaemyozyksgsaumcsqf.supabase.co";
const SUPABASE_KEY = "sb_publishable_NLAK-5n4OmZhnZMY7xDZHg_7TS7bgGy";
const SESSION_KEY = "zephyr_auth_session_v1";
const OWNER_KEY = "zephyr_state_owner_uid";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

function readSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
}
function writeSession(sess) {
  try {
    if (sess) localStorage.setItem(SESSION_KEY, JSON.stringify(sess));
    else localStorage.removeItem(SESSION_KEY);
  } catch {}
}

function userSummary(user, customName = "") {
  if (!user) return null;
  const email = user.email || "";
  const displayName = customName || user.user_metadata?.display_name || user.user_metadata?.full_name || "";
  const shortLabel = displayName || (email ? email.split("@")[0] : "Account");
  return { id: user.id, email, displayName, shortLabel };
}

let curSession = readSession();
let lastSyncAt = 0;
let pushTimer = null;
let syncInFlight = false;

function publishAuthState() {
  window.__zbAuthUser = curSession?.user ? userSummary(curSession.user, curSession.displayName) : null;
  document.querySelectorAll("#account-btn, .account-trigger").forEach((btn) => {
    const u = window.__zbAuthUser;
    if (u) {
      btn.classList.add("is-authed");
      btn.innerHTML = `<span class="acct-dot" aria-hidden="true"></span><span class="acct-name">${esc(u.shortLabel)}</span>`;
      btn.title = `Signed in as ${u.email} — streak & favorites synced`;
    } else {
      btn.classList.remove("is-authed");
      btn.innerHTML = `Sign in`;
      btn.title = "Sign up or log in to sync your daily reading streak across devices";
    }
  });
  window.dispatchEvent(new CustomEvent("zephyr:auth", { detail: { user: window.__zbAuthUser } }));
}

function showAuthToast(text) {
  let toast = document.getElementById("jump-toast");
  if (toast) toast.remove();
  const div = document.createElement("div");
  div.id = "jump-toast";
  div.className = "jump-toast";
  div.setAttribute("role", "status");
  div.textContent = text;
  document.body.append(div);
  setTimeout(() => div.classList.add("out"), 2800);
  setTimeout(() => div.remove(), 3200);
}

async function sbAuthFetch(path, { method = "POST", body = null, token = null } = {}) {
  const headers = { apikey: SUPABASE_KEY, "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch {}
  if (!r.ok) {
    const msg = data?.msg || data?.error_description || data?.message || data?.error || `Request failed (${r.status})`;
    const err = new Error(msg);
    err.status = r.status;
    throw err;
  }
  return data;
}

function normalizeSession(raw) {
  if (!raw?.access_token || !raw?.user) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt = raw.expires_at ? Number(raw.expires_at) : nowSec + (Number(raw.expires_in) || 3600);
  return {
    access_token: raw.access_token,
    refresh_token: raw.refresh_token || "",
    expires_at: expiresAt,
    user: raw.user,
    displayName: raw.displayName || raw.user?.user_metadata?.display_name || "",
  };
}

async function ensureValidToken() {
  if (!curSession?.access_token) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (curSession.expires_at && curSession.expires_at - nowSec > 90) return curSession.access_token;
  if (!curSession.refresh_token) return curSession.access_token;
  try {
    const refreshed = await sbAuthFetch("/auth/v1/token?grant_type=refresh_token", {
      body: { refresh_token: curSession.refresh_token },
    });
    const next = normalizeSession({ ...refreshed, displayName: curSession.displayName });
    if (next) {
      curSession = next;
      writeSession(curSession);
      publishAuthState();
      return curSession.access_token;
    }
  } catch (e) {
    if (e.status === 400 || e.status === 401) {
      curSession = null;
      writeSession(null);
      publishAuthState();
      return null;
    }
  }
  return curSession?.access_token || null;
}

// ---- Cloud Pull + Merge + Push on public.zb_reader_state ----
export async function syncWithCloud({ announce = false } = {}) {
  if (syncInFlight || !curSession?.user?.id) return false;
  syncInFlight = true;
  try {
    const token = await ensureValidToken();
    if (!token) return false;
    const uid = curSession.user.id;
    const q = `/rest/v1/zb_reader_state?user_id=eq.${encodeURIComponent(uid)}&select=display_name,streak,favorites,progress,updated_at`;
    const r = await fetch(`${SUPABASE_URL}${q}`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
    });
    if (!r.ok) throw new Error(`Sync read failed (${r.status})`);
    const rows = await r.json();
    const remote = rows?.[0] || null;

    let prevOwner = "";
    try { prevOwner = localStorage.getItem(OWNER_KEY) || ""; } catch {}
    const shouldMergeLocal = !prevOwner || prevOwner === uid;

    const merged = applyMergedCloudState(remote || {}, { mergeLocal: shouldMergeLocal });
    try { localStorage.setItem(OWNER_KEY, uid); } catch {}

    const displayName = remote?.display_name || curSession.displayName || curSession.user?.user_metadata?.display_name || "";
    if (displayName && displayName !== curSession.displayName) {
      curSession.displayName = displayName;
      writeSession(curSession);
      publishAuthState();
    }

    await pushSnapshotToCloud(merged, token);
    lastSyncAt = Date.now();
    publishAuthState();
    if (announce) {
      const st = getStreakInfo();
      showAuthToast(`🔥 Synced! ${st.streak}-day streak backed up to your account`);
    }
    return true;
  } catch {
    return false;
  } finally {
    syncInFlight = false;
  }
}

async function pushSnapshotToCloud(snap = exportReaderSnapshot(), existingToken = null) {
  if (!curSession?.user?.id) return false;
  const token = existingToken || (await ensureValidToken());
  if (!token) return false;
  const payload = {
    user_id: curSession.user.id,
    display_name: curSession.displayName || curSession.user?.user_metadata?.display_name || "",
    streak: snap.streak,
    favorites: snap.favorites,
    progress: snap.progress,
    updated_at: new Date().toISOString(),
  };
  const r = await fetch(`${SUPABASE_URL}/rest/v1/zb_reader_state?on_conflict=user_id`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(payload),
  });
  if (r.ok) lastSyncAt = Date.now();
  return r.ok;
}

function scheduleCloudPush() {
  if (!curSession?.user?.id) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { pushSnapshotToCloud().catch(() => {}); }, 650);
}

// ---- Capture URL Hash Session from Confirmation / Magic Link / Password Recovery Emails ----
async function consumeUrlAuthCallback() {
  if (!location.hash || location.hash.length < 10) return;
  const rawHash = location.hash.slice(1);
  if (!/(access_token|error_description)=/.test(rawHash)) return;
  const hp = new URLSearchParams(rawHash);
  const errDesc = hp.get("error_description");
  const accessToken = hp.get("access_token");
  const refreshToken = hp.get("refresh_token") || "";
  const expiresIn = Number(hp.get("expires_in")) || 3600;
  const flowType = hp.get("type") || "";

  // Clean token out of address bar immediately while preserving non-auth hashes
  history.replaceState(null, "", location.pathname + location.search);

  if (errDesc) {
    showAuthToast(errDesc.replace(/\+/g, " "));
    return;
  }
  if (!accessToken) return;
  try {
    const user = await sbAuthFetch("/auth/v1/user", { method: "GET", token: accessToken });
    curSession = normalizeSession({ access_token: accessToken, refresh_token: refreshToken, expires_in: expiresIn, user });
    writeSession(curSession);
    publishAuthState();
    await syncWithCloud({ announce: flowType !== "recovery" });
    if (flowType === "recovery") openAuthModal("new-password");
  } catch (e) {
    showAuthToast("Could not complete sign-in: " + e.message);
  }
}

// ---- Auth & Account Modal UI ----
let modalEl = null;
let modalView = "login"; // "login" | "signup" | "verify" | "forgot" | "new-password" | "account"
let pendingEmail = "";
let pendingOtpType = "signup"; // "signup" | "email"

function ensureModal() {
  if (modalEl) return modalEl;
  modalEl = document.createElement("div");
  modalEl.id = "auth-modal";
  modalEl.className = "auth-backdrop";
  modalEl.hidden = true;
  modalEl.onclick = (e) => { if (e.target === modalEl) closeAuthModal(); };
  document.body.append(modalEl);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modalEl && !modalEl.hidden) closeAuthModal();
  });
  return modalEl;
}

export function closeAuthModal() {
  if (modalEl) modalEl.hidden = true;
}

export function openAuthModal(initialView = "login") {
  ensureModal();
  if (curSession?.user && initialView !== "new-password") {
    modalView = "account";
  } else if (initialView === "account") {
    modalView = "login";
  } else {
    modalView = initialView || "login";
  }
  modalEl.hidden = false;
  renderModal();
}

function setMsg(text, tone = "err") {
  const box = modalEl?.querySelector("#auth-msg");
  if (!box) return;
  if (!text) { box.hidden = true; box.textContent = ""; return; }
  box.hidden = false;
  box.className = `auth-msg auth-msg-${tone}`;
  box.textContent = text;
}

function redirectTarget() {
  return `${location.origin}${location.pathname}${location.search}`;
}

function renderModal() {
  if (!modalEl) return;
  if (modalView === "account" && curSession?.user) {
    const u = userSummary(curSession.user, curSession.displayName);
    const st = getStreakInfo();
    const pins = getPinnedList();
    const syncAgo = lastSyncAt ? "Synced just now" : "Cloud sync active";
    modalEl.innerHTML =
      `<div class="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-h">` +
        `<div class="auth-top">` +
          `<div><span class="auth-eye">Reader Account</span><h2 id="auth-h" class="auth-title">${esc(u.displayName || u.shortLabel)}</h2><div class="auth-email">${esc(u.email)}</div></div>` +
          `<button type="button" class="np-x" id="auth-x" aria-label="Close">✕</button>` +
        `</div>` +
        `<div class="acct-stats">` +
          `<div class="acct-stat"><b>🔥 ${st.streak}</b><span>Day streak (best ${st.best})</span></div>` +
          `<div class="acct-stat"><b>${st.totalDays}</b><span>Total days read</span></div>` +
          `<div class="acct-stat"><b>★ ${pins.length}</b><span>Saved briefings</span></div>` +
        `</div>` +
        `<div class="acct-sync-bar"><span class="sync-dot"></span><span id="acct-sync-txt">${esc(syncAgo)} — sign in on any device to pick up right where you left off.</span></div>` +
        `<div id="auth-msg" class="auth-msg" hidden></div>` +
        `<div class="acct-actions">` +
          `<button type="button" class="ghost-btn" id="acct-sync-now">↻ Sync now</button>` +
          `<button type="button" class="ghost-btn acct-logout" id="acct-logout">Log out</button>` +
        `</div>` +
      `</div>`;

    modalEl.querySelector("#auth-x").onclick = closeAuthModal;
    modalEl.querySelector("#acct-sync-now").onclick = async (e) => {
      const b = e.currentTarget;
      b.disabled = true; b.textContent = "Syncing…";
      const ok = await syncWithCloud({ announce: false });
      b.disabled = false; b.textContent = "↻ Sync now";
      setMsg(ok ? "Synced streak, saved briefings, and reading progress ✓" : "Could not reach sync server — local progress is safe.", ok ? "ok" : "err");
      if (ok) renderModal();
    };
    modalEl.querySelector("#acct-logout").onclick = async (e) => {
      const b = e.currentTarget;
      b.disabled = true; b.textContent = "Logging out…";
      try { await pushSnapshotToCloud(); } catch {}
      try {
        const tok = curSession?.access_token;
        if (tok) await sbAuthFetch("/auth/v1/logout", { token: tok });
      } catch {}
      curSession = null;
      writeSession(null);
      try { localStorage.removeItem(OWNER_KEY); } catch {}
      clearLocalReaderState();
      publishAuthState();
      closeAuthModal();
      showAuthToast("Logged out — sign in anytime to restore your streak");
    };
    return;
  }

  if (modalView === "new-password") {
    modalEl.innerHTML =
      `<div class="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-h">` +
        `<div class="auth-top"><div><span class="auth-eye">Password Reset</span><h2 id="auth-h" class="auth-title">Choose a new password</h2></div><button type="button" class="np-x" id="auth-x" aria-label="Close">✕</button></div>` +
        `<form id="auth-pw-form" class="auth-form">` +
          `<label class="auth-lbl">New password<input type="password" name="password" minlength="6" required placeholder="At least 6 characters" autocomplete="new-password"></label>` +
          `<div id="auth-msg" class="auth-msg" hidden></div>` +
          `<button type="submit" class="primary auth-submit">Save new password</button>` +
        `</form>` +
      `</div>`;
    modalEl.querySelector("#auth-x").onclick = closeAuthModal;
    modalEl.querySelector("#auth-pw-form").onsubmit = async (e) => {
      e.preventDefault();
      const pw = e.currentTarget.password.value;
      const btn = e.currentTarget.querySelector("button[type=submit]");
      btn.disabled = true; btn.textContent = "Saving…";
      try {
        const tok = await ensureValidToken();
        await sbAuthFetch("/auth/v1/user", { method: "PUT", token: tok, body: { password: pw } });
        closeAuthModal();
        showAuthToast("Password updated ✓");
      } catch (err) {
        setMsg(err.message);
        btn.disabled = false; btn.textContent = "Save new password";
      }
    };
    return;
  }

  if (modalView === "verify") {
    modalEl.innerHTML =
      `<div class="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-h">` +
        `<div class="auth-top"><div><span class="auth-eye">Check your inbox</span><h2 id="auth-h" class="auth-title">Confirm ${esc(pendingEmail)}</h2></div><button type="button" class="np-x" id="auth-x" aria-label="Close">✕</button></div>` +
        `<p class="auth-lead">We sent an email to <b>${esc(pendingEmail)}</b>. Click the link in that email—or enter the verification code below if included—to activate cloud streak sync.</p>` +
        `<form id="auth-otp-form" class="auth-form">` +
          `<label class="auth-lbl">Verification code (optional if you click the email link)<input type="text" name="code" inputmode="numeric" pattern="[0-9A-Za-z-]{6,10}" placeholder="6-digit code" autocomplete="one-time-code"></label>` +
          `<div id="auth-msg" class="auth-msg" hidden></div>` +
          `<button type="submit" class="primary auth-submit">Verify code & sign in</button>` +
        `</form>` +
        `<div class="auth-foot-links">` +
          `<button type="button" class="link-btn" id="auth-resend">Resend email</button>` +
          `<span>·</span>` +
          `<button type="button" class="link-btn" id="auth-back-login">I clicked the link → Log in</button>` +
        `</div>` +
      `</div>`;
    modalEl.querySelector("#auth-x").onclick = closeAuthModal;
    modalEl.querySelector("#auth-back-login").onclick = () => { modalView = "login"; renderModal(); };
    modalEl.querySelector("#auth-resend").onclick = async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try {
        if (pendingOtpType === "email") {
          await sbAuthFetch(`/auth/v1/otp?redirect_to=${encodeURIComponent(redirectTarget())}`, { body: { email: pendingEmail, create_user: true } });
        } else {
          await sbAuthFetch(`/auth/v1/resend?redirect_to=${encodeURIComponent(redirectTarget())}`, { body: { type: "signup", email: pendingEmail } });
        }
        setMsg("Sent! Check your inbox and spam folder.", "ok");
      } catch (err) {
        setMsg(err.message);
      } finally {
        b.disabled = false;
      }
    };
    modalEl.querySelector("#auth-otp-form").onsubmit = async (e) => {
      e.preventDefault();
      const code = e.currentTarget.code.value.trim();
      if (!code) { setMsg("Enter the code from your email, or click the link inside the email."); return; }
      const btn = e.currentTarget.querySelector("button[type=submit]");
      btn.disabled = true; btn.textContent = "Verifying…";
      try {
        let res;
        try {
          res = await sbAuthFetch("/auth/v1/verify", { body: { type: pendingOtpType, email: pendingEmail, token: code } });
        } catch {
          const alt = pendingOtpType === "signup" ? "email" : "signup";
          res = await sbAuthFetch("/auth/v1/verify", { body: { type: alt, email: pendingEmail, token: code } });
        }
        const sess = normalizeSession(res);
        if (!sess) throw new Error("Verification succeeded — please log in with your password.");
        curSession = sess;
        writeSession(curSession);
        publishAuthState();
        closeAuthModal();
        await syncWithCloud({ announce: true });
      } catch (err) {
        setMsg(err.message);
        btn.disabled = false; btn.textContent = "Verify code & sign in";
      }
    };
    return;
  }

  if (modalView === "forgot") {
    modalEl.innerHTML =
      `<div class="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-h">` +
        `<div class="auth-top"><div><span class="auth-eye">Account Recovery</span><h2 id="auth-h" class="auth-title">Reset your password</h2></div><button type="button" class="np-x" id="auth-x" aria-label="Close">✕</button></div>` +
        `<p class="auth-lead">Enter your account email and we'll send you a password reset link.</p>` +
        `<form id="auth-forgot-form" class="auth-form">` +
          `<label class="auth-lbl">Email<input type="email" name="email" required value="${esc(pendingEmail)}" placeholder="you@example.com" autocomplete="email"></label>` +
          `<div id="auth-msg" class="auth-msg" hidden></div>` +
          `<button type="submit" class="primary auth-submit">Send reset link</button>` +
        `</form>` +
        `<div class="auth-foot-links"><button type="button" class="link-btn" id="auth-to-login">← Back to Log in</button></div>` +
      `</div>`;
    modalEl.querySelector("#auth-x").onclick = closeAuthModal;
    modalEl.querySelector("#auth-to-login").onclick = () => { modalView = "login"; renderModal(); };
    modalEl.querySelector("#auth-forgot-form").onsubmit = async (e) => {
      e.preventDefault();
      const email = e.currentTarget.email.value.trim();
      pendingEmail = email;
      const btn = e.currentTarget.querySelector("button[type=submit]");
      btn.disabled = true; btn.textContent = "Sending…";
      try {
        await sbAuthFetch(`/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTarget())}`, { body: { email } });
        setMsg("Password reset link sent — check your inbox.", "ok");
      } catch (err) {
        setMsg(err.message);
      } finally {
        btn.disabled = false; btn.textContent = "Send reset link";
      }
    };
    return;
  }

  const isSignup = modalView === "signup";
  const st = getStreakInfo();
  const carryNote = st.streak > 0
    ? `Your current 🔥 ${st.streak}-day streak on this device will automatically merge into your account.`
    : `Keep your daily reading streak, saved briefings, and reading progress synced across every device.`;

  modalEl.innerHTML =
    `<div class="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-h">` +
      `<div class="auth-top">` +
        `<div><span class="auth-eye">Daily Streak & Cloud Sync</span><h2 id="auth-h" class="auth-title">${isSignup ? "Create your free account" : "Welcome back"}</h2></div>` +
        `<button type="button" class="np-x" id="auth-x" aria-label="Close">✕</button>` +
      `</div>` +
      `<div class="auth-tabs" role="tablist">` +
        `<button type="button" role="tab" class="auth-tab${!isSignup ? " on" : ""}" data-v="login" aria-selected="${!isSignup}">Log in</button>` +
        `<button type="button" role="tab" class="auth-tab${isSignup ? " on" : ""}" data-v="signup" aria-selected="${isSignup}">Sign up</button>` +
      `</div>` +
      `<p class="auth-lead">${esc(carryNote)}</p>` +
      `<form id="auth-main-form" class="auth-form">` +
        (isSignup
          ? `<label class="auth-lbl">First name or handle <span class="auth-opt">(optional)</span><input type="text" name="name" maxlength="40" placeholder="Alex" autocomplete="nickname"></label>`
          : "") +
        `<label class="auth-lbl">Email<input type="email" name="email" required value="${esc(pendingEmail)}" placeholder="you@example.com" autocomplete="email"></label>` +
        `<label class="auth-lbl">Password<input type="password" name="password" required minlength="6" placeholder="${isSignup ? "Create a password (6+ chars)" : "Your password"}" autocomplete="${isSignup ? "new-password" : "current-password"}"></label>` +
        `<div id="auth-msg" class="auth-msg" hidden></div>` +
        `<button type="submit" class="primary auth-submit">${isSignup ? "Create account & sync streak" : "Log in & sync streak"}</button>` +
      `</form>` +
      `<div class="auth-foot-links">` +
        `<button type="button" class="link-btn" id="auth-magic">✉️ Email me a magic link / code instead</button>` +
        (!isSignup ? `<span>·</span><button type="button" class="link-btn" id="auth-forgot">Forgot password?</button>` : "") +
      `</div>` +
    `</div>`;

  modalEl.querySelector("#auth-x").onclick = closeAuthModal;
  modalEl.querySelectorAll(".auth-tab").forEach((t) => {
    t.onclick = () => {
      const emailInput = modalEl.querySelector('input[name="email"]');
      if (emailInput?.value) pendingEmail = emailInput.value.trim();
      modalView = t.dataset.v;
      renderModal();
    };
  });
  const forgotBtn = modalEl.querySelector("#auth-forgot");
  if (forgotBtn) {
    forgotBtn.onclick = () => {
      const emailInput = modalEl.querySelector('input[name="email"]');
      if (emailInput?.value) pendingEmail = emailInput.value.trim();
      modalView = "forgot";
      renderModal();
    };
  }
  modalEl.querySelector("#auth-magic").onclick = async () => {
    const emailInput = modalEl.querySelector('input[name="email"]');
    const email = emailInput?.value.trim() || "";
    if (!email || !email.includes("@")) {
      setMsg("Enter your email address above first, then tap 'Email me a magic link / code'.");
      emailInput?.focus();
      return;
    }
    pendingEmail = email;
    pendingOtpType = "email";
    const mBtn = modalEl.querySelector("#auth-magic");
    mBtn.disabled = true;
    try {
      await sbAuthFetch(`/auth/v1/otp?redirect_to=${encodeURIComponent(redirectTarget())}`, {
        body: { email, create_user: true },
      });
      modalView = "verify";
      renderModal();
    } catch (err) {
      setMsg(err.message);
      mBtn.disabled = false;
    }
  };

  modalEl.querySelector("#auth-main-form").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const email = form.email.value.trim();
    const password = form.password.value;
    const displayName = isSignup ? (form.name?.value.trim() || "") : "";
    pendingEmail = email;
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    btn.textContent = isSignup ? "Creating account…" : "Logging in…";
    setMsg("");

    try {
      if (isSignup) {
        const res = await sbAuthFetch(`/auth/v1/signup?redirect_to=${encodeURIComponent(redirectTarget())}`, {
          body: { email, password, data: { zb_signup: true, ...(displayName ? { display_name: displayName } : {}) } },
        });
        let sess = normalizeSession({ ...res, displayName });
        const userObj = res.user || res;
        if (!sess && Array.isArray(userObj?.identities) && userObj.identities.length === 0) {
          setMsg("An account with this email already exists — switch to the Log in tab above.");
          btn.disabled = false;
          btn.textContent = "Create account & sync streak";
          return;
        }
        if (!sess) {
          try {
            const loginRes = await sbAuthFetch("/auth/v1/token?grant_type=password", { body: { email, password } });
            sess = normalizeSession({ ...loginRes, displayName });
          } catch {}
        }
        if (sess) {
          curSession = sess;
          writeSession(curSession);
          publishAuthState();
          closeAuthModal();
          await syncWithCloud({ announce: true });
          return;
        }
        pendingOtpType = "signup";
        modalView = "verify";
        renderModal();
      } else {
        const res = await sbAuthFetch("/auth/v1/token?grant_type=password", {
          body: { email, password },
        });
        const sess = normalizeSession(res);
        if (!sess) throw new Error("Could not establish session.");
        curSession = sess;
        writeSession(curSession);
        publishAuthState();
        closeAuthModal();
        await syncWithCloud({ announce: true });
      }
    } catch (err) {
      const friendly = /invalid login credentials/i.test(err.message)
        ? "Incorrect email or password (or create an account in the Sign up tab)."
        : /email not confirmed/i.test(err.message)
          ? "Please confirm your email first — check your inbox for the confirmation link."
          : err.message;
      setMsg(friendly);
      btn.disabled = false;
      btn.textContent = isSignup ? "Create account & sync streak" : "Log in & sync streak";
    }
  };

  setTimeout(() => {
    const firstInput = modalEl?.querySelector("input:not([value]):not([type=hidden]), input[type=password]");
    firstInput?.focus();
  }, 40);
}

// ---- Mount Header Button & Wire Auto-Sync ----
export function mountAuth() {
  window.__zbOpenAuth = openAuthModal;
  document.querySelectorAll("#account-btn, .account-trigger").forEach((btn) => {
    btn.onclick = () => openAuthModal(curSession?.user ? "account" : "login");
  });
  publishAuthState();

  window.addEventListener("zephyr:pins", (e) => { if (!e.detail?.fromSync) scheduleCloudPush(); });
  window.addEventListener("zephyr:progress", (e) => { if (!e.detail?.fromSync) scheduleCloudPush(); });
  window.addEventListener("zephyr:streak", (e) => { if (!e.detail?.fromSync) scheduleCloudPush(); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && curSession?.user) syncWithCloud({ announce: false });
  });

  consumeUrlAuthCallback().then(() => {
    if (curSession?.user) syncWithCloud({ announce: false });
  });
}

mountAuth();
