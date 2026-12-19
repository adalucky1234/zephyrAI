import { get, put } from "@vercel/blob";
import webpush from "web-push";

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
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const secret = process.env.PUSH_SECRET;
  if (!secret || req.headers["x-push-secret"] !== secret) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  webpush.setVapidDetails(
    "mailto:bot@zephyr.ai",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
  const { title = "zephyrbrief", body = "New hourly briefing available", url = "/" } = req.body || {};
  const payload = JSON.stringify({ title, body, url });
  const state = await readState();
  const lastPush = { title, body, url, ts: Date.now() };
  const alive = [];
  let sent = 0;
  for (const sub of state.subs) {
    try {
      await webpush.sendNotification(sub, payload, { urgency: "normal" });
      alive.push(sub);
      sent++;
    } catch (err) {
      console.warn("webpush error:", err?.statusCode, err?.message);
      if (err?.statusCode !== 404 && err?.statusCode !== 410) alive.push(sub);
    }
  }
  await put(KEY, JSON.stringify({ subs: alive, lastPush }), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 0,
    contentType: "application/json",
  });
  return res.status(200).json({ ok: true, sent, subscribers: alive.length });
}
