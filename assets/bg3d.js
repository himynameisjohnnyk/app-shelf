// =====================================================================
//  3D BLUEPRINT BACKGROUND (three.js)
//  A holographic "engineering drawing" world behind the page:
//  glowing grid floor, a gyroscope assembly, wireframe models of each
//  platform, and drifting dust. Reacts to mouse / touch, scroll and clicks.
// =====================================================================
(function () {
  if (!window.THREE) return;
  const T = THREE;

  // ---------- capability + performance checks ----------
  let gl;
  try { const c = document.createElement("canvas"); gl = c.getContext("webgl") || c.getContext("experimental-webgl"); } catch (e) {}
  if (!gl) return; // no WebGL: the CSS blueprint look stays as a fallback

  const reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const small = Math.min(innerWidth, innerHeight) < 700;
  const weak = small || (navigator.hardwareConcurrency || 8) <= 4;
  let useBloom = !weak;

  const BLUE = new T.Color("#9cc8ff");
  const BLUE_DIM = new T.Color("#4f7fb8");
  const ORANGE = new T.Color("#ff9a3c");
  const BG = new T.Color("#06111f");

  // ---------- renderer ----------
  const renderer = new T.WebGLRenderer({ antialias: !useBloom, alpha: false, powerPreference: "high-performance" });
  let pixelRatio = Math.min(devicePixelRatio || 1, small ? 1.5 : 1.75);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight);
  renderer.setClearColor(BG, 1);
  const canvas = renderer.domElement;
  canvas.className = "bg3d";
  canvas.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas);
  document.documentElement.classList.add("has-3d");

  const scene = new T.Scene();
  scene.fog = new T.FogExp2(BG, 0.028);
  const camera = new T.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 400);
  camera.position.set(0, 3.2, 14);

  // ---------- helpers ----------
  const lineMat = (color, opacity = 1) => new T.LineBasicMaterial({ color: color.clone(), transparent: true, opacity, depthWrite: false });
  function edges(geom, color = BLUE, opacity = 0.9, angle = 15) {
    return new T.LineSegments(new T.EdgesGeometry(geom, angle), lineMat(color, opacity));
  }
  function circle(r, color = BLUE, opacity = 0.8, seg = 96) {
    const pts = [];
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; pts.push(new T.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0)); }
    return new T.Line(new T.BufferGeometry().setFromPoints(pts), lineMat(color, opacity));
  }
  function dashedCircle(r, color = BLUE, opacity = 0.6) {
    const pts = [];
    const seg = 120;
    for (let i = 0; i < seg; i += 2) {
      const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2;
      pts.push(new T.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0), new T.Vector3(Math.cos(b) * r, Math.sin(b) * r, 0));
    }
    return new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), lineMat(color, opacity));
  }
  function segs(points, color = ORANGE, opacity = 0.9) {
    return new T.LineSegments(new T.BufferGeometry().setFromPoints(points.map(p => new T.Vector3(...p))), lineMat(color, opacity));
  }

  // Text labels drawn on a canvas (redrawn once fonts load).
  const labels = [];
  function label(text, color = "#ff9a3c", size = 0.55) {
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d");
    const tex = new T.CanvasTexture(c);
    const spr = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: true }));
    function draw() {
      const font = '600 44px "IBM Plex Mono", ui-monospace, monospace';
      ctx.font = font;
      const w = Math.ceil(ctx.measureText(text).width) + 24;
      c.width = w; c.height = 64;
      ctx.font = font; ctx.fillStyle = color; ctx.textBaseline = "middle";
      ctx.fillText(text, 12, 34);
      tex.needsUpdate = true;
      spr.scale.set(size * (w / 64), size, 1);
    }
    draw();
    labels.push(draw);
    return spr;
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => labels.forEach(d => d()));

  // ---------- floor: glowing blueprint grid with radar pulses ----------
  const pulses = [new T.Vector4(0, 0, -99, 0), new T.Vector4(0, 0, -99, 0), new T.Vector4(0, 0, -99, 0), new T.Vector4(0, 0, -99, 0)];
  let pulseIdx = 0;
  const floorMat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    extensions: { derivatives: true },
    uniforms: { uTime: { value: 0 }, uColor: { value: BLUE_DIM.clone() }, uAccent: { value: ORANGE.clone() }, uPulses: { value: pulses } },
    vertexShader: `
      varying vec3 vW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uColor; uniform vec3 uAccent; uniform vec4 uPulses[4];
      varying vec3 vW;
      float grid(vec2 p, float s, float w) {
        vec2 q = p / s;
        vec2 g = abs(fract(q - 0.5) - 0.5) / (fwidth(q) * w);
        return 1.0 - min(min(g.x, g.y), 1.0);
      }
      void main() {
        vec2 vP = vW.xz;
        float vDist = distance(vW, cameraPosition);
        float minor = grid(vP, 1.0, 1.0) * 0.22 * smoothstep(45.0, 12.0, vDist);
        float major = grid(vP, 5.0, 1.4) * 0.6;
        float axis = (1.0 - min(abs(vP.x) / fwidth(vP.x) / 2.0, 1.0)) + (1.0 - min(abs(vP.y) / fwidth(vP.y) / 2.0, 1.0));
        float l = max(minor, major);
        float pa = 0.0;
        for (int i = 0; i < 4; i++) {
          float t = uTime - uPulses[i].z;
          if (t > 0.0 && t < 3.5) {
            float d = abs(length(vP - uPulses[i].xy) - t * 9.0);
            pa += smoothstep(0.7, 0.0, d) * (1.0 - t / 3.5) * 1.6;
          }
        }
        float tt = mod(uTime, 7.0);
        float d0 = abs(length(vP - vec2(4.0, 0.0)) - tt * 7.0);
        pa += smoothstep(0.6, 0.0, d0) * 0.45 * (1.0 - tt / 7.0);
        float fade = exp(-vDist * 0.045);
        vec3 col = uColor * l + uAccent * axis * 0.35 + uAccent * pa * (0.35 + l);
        gl_FragColor = vec4(col * fade, 1.0);
      }`
  });
  const floor = new T.Mesh(new T.PlaneGeometry(400, 400), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -3;
  scene.add(floor);

  // ---------- central gyroscope assembly ----------
  const core = new T.Group();
  scene.add(core);
  const parts = []; // { obj, dir } for the click "explode"
  function part(obj, dir) { core.add(obj); parts.push({ obj, dir: new T.Vector3(...dir) }); return obj; }

  const ico = part(edges(new T.IcosahedronGeometry(2.1, 1), BLUE, 0.85, 1), [0, 0, 0]);
  const cube = part(edges(new T.BoxGeometry(1.7, 1.7, 1.7), ORANGE, 0.95), [0, 0, 0]);
  const innerOct = part(edges(new T.OctahedronGeometry(0.75), BLUE, 1), [0, 0, 0]);
  const rings = [];
  [[3.0, [0, 1.6, 0]], [3.4, [1.6, 0, 0]], [3.8, [0, 0, 1.6]]].forEach(([r, dir], i) => {
    const g = new T.Group();
    g.add(circle(r, BLUE, 0.75));
    g.add(dashedCircle(r + 0.18, BLUE_DIM, 0.6));
    // small "node" riding each ring
    const node = edges(new T.OctahedronGeometry(0.14), ORANGE, 1);
    node.position.x = r;
    g.add(node);
    g.rotation.set(i === 0 ? Math.PI / 2 : 0.4 * i, i === 1 ? Math.PI / 2 : 0.3, 0);
    part(g, dir);
    rings.push(g);
  });
  // Scanner ring that sweeps up and down the assembly
  const scan = circle(2.6, ORANGE, 0.8);
  scan.rotation.x = Math.PI / 2;
  core.add(scan);

  // Dimension annotations (static, facing the viewer)
  const dims = new T.Group();
  core.add(dims);
  dims.add(segs([[-2.1, -2.9, 0], [2.1, -2.9, 0], [-2.1, -3.05, 0], [-2.1, -2.75, 0], [2.1, -3.05, 0], [2.1, -2.75, 0]]));
  const dimLbl = label("Ø 4.20", "#ff9a3c", 0.42); dimLbl.position.set(0, -3.3, 0); dims.add(dimLbl);
  dims.add(segs([[4.3, -2.1, 0], [4.3, 2.1, 0], [4.15, -2.1, 0], [4.45, -2.1, 0], [4.15, 2.1, 0], [4.45, 2.1, 0]]));
  const hLbl = label("H 4.20", "#ff9a3c", 0.42); hLbl.position.set(5.0, 0, 0); dims.add(hLbl);
  const title = label("APP-SHELF  ·  ASSY 01  ·  REV A", "#9cc8ff", 0.36); title.position.set(0, 4.5, 0); dims.add(title);

  // Hit target for the core
  const coreHit = new T.Mesh(new T.SphereGeometry(3.2, 12, 12), new T.MeshBasicMaterial({ visible: false }));
  core.add(coreHit);

  // ---------- platform models floating around ----------
  function phone() {
    const g = new T.Group();
    g.add(edges(new T.BoxGeometry(1.0, 2.0, 0.14)));
    const scr = edges(new T.PlaneGeometry(0.84, 1.66), BLUE, 0.6); scr.position.z = 0.08; g.add(scr);
    const cam = circle(0.05, ORANGE, 1, 24); cam.position.set(0, 0.9, 0.08); g.add(cam);
    return g;
  }
  function laptop() {
    const g = new T.Group();
    const base = edges(new T.BoxGeometry(2.4, 0.1, 1.6)); g.add(base);
    const kb = edges(new T.PlaneGeometry(2.0, 0.8), BLUE, 0.45); kb.rotation.x = -Math.PI / 2; kb.position.set(0, 0.06, 0.15); g.add(kb);
    const lid = new T.Group();
    lid.add(edges(new T.BoxGeometry(2.4, 1.55, 0.07)));
    const scr = edges(new T.PlaneGeometry(2.15, 1.3), ORANGE, 0.55); scr.position.z = 0.04; lid.add(scr);
    lid.position.set(0, 0.75, -0.8); lid.rotation.x = -0.25; g.add(lid);
    return g;
  }
  function browser() {
    const g = new T.Group();
    g.add(edges(new T.BoxGeometry(2.6, 1.7, 0.06)));
    g.add(segs([[-1.3, 0.55, 0.04], [1.3, 0.55, 0.04]], BLUE, 0.8));
    [-1.1, -0.92, -0.74].forEach(x => { const d = circle(0.055, ORANGE, 1, 20); d.position.set(x, 0.7, 0.04); g.add(d); });
    const bar = edges(new T.PlaneGeometry(1.3, 0.14), BLUE, 0.6); bar.position.set(0.25, 0.7, 0.04); g.add(bar);
    [[-0.6, 0.1, 1.0, 0.5], [0.6, 0.1, 1.0, 0.5], [0, -0.45, 2.2, 0.35]].forEach(([x, y, w, h]) => {
      const b = edges(new T.PlaneGeometry(w, h), BLUE, 0.45); b.position.set(x, y, 0.04); g.add(b);
    });
    return g;
  }
  function gear() {
    const s = new T.Shape();
    const teeth = 12, rO = 1.0, rI = 0.82;
    for (let i = 0; i < teeth * 2; i++) {
      const r = i % 2 ? rI : rO;
      const a0 = (i / (teeth * 2)) * Math.PI * 2, a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
      const p0 = [Math.cos(a0) * r, Math.sin(a0) * r], p1 = [Math.cos(a1) * r, Math.sin(a1) * r];
      if (i === 0) s.moveTo(...p0); else s.lineTo(...p0);
      s.lineTo(...p1);
    }
    const hole = new T.Path(); hole.absarc(0, 0, 0.32, 0, Math.PI * 2, true); s.holes.push(hole);
    const geo = new T.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: false, curveSegments: 24 });
    geo.center();
    const g = new T.Group();
    g.add(edges(geo, BLUE, 0.9, 20));
    const ring = dashedCircle(0.6, ORANGE, 0.8); g.add(ring);
    return g;
  }
  function gamepad() {
    const s = new T.Shape();
    s.moveTo(-0.7, 0.45);
    s.lineTo(0.7, 0.45);
    s.absarc(0.8, -0.05, 0.5, Math.PI / 2, -Math.PI / 2.2, true);
    s.lineTo(0.35, -0.35);
    s.lineTo(-0.35, -0.35);
    s.absarc(-0.8, -0.05, 0.5, -Math.PI + Math.PI / 2.2 - Math.PI, -Math.PI * 1.5, true);
    s.lineTo(-0.7, 0.45);
    const geo = new T.ExtrudeGeometry(s, { depth: 0.28, bevelEnabled: false, curveSegments: 20 });
    geo.center();
    const g = new T.Group();
    g.add(edges(geo, BLUE, 0.9, 25));
    g.add(segs([[-0.95, 0, 0.16], [-0.6, 0, 0.16], [-0.775, -0.175, 0.16], [-0.775, 0.175, 0.16]], ORANGE, 1));
    [[0.7, 0.13], [0.9, -0.03], [0.5, -0.03], [0.7, -0.19]].forEach(([x, y]) => { const b = circle(0.075, ORANGE, 1, 20); b.position.set(x, y, 0.16); g.add(b); });
    return g;
  }

  const sats = [];
  function addSat(model, pos, text, scale = 1, side = 1) {
    const g = new T.Group();
    g.position.set(...pos);
    const spin = new T.Group();
    spin.add(model);
    spin.scale.setScalar(scale);
    g.add(spin);
    // leader line + label (blueprint callout)
    const lx = side * 1.9 * scale, ly = 1.5 * scale;
    g.add(segs([[side * 0.7 * scale, 0.6 * scale, 0], [lx, ly, 0], [lx, ly, 0], [lx + side * 0.9, ly, 0]], ORANGE, 0.85));
    const l = label(text, "#ff9a3c", 0.6);
    l.center.set(side > 0 ? 0 : 1, 0.5);
    l.position.set(lx + side * 0.95, ly, 0);
    g.add(l);
    const hit = new T.Mesh(new T.SphereGeometry(1.4 * scale, 10, 10), new T.MeshBasicMaterial({ visible: false }));
    g.add(hit);
    const mats = [];
    model.traverse(o => { if (o.material && o.material.color) mats.push({ m: o.material, base: o.material.color.clone() }); });
    scene.add(g);
    const s = { g, spin, hit, mats, base: g.position.clone(), phase: Math.random() * 6.28, rs: 0.15 + Math.random() * 0.2, hover: 0, boost: 0, scale };
    sats.push(s);
    return s;
  }
  addSat(phone(), [-11, 3.2, -7], "FIG.2  MOBILE", 1.1, -1);
  addSat(laptop(), [17, 0.4, -10], "FIG.3  DESKTOP", 1.1, 1);
  addSat(browser(), [-14, -0.8, -13], "FIG.4  WEB", 1.2, -1);
  addSat(gear(), [17, 8.5, -16], "FIG.5  UTILITIES", 1.4, 1);
  addSat(gamepad(), [-10.5, -1.6, 1], "FIG.6  GAMES", 1.1, -1);
  if (!small) {
    addSat(edges(new T.DodecahedronGeometry(1), BLUE, 0.7), [-21, 9, -26], "FIG.7  OTHER", 1.6, -1);
    addSat(edges(new T.TorusKnotGeometry(0.8, 0.22, 64, 8, 2, 3), BLUE_DIM, 0.5, 30), [22, 9, -30], "FIG.8  R&D", 1.6, 1);
  }

  // ---------- dust particles ----------
  const COUNT = small ? 450 : 1400;
  const pGeo = new T.BufferGeometry();
  const pPos = new Float32Array(COUNT * 3), pSpd = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    pPos[i * 3] = (Math.random() - 0.5) * 70;
    pPos[i * 3 + 1] = Math.random() * 24 - 3;
    pPos[i * 3 + 2] = -Math.random() * 50 + 3;
    pSpd[i] = 0.1 + Math.random() * 0.35;
  }
  pGeo.setAttribute("position", new T.BufferAttribute(pPos, 3));
  const dotC = document.createElement("canvas"); dotC.width = dotC.height = 32;
  const dctx = dotC.getContext("2d"); const grd = dctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, "rgba(255,255,255,1)"); grd.addColorStop(0.35, "rgba(255,255,255,.6)"); grd.addColorStop(1, "rgba(255,255,255,0)");
  dctx.fillStyle = grd; dctx.fillRect(0, 0, 32, 32);
  const dust = new T.Points(pGeo, new T.PointsMaterial({ color: BLUE, map: new T.CanvasTexture(dotC), size: small ? 0.12 : 0.1, transparent: true, opacity: 0.8, depthWrite: false, blending: T.AdditiveBlending }));
  scene.add(dust);

  // ---------- post-processing (bloom glow) ----------
  let composer = null, bloom = null;
  function setupBloom() {
    if (!useBloom || !T.EffectComposer || !T.UnrealBloomPass) { composer = null; return; }
    composer = new T.EffectComposer(renderer);
    composer.addPass(new T.RenderPass(scene, camera));
    bloom = new T.UnrealBloomPass(new T.Vector2(innerWidth / 2, innerHeight / 2), 0.85, 0.45, 0.3);
    composer.addPass(bloom);
    composer.setSize(innerWidth, innerHeight);
  }
  setupBloom();

  // ---------- layout: keep the core beside the text on wide screens ----------
  function layout() {
    const w = innerWidth;
    core.position.set(w > 1000 ? 5.2 : w > 700 ? 3.5 : 0.6, w > 700 ? 1.6 : 6.2, w > 700 ? 0 : -6);
    core.scale.setScalar(w > 700 ? 1 : 0.75);
  }
  layout();

  // ---------- HUD (coordinates readout + hint) ----------
  const hud = document.createElement("div");
  hud.className = "bg3d-hud";
  hud.innerHTML = `<span id="hud-xy">X +0.000  Y +0.000</span><span class="hud-sep">·</span><span id="hud-fps">-- FPS</span><span class="hud-hint">${small ? "Tap the grid · tap a model" : "Move to look around · click the grid · click a model"}</span>`;
  document.body.appendChild(hud);
  const hudXY = hud.querySelector("#hud-xy"), hudFps = hud.querySelector("#hud-fps");

  // ---------- interaction ----------
  const pointer = new T.Vector2(0, 0), pointerSmooth = new T.Vector2(0, 0);
  const ray = new T.Raycaster();
  let hovered = null, explode = 0, explodeT = -1, scrollP = 0;
  const isUI = (el) => el && el.closest && el.closest("a,button,input,textarea,select,label,.card,.panel,.look-picker,.bg3d-hud,.site-header");
  const fmt = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(3);

  function onMove(x, y, target) {
    pointer.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
    hudXY.textContent = `X ${fmt(pointer.x)}  Y ${fmt(pointer.y)}`;
    if (!isUI(target)) {
      ray.setFromCamera(pointer, camera);
      const hit = ray.intersectObjects(sats.map(s => s.hit).concat(coreHit))[0];
      hovered = hit ? (hit.object === coreHit ? "core" : sats.find(s => s.hit === hit.object)) : null;
      document.documentElement.classList.toggle("bg3d-pointer", !!hovered);
    } else { hovered = null; document.documentElement.classList.remove("bg3d-pointer"); }
  }
  addEventListener("pointermove", e => onMove(e.clientX, e.clientY, e.target), { passive: true });
  addEventListener("click", e => {
    if (isUI(e.target)) return;
    onMove(e.clientX, e.clientY, e.target);
    ray.setFromCamera(pointer, camera);
    if (hovered === "core") { explodeT = 0; }
    else if (hovered) { hovered.boost = 1; }
    const f = ray.intersectObject(floor)[0];
    if (f) {
      pulses[pulseIdx].set(f.point.x, f.point.z, floorMat.uniforms.uTime.value, 0);
      pulseIdx = (pulseIdx + 1) % pulses.length;
    }
  });
  addEventListener("scroll", () => {
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    scrollP = Math.min(1, scrollY / max);
  }, { passive: true });
  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    if (composer) composer.setSize(innerWidth, innerHeight);
    layout();
  });

  // ---------- animation loop ----------
  const clock = new T.Clock();
  let running = true, frames = 0, fpsTime = 0, perfChecked = false, slowFrames = 0, t = 0;
  document.addEventListener("visibilitychange", () => { running = !document.hidden; if (running) { clock.getDelta(); loop(); } });
  const speed = reduceMotion ? 0.15 : 1;
  const tmpC = new T.Color();

  function loop() {
    if (!running) return;
    requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    t += dt * speed;
    floorMat.uniforms.uTime.value += dt;

    // FPS readout + automatic quality drop on slow devices
    frames++; fpsTime += dt;
    if (fpsTime > 0.5) {
      const fps = frames / fpsTime;
      hudFps.textContent = Math.round(fps) + " FPS";
      if (!perfChecked && floorMat.uniforms.uTime.value > 2.5) {
        if (fps < 35) slowFrames++;
        if (slowFrames >= 2) {
          perfChecked = true;
          if (composer) { useBloom = false; composer = null; renderer.setPixelRatio(1); }
          else if (pixelRatio > 1) { pixelRatio = 1; renderer.setPixelRatio(1); }
        }
        if (floorMat.uniforms.uTime.value > 8) perfChecked = true;
      }
      frames = 0; fpsTime = 0;
    }

    // camera: pointer parallax + scroll travel
    pointerSmooth.lerp(pointer, 1 - Math.pow(0.001, dt));
    const camTarget = new T.Vector3(pointerSmooth.x * 2.2, 3.2 + pointerSmooth.y * 1.2 - scrollP * 4.5, 14 - scrollP * 4);
    camera.position.lerp(camTarget, 1 - Math.pow(0.02, dt));
    camera.lookAt(core.position.x * 0.45, 1.2 - scrollP * 3, 0);

    // core assembly
    if (explodeT >= 0) { explodeT += dt; explode = Math.sin(Math.min(explodeT / 1.6, 1) * Math.PI); if (explodeT > 1.6) { explodeT = -1; explode = 0; } }
    const coreHover = hovered === "core" ? 1 : 0;
    core.userData.h = (core.userData.h || 0) + (coreHover - (core.userData.h || 0)) * Math.min(1, dt * 6);
    const h = core.userData.h;
    ico.rotation.set(t * 0.12 + pointerSmooth.y * 0.3, t * 0.18 + pointerSmooth.x * 0.4 + scrollP * 3, 0);
    cube.rotation.set(-t * 0.3, -t * 0.22, t * 0.1);
    innerOct.rotation.set(t * 0.8, t * 0.6, 0);
    rings[0].rotation.z = t * 0.5; rings[1].rotation.z = -t * 0.4; rings[2].rotation.z = t * 0.3;
    rings.forEach((r, i) => { r.rotation.y += dt * speed * (0.05 + i * 0.03) * (1 + h * 3); });
    parts.forEach(p => p.obj.position.copy(p.dir).multiplyScalar(explode * 1.2));
    cube.scale.setScalar(1 + explode * 0.5 + h * 0.08);
    ico.scale.setScalar(1 + explode * 0.25);
    scan.position.y = Math.sin(t * 1.2) * 2.0;
    scan.scale.setScalar(Math.sqrt(Math.max(0.05, 1 - Math.pow(scan.position.y / 2.25, 2))) * 0.95);
    ico.material.color.copy(BLUE).lerp(ORANGE, h * 0.6);
    dims.rotation.y = pointerSmooth.x * 0.15;

    // satellites: bob, spin, hover highlight
    sats.forEach(s => {
      const target = hovered === s ? 1 : 0;
      s.hover += (target - s.hover) * Math.min(1, dt * 8);
      s.boost = Math.max(0, s.boost - dt * 0.6);
      s.g.position.y = s.base.y + Math.sin(t * 0.8 + s.phase) * 0.35;
      s.spin.rotation.y += dt * speed * (s.rs + s.boost * 9 + s.hover * 0.6);
      s.spin.rotation.x = Math.sin(t * 0.5 + s.phase) * 0.25;
      s.spin.scale.setScalar(s.scale * (1 + s.hover * 0.15 + s.boost * 0.1));
      s.mats.forEach(({ m, base }) => m.color.copy(base).lerp(ORANGE, s.hover * 0.85));
    });

    // dust drifts upward and wraps around
    const pa = pGeo.attributes.position.array;
    for (let i = 0; i < COUNT; i++) {
      pa[i * 3 + 1] += pSpd[i] * dt * speed;
      if (pa[i * 3 + 1] > 21) pa[i * 3 + 1] = -3;
    }
    pGeo.attributes.position.needsUpdate = true;

    if (composer) composer.render(); else renderer.render(scene, camera);
  }
  loop();
})();
