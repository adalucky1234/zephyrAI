// Dynamic Open Graph & Social Native Card (/api/og?d=<domain>&ep=<epId>):
// 1. Serves the REAL pre-captured System Map browser screenshot (episodes/<d>/<ep>.diagram.png) whenever present
//    (on local disk in Node pipelines OR over HTTP on Vercel Serverless).
// 2. For older historical archive episodes without a pre-captured screenshot, fetches episodes/<d>/<ep>.json
//    (disk + HTTP fallback so Vercel Serverless never hits ENOENT) and renders all real phases & boxes in
//    zephyrbrief's warm-paper (#faf9f5) System Map swimlane layout.

import { ImageResponse } from "@vercel/og";
import { readFile } from "node:fs/promises";
import path from "node:path";

const D_RE = /^[a-z][a-z-]{1,30}$/;
const EP_RE = /^(latest|\d{4}-\d{2}-\d{2}T[\d.-]{2,8})$/;

const LEVEL_STYLES = {
  solid: { label: "SOLID", bg: "#ecfdf5", border: "#10b981", fg: "#065f46" },
  promising: { label: "PROMISING", bg: "#fffbeb", border: "#d97706", fg: "#92400e" },
  early: { label: "EARLY SIGNAL", bg: "#f0f9ff", border: "#0284c7", fg: "#075985" },
  shaky: { label: "SHAKY", bg: "#fff1f2", border: "#e11d48", fg: "#9f1239" },
};

const asciiClean = (s) =>
  String(s || "")
    .replace(/[—–]/g, " - ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const clip = (s, n) => {
  const t = asciiClean(s);
  return t.length > n ? t.slice(0, n - 3).trimEnd() + "..." : t;
};

const h = (type, props, ...children) => ({
  type,
  props: {
    ...(props || {}),
    children: children.length <= 1 ? children[0] : children,
  },
});

async function loadJsonDiskOrHttp(relPath, rootDir, origin) {
  try {
    const raw = await readFile(path.join(rootDir, relPath), "utf8");
    return JSON.parse(raw);
  } catch {}
  if (origin) {
    try {
      const r = await fetch(`${origin}/${relPath.replace(/^\/+/, "")}`, { signal: AbortSignal.timeout(6000) });
      if (r.ok) return await r.json();
    } catch {}
  }
  return null;
}

async function loadRealDiagramPng(d, ep, rootDir, origin) {
  if (!D_RE.test(d) || !EP_RE.test(ep) || ep === "latest") return null;
  const rel = `episodes/${d}/${ep}.diagram.png`;
  try {
    const buf = await readFile(path.join(rootDir, rel));
    if (buf && buf.length > 4000) return buf;
  } catch {}
  if (origin) {
    try {
      const r = await fetch(`${origin}/${rel}`, { signal: AbortSignal.timeout(6000) });
      if (r.ok && (r.headers.get("content-type") || "").includes("image/png")) {
        const ab = await r.arrayBuffer();
        if (ab.byteLength > 4000) return Buffer.from(ab);
      }
    } catch {}
  }
  return null;
}

export async function renderOgPngBuffer(d = "ai", ep = "latest", rootDir = process.cwd(), origin = "https://zephyrbrief.com") {
  let epId = ep;
  if (D_RE.test(d) && epId === "latest") {
    const idx = await loadJsonDiskOrHttp(`episodes/${d}/index.json`, rootDir, origin);
    const first = Array.isArray(idx) ? idx[0] : idx?.episodes?.[0];
    const resolved = typeof first === "string" ? first : first?.id;
    if (resolved && EP_RE.test(resolved)) epId = resolved;
  }

  // 1. Prefer the actual rendered System Map diagram screenshot PNG whenever available
  const realPng = await loadRealDiagramPng(d, epId, rootDir, origin);
  if (realPng) return realPng;

  // 2. Fallback for un-screenshotted archive episodes: render all real phases & boxes in warm-paper System Map style
  let headline = "zephyrbrief - Frontier Research, Explained Visually";
  let oneLine = "Hourly interactive visual flowcharts, plain-English hype checks, and 2-host audio across 18 frontier domains.";
  let domainName = asciiClean(d).toUpperCase().replace(/-/g, " ");
  let accent = "#c85a32";
  let sourceName = "Primary Research";
  let verdict = LEVEL_STYLES.promising;
  let rungText = "RUNG 3/5";
  let lanes = [
    { title: "Phase 1: Input & Setup", isCrux: false, boxes: [{ num: 1, label: "Primary Input", crux: false }, { num: 2, label: "Initial Coupling", crux: false }] },
    { title: "Phase 2: Key Pivot", isCrux: true, boxes: [{ num: 3, label: "Core Mechanism Pivot", crux: true }, { num: 4, label: "State Transition", crux: false }] },
    { title: "Phase 3: System Outcome", isCrux: false, boxes: [{ num: 5, label: "Measured Endpoint", crux: false }] },
  ];

  try {
    const doms = (await loadJsonDiskOrHttp("domains.json", rootDir, origin)) || [];
    const dom = Array.isArray(doms) ? doms.find((x) => x.id === d) : null;
    if (dom) {
      domainName = clip(String(dom.name || d).toUpperCase(), 24);
      if (dom.color) accent = dom.color;
    }

    if (D_RE.test(d) && EP_RE.test(epId)) {
      const epJson = await loadJsonDiskOrHttp(`episodes/${d}/${epId}.json`, rootDir, origin);
      if (epJson) {
        headline = clip(epJson.headline || headline, 86);
        const rawSrc = String(epJson.source?.title || "");
        const srcTail = rawSrc.includes("—") ? rawSrc.split("—").pop() : rawSrc;
        sourceName = clip(srcTail || epJson.source?.name || "Primary Source", 34);

        const sys = (epJson.scenes || []).find((s) => s.type === "system") || epJson.scenes?.[0] || {};
        const crx = epJson.scenes?.[1] || {};
        oneLine = clip(sys.explain?.oneLine || sys.hook || oneLine, 140);

        const lvl = String(crx.verdict?.level || "promising").toLowerCase();
        verdict = LEVEL_STYLES[lvl] || LEVEL_STYLES.promising;
        const activeRung = Number(crx.maturity?.activeRung) || 3;
        rungText = `RUNG ${activeRung}/5`;

        const nodes = Array.isArray(sys.nodes) ? sys.nodes : [];
        const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
        const rawPhases = Array.isArray(sys.explain?.flowPhases) ? sys.explain.flowPhases : [];
        const built = [];
        let num = 1;
        if (rawPhases.length >= 2) {
          for (const p of rawPhases.slice(0, 4)) {
            const pNodes = (p.nodeIds || []).map((id) => byId[id]).filter(Boolean).slice(0, 3);
            if (!pNodes.length) continue;
            built.push({
              title: clip(p.title || "Flow Stage", 32),
              isCrux: pNodes.some((n) => n.crux),
              boxes: pNodes.map((n) => ({
                num: num++,
                label: clip(n.plainName || n.label, 30),
                crux: Boolean(n.crux),
              })),
            });
          }
        }
        if (!built.length && nodes.length >= 2) {
          const perCol = Math.ceil(nodes.length / 3);
          for (let c = 0; c < 3; c++) {
            const slice = nodes.slice(c * perCol, (c + 1) * perCol).slice(0, 3);
            if (!slice.length) continue;
            built.push({
              title: c === 0 ? "Input & Context" : c === 1 ? "Core Mechanism" : "System Outcome",
              isCrux: slice.some((n) => n.crux),
              boxes: slice.map((n) => ({
                num: num++,
                label: clip(n.plainName || n.label, 30),
                crux: Boolean(n.crux),
              })),
            });
          }
        }
        if (built.length) lanes = built;
      }
    }
  } catch {}

  const colWidth = lanes.length === 4 ? "258px" : "348px";
  const laneEls = [];
  lanes.forEach((ln, idx) => {
    laneEls.push(
      h(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            width: colWidth,
            backgroundColor: ln.isCrux ? "#fffaf5" : "#f4f2ec",
            border: ln.isCrux ? `2px dashed ${accent}` : "1px solid #e2dfd7",
            borderRadius: "12px",
            padding: "12px 14px",
            gap: "10px",
          },
        },
        h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: "2px" } },
          h(
            "div",
            { style: { fontSize: "11px", fontWeight: 700, color: ln.isCrux ? accent : "#78716c", letterSpacing: "0.06em" } },
            `PHASE ${idx + 1}${ln.isCrux ? " - KEY PIVOT" : ""}`
          ),
          h("div", { style: { fontSize: "14px", fontWeight: 700, color: "#1c1917" } }, ln.title)
        ),
        ...ln.boxes.map((bx) =>
          h(
            "div",
            {
              style: {
                display: "flex",
                alignItems: "center",
                gap: "10px",
                backgroundColor: bx.num === 1 ? "#18181b" : "#ffffff",
                color: bx.num === 1 ? "#faf9f5" : "#18181b",
                border: bx.crux ? `2px solid ${accent}` : "1px solid #d6d3cb",
                borderRadius: "9px",
                padding: "10px 12px",
              },
            },
            h(
              "div",
              {
                style: {
                  width: "22px",
                  height: "22px",
                  borderRadius: "999px",
                  backgroundColor: bx.crux ? accent : bx.num === 1 ? "#faf9f5" : "#18181b",
                  color: bx.num === 1 && !bx.crux ? "#18181b" : "#ffffff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "12px",
                  fontWeight: 700,
                },
              },
              String(bx.num)
            ),
            h("div", { style: { fontSize: "15px", fontWeight: 600 } }, bx.label)
          )
        )
      )
    );
    if (idx < lanes.length - 1) {
      laneEls.push(
        h(
          "div",
          { style: { display: "flex", alignItems: "center", justifyContent: "center", width: "26px", color: "#a8a29e", fontSize: "20px", fontWeight: 700 } },
          "->"
        )
      );
    }
  });

  const tree = h(
    "div",
    {
      style: {
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#faf9f5",
        color: "#18181b",
        padding: "26px 40px 20px 40px",
        fontFamily: "sans-serif",
        borderTop: `6px solid ${accent}`,
      },
    },
    h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: "8px", width: "1120px" } },
      h(
        "div",
        { style: { display: "flex", justifyContent: "space-between", alignItems: "center", width: "1120px" } },
        h("div", { style: { fontSize: "14px", color: "#57534e", fontWeight: 600 } }, `${domainName}  |  ${sourceName}`),
        h(
          "div",
          {
            style: {
              backgroundColor: verdict.bg,
              border: `1px solid ${verdict.border}`,
              color: verdict.fg,
              padding: "4px 12px",
              borderRadius: "999px",
              fontSize: "12px",
              fontWeight: 700,
            },
          },
          `HYPE CHECK: ${verdict.label} (${rungText})`
        )
      ),
      h("div", { style: { fontSize: "31px", fontWeight: 800, lineHeight: 1.14, color: "#18181b" } }, headline),
      h("div", { style: { fontSize: "16px", lineHeight: 1.32, color: "#44403c" } }, oneLine)
    ),
    h(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "stretch",
          justifyContent: "space-between",
          width: "1120px",
          backgroundColor: "#ffffff",
          border: "1px solid #e5e2da",
          borderRadius: "14px",
          padding: "16px 18px",
        },
      },
      ...laneEls
    ),
    h(
      "div",
      {
        style: {
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          width: "1120px",
          borderTop: "1px solid #e5e2da",
          paddingTop: "8px",
          fontSize: "13px",
          color: "#57534e",
        },
      },
      h("div", { style: { fontWeight: 700, color: "#18181b" } }, "zephyrbrief.com  |  Interactive System & Mechanism Map"),
      h("div", null, "Click any step live for Plain + Expert views & Hover Glossary ->")
    )
  );

  const img = new ImageResponse(tree, { width: 1200, height: 630 });
  return Buffer.from(await img.arrayBuffer());
}

export default async function handler(req, res) {
  const d = String(req.query?.d || "ai");
  const ep = String(req.query?.ep || "latest");
  const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0];
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "zephyrbrief.com").split(",")[0];
  const origin = `${proto}://${host}`;
  const buf = await renderOgPngBuffer(d, ep, process.cwd(), origin);
  res.statusCode = 200;
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400");
  return res.end(buf);
}
