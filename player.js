// zephyrAI scene player: renders an episode JSON as an interactive briefing.
import { DOMAINS, domain, nextDomain, setActiveDomain, renderTabs } from "./domains.js";
import { renderSponsorSlot } from "./ads.js";
let curDomain = domain;
renderTabs("index.html");
document.querySelector("#arch").href = `archive.html?d=${curDomain.id}`;
const $ = (s) => document.querySelector(s);
const stage = $("#stage");
const isPhone = () => window.matchMedia("(max-width: 720px), (pointer: coarse)").matches;
let ep, idx = 0, playing = false, timer, timers = [];

const el = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
const esc = (s) => String(s).replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

const kindLabel = { client: "client", service: "service", model: "model", data: "data", external: "external", infra: "infra" };
const nodeHtml = (n, i) => `<div class="node k-${esc(n.kind || "service")}" data-id="${esc(n.id)}" style="animation-delay:${i * 0.08}s"><span class="kind">${esc(kindLabel[n.kind] || n.kind || "service")}</span>${esc(n.label)}</div>`;

const renderers = {
  problem: (s) => `<p class="hook">${esc(s.hook || "")}</p>` +
    (s.stats ? `<div class="stats">${s.stats.map((x, i) => `<button type="button" class="stat" data-ask="${esc(`${x.value} — ${x.label}`)}" style="animation-delay:${i * 0.15}s"><b>${esc(x.value)}</b><span>${esc(x.label)}</span><em class="stat-more">Explore →</em></button>`).join("")}</div>` : "") +
    `<ul class="bullets">${(s.bullets || []).map((b, i) => `<li style="animation-delay:${0.3 + i * 0.25}s">${esc(b)}</li>`).join("")}</ul>`,
  hld: (s) => `<div class="hld-wrap"><div class="hld" style="--cols:${s.layers.length}"><svg class="wires"></svg>` +
    s.layers.map((l) => `<div class="lane"><div class="lane-h">${esc(l.label)}</div><div class="lane-nodes">${s.nodes.filter((n) => n.layer === l.id).map(nodeHtml).join("")}</div></div>`).join("") +
    `<svg class="wire-labels"></svg></div></div><div id="flowbar"><button id="replay">↻ Replay flow</button><span id="flowtxt"></span></div>` +
    `<div id="detail"><span class="placeholder">Select any node to inspect its role and trade-offs.</span></div>`,
  algorithm: (s) => `<p class="hook">${esc(s.analogy)}</p>` +
    `<ol class="steps">${(s.steps || []).map((x, i) => `<li style="animation-delay:${i * 0.2}s"><b>${esc(x.t)}</b> ${esc(x.d)}</li>`).join("")}</ol>` +
    (s.code ? `<pre class="code">${esc(s.code)}</pre>` : "") +
    (s.formula ? `<div class="formula">${esc(s.formula)}</div>` : "") +
    (s.gotcha ? `<div class="gotcha"><b>Caveat:</b> ${esc(s.gotcha)}</div>` : "") +
    (s.quiz ? `<h3 class="quiz-q">${esc(s.quiz.q)}</h3>${s.quiz.options.map((o, i) => `<button class="opt" data-i="${i}">${esc(o)}</button>`).join("")}<div id="why"></div>` : ""),
  apps: (s) => `<div class="cards">${s.cards.map((c, i) => `<div class="card" style="animation-delay:${i * 0.15}s"><h3>${esc(c.title)}</h3><p>${esc(c.text)}</p>${c.stack ? `<code>${esc(c.stack)}</code>` : ""}</div>`).join("")}</div>` +
    (s.tldr ? `<div class="tldr"><b>Summary —</b> ${esc(s.tldr)}</div>` : ""),
};

// ---- architecture diagram: swimlanes, labelled edges, animated request flow ----
function wireHld(s) {
  const hld = stage.querySelector(".hld"), svg = hld.querySelector(".wires"), lsvg = hld.querySelector(".wire-labels");
  const byId = Object.fromEntries(s.nodes.map((n) => [n.id, n]));
  const els = Object.fromEntries([...hld.querySelectorAll(".node")].map((e) => [e.dataset.id, e]));
  let paths = [];
  const edgeIdx = (a, b) => s.edges.findIndex((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));

  function layout() {
    const colOf = Object.fromEntries(s.layers.map((l, idx) => [l.id, idx]));
    const isSkip = (e) => Math.abs(colOf[byId[e.to].layer] - colOf[byId[e.from].layer]) > 1;
    const skipTotal = s.edges.filter(isSkip).length;
    hld.style.paddingBottom = skipTotal ? `${28 + skipTotal * 34}px` : "4px";
    const R = hld.getBoundingClientRect();
    svg.setAttribute("viewBox", `0 0 ${R.width} ${R.height}`);
    lsvg.setAttribute("viewBox", `0 0 ${R.width} ${R.height}`);
    const boxes = Object.fromEntries(Object.entries(els).map(([id, el]) => {
      const r = el.getBoundingClientRect();
      return [id, { l: r.left - R.left, r: r.right - R.left, t: r.top - R.top, b: r.bottom - R.top, cx: r.left - R.left + r.width / 2, cy: r.top - R.top + r.height / 2 }];
    }));
    const laneBottom = Math.max(...[...hld.querySelectorAll(".lane")].map((l) => l.getBoundingClientRect().bottom - R.top));
    svg.innerHTML = `<defs><marker id="arr" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0L7,3.5L0,7z" fill="currentColor"/></marker></defs>`;
    lsvg.innerHTML = "";
    paths = [];
    const ns = "http://www.w3.org/2000/svg";
    const obstacles = Object.values(boxes).map((b) => ({ l: b.l - 4, r: b.r + 4, t: b.t - 4, b: b.b + 4 }));
    const placed = [];
    const hits = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    let skipIdx = 0;

    s.edges.forEach((e, i) => {
      const A = boxes[e.from], B = boxes[e.to];
      const colA = colOf[byId[e.from].layer], colB = colOf[byId[e.to].layer];
      let d;
      if (Math.abs(colB - colA) > 1) {
        const yBus = laneBottom + 20 + skipIdx++ * 34;
        const dir = B.cx > A.cx ? 1 : -1, r = 12;
        d = `M${A.cx},${A.b} L${A.cx},${yBus - r} Q${A.cx},${yBus} ${A.cx + dir * r},${yBus} L${B.cx - dir * r},${yBus} Q${B.cx},${yBus} ${B.cx},${yBus - r} L${B.cx},${B.b}`;
      } else if (colB > colA) {
        const x1 = A.r, y1 = A.cy, x2 = B.l, y2 = B.cy, dx = (x2 - x1) / 2;
        d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
      } else if (colA > colB) {
        const x1 = A.l, y1 = A.cy, x2 = B.r, y2 = B.cy, dx = (x1 - x2) / 2;
        d = `M${x1},${y1} C${x1 - dx},${y1} ${x2 + dx},${y2} ${x2},${y2}`;
      } else {
        const down = B.cy > A.cy, minY = Math.min(A.b, B.b), maxY = Math.max(A.t, B.t);
        const blocked = Object.entries(boxes).some(([id, o]) => id !== e.from && id !== e.to && colOf[byId[id].layer] === colA && o.cy > minY && o.cy < maxY);
        if (blocked) {
          const xArc = Math.max(A.r, B.r) + 24;
          d = `M${A.r},${A.cy} C${xArc},${A.cy} ${xArc},${B.cy} ${B.r},${B.cy}`;
        } else {
          const x1 = A.cx, y1 = down ? A.b : A.t, x2 = B.cx, y2 = down ? B.t : B.b;
          d = `M${x1},${y1} L${x2},${y2}`;
        }
      }
      const p = document.createElementNS(ns, "path");
      p.setAttribute("d", d); p.setAttribute("class", "wire"); p.setAttribute("marker-end", "url(#arr)"); p.dataset.i = i; svg.append(p); paths.push(p);
      if (e.label) {
        const g = document.createElementNS(ns, "g");
        const t = document.createElementNS(ns, "text");
        t.setAttribute("class", "wlabel"); t.textContent = e.label;
        g.append(t); lsvg.append(g);
        const bb = t.getBBox(), pw = bb.width + 10, ph = bb.height + 4;
        const L = p.getTotalLength();
        const fracs = [0.5, 0.38, 0.62, 0.28, 0.72], nudges = [0, -16, 16, -32, 32];
        let best = null, bestScore = Infinity;
        outer: for (const f of fracs) {
          const pt = p.getPointAtLength(L * f);
          for (const dy of nudges) {
            const cx = pt.x, cy = pt.y + dy;
            const rect = { l: cx - pw / 2 - 2, r: cx + pw / 2 + 2, t: cy - ph / 2 - 2, b: cy + ph / 2 + 2 };
            const hitP = placed.filter((o) => hits(rect, o)).length;
            const hitN = obstacles.filter((o) => hits(rect, o)).length;
            const score = hitP * 10 + hitN * 3 + Math.abs(dy) * 0.02 + Math.abs(f - 0.5);
            if (score < bestScore) { bestScore = score; best = { cx, cy, rect }; }
            if (hitP === 0 && hitN === 0) break outer;
          }
        }
        t.setAttribute("x", best.cx); t.setAttribute("y", best.cy);
        const bg = document.createElementNS(ns, "rect");
        bg.setAttribute("x", best.cx - pw / 2); bg.setAttribute("y", best.cy - ph / 2); bg.setAttribute("width", pw); bg.setAttribute("height", ph); bg.setAttribute("rx", 4); bg.setAttribute("class", "wlabel-bg");
        g.insertBefore(bg, t);
        placed.push(best.rect);
      }
    });
  }
  layout();
  addEventListener("resize", layout);
  window.__relayout = layout;

  function play() {
    timers.forEach(clearTimeout); timers = [];
    document.querySelectorAll(".node").forEach((n) => n.classList.remove("lit", "now"));
    svg.querySelectorAll(".wire").forEach((p) => p.classList.remove("flow", "done"));
    const f = s.flow || [];
    $("#flowtxt").textContent = "";
    f.forEach((id, k) => {
      timers.push(setTimeout(() => {
        els[id].classList.add("lit"); document.querySelectorAll(".node.now").forEach((n) => n.classList.remove("now")); els[id].classList.add("now");
        if (k > 0) {
          const i = edgeIdx(f[k - 1], id), e = s.edges[i];
          paths.forEach((p) => { if (p.classList.contains("flow")) p.classList.replace("flow", "done"); });
          if (paths[i]) { paths[i].classList.add("flow"); packet(paths[i]); }
          $("#flowtxt").textContent = `Step ${k}/${f.length - 1} · ${byId[f[k - 1]].label} → ${byId[id].label}${e && e.label ? " · " + e.label : ""}`;
        } else $("#flowtxt").textContent = `Start · ${byId[id].label}`;
      }, k * 1400));
    });
  }
  function packet(p) {
    const c = document.createElementNS("http://www.w3.org/2000/svg", "circle"); c.setAttribute("r", 4.5); c.setAttribute("class", "packet"); svg.append(c);
    const L = p.getTotalLength(), t0 = performance.now();
    (function step(t) { const k = Math.min(1, (t - t0) / 1100), pt = p.getPointAtLength(L * k); c.setAttribute("cx", pt.x); c.setAttribute("cy", pt.y); k < 1 ? requestAnimationFrame(step) : c.remove(); })(t0);
  }
  $("#replay").onclick = play;
  Object.entries(els).forEach(([id, e]) => e.onclick = () => {
    const n = byId[id];
    $("#detail").innerHTML = `<div class="detail-top"><div><b>${esc(n.label)}</b><span class="chip">${esc(n.kind || "service")}</span></div><button type="button" class="ghost-btn detail-ask" data-ask="${esc(`How does ${n.label} work in this architecture?`)}">Ask follow-up →</button></div><p>${esc(n.detail || n.tip || "")}</p>` + (n.tradeoff ? `<p class="trade"><b>Trade-off:</b> ${esc(n.tradeoff)}</p>` : "");
    $("#detail .detail-ask").onclick = (ev) => askQuestion(ev.currentTarget.dataset.ask, true);
    document.querySelectorAll(".node").forEach((o) => o.classList.remove("sel")); e.classList.add("sel");
  });
  setTimeout(play, 700);
}

// Voice: 1) pre-generated neural audio (scene.audio) on a single reused Audio element (keeps mobile autoplay unlocked), 2) browser voice.
const audioEl = new Audio();
audioEl.preload = "auto";
let activeUtterance = null, speakTimer = null;
function bestVoice() {
  const vs = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
  const rank = (v) => (/natural|neural|online/i.test(v.name) ? 100 : 0) + (/premium|enhanced/i.test(v.name) ? 80 : 0) +
    (/google/i.test(v.name) ? 50 : 0) + (/samantha|ava|allison|zoe|aria|jenny|serena|karen/i.test(v.name) ? 30 : 0) + (/en-US/i.test(v.lang) ? 5 : 0);
  return vs.sort((a, b) => rank(b) - rank(a))[0];
}
speechSynthesis.onvoiceschanged = () => {};
function stopVoice() { clearTimeout(speakTimer); speechSynthesis.cancel(); audioEl.onended = null; audioEl.onerror = null; audioEl.pause(); activeUtterance = null; }
function speak(text, done, audio) {
  stopVoice();
  if (!$("#voice").checked) return void (timer = setTimeout(done, Math.max(4000, text.length * 60)));
  if (audio) {
    audioEl.src = audio;
    audioEl.currentTime = 0;
    audioEl.onended = done;
    audioEl.onerror = () => speak(text, done);
    return void audioEl.play().catch(() => speak(text, done));
  }
  if (!("speechSynthesis" in window)) return void (timer = setTimeout(done, Math.max(4000, text.length * 60)));
  speakTimer = setTimeout(() => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = bestVoice() || null; u.rate = 1; u.pitch = 1;
    u.onend = () => { activeUtterance = null; done(); };
    u.onerror = () => { activeUtterance = null; };
    activeUtterance = u;
    speechSynthesis.resume();
    speechSynthesis.speak(u);
  }, 50);
}

const LANGS = [
  ["en", "English only"],
  ["zh-CN", "English + 中文 (简体)"],
  ["zh-TW", "English + 中文 (繁體)"],
  ["es", "English + Español"],
  ["fr", "English + Français"],
  ["de", "English + Deutsch"],
  ["ja", "English + 日本語"],
  ["ko", "English + 한국어"],
  ["pt", "English + Português"],
  ["ru", "English + Русский"],
  ["ar", "English + العربية"],
  ["hi", "English + हिन्दी"],
  ["vi", "English + Tiếng Việt"],
  ["id", "English + Bahasa Indonesia"],
  ["it", "English + Italiano"],
  ["tr", "English + Türkçe"],
  ["nl", "English + Nederlands"],
  ["pl", "English + Polski"],
  ["th", "English + ไทย"],
];
const LANG_STORAGE = "zephyr_transcript_lang";
let curLang = localStorage.getItem(LANG_STORAGE) || "en";
let trReqId = 0;

function langOptionsHtml() {
  return LANGS.map(([code, label]) => `<option value="${code}"${code === curLang ? " selected" : ""}>${esc(label)}</option>`).join("");
}

async function translateText(text, tl) {
  if (!text || tl === "en") return "";
  const cacheKey = `zephyr_tr_v1_${tl}_${ep.id}_${idx}`;
  const cached = localStorage.getItem(cacheKey);
  if (cached) return cached;

  // 1) Free Google Translate public web endpoint (CORS-friendly, zero key)
  try {
    const u = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
    const r = await fetch(u);
    if (r.ok) {
      const d = await r.json();
      const out = (d?.[0] || []).map((seg) => seg?.[0] || "").join("").trim();
      if (out) { try { localStorage.setItem(cacheKey, out); } catch {} return out; }
    }
  } catch {}

  // 2) Fallback: optional saved free Gemini key
  const key = localStorage.getItem("zephyr_gemini_key") || "";
  if (key) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(key)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: `Translate the following podcast narration naturally into ${tl}. Output ONLY the translated text:\n\n${text}` }] }] }),
      });
      const d = await r.json();
      const out = d.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (out) { try { localStorage.setItem(cacheKey, out); } catch {} return out; }
    } catch {}
  }

  // 3) Fallback: free MyMemory API
  const r2 = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 490))}&langpair=${encodeURIComponent("en|" + tl)}`);
  if (r2.ok) {
    const d2 = await r2.json();
    const out = d2?.responseData?.translatedText?.trim();
    if (out) { try { localStorage.setItem(cacheKey, out); } catch {} return out; }
  }
  throw new Error("Translation unavailable");
}

async function renderTranscript(s) {
  const box = stage.querySelector(".tr-sub");
  if (!box) return;
  document.querySelectorAll(".lang-select").forEach((sel) => { sel.value = curLang; });
  if (curLang === "en") {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  box.hidden = false;
  const prebaked = s.i18n?.[curLang];
  if (prebaked) {
    box.textContent = prebaked;
    return;
  }
  const reqId = ++trReqId;
  box.innerHTML = `<span class="tr-loading">Translating…</span>`;
  try {
    const translated = await translateText(s.narration, curLang);
    if (reqId !== trReqId) return;
    box.textContent = translated;
  } catch {
    if (reqId !== trReqId) return;
    box.innerHTML = `<span class="tr-loading">Could not load translation right now.</span>`;
  }
}

function setLang(code) {
  curLang = code;
  localStorage.setItem(LANG_STORAGE, code);
  if (ep) renderTranscript(ep.scenes[idx]);
}

function show(i) {
  idx = (i + ep.scenes.length) % ep.scenes.length;
  const s = ep.scenes[idx];
  stage.innerHTML = "";
  stage.append(el(
    `<div class="scene">` +
      `<div class="scene-head"><h2>${esc(s.title)}</h2><span class="scene-num">${idx + 1} / ${ep.scenes.length}</span></div>` +
      `${renderers[s.type](s)}` +
      `<div class="caption">` +
        `<div class="tr-head"><span class="tr-label">Audio transcript</span><select class="lang-select scene-lang" aria-label="Transcript language">${langOptionsHtml()}</select></div>` +
        `<p class="tr-en">${esc(s.narration)}</p>` +
        `<p class="tr-sub" dir="auto" hidden></p>` +
      `</div>` +
    `</div>`
  ));
  stage.querySelector(".scene-lang").onchange = (ev) => setLang(ev.target.value);
  renderTranscript(s);
  document.querySelectorAll(".dot").forEach((d, k) => d.classList.toggle("on", k === idx));
  timers.forEach(clearTimeout); timers = [];
  if (s.type === "hld") wireHld(s);
  stage.querySelectorAll(".stat[data-ask]").forEach((b) => b.onclick = () => askQuestion(`Tell me more about: ${b.dataset.ask}`, true));
  stage.querySelectorAll(".opt").forEach((b) => b.onclick = () => {
    const ok = +b.dataset.i === s.quiz.answer; b.classList.add(ok ? "ok" : "no");
    if (!ok) stage.querySelector(`.opt[data-i="${s.quiz.answer}"]`).classList.add("ok");
    if (s.quiz.why) $("#why").textContent = (ok ? "Correct — " : "Not quite — ") + s.quiz.why;
  });
  if (playing) {
    speak(s.narration, () => {
      if (!playing) return;
      if (idx < ep.scenes.length - 1) show(idx + 1);
      else if (isPhone()) advanceToNextDomain();
      else show(0);
    }, s.audio);
  }
}

function setPlaying(p) {
  playing = p; $("#play").textContent = p ? "⏸ Pause" : "▶ Listen";
  if (p) show(idx); else { stopVoice(); clearTimeout(timer); }
}

function updateMediaSession() {
  if (!("mediaSession" in navigator) || !ep) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: ep.headline,
      artist: `zephyrAI · ${curDomain.name}`,
      ...(ep.image ? { artwork: [{ src: new URL(ep.image, location.href).href }] } : {}),
    });
  } catch {}
}

function showJumpToast(text) {
  let toast = $("#jump-toast");
  if (toast) toast.remove();
  toast = el(`<div id="jump-toast" class="jump-toast" role="status">${esc(text)}</div>`);
  document.body.append(toast);
  setTimeout(() => toast.classList.add("out"), 2400);
  setTimeout(() => toast.remove(), 2800);
}

async function switchDomain(next, { push = true, toast = false } = {}) {
  curDomain = next;
  setActiveDomain(next, "index.html");
  $("#arch").href = `archive.html?d=${curDomain.id}`;
  if (push) history.pushState({ d: curDomain.id }, "", `?d=${curDomain.id}`);
  if (toast) showJumpToast(`Up next · ${curDomain.name}`);
  await loadEpisode(null);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function advanceToNextDomain() {
  await switchDomain(nextDomain(curDomain), { push: true, toast: true });
}

async function loadEpisode(want) {
  const epUrl = `episodes/${curDomain.id}/${want ? encodeURIComponent(want) : "latest"}.json`;
  const r = await fetch(epUrl, { cache: "no-store" });
  if (!r.ok) {
    if (playing && isPhone()) return advanceToNextDomain();
    $("#headline").textContent = curDomain.name;
    $("#meta").textContent = "Pending";
    stage.innerHTML = '<div class="scene"><p class="caption">No briefing has been published for this topic yet. Check back at the top of the hour.</p></div>';
    return;
  }
  ep = await r.json();
  document.title = `${curDomain.name} — ${ep.headline} · zephyrAI`;
  $("#headline").textContent = ep.headline;
  const srcLink = ep.source?.url ? `<a href="${esc(ep.source.url)}" target="_blank" rel="noopener">${esc(ep.source.title)}</a>` : esc(ep.source?.title || "");
  $("#meta").innerHTML = `${esc(curDomain.name)} · ${esc(ep.id)} · ${srcLink}`;
  const cover = $("#cover");
  if (cover) {
    if (ep.image) {
      cover.hidden = false;
      cover.innerHTML = `<img src="${esc(ep.image)}" alt="${esc(ep.headline)}" loading="eager">`;
      $("#hero").classList.add("has-art");
    } else {
      cover.hidden = true;
      cover.innerHTML = "";
      $("#hero").classList.remove("has-art");
    }
  }
  const dots = $("#dots");
  dots.innerHTML = "";
  dots.append(...ep.scenes.map((_, i) => { const d = el('<div class="dot"></div>'); d.onclick = () => show(i); return d; }));
  $("#ask-thread").innerHTML = "";
  initAsk();
  updateMediaSession();
  show(0);
}

(async () => {
  const want = new URLSearchParams(location.search).get("ep");
  $("#prev").onclick = () => show(idx - 1);
  $("#next").onclick = () => show(idx + 1);
  $("#play").onclick = () => setPlaying(!playing);
  const fl = $("#footer-lang");
  if (fl) { fl.innerHTML = langOptionsHtml(); fl.onchange = (ev) => setLang(ev.target.value); }
  window.addEventListener("popstate", () => {
    const id = new URLSearchParams(location.search).get("d");
    const target = DOMAINS.find((d) => d.id === id) || DOMAINS[0];
    if (target.id !== curDomain.id) switchDomain(target, { push: false });
  });
  if ("mediaSession" in navigator) {
    try { navigator.mediaSession.setActionHandler("nexttrack", () => advanceToNextDomain()); } catch {}
  }
  await loadEpisode(want);
  initPushAlerts();
  renderSponsorSlot();

  // Poll for newer hourly briefings every 5 minutes when viewing latest
  if (!want) {
    setInterval(async () => {
      try {
        const res = await fetch(`episodes/${curDomain.id}/latest.json`, { cache: "no-store" });
        if (!res.ok) return;
        const fresh = await res.json();
        if (fresh?.id && fresh.id !== ep.id && !$("#fresh-bar")) {
          const bar = el(`<div id="fresh-bar" class="fresh-bar"><span>New hourly briefing available: <b>${esc(fresh.headline)}</b></span><button type="button" class="primary">Refresh</button></div>`);
          bar.querySelector("button").onclick = () => location.reload();
          $("#hero").before(bar);
        }
      } catch {}
    }, 5 * 60 * 1000);
  }
})();

// ---- Follow-up Q&A (zero-cost: local briefing + Wikipedia live lookup + optional free Gemini key w/ Search) ----
const KEY_STORAGE = "zephyr_gemini_key";
const getKey = () => localStorage.getItem(KEY_STORAGE) || "";

function updateKeyUi() {
  const has = Boolean(getKey());
  $("#key-btn").textContent = has ? "AI + Search active · Key" : "Add free Gemini key";
  $("#key-btn").classList.toggle("active", has);
}

function initAsk() {
  updateKeyUi();
  $("#key-btn").onclick = () => { $("#key-bar").hidden = !$("#key-bar").hidden; if (!$("#key-bar").hidden) $("#key-input").focus(); };
  $("#key-save").onclick = () => { const v = $("#key-input").value.trim(); if (v) localStorage.setItem(KEY_STORAGE, v); $("#key-input").value = ""; $("#key-bar").hidden = true; updateKeyUi(); };
  $("#key-clear").onclick = () => { localStorage.removeItem(KEY_STORAGE); $("#key-input").value = ""; $("#key-bar").hidden = true; updateKeyUi(); };

  const chips = [];
  for (const st of ep.scenes[0]?.stats || []) chips.push(`${st.value} — ${st.label}`);
  if (ep.scenes[2]?.gotcha) chips.push(`Explain the caveat: ${ep.scenes[2].gotcha}`);
  $("#ask-chips").innerHTML = chips.slice(0, 4).map((c) => `<button type="button" class="ask-chip" data-q="${esc(c)}">${esc(c)}</button>`).join("");
  $("#ask-chips").querySelectorAll(".ask-chip").forEach((b) => b.onclick = () => askQuestion(`Tell me more about: ${b.dataset.q}`, false));

  $("#ask-form").onsubmit = (e) => {
    e.preventDefault();
    const q = $("#ask-input").value.trim();
    if (!q) return;
    $("#ask-input").value = "";
    askQuestion(q, false);
  };
}

function episodeContextText() {
  const parts = [`Domain: ${curDomain.name}`, `Headline: ${ep.headline}`, `Source: ${ep.source?.title || ""} (${ep.source?.url || ""})`];
  for (const s of ep.scenes) {
    parts.push(`[${s.title}] ${s.narration || ""}`);
    if (s.hook) parts.push(s.hook);
    if (s.stats) parts.push(s.stats.map((x) => `${x.value}: ${x.label}`).join("; "));
    if (s.bullets) parts.push(s.bullets.join("; "));
    if (s.nodes) parts.push(s.nodes.map((n) => `${n.label}: ${n.detail || n.tip || ""} ${n.tradeoff ? "(Trade-off: " + n.tradeoff + ")" : ""}`).join("; "));
    if (s.gotcha) parts.push(`Caveat: ${s.gotcha}`);
  }
  return parts.join("\n");
}

function localAnswer(q) {
  const words = q.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !["tell", "more", "about", "what", "why", "how", "does", "the", "and", "for", "this", "with"].includes(w));
  const score = (txt) => words.reduce((acc, w) => acc + (txt.toLowerCase().includes(w) ? 1 : 0), 0);
  if (ep.faq?.length) {
    const hit = ep.faq.map((f) => ({ f, sc: score(f.q + " " + f.a) })).sort((a, b) => b.sc - a.sc)[0];
    if (hit && hit.sc >= 1) return hit.f.a;
  }
  const snippets = [];
  for (const s of ep.scenes) {
    if (s.stats) for (const x of s.stats) if (score(x.value + " " + x.label) > 0) snippets.push(`${x.value} — ${x.label}. ${s.narration}`);
    if (s.nodes) for (const n of s.nodes) if (score(n.label + " " + (n.detail || "")) > 0) snippets.push(`${n.label}: ${n.detail || n.tip}${n.tradeoff ? " Trade-off: " + n.tradeoff : ""}`);
    if (s.gotcha && score(s.gotcha) > 0) snippets.push(`Caveat: ${s.gotcha}`);
  }
  return snippets.length ? snippets.slice(0, 2).join(" ") : `From this briefing (${ep.headline}): ${ep.scenes[0]?.narration || ""}`;
}

async function wikiLookup(q) {
  const clean = q.replace(/^tell me more about:\s*/i, "").replace(/—/g, " ").trim();
  const query = `${clean} ${curDomain.name}`.slice(0, 120);
  const url = `https://en.wikipedia.org/w/api.php?origin=*&action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=2&format=json`;
  const r = await fetch(url);
  if (!r.ok) return [];
  const d = await r.json();
  return (d.query?.search || []).map((x) => ({
    title: x.title,
    snippet: x.snippet.replace(/<[^>]+>/g, ""),
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, "_"))}`,
  }));
}

async function geminiAnswer(q, key) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(key)}`;
  const prompt = `You are zephyrAI, a concise, accurate research analyst answering a follow-up question for a smart 20-year-old reader. Keep the answer to 1-2 short paragraphs, clear and direct. Distinguish between verified facts and context.\n\nBRIEFING CONTEXT:\n${episodeContextText()}\n\nUSER QUESTION: ${q}`;
  const call = (withSearch) => fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      ...(withSearch ? { tools: [{ google_search: {} }] } : {}),
    }),
  }).then((r) => r.json());

  let data = await call(true);
  if (data.error) data = await call(false);
  if (data.error) throw new Error(data.error.message || "Gemini API error");
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join("\n") || "No response returned.";
  const chunks = data.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const cites = chunks.filter((c) => c.web?.uri).map((c) => ({ title: c.web.title || c.web.uri, url: c.web.uri })).slice(0, 4);
  return { text, cites };
}

async function askQuestion(q, scroll) {
  const thread = $("#ask-thread");
  const item = el(`<article class="qa-item"><div class="qa-q">${esc(q)}</div><div class="qa-a"><span class="qa-loading">Searching…</span></div></article>`);
  thread.prepend(item);
  if (scroll) $("#ask").scrollIntoView({ behavior: "smooth", block: "start" });

  const searchTerm = `${q.replace(/^tell me more about:\s*/i, "")} ${ep.headline}`.trim();
  const quickLinks = `<div class="qa-links">` +
    `<a href="https://www.google.com/search?q=${encodeURIComponent(searchTerm)}" target="_blank" rel="noopener">Google Search →</a>` +
    `<a href="https://news.google.com/search?q=${encodeURIComponent(searchTerm)}" target="_blank" rel="noopener">Google News →</a>` +
    `<a href="https://scholar.google.com/scholar?q=${encodeURIComponent(searchTerm)}" target="_blank" rel="noopener">Scholar →</a>` +
    `</div>`;

  const key = getKey();
  const body = item.querySelector(".qa-a");
  if (key) {
    try {
      const { text, cites } = await geminiAnswer(q, key);
      const citeHtml = cites.length ? `<div class="qa-cites">${cites.map((c) => `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a>`).join("")}</div>` : "";
      body.innerHTML = `<div class="qa-badge">Gemini + Web Search</div><p>${esc(text).replace(/\n+/g, "</p><p>")}</p>${citeHtml}${quickLinks}`;
      return;
    } catch (err) {
      body.innerHTML = `<p class="qa-err">Gemini request failed (${esc(err.message)}). Falling back to free search below.</p>`;
    }
  }

  const base = localAnswer(q);
  let wiki = [];
  try { wiki = await wikiLookup(q); } catch {}
  const wikiHtml = wiki.length ? `<div class="qa-wiki"><b>Background from Wikipedia</b>${wiki.map((w) => `<a href="${esc(w.url)}" target="_blank" rel="noopener"><span>${esc(w.title)}</span> — ${esc(w.snippet)}…</a>`).join("")}</div>` : "";
  const hint = !key ? `<p class="qa-hint">Tip: add your free Gemini API key above for live AI-synthesized answers with Google Search grounding (\$0 on Google AI Studio's free tier).</p>` : "";
  body.innerHTML = `<p>${esc(base)}</p>${wikiHtml}${quickLinks}${hint}`;
}

// ---- Native Web Push Alerts (tapping notification opens zephyrAI directly) ----
function urlBase64ToUint8Array(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function initPushAlerts() {
  const btn = $("#alerts-btn");
  if (!btn) return;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isIos && !window.matchMedia("(display-mode: standalone)").matches) {
      btn.textContent = "Add to Home for alerts";
      btn.onclick = () => showJumpToast("Tap Share → Add to Home Screen, then open zephyrAI to enable alerts");
    } else {
      btn.hidden = true;
    }
    return;
  }
  async function openFromPushUrl(rawUrl) {
    try {
      const u = new URL(rawUrl, location.href);
      const id = u.searchParams.get("d");
      const target = DOMAINS.find((d) => d.id === id);
      if (target && target.id !== curDomain.id) await switchDomain(target, { push: true, toast: true });
    } catch {}
  }

  async function checkPendingNav() {
    // 1) Check Cache API handoff from sw.js
    if ("caches" in window) {
      try {
        const c = await caches.open("zephyr-nav");
        const hit = await c.match("/__pending_nav");
        if (hit) {
          const data = await hit.json();
          await c.delete("/__pending_nav");
          if (data?.url && Date.now() - (data.ts || 0) < 300_000) return openFromPushUrl(data.url);
        }
      } catch {}
    }
    // 2) Server-backed handoff (100% immune to iOS PWA Service Worker wake restrictions)
    try {
      const r = await fetch("/api/subscribe", { cache: "no-store" });
      if (!r.ok) return;
      const { lastPush } = await r.json();
      const seenTs = Number(localStorage.getItem("zephyr_last_push_ts") || 0);
      if (lastPush?.url && lastPush.ts > seenTs && Date.now() - lastPush.ts < 10 * 60_000) {
        localStorage.setItem("zephyr_last_push_ts", String(lastPush.ts));
        await openFromPushUrl(lastPush.url);
      }
    } catch {}
  }

  const scheduleNavCheck = () => { checkPendingNav(); setTimeout(checkPendingNav, 350); setTimeout(checkPendingNav, 1000); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") scheduleNavCheck(); });
  window.addEventListener("focus", scheduleNavCheck);
  scheduleNavCheck();

  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    reg.update().catch(() => {});
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data?.type === "open-url" && e.data.url) openFromPushUrl(e.data.url);
    });
    const existing = await reg.pushManager.getSubscription();
    if (existing) {
      btn.textContent = "Alerts on ✓";
      btn.classList.add("active");
      fetch("/api/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(existing.toJSON()),
      }).catch(() => {});
    }
    btn.onclick = async () => {
      try {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") return showJumpToast("Please allow notifications in phone Settings");
        const { publicKey } = await (await fetch("/api/subscribe")).json();
        if (!publicKey) return showJumpToast("Alerts not configured on this host");
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
        const r = await fetch("/api/subscribe", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(sub.toJSON()),
        });
        if (!r.ok) throw new Error("save failed");
        btn.textContent = "Alerts on ✓";
        btn.classList.add("active");
        showJumpToast("Direct zephyrAI alerts enabled!");
      } catch (e) {
        showJumpToast("Could not enable alerts: " + e.message);
      }
    };
  } catch {}
}
