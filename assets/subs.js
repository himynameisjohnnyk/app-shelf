// "Submit your own app": sign-in, submissions, uploads, virus scan, review.
// Uses Supabase when config.js has it set up. In the preview (demoSubmit: true) it keeps
// everything in this browser instead, so the whole flow can be tried without accounts.
(function () {
  const S = window.SITE;
  const live = !!(S.supabase && S.supabase.url && S.supabase.anonKey && window.supabase);
  const demo = !live && !!S.demoSubmit;
  let sb = null;
  if (live) sb = window.supabase.createClient(S.supabase.url, S.supabase.anonKey, { auth: { persistSession: true, detectSessionInUrl: true } });

  const Subs = { live, demo, on: live || demo };

  // ---------- small helpers ----------
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
  const ls = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  };
  const clean = (name) => String(name || "file").replace(/[^\w.-]+/g, "_").slice(-80);

  // Shrink an image so it stays small (used for icons and screenshots).
  Subs.shrinkImage = function (file, max = 1280) {
    return new Promise((ok, bad) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(b => b ? ok(b) : bad(new Error("Couldn't read that image")), "image/jpeg", 0.85);
        URL.revokeObjectURL(img.src);
      };
      img.onerror = () => bad(new Error(`"${file.name}" isn't an image we can read`));
      img.src = URL.createObjectURL(file);
    });
  };
  const blobToDataUrl = (b) => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(b); });

  // ---------- sign in ----------
  Subs.getUser = async function () {
    if (live) { const { data } = await sb.auth.getSession(); return data.session ? data.session.user : null; }
    return ls.get("demo_user", null);
  };
  Subs.signIn = async function (email) {
    email = String(email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("That doesn't look like an email address.");
    if (live) {
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href.split("#")[0] } });
      if (error) throw error;
      return { emailSent: true };
    }
    ls.set("demo_user", { id: "demo-" + email.toLowerCase(), email });
    return { emailSent: false };
  };
  Subs.signOut = async function () { if (live) await sb.auth.signOut(); else localStorage.removeItem("demo_user"); };
  Subs.onAuth = function (cb) { if (live) sb.auth.onAuthStateChange((_e, s) => cb(s ? s.user : null)); };
  Subs.isAdmin = async function () {
    if (live) { const { data, error } = await sb.rpc("is_admin"); return !error && !!data; }
    return !!(await Subs.getUser()); // preview: whoever is signed in can try the review queue
  };

  // ---------- files ----------
  // kind: "file" | "icon" | "shot". Returns a storage path.
  Subs.upload = async function (blob, name, kind) {
    const user = await Subs.getUser();
    if (!user) throw new Error("Sign in first.");
    const path = `${user.id}/${Date.now().toString(36)}-${kind}-${clean(name)}`;
    if (live) {
      const { error } = await sb.storage.from("submissions").upload(path, blob, { contentType: blob.type || "application/octet-stream", upsert: false });
      if (error) throw new Error(`Upload of ${name} failed: ${error.message}`);
      return path;
    }
    // Preview: keep images in this browser; for installers only remember the name and size.
    const files = ls.get("demo_files", {});
    files[path] = kind === "file" ? null : await blobToDataUrl(blob);
    if (!ls.set("demo_files", files)) throw new Error("This browser's storage is full. Use smaller images.");
    return path;
  };
  // A link that opens a stored file (expires after an hour on the real site).
  Subs.fileUrl = async function (path) {
    if (!path) return "";
    if (live) { const { data } = await sb.storage.from("submissions").createSignedUrl(path, 3600); return data ? data.signedUrl : ""; }
    return ls.get("demo_files", {})[path] || "";
  };
  Subs.download = async function (path) {
    if (!live) throw new Error("In the preview, installers aren't stored.");
    const { data, error } = await sb.storage.from("submissions").download(path);
    if (error) throw error;
    return data;
  };

  // ---------- submissions ----------
  const demoAll = () => ls.get("demo_subs", []);
  const demoSave = (list) => ls.set("demo_subs", list);

  Subs.create = async function (row) {
    if (live) {
      const { data, error } = await sb.from("submissions").insert(row).select().single();
      if (error) throw new Error(error.message);
      return data;
    }
    const user = await Subs.getUser();
    const list = demoAll();
    if (list.filter(s => s.user_id === user.id && s.status === "pending").length >= 3) throw new Error("You already have 3 apps waiting for review. Please wait for those first.");
    const sub = { ...row, id: uid(), user_id: user.id, user_email: user.email, created_at: new Date().toISOString(), status: "pending", scan_status: "waiting", scan_report: null, review_note: null };
    list.unshift(sub); demoSave(list);
    return sub;
  };
  Subs.mine = async function () {
    const user = await Subs.getUser(); if (!user) return [];
    if (live) {
      const { data, error } = await sb.from("submissions").select("*").eq("user_id", user.id).order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return data;
    }
    return demoAll().filter(s => s.user_id === user.id);
  };
  // Apps on the shelf that this person owns (their submission for it was approved).
  // Returns a list of app ids. Admins can update any app from the Admin page instead.
  Subs.myAppIds = async function () {
    const list = await Subs.mine();
    return [...new Set(list.filter(s => s.status === "approved" && s.published_app_id).map(s => s.published_app_id))];
  };
  Subs.withdraw = async function (id) {
    if (live) { const { error } = await sb.from("submissions").delete().eq("id", id); if (error) throw new Error(error.message); return; }
    demoSave(demoAll().filter(s => s.id !== id));
  };
  Subs.queue = async function (status) {
    if (live) {
      let q = sb.from("submissions").select("*").order("created_at", { ascending: true });
      if (status) q = q.eq("status", status);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return data;
    }
    return demoAll().filter(s => !status || s.status === status).reverse();
  };
  Subs.review = async function (id, patch) {
    patch = { ...patch, reviewed_at: new Date().toISOString() };
    if (live) { const { error } = await sb.from("submissions").update(patch).eq("id", id); if (error) throw new Error(error.message); return; }
    demoSave(demoAll().map(s => s.id === id ? { ...s, ...patch } : s));
  };

  // ---------- virus scan ----------
  Subs.scan = async function (id) {
    if (live) {
      const { data, error } = await sb.functions.invoke(S.scanFunction || "scan-submission", { body: { id } });
      if (error) {
        let why = error.message;
        try { const b = await error.context.json(); why = b.error || b.message || why; } catch (e) {}
        throw new Error("Scan didn't run: " + why);
      }
      return data;
    }
    // Preview: pretend to scan. A file or link with "virus" in its name comes back flagged.
    await new Promise(r => setTimeout(r, 2500));
    const list = demoAll(); const s = list.find(x => x.id === id); if (!s) return null;
    const things = [s.file_name, s.web_url, s.download_url].filter(Boolean);
    const bad = things.some(t => /virus|malware/i.test(t));
    s.scan_status = things.length ? (bad ? "flagged" : "clean") : "nothing_to_scan";
    s.scan_report = { checked_at: new Date().toISOString(), preview: true, items: things.map(t => ({ what: t === s.file_name ? "file" : "link", name: t, stats: { malicious: bad ? 3 : 0, suspicious: 0, undetected: 68 } })) };
    demoSave(list);
    return { status: s.scan_status, report: s.scan_report };
  };

  // Preview only: apps approved in the review queue show up in the catalog in this browser.
  Subs.demoApps = () => (demo ? ls.get("demo_published", []) : []);
  Subs.demoPublish = (app) => { const l = ls.get("demo_published", []).filter(a => a.id !== app.id); l.push(app); ls.set("demo_published", l); };

  Subs.SCAN_LABEL = {
    waiting: "Waiting for virus scan", scanning: "Virus scan running", clean: "Virus scan: clean",
    flagged: "Virus scan: flagged", error: "Virus scan failed", nothing_to_scan: "Nothing to scan"
  };
  Subs.UPDATE_STATUS_LABEL = { pending: "Update waiting for review", approved: "Update approved and live", rejected: "Update not approved", withdrawn: "Withdrawn" };
  Subs.STATUS_LABEL = { pending: "Waiting for review", approved: "Approved and live", rejected: "Not approved", withdrawn: "Withdrawn" };

  window.Subs = Subs;
})();
