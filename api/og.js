// Dynamic 1200x630 PNG Open Graph & Social Native Card ("The Mechanism Desk")
// Replaces .svg episode images that X, LinkedIn, Bluesky, and Discord crawlers reject.
import { ImageResponse } from "@vercel/og";
import { readFile } from "node:fs/promises";
import path from "node:path";

const D_RE = /^[a-z][a-z-]{1,30}$/;
const EP_RE = /^(latest|\d{4}-\d{2}-\d{2}T[\d.-]{2,8})$/;

const LEVEL_STYLES = {
  solid: { label: "SOLID", bg: "#064e3b", border: "#10b981", fg: "#6ee7b7" },
  promising: { label: "PROMISING", bg: "#451a03", border: "#f59e0b", fg: "#fcd34d" },
  early: { label: "EARLY SIGNAL", bg: "#0c4a6e", border: "#38bdf8", fg: "#7dd3fc" },
  shaky: { label: "SHAKY", bg: "#4c0519", border: "#fb7185", fg: "#fda4af" },
};

// Pure ASCII ellipsis & punctuation so @vercel/og base font renders 100% offline with zero missing-glyph boxes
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

export async function renderOgPngBuffer(d = "ai", ep = "latest", rootDir = process.cwd()) {
  let headline = "zephyrbrief - Frontier Research, Mapped Causally";
  let oneLine = "Hourly interactive causal diagrams, calibrated hype checks, and 2-host audio across 18 frontier domains.";
  let domainName = asciiClean(d).toUpperCase().replace(/-/g, " ");
  let accent = "#f59e0b";
  let sourceName = "Primary Research";
  let verdict = LEVEL_STYLES.promising;
  let rungText = "RUNG 3/5";
  let chain = [
    { step: "01 / INPUT", label: "Primary Perturbation", sub: "Mechanism input", crux: false },
    { step: "02 / CRUX PIVOT", label: "Causal Bottleneck", sub: "Core causal lever", crux: true },
    { step: "03 / OUTCOME", label: "Measured Endpoint", sub: "System outcome", crux: false },
  ];
  let edgeLabels = ["drives", "yields"];
  let catchText = "Every claim audited against study design, sample boundaries, and limiting failure modes.";

  try {
    const domRaw = await readFile(path.join(rootDir, "domains.json"), "utf8").catch(() => "[]");
    const doms = JSON.parse(domRaw);
    const dom = doms.find((x) => x.id === d);
    if (dom) {
      domainName = clip(String(dom.name || d).toUpperCase(), 24);
      if (dom.color) accent = dom.color;
    }

    if (D_RE.test(d) && EP_RE.test(ep)) {
      const epPath = path.join(rootDir, "episodes", d, `${ep}.json`);
      const epJson = JSON.parse(await readFile(epPath, "utf8"));
      headline = clip(epJson.headline || headline, 78);
      const rawSrc = String(epJson.source?.title || "");
      const srcTail = rawSrc.includes("—") ? rawSrc.split("—").pop() : rawSrc;
      sourceName = clip(srcTail || epJson.source?.name || "Primary Source", 30);

      const sys = (epJson.scenes || []).find((s) => s.type === "system") || epJson.scenes?.[0] || {};
      const crx = epJson.scenes?.[1] || {};
      oneLine = clip(sys.explain?.oneLine || sys.hook || oneLine, 132);

      const lvl = String(crx.verdict?.level || "promising").toLowerCase();
      verdict = LEVEL_STYLES[lvl] || LEVEL_STYLES.promising;
      const activeRung = Number(crx.maturity?.activeRung) || 3;
      const rungLabel = asciiClean(String(crx.maturity?.rungs?.[activeRung - 1] || ""))
        .replace(/^\d+\s*[-.]?\s*/, "")
        .trim();
      rungText = rungLabel ? `RUNG ${activeRung}/5 : ${clip(rungLabel.toUpperCase(), 16)}` : `RUNG ${activeRung}/5`;
      catchText = clip(crx.caveat || crx.claimCheck?.missing || catchText, 118);

      const nodes = Array.isArray(sys.nodes) ? sys.nodes : [];
      const edges = Array.isArray(sys.edges) ? sys.edges : [];
      if (nodes.length >= 3) {
        const firstNode = nodes[0];
        const cruxNode = nodes.find((n) => n.crux) || nodes[Math.floor(nodes.length / 2)];
        const lastNode = nodes[nodes.length - 1] === cruxNode ? nodes[nodes.length - 2] : nodes[nodes.length - 1];
        chain = [
          { step: "01 / INPUT", label: clip(firstNode.label, 22), sub: clip(firstNode.plainName || firstNode.badge || "", 26), crux: false },
          { step: "02 / CRUX PIVOT", label: clip(cruxNode.label, 22), sub: clip(cruxNode.plainName || cruxNode.badge || "", 26), crux: true },
          { step: "03 / OUTCOME", label: clip(lastNode.label, 22), sub: clip(lastNode.plainName || lastNode.badge || "", 26), crux: false },
        ];
        const e1 = edges.find((e) => e.to === cruxNode.id) || edges[0];
        const e2 = edges.find((e) => e.from === cruxNode.id) || edges[edges.length - 1];
        edgeLabels = [clip(e1?.label || "drives", 13), clip(e2?.label || "yields", 13)];
      }
    }
  } catch {}

  const arrowBox = (lbl, color) =>
    h(
      "div",
      {
        style: {
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          width: "86px",
          gap: "6px",
        },
      },
      h("div", { style: { fontSize: "12px", color: "#94a3b8", fontWeight: 600 } }, lbl),
      h(
        "div",
        { style: { display: "flex", alignItems: "center", width: "68px" } },
        h("div", { style: { height: "3px", width: "56px", backgroundColor: color, borderRadius: "2px" } }),
        h("div", { style: { fontSize: "18px", fontWeight: 800, color, marginLeft: "-4px" } }, ">")
      )
    );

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
        backgroundColor: "#0b0e14",
        color: "#f8fafc",
        padding: "28px 48px 24px 48px",
        fontFamily: "sans-serif",
        borderTop: `8px solid ${accent}`,
      },
    },
    // Top Header Bar
    h(
      "div",
      {
        style: {
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          width: "1104px",
        },
      },
      h(
        "div",
        { style: { display: "flex", alignItems: "center", gap: "14px" } },
        h(
          "div",
          {
            style: {
              backgroundColor: "#161e2e",
              color: "#f8fafc",
              padding: "6px 14px",
              borderRadius: "6px",
              fontSize: "15px",
              fontWeight: 700,
              letterSpacing: "0.07em",
              border: `1.5px solid ${accent}`,
            },
          },
          domainName
        ),
        h(
          "div",
          { style: { color: "#94a3b8", fontSize: "16px", fontWeight: 500 } },
          `Source: ${sourceName}`
        )
      ),
      h(
        "div",
        {
          style: {
            display: "flex",
            alignItems: "center",
            backgroundColor: verdict.bg,
            border: `1.5px solid ${verdict.border}`,
            color: verdict.fg,
            padding: "6px 16px",
            borderRadius: "999px",
            fontSize: "14px",
            fontWeight: 700,
            letterSpacing: "0.05em",
          },
        },
        `HYPE CHECK: ${verdict.label} / ${rungText}`
      )
    ),
    // Headline + Summary
    h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: "10px", width: "1104px" } },
      h(
        "div",
        {
          style: {
            fontSize: "36px",
            fontWeight: 800,
            lineHeight: 1.14,
            color: "#ffffff",
            letterSpacing: "-0.02em",
          },
        },
        headline
      ),
      h(
        "div",
        {
          style: {
            fontSize: "19px",
            lineHeight: 1.36,
            color: "#cbd5e1",
          },
        },
        oneLine
      )
    ),
    // 3-Node Causal Spine Diagram (1104px total width -> 44px side pad -> 1016px inner)
    h(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          width: "1104px",
          backgroundColor: "#111622",
          border: "1px solid #1e293b",
          borderRadius: "14px",
          padding: "14px 20px",
        },
      },
      h(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            width: "282px",
            backgroundColor: "#161d2e",
            border: "1.5px solid #334155",
            borderRadius: "10px",
            padding: "12px 16px",
            gap: "4px",
          },
        },
        h("div", { style: { fontSize: "12px", fontWeight: 700, color: "#94a3b8", letterSpacing: "0.06em" } }, chain[0].step),
        h("div", { style: { fontSize: "20px", fontWeight: 700, color: "#f1f5f9" } }, chain[0].label),
        h("div", { style: { fontSize: "14px", color: "#94a3b8" } }, chain[0].sub)
      ),
      arrowBox(edgeLabels[0], accent),
      h(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            width: "306px",
            backgroundColor: "#1c1917",
            border: `2px solid ${accent}`,
            borderRadius: "10px",
            padding: "12px 16px",
            gap: "4px",
          },
        },
        h("div", { style: { fontSize: "12px", fontWeight: 700, color: accent, letterSpacing: "0.06em" } }, chain[1].step),
        h("div", { style: { fontSize: "20px", fontWeight: 800, color: "#ffffff" } }, chain[1].label),
        h("div", { style: { fontSize: "14px", color: "#fde68a" } }, chain[1].sub)
      ),
      arrowBox(edgeLabels[1], "#38bdf8"),
      h(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            width: "282px",
            backgroundColor: "#161d2e",
            border: "1.5px solid #334155",
            borderRadius: "10px",
            padding: "12px 16px",
            gap: "4px",
          },
        },
        h("div", { style: { fontSize: "12px", fontWeight: 700, color: "#38bdf8", letterSpacing: "0.06em" } }, chain[2].step),
        h("div", { style: { fontSize: "20px", fontWeight: 700, color: "#f1f5f9" } }, chain[2].label),
        h("div", { style: { fontSize: "14px", color: "#94a3b8" } }, chain[2].sub)
      )
    ),
    // Methodological Catch + Brand Footer
    h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: "12px", width: "1104px" } },
      h(
        "div",
        {
          style: {
            display: "flex",
            alignItems: "center",
            width: "1104px",
            backgroundColor: "#1f1218",
            borderLeft: "4px solid #fb7185",
            padding: "9px 16px",
            borderRadius: "6px",
            fontSize: "15px",
            color: "#fecdd3",
          },
        },
        `Methodological Catch: ${catchText}`
      ),
      h(
        "div",
        {
          style: {
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            width: "1104px",
            color: "#94a3b8",
            fontSize: "15px",
          },
        },
        h(
          "div",
          { style: { display: "flex", alignItems: "center", gap: "10px" } },
          h("span", { style: { fontWeight: 800, color: "#f8fafc", fontSize: "19px" } }, "zephyrbrief.com"),
          h("span", { style: { color: "#64748b", fontSize: "15px" } }, "/ The Mechanism Desk")
        ),
        h("div", null, "Interactive System Map  |  Hover Glossary  |  Stress-Test  |  2-Host Audio")
      )
    )
  );

  const img = new ImageResponse(tree, { width: 1200, height: 630 });
  return Buffer.from(await img.arrayBuffer());
}

export default async function handler(req, res) {
  const d = String(req.query?.d || "ai");
  const ep = String(req.query?.ep || "latest");
  const buf = await renderOgPngBuffer(d, ep);
  res.statusCode = 200;
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400");
  return res.end(buf);
}
