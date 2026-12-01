// Virus scan for submitted apps, using VirusTotal (free API key, 500 lookups a day).
// Deploy once (see README "Turn on app submissions"). The submit page calls this right after
// someone submits, and the admin page calls it again for anything still waiting or scanning.
//
// What it checks:
//  - an uploaded file: looks it up by its SHA-256 fingerprint; if VirusTotal hasn't seen it,
//    uploads it and waits for ~70 more antivirus engines to finish.
//  - a web app link or download link: asks VirusTotal to scan the address.
// Result goes into submissions.scan_status: clean / flagged / scanning / error.

import { createClient } from "npm:@supabase/supabase-js@2.119.0";

const VT = "https://www.virustotal.com/api/v3";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Stats = { malicious: number; suspicious: number; harmless?: number; undetected?: number };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const vtKey = Deno.env.get("VT_API_KEY");
  if (!vtKey) return json({ error: "VT_API_KEY secret is not set" }, 500);
  const url = Deno.env.get("SUPABASE_URL")!;
  // Newer Supabase projects give the function a "secret" key; older ones a service_role key.
  let serverKey = "";
  try { serverKey = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch { /* not set */ }
  serverKey = serverKey || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!serverKey) return json({ error: "The function has no server key" }, 500);
  const admin = createClient(url, serverKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // Who is asking? Must be signed in, and be the submitter or an admin.
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: who } = await admin.auth.getUser(jwt);
  if (!who?.user) return json({ error: "Sign in first" }, 401);

  let id = "";
  try { id = String((await req.json()).id || ""); } catch { /* bad body */ }
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "Missing submission id" }, 400);

  const { data: sub, error: readErr } = await admin.from("submissions").select("*").eq("id", id).maybeSingle();
  if (readErr) return json({ error: "Database read failed: " + readErr.message }, 500);
  if (!sub) return json({ error: "Not found" }, 404);
  const { data: isAdmin } = await admin.from("site_admins").select("user_id").eq("user_id", who.user.id).maybeSingle();
  if (sub.user_id !== who.user.id && !isAdmin) return json({ error: "Not allowed" }, 403);
  if (sub.scan_status === "clean" || sub.scan_status === "flagged") return json({ status: sub.scan_status, report: sub.scan_report });

  const vt = (path: string, init: RequestInit = {}) =>
    fetch(path.startsWith("http") ? path : VT + path, { ...init, headers: { "x-apikey": vtKey, ...(init.headers || {}) } });

  const report: Record<string, unknown> = { checked_at: new Date().toISOString(), items: [] as unknown[] };
  const items = report.items as unknown[];
  const save = async (status: string) => {
    await admin.from("submissions").update({ scan_status: status, scan_report: report }).eq("id", id);
    return json({ status, report });
  };

  // Wait for a VirusTotal analysis to finish (up to ~100 seconds). The free key allows only
  // 4 requests a minute, so check every 16 seconds rather than more often.
  const total = (st: Stats | null) => st ? Object.values(st).reduce((a: number, b) => a + (Number(b) || 0), 0) : 0;
  async function waitFor(analysisId: string): Promise<Stats | null> {
    for (let i = 0; i < 6; i++) {
      await sleep(16000);
      const r = await vt(`/analyses/${analysisId}`);
      if (r.ok) {
        const a = await r.json();
        if (a.data?.attributes?.status === "completed") return a.data.attributes.stats as Stats;
      }
    }
    return null;
  }

  try {
    await admin.from("submissions").update({ scan_status: "scanning" }).eq("id", id);
    let pending = false, bad = false;

    // 1) Uploaded file
    if (sub.file_path) {
      const { data: blob, error } = await admin.storage.from("submissions").download(sub.file_path);
      if (error || !blob) throw new Error("Couldn't read the uploaded file");
      const buf = new Uint8Array(await blob.arrayBuffer());
      const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
      let stats: Stats | null = null;
      const known = await vt(`/files/${sha}`);
      if (known.ok) {
        stats = (await known.json()).data.attributes.last_analysis_stats;
        // Seen but not finished analysing yet: treat as still scanning.
        if (total(stats) === 0) stats = null;
      } else {
        let uploadUrl = VT + "/files";
        if (buf.length > 32 * 1024 * 1024) uploadUrl = (await (await vt("/files/upload_url")).json()).data;
        const fd = new FormData();
        fd.append("file", new Blob([buf]), sub.file_name || "upload.bin");
        const up = await vt(uploadUrl, { method: "POST", body: fd });
        if (!up.ok) throw new Error("VirusTotal upload failed: " + up.status);
        stats = await waitFor((await up.json()).data.id);
      }
      items.push({ what: "file", name: sub.file_name, sha256: sha, stats, link: `https://www.virustotal.com/gui/file/${sha}` });
      if (!stats) pending = true; else if (stats.malicious > 0 || stats.suspicious > 1) bad = true;
    }

    // 2) Links (web app address or outside download link)
    for (const link of [sub.web_url, sub.download_url].filter(Boolean) as string[]) {
      const urlId = btoa(link).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
      const fd = new URLSearchParams({ url: link });
      const r = await vt("/urls", { method: "POST", body: fd, headers: { "Content-Type": "application/x-www-form-urlencoded" } });
      if (!r.ok) throw new Error("VirusTotal link scan failed: " + r.status);
      let stats = await waitFor((await r.json()).data.id);
      if (!stats) {
        // Still queued at VirusTotal: use its latest finished report for this address, if any.
        const last = await vt(`/urls/${urlId}`);
        if (last.ok) { const st = (await last.json()).data?.attributes?.last_analysis_stats as Stats; if (total(st) > 0) stats = st; }
      }
      items.push({ what: "link", url: link, stats, link: `https://www.virustotal.com/gui/url/${urlId}` });
      if (!stats) pending = true; else if (stats.malicious > 0 || stats.suspicious > 1) bad = true;
    }

    if (!items.length) return await save("nothing_to_scan");
    return await save(bad ? "flagged" : pending ? "scanning" : "clean");
  } catch (e) {
    report.error = String((e as Error).message || e);
    return await save("error");
  }
});
