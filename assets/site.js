// Shared code used by every page.
(function () {
  const S = window.SITE;

  // ---------- Theme ----------
  const LOOKS = {
    plain: { label: "Plain", font: "" },
    neon: { label: "Neon Arcade", font: "Orbitron:wght@600;800" },
    space: { label: "Deep Space", font: "Space+Grotesk:wght@500;700" },
    forest: { label: "Night Forest", font: "Outfit:wght@500;700" },
    blueprint: { label: "Blueprint", font: "IBM+Plex+Mono:wght@500;600" }
  };
  function applyLook(id) {
    if (!LOOKS[id]) id = "plain";
    document.documentElement.setAttribute("data-look", id);
    const font = LOOKS[id].font;
    let link = document.getElementById("look-font");
    if (font) {
      if (!link) { link = document.createElement("link"); link.id = "look-font"; link.rel = "stylesheet"; document.head.appendChild(link); }
      link.href = `https://fonts.googleapis.com/css2?family=${font}&display=swap`;
    } else if (link) link.remove();
  }
  let look = S.theme || "plain";
  if (S.themePicker) {
    const fromUrl = new URLSearchParams(location.search).get("look");
    try { look = fromUrl || localStorage.getItem("preview_look_v2") || look; } catch (e) { look = fromUrl || look; }
  }
  applyLook(look);

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function catLabel(id) {
    const c = S.categories.find((c) => c.id === id);
    return c ? c.label : "Other";
  }

  // Which platforms an app runs on (older entries fall back to their type).
  function appPlatforms(app) {
    if (Array.isArray(app.platforms) && app.platforms.length) return app.platforms;
    return app.type === "web" ? ["web"] : ["desktop"];
  }
  function platformPills(app) {
    return (app.comingSoon ? `<span class="pill soon">Coming soon</span>` : "") + (app.community ? `<span class="pill community">Community</span>` : "") + appPlatforms(app).map(id => {
      const p = (S.platforms || []).find(p => p.id === id);
      return `<span class="pill plat-${esc(id)}">${esc(p ? p.label : id)}</span>`;
    }).join("");
  }

  // Coloured letter tile used when an app has no icon image.
  function iconHtml(app, cls = "") {
    if (app.icon) return `<img class="icon ${cls}" src="${esc(app.icon)}" alt="">`;
    let h = 0;
    for (const ch of app.name || "?") h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `<div class="icon ${cls}" style="background:linear-gradient(135deg,hsl(${h} 65% 50%),hsl(${(h + 40) % 360} 65% 38%))">${esc((app.name || "?")[0].toUpperCase())}</div>`;
  }

  function starsHtml(avg, count) {
    if (!count) return `<span class="stars"><span class="off">★★★★★</span></span>`;
    const full = Math.round(avg);
    return `<span class="stars" title="${avg.toFixed(1)} out of 5">${"★".repeat(full)}<span class="off">${"★".repeat(5 - full)}</span></span> ${avg.toFixed(1)} (${count})`;
  }

  async function loadApps() {
    const res = await fetch("data/apps.json?t=" + Date.now());
    if (!res.ok) throw new Error("Could not load apps list");
    const apps = await res.json();
    // Preview only: community apps approved in the review queue (kept in this browser).
    if (S.demoSubmit) { try { JSON.parse(localStorage.getItem("demo_published") || "[]").forEach(d => { const i = apps.findIndex(a => a.id === d.id); if (i >= 0) apps[i] = d; else apps.push(d); }); } catch (e) {} }
    return apps;
  }

  // ---------- Ratings (Supabase) ----------
  const ratingsOn = () => !!S.demoRatings || !!(S.supabase && S.supabase.url && S.supabase.anonKey);
  // New-style "sb_publishable_…" keys go only in the apikey header; old "anon" JWT keys also go in Authorization.
  const sbHeaders = () => {
    const k = S.supabase.anonKey, h = { apikey: k, "Content-Type": "application/json" };
    if (!/^sb_/.test(k)) h.Authorization = "Bearer " + k;
    return h;
  };

  function clientId() {
    let id = null;
    try { id = localStorage.getItem("rater_id"); } catch (e) {}
    if (!id) {
      id = crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); });
      try { localStorage.setItem("rater_id", id); } catch (e) {}
    }
    return id;
  }

  // Returns { appId: { avg, count } }
  // Preview-only mode: ratings saved in this browser so the stars can be tried out.
  const demo = () => !!S.demoRatings;
  function demoAll() { try { return JSON.parse(localStorage.getItem("demo_ratings") || "{}"); } catch (e) { return {}; } }

  async function getRatings() {
    if (demo()) {
      const out = {};
      Object.entries(demoAll()).forEach(([id, n]) => (out[id] = { avg: n, count: 1 }));
      return out;
    }
    if (!ratingsOn()) return {};
    try {
      const res = await fetch(`${S.supabase.url}/rest/v1/rating_summary?select=app_id,avg_stars,rating_count`, { headers: sbHeaders() });
      if (!res.ok) return {};
      const rows = await res.json();
      const out = {};
      rows.forEach((r) => (out[r.app_id] = { avg: Number(r.avg_stars), count: Number(r.rating_count) }));
      return out;
    } catch (e) { return {}; }
  }

  async function rate(appId, stars) {
    if (demo()) {
      const all = demoAll(); all[appId] = stars;
      try { localStorage.setItem("demo_ratings", JSON.stringify(all)); localStorage.setItem("my_rating_" + appId, String(stars)); } catch (e) {}
      return;
    }
    if (!ratingsOn()) throw new Error("Ratings aren't switched on yet.");
    const res = await fetch(`${S.supabase.url}/rest/v1/rpc/rate_app`, {
      method: "POST", headers: sbHeaders(),
      body: JSON.stringify({ p_app_id: appId, p_client_id: clientId(), p_stars: stars })
    });
    if (!res.ok) throw new Error("Couldn't save your rating. Please try again.");
    try { localStorage.setItem("my_rating_" + appId, String(stars)); } catch (e) {}
  }

  function myRating(appId) {
    try { return Number(localStorage.getItem("my_rating_" + appId)) || 0; } catch (e) { return 0; }
  }


  // ---------- Click counter (Supabase) ----------
  // kind: "view" (app page opened), "launch" (web app started), "download" (download button)
  const clicksOn = () => S.showClicks !== false && !!(S.supabase && S.supabase.url && S.supabase.anonKey);
  function track(appId, kind) {
    if (!clicksOn()) return;
    try {
      fetch(`${S.supabase.url}/rest/v1/rpc/track_click`, {
        method: "POST", headers: sbHeaders(), keepalive: true,
        body: JSON.stringify({ p_app_id: appId, p_kind: kind, p_client_id: clientId() })
      }).catch(() => {});
    } catch (e) {}
  }
  // Returns { appId: { views, launches, downloads, uses } }  (uses = launches + downloads)
  async function getClicks() {
    if (!clicksOn()) return {};
    try {
      const res = await fetch(`${S.supabase.url}/rest/v1/click_summary?select=app_id,views,launches,downloads`, { headers: sbHeaders() });
      if (!res.ok) return {};
      const out = {};
      (await res.json()).forEach(r => {
        const v = { views: +r.views || 0, launches: +r.launches || 0, downloads: +r.downloads || 0 };
        v.uses = v.launches + v.downloads; out[r.app_id] = v;
      });
      return out;
    } catch (e) { return {}; }
  }
  const fmtCount = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e4 ? Math.round(n / 1e3) + "k" : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, "") + "k" : String(n);
  function clicksHtml(c) {
    if (!c || !c.uses) return "";
    return `<span class="clicks" title="${c.launches} plays, ${c.downloads} downloads, ${c.views} page views">${fmtCount(c.uses)} ${c.uses === 1 ? "use" : "uses"}</span>`;
  }

  // ---------- 3D background (Blueprint theme) ----------
  function loadScript(src) {
    return new Promise((ok, bad) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
  }
  function load3d() {
    loadScript("assets/vendor/three-bundle.js").then(() => loadScript("assets/bg3d.js")).catch(() => {});
  }

  // ---------- Header / footer ----------
  function renderChrome(active) {
    document.title = document.title ? `${document.title} · ${S.name}` : S.name;
    const header = document.createElement("header");
    header.className = "site-header";
    header.innerHTML = `<div class="wrap">
      <a class="brand" href="index.html"><span class="brand-mark">◆</span>${esc(S.name)}</a>
      <nav class="nav">
        <a href="index.html" class="${active === "apps" ? "active" : ""}">Apps</a>
        <a href="submit.html" class="${active === "submit" ? "active" : ""}">Submit</a>
        <a href="donate.html" class="${active === "donate" ? "active" : ""}">Donate</a>
      </nav></div>`;
    document.body.prepend(header);
    const footer = document.createElement("footer");
    footer.className = "site-footer";
    footer.innerHTML = `<div class="wrap"><span>© ${new Date().getFullYear()} ${esc(S.name)}. All apps are free.</span><a href="donate.html">Support my work</a></div>`;
    document.body.append(footer);
    if (look === "blueprint" && S.background3d !== false) load3d();
    if (S.themePicker) {
      const box = document.createElement("div");
      box.className = "look-picker";
      box.innerHTML = `<span>Preview theme</span>` + Object.entries(LOOKS).filter(([id]) => id !== "plain")
        .map(([id, l]) => `<button class="tab small ${id === look ? "active" : ""}" data-look="${id}">${esc(l.label)}</button>`).join("");
      box.addEventListener("click", e => {
        const b = e.target.closest("[data-look]"); if (!b) return;
        const was = look;
        look = b.dataset.look;
        try { localStorage.setItem("preview_look_v2", look); } catch (err) {}
        if (was === "blueprint" || look === "blueprint") { location.reload(); return; }
        applyLook(look);
        box.querySelectorAll("[data-look]").forEach(x => x.classList.toggle("active", x.dataset.look === look));
      });
      document.body.append(box);
    }
  }

  window.Shelf = { esc, catLabel, appPlatforms, platformPills, iconHtml, starsHtml, loadApps, getRatings, rate, myRating, ratingsOn, renderChrome, track, getClicks, clicksHtml, fmtCount };
})();
