import { get, put } from "@vercel/blob";

const KEY = "push-subs.json";

async function readState() {
  try {
    const res = await get(KEY, { access: "private", useCache: false });
    if (!res || res.statusCode !== 200 || !res.stream) return { subs: [], lastPush: null };
    const data = await new Response(res.stream).json();
    return Array.isArray(data) ? { subs: data, lastPush: null } : { subs: data.subs || [], lastPush: data.lastPush || null };
  } catch {
    return { subs: [], lastPush: null };
  }
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") {
    const { lastPush } = await readState();
    return res.status(200).json({ publicKey: process.env.VAPID_PUBLIC_KEY || "", lastPush });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const sub = req.body;
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
    return res.status(400).json({ error: "Invalid push subscription" });
  }
  const state = await readState();
  const subs = [sub, ...state.subs.filter((s) => s.endpoint !== sub.endpoint)].slice(0, 50);
  await put(KEY, JSON.stringify({ subs, lastPush: state.lastPush }), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 0,
    contentType: "application/json",
  });
  return res.status(200).json({ ok: true, count: subs.length });
}
