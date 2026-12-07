import { get, put } from "@vercel/blob";
import webpush from "web-push";

const KEY = "push-subs.json";

async function readSubs() {
  try {
    const res = await get(KEY, { access: "private" });
    if (!res || res.statusCode !== 200 || !res.stream) return [];
    return await new Response(res.stream).json();
  } catch {
    return [];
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
  const { title = "zephyrAI", body = "New hourly briefing available", url = "/" } = req.body || {};
  const payload = JSON.stringify({ title, body, url });
  const subs = await readSubs();
  const alive = [];
  let sent = 0;
  for (const sub of subs) {
    try {
      await webpush.sendNotification(sub, payload, { urgency: "high" });
      alive.push(sub);
      sent++;
    } catch (err) {
      console.warn("webpush error:", err?.statusCode, err?.message);
      if (err?.statusCode !== 404 && err?.statusCode !== 410) alive.push(sub);
    }
  }
  if (alive.length !== subs.length) {
    await put(KEY, JSON.stringify(alive), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
    });
  }
  return res.status(200).json({ ok: true, sent, subscribers: alive.length });
}
