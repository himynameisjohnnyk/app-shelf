// Talks to your GitHub repo for the admin and review pages.
// Saves files in one commit, and puts big downloads into GitHub Releases.
(function () {
  const G = window.SITE.github, API = "https://api.github.com";
  let token = "";
  const GH = { onLog: () => {} };
  const log = (line) => GH.onLog(line);

  GH.setToken = (t) => { token = t; };
  GH.savedToken = () => { try { return localStorage.getItem("gh_token") || ""; } catch (e) { return ""; } };

  async function gh(path, opts = {}) {
    const res = await fetch(path.startsWith("http") ? path : API + path, {
      ...opts,
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", ...(opts.headers || {}) }
    });
    if (!res.ok) {
      let msg = res.status + " " + res.statusText;
      try { msg += ": " + (await res.json()).message; } catch (e) {}
      const err = new Error(msg); err.status = res.status; throw err;
    }
    return res.status === 204 ? null : res.json();
  }
  const repo = `/repos/${G.owner}/${G.repo}`;
  const utf8ToB64 = (s) => { const b = new TextEncoder().encode(s); let out = ""; for (let i = 0; i < b.length; i += 0x8000) out += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(out); };
  const b64ToUtf8 = (b) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\n/g, "")), c => c.charCodeAt(0)));
  const fileToB64 = (f) => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = bad; r.readAsDataURL(f); });

  async function loadAppsFromRepo() {
    const f = await gh(`${repo}/contents/data/apps.json?ref=${G.branch}`);
    return JSON.parse(b64ToUtf8(f.content));
  }

  // Save many files in ONE commit. files: [{ path, b64 }] or [{ path, remove: true }]
  async function commit(files, message) {
    const ref = await gh(`${repo}/git/ref/heads/${G.branch}`);
    const head = await gh(`${repo}/git/commits/${ref.object.sha}`);
    const tree = [];
    for (const f of files) {
      // { path, remove: true } deletes that file in the same commit.
      if (f.remove) { log("Removing " + f.path); tree.push({ path: f.path, mode: "100644", type: "blob", sha: null }); continue; }
      log("Uploading " + f.path);
      const blob = await gh(`${repo}/git/blobs`, { method: "POST", body: JSON.stringify({ content: f.b64, encoding: "base64" }) });
      tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    const newTree = await gh(`${repo}/git/trees`, { method: "POST", body: JSON.stringify({ base_tree: head.tree.sha, tree }) });
    const c = await gh(`${repo}/git/commits`, { method: "POST", body: JSON.stringify({ message, tree: newTree.sha, parents: [head.sha] }) });
    await gh(`${repo}/git/refs/heads/${G.branch}`, { method: "PATCH", body: JSON.stringify({ sha: c.sha }) });
  }

  // Big downloads go to a GitHub Release (free, files up to 2 GB). file: a File or Blob with .name
  async function uploadToRelease(file, appId, version) {
    const tag = `${appId}-v${(version || "1.0").replace(/[^\w.-]/g, "")}`;
    let rel;
    try { rel = await gh(`${repo}/releases/tags/${tag}`); }
    catch (e) {
      if (e.status !== 404) throw e;
      rel = await gh(`${repo}/releases`, { method: "POST", body: JSON.stringify({ tag_name: tag, target_commitish: G.branch, name: `${appId} ${version || ""}`.trim() }) });
    }
    const safe = (file.name || "download.bin").replace(/[^\w.-]+/g, "_");
    const old = (rel.assets || []).find(a => a.name === safe);
    if (old) await gh(`${repo}/releases/assets/${old.id}`, { method: "DELETE" });
    log(`Uploading ${safe} (${(file.size / 1048576).toFixed(1)} MB). Big files can take a few minutes…`);
    const url = rel.upload_url.replace(/\{.*\}$/, "") + "?name=" + encodeURIComponent(safe);
    const asset = await gh(url, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
    return asset.browser_download_url;
  }

  Object.assign(GH, { gh, repo, utf8ToB64, b64ToUtf8, fileToB64, loadAppsFromRepo, commit, uploadToRelease });
  window.GH = GH;
})();
