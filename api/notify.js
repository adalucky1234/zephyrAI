import { list, put } from "@vercel/blob";
import webpush from "web-push";

const KEY = "push-subs.json";

async function readSubs() {
  const { blobs } = await list({ prefix: KEY });
  const hit = blobs.find((b) => b.pathname === KEY);
  if (!hit) return [];
  const r = await fetch(hit.url, {
    headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` },
  });
  if (!r.ok) return [];
  try { return await r.json(); } catch { return []; }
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
