import { get, put } from "@vercel/blob";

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
  if (req.method === "GET") {
    return res.status(200).json({ publicKey: process.env.VAPID_PUBLIC_KEY || "" });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const sub = req.body;
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
    return res.status(400).json({ error: "Invalid push subscription" });
  }
  const subs = await readSubs();
  const next = [sub, ...subs.filter((s) => s.endpoint !== sub.endpoint)].slice(0, 50);
  await put(KEY, JSON.stringify(next), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
  });
  console.log("push-subs saved, count:", next.length);
  return res.status(200).json({ ok: true, count: next.length });
}
