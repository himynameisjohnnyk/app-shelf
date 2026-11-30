// Shared code used by every page.
(function () {
  const S = window.SITE;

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
    return appPlatforms(app).map(id => {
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
    return res.json();
  }

  // ---------- Ratings (Supabase) ----------
  const ratingsOn = () => !!S.demoRatings || !!(S.supabase && S.supabase.url && S.supabase.anonKey);
  const sbHeaders = () => ({ apikey: S.supabase.anonKey, Authorization: "Bearer " + S.supabase.anonKey, "Content-Type": "application/json" });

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

  // ---------- Header / footer ----------
  function renderChrome(active) {
    document.title = document.title ? `${document.title} · ${S.name}` : S.name;
    const header = document.createElement("header");
    header.className = "site-header";
    header.innerHTML = `<div class="wrap">
      <a class="brand" href="index.html"><span class="brand-mark">◆</span>${esc(S.name)}</a>
      <nav class="nav">
        <a href="index.html" class="${active === "apps" ? "active" : ""}">Apps</a>
        <a href="donate.html" class="${active === "donate" ? "active" : ""}">Donate</a>
      </nav></div>`;
    document.body.prepend(header);
    const footer = document.createElement("footer");
    footer.className = "site-footer";
    footer.innerHTML = `<div class="wrap"><span>© ${new Date().getFullYear()} ${esc(S.name)}. All apps are free.</span><a href="donate.html">Support my work</a></div>`;
    document.body.append(footer);
  }

  window.Shelf = { esc, catLabel, appPlatforms, platformPills, iconHtml, starsHtml, loadApps, getRatings, rate, myRating, ratingsOn, renderChrome };
})();
