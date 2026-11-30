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
    const l = new T.LineSegments(new T.EdgesGeometry(geom, angle), lineMat(color, opacity));
    l.userData.src = geom;
    return l;
  }
  // Holographic glass: faint surface, bright rim (fresnel) and moving scan lines
  const holoU = { uTime: { value: 0 } };
  function holoMat(color, strength = 0.5) {
    return new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
      uniforms: { uTime: holoU.uTime, uColor: { value: color.clone() }, uStr: { value: strength } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vY = wp.y; vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `uniform float uTime; uniform vec3 uColor; uniform float uStr; varying vec3 vN; varying vec3 vV; varying float vY;
        void main() {
          float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
          float scan = 0.6 + 0.4 * sin(vY * 26.0 - uTime * 3.0);
          float a = (0.05 + f * 0.8) * uStr * scan;
          gl_FragColor = vec4(uColor * a, 1.0);
        }`
    });
  }
  const holo = (geom, color = BLUE, str = 0.5) => new T.Mesh(geom, holoMat(color, str));
  // Light beam from a floor pedestal up to a model
  function beamMat(color) {
    return new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
      uniforms: { uTime: holoU.uTime, uColor: { value: color.clone() }, uStr: { value: 0.5 } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: `uniform float uTime; uniform vec3 uColor; uniform float uStr; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() {
          float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.4);
          float bands = 0.65 + 0.35 * sin(vUv.y * 38.0 - uTime * 5.0);
          float a = pow(1.0 - vUv.y, 1.6) * (0.15 + 0.85 * f) * bands * uStr;
          gl_FragColor = vec4(uColor * a, 1.0);
        }`
    });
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
    uniforms: { uTime: { value: 0 }, uColor: { value: BLUE_DIM.clone() }, uAccent: { value: ORANGE.clone() }, uPulses: { value: pulses },
      uMouse: { value: new T.Vector3(0, 0, 0) }, uReveal: { value: 0 }, uOrigin: { value: new T.Vector2(4, 0) } },
    vertexShader: `
      varying vec3 vW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uColor; uniform vec3 uAccent; uniform vec4 uPulses[4];
      uniform vec3 uMouse; uniform float uReveal; uniform vec2 uOrigin;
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
        float md = length(vP - uMouse.xy);
        float mg = exp(-md * md / 9.0) * uMouse.z;
        col += (vec3(0.55, 0.8, 1.0) * l * 2.2 + vec3(0.03, 0.06, 0.12)) * mg;
        float rd = length(vP - uOrigin);
        float rv = smoothstep(uReveal, uReveal - 10.0, rd);
        float edge = smoothstep(1.6, 0.0, abs(rd - uReveal)) * (1.0 - step(150.0, uReveal));
        gl_FragColor = vec4((col * rv + uAccent * edge * 0.9) * fade, 1.0);
      }`
  });
  const floor = new T.Mesh(new T.PlaneGeometry(400, 400), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -3;
  scene.add(floor);

  // ---------- line builder: many small details in ONE draw call ----------
  const ticks = []; // per-frame animation hooks: fn(dt, t)
  class LB {
    constructor(map) { this.p = []; this.m = map || ((x, y, z) => [x, y, z]); }
    seg(a, b) { const A = this.m(...a), B = this.m(...b); this.p.push(...A, ...B); return this; }
    poly(pts, closed = true) { for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) this.seg(pts[i], pts[(i + 1) % pts.length]); return this; }
    rect(x, y, w, h, z = 0) { return this.poly([[x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]]); }
    rrect(x, y, w, h, r, z = 0, seg = 5) {
      const pts = [], cs = [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, 1], [-w / 2 + r, -h / 2 + r, 2], [w / 2 - r, -h / 2 + r, 3]];
      cs.forEach(([cx, cy, q]) => { for (let i = 0; i <= seg; i++) { const a = (q + i / seg) * Math.PI / 2; pts.push([x + cx + Math.cos(a) * r, y + cy + Math.sin(a) * r, z]); } });
      return this.poly(pts);
    }
    circ(x, y, r, z = 0, seg = 24, a0 = 0, a1 = Math.PI * 2) {
      const pts = []; const full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6;
      for (let i = 0; i <= seg; i++) { const a = a0 + (a1 - a0) * i / seg; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r, z]); }
      return this.poly(full ? pts.slice(0, -1) : pts, full);
    }
    lines(x, y, z, widths, gap) { widths.forEach((w, i) => this.seg([x, y - i * gap, z], [x + w, y - i * gap, z])); return this; }
    build(color = BLUE, opacity = 0.9) {
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
      return new T.LineSegments(g, lineMat(color, opacity));
    }
  }
  function roundedSlab(w, h, r, d) {
    const s = new T.Shape(); const x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    const g = new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 6 }); g.center(); return g;
  }

  // ---------- central gyroscope assembly ----------
  const core = new T.Group();
  scene.add(core);
  const parts = []; // { obj, dir } for the click "explode"
  function part(obj, dir) { core.add(obj); parts.push({ obj, dir: new T.Vector3(...dir) }); return obj; }

  const ico = part(edges(new T.IcosahedronGeometry(2.1, 1), BLUE, 0.85, 1), [0, 0, 0]);
  ico.add(holo(new T.IcosahedronGeometry(2.08, 3), BLUE, 0.4));
  const cube = part(new T.Group(), [0, 0, 0]);
  cube.add(edges(new T.BoxGeometry(1.7, 1.7, 1.7), ORANGE, 0.95));
  cube.add(holo(new T.BoxGeometry(1.7, 1.7, 1.7), ORANGE, 0.3));
  { // cube details: corner brackets + inner dashed cube + face crosses
    const lb = new LB(), s = 0.85, k = 0.22;
    [-1, 1].forEach(sx => [-1, 1].forEach(sy => [-1, 1].forEach(sz => {
      const c = [sx * s * 1.12, sy * s * 1.12, sz * s * 1.12];
      lb.seg(c, [c[0] - sx * k, c[1], c[2]]).seg(c, [c[0], c[1] - sy * k, c[2]]).seg(c, [c[0], c[1], c[2] - sz * k]);
    })));
    [[0, 0, s], [0, 0, -s]].forEach(([x, y, z]) => { lb.seg([-0.25, 0, z], [0.25, 0, z]).seg([0, -0.25, z], [0, 0.25, z]); lb.circ(0, 0, 0.18, z, 20); });
    cube.add(lb.build(ORANGE, 0.75));
    const inner = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(1.25, 1.25, 1.25)), new T.LineDashedMaterial({ color: BLUE, dashSize: 0.08, gapSize: 0.06, transparent: true, opacity: 0.7 }));
    inner.computeLineDistances(); cube.add(inner);
  }
  // CPU chip at the heart (spins inside the cube)
  const innerOct = part(new T.Group(), [0, 0, 0]);
  {
    const lb = new LB();
    [0.06, -0.06].forEach(z => { lb.rect(0, 0, 0.8, 0.8, z); });
    [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]].forEach(([x, y]) => lb.seg([x, y, 0.06], [x, y, -0.06]));
    lb.rect(0, 0, 0.46, 0.46, 0.07).rect(0, 0, 0.3, 0.3, 0.075);
    for (let i = 0; i < 7; i++) {
      const o = -0.3 + i * 0.1;
      lb.seg([o, 0.4, 0], [o, 0.56, 0]).seg([o, -0.4, 0], [o, -0.56, 0]).seg([0.4, o, 0], [0.56, o, 0]).seg([-0.4, o, 0], [-0.56, o, 0]);
    }
    for (let i = 0; i < 4; i++) lb.seg([-0.12 + i * 0.08, -0.12, 0.08], [-0.12 + i * 0.08, 0.12, 0.08]);
    innerOct.add(lb.build(BLUE, 1));
    innerOct.add(edges(new T.OctahedronGeometry(0.22), ORANGE, 1));
    const heart = holo(new T.SphereGeometry(0.34, 24, 16), ORANGE, 1.4); innerOct.add(heart);
    ticks.push((dt, tt) => heart.scale.setScalar(1 + Math.sin(tt * 3) * 0.12));
  }
  // Coordinate axes with arrowheads and X / Y / Z tags
  {
    const lb = new LB(), L = 2.9, a = 0.12;
    lb.seg([-L, 0, 0], [L, 0, 0]).seg([L, 0, 0], [L - a, a * 0.6, 0]).seg([L, 0, 0], [L - a, -a * 0.6, 0]);
    lb.seg([0, -L, 0], [0, L, 0]).seg([0, L, 0], [a * 0.6, L - a, 0]).seg([0, L, 0], [-a * 0.6, L - a, 0]);
    lb.seg([0, 0, -L], [0, 0, L]).seg([0, 0, L], [a * 0.6, 0, L - a]).seg([0, 0, L], [-a * 0.6, 0, L - a]);
    for (let i = -5; i <= 5; i++) if (i) { const v = i * 0.5; lb.seg([v, -0.05, 0], [v, 0.05, 0]).seg([-0.05, v, 0], [0.05, v, 0]); }
    const axes = lb.build(BLUE_DIM, 0.55); part(axes, [0, 0, 0]);
    [["X", [L + 0.25, 0, 0]], ["Y", [0, L + 0.25, 0]], ["Z", [0, 0, L + 0.25]]].forEach(([t, p]) => { const s = label(t, "#9cc8ff", 0.3); s.position.set(...p); axes.add(s); });
  }
  const rings = [];
  [[3.0, [0, 1.6, 0]], [3.4, [1.6, 0, 0]], [3.8, [0, 0, 1.6]]].forEach(([r, dir], i) => {
    const g = new T.Group();
    g.add(circle(r, BLUE, 0.75));
    g.add(dashedCircle(r + 0.18, BLUE_DIM, 0.6));
    // degree ticks around the ring (long tick every 30°)
    const lb = new LB();
    for (let d = 0; d < 360; d += 5) {
      const a = d * Math.PI / 180, len = d % 30 === 0 ? 0.22 : 0.09;
      lb.seg([Math.cos(a) * (r - 0.04), Math.sin(a) * (r - 0.04), 0], [Math.cos(a) * (r - 0.04 - len), Math.sin(a) * (r - 0.04 - len), 0]);
    }
    g.add(lb.build(BLUE, 0.6));
    // node riding the ring, with a little bracket
    const node = new T.Group();
    node.add(edges(new T.OctahedronGeometry(0.14), ORANGE, 1));
    node.add(new LB().rect(0, 0, 0.42, 0.42, 0).build(ORANGE, 0.6));
    node.position.x = r; g.add(node);
    // data stream: bright packets racing around the ring
    const n = 18, pts = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { const a = (k < 9 ? k * 0.06 : Math.PI + (k - 9) * 0.06); pts[k * 3] = Math.cos(a) * (r + 0.09); pts[k * 3 + 1] = Math.sin(a) * (r + 0.09); }
    const pg = new T.BufferGeometry(); pg.setAttribute("position", new T.BufferAttribute(pts, 3));
    const stream = new T.Points(pg, new T.PointsMaterial({ color: i === 1 ? ORANGE : BLUE, size: 0.09, transparent: true, opacity: 0.95, depthWrite: false, blending: T.AdditiveBlending }));
    g.add(stream);
    ticks.push((dt) => { stream.rotation.z += dt * (1.2 + i * 0.4) * (i % 2 ? -1 : 1); });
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
    const g = new T.Group(), zf = 0.066, zb = -0.066;
    g.add(edges(roundedSlab(1.0, 2.0, 0.16, 0.12), BLUE, 0.9, 30));
    const b = new LB(), o = new LB();
    b.rrect(0, 0, 0.88, 1.86, 0.11, zf);                        // screen
    o.rrect(0, 0.84, 0.26, 0.07, 0.035, zf, 3);                 // dynamic island
    b.lines(-0.36, 0.72, zf, [0.18], 0); b.rect(0.3, 0.72, 0.1, 0.04, zf); // status bar
    for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) b.rrect(-0.3 + c * 0.2, 0.5 - r * 0.24, 0.13, 0.13, 0.035, zf, 2); // app icons
    o.rrect(-0.3, 0.5, 0.13, 0.13, 0.035, zf, 2);                // one highlighted app
    b.rrect(0, -0.7, 0.8, 0.2, 0.06, zf, 3);                     // dock
    for (let c = 0; c < 4; c++) b.rrect(-0.27 + c * 0.18, -0.7, 0.11, 0.11, 0.03, zf, 2);
    b.seg([-0.15, -0.88, zf], [0.15, -0.88, zf]);               // home bar
    b.seg([0.5, 0.55, 0.03], [0.5, 0.35, 0.03]).seg([-0.5, 0.6, 0.03], [-0.5, 0.48, 0.03]).seg([-0.5, 0.4, 0.03], [-0.5, 0.25, 0.03]); // buttons
    b.rrect(-0.2, 0.7, 0.46, 0.46, 0.1, zb, 3);                  // camera bump (back)
    [[-0.3, 0.8], [-0.1, 0.8], [-0.3, 0.6]].forEach(([x, y]) => { o.circ(x, y, 0.075, zb - 0.01, 18); b.circ(x, y, 0.04, zb - 0.02, 12); });
    b.circ(-0.1, 0.6, 0.025, zb, 8);
    g.add(b.build(BLUE, 0.7)); g.add(o.build(ORANGE, 0.9));
    return g;
  }
  function laptop() {
    const g = new T.Group();
    g.add(edges(roundedSlab(2.4, 1.6, 0.08, 0.1), BLUE, 0.9, 30).rotateX(-Math.PI / 2));
    const kb = new LB((x, y, z) => [x, 0.055 + z, -y]), o = new LB((x, y, z) => [x, 0.055 + z, -y]);
    for (let r = 0; r < 5; r++) for (let c = 0; c < 13; c++) kb.rect(-0.9 + c * 0.15, 0.55 - r * 0.15, 0.12, 0.12);
    kb.rect(0, -0.2, 0.84, 0.12);                                // spacebar
    kb.rrect(0, -0.5, 0.7, 0.36, 0.04);                          // trackpad
    o.rect(0.84, -0.2, 0.12, 0.12).rect(-0.84, 0.55, 0.12, 0.12); // accent keys
    g.add(kb.build(BLUE, 0.45)); g.add(o.build(ORANGE, 0.8));
    const side = new LB();
    [-0.3, -0.1, 0.15].forEach(z => side.poly([[1.2, -0.02, z], [1.2, -0.02, z + 0.12], [1.2, 0.03, z + 0.12], [1.2, 0.03, z]]));
    g.add(side.build(BLUE, 0.6));
    const lid = new T.Group();
    lid.add(edges(roundedSlab(2.4, 1.55, 0.06, 0.06), BLUE, 0.9, 30));
    const s = new LB(), so = new LB(), z = 0.035;
    s.rect(0, 0, 2.2, 1.35, z);                                  // bezel
    so.circ(0, 0.72, 0.02, z, 8);                               // webcam
    s.rect(0, 0.04, 1.9, 1.08, z);                               // window
    s.seg([-0.95, 0.5, z], [0.95, 0.5, z]);                      // title bar
    [-0.88, -0.82, -0.76].forEach(x => so.circ(x, 0.54, 0.018, z, 8));
    s.seg([-0.5, 0.5, z], [-0.5, -0.5, z]);                      // sidebar
    for (let i = 0; i < 6; i++) s.seg([-0.88, 0.38 - i * 0.13, z], [-0.62, 0.38 - i * 0.13, z]);
    const code = [0.6, 0.9, 0.5, 1.1, 0.7, 0.35, 0.95, 0.6, 0.8, 0.4];
    code.forEach((w, i) => (i % 3 === 1 ? so : s).seg([-0.4 + (i % 4 === 2 ? 0.12 : 0), 0.4 - i * 0.09, z], [-0.4 + w, 0.4 - i * 0.09, z]));
    lid.add(s.build(BLUE, 0.6)); lid.add(so.build(ORANGE, 0.85));
    lid.position.set(0, 0.75, -0.8); lid.rotation.x = -0.25; g.add(lid);
    return g;
  }
  function browser() {
    const g = new T.Group(), z = 0.04;
    g.add(edges(roundedSlab(2.6, 1.7, 0.08, 0.06), BLUE, 0.9, 30));
    const b = new LB(), o = new LB();
    // tabs
    [[-0.9, true], [-0.35, false], [0.2, false]].forEach(([x, active]) => (active ? o : b).poly([[x - 0.28, 0.66, z], [x - 0.22, 0.8, z], [x + 0.22, 0.8, z], [x + 0.28, 0.66, z]], false));
    b.seg([-1.3, 0.66, z], [1.3, 0.66, z]);
    // nav buttons + address bar with padlock
    b.poly([[-1.12, 0.55, z], [-1.18, 0.5, z], [-1.12, 0.45, z]], false).poly([[-1.0, 0.55, z], [-0.94, 0.5, z], [-1.0, 0.45, z]], false);
    b.circ(-0.8, 0.5, 0.045, z, 14, 0.5, Math.PI * 2);
    b.rrect(0.15, 0.5, 1.7, 0.13, 0.06, z, 3);
    o.rect(-0.62, 0.48, 0.06, 0.05, z).circ(-0.62, 0.51, 0.025, z, 8, 0, Math.PI);
    b.lines(-0.52, 0.5, z, [0.7], 0);
    b.seg([-1.3, 0.4, z], [1.3, 0.4, z]);
    // page: nav, hero text, CTA, cards
    b.lines(-1.15, 0.3, z, [0.25], 0); [0.4, 0.6, 0.8, 1.0].forEach(x => b.seg([x, 0.3, z], [x + 0.12, 0.3, z]));
    b.lines(-1.15, 0.14, z, [0.95, 0.75], 0.08);
    b.lines(-1.15, -0.04, z, [0.9, 0.85, 0.6], 0.045);
    o.rrect(-0.95, -0.24, 0.4, 0.1, 0.05, z, 3);
    [-0.85, -0.05, 0.75].forEach(x => { b.rect(x, -0.55, 0.62, 0.3, z); b.lines(x - 0.27, -0.45, z, [0.4, 0.3], 0.07); });
    // image slot + the same image floating out of the page (3D pop-out)
    b.rect(0.65, 0.05, 0.9, 0.5, z);
    const pop = new LB();
    pop.rect(0.65, 0.05, 0.9, 0.5, 0.35);
    pop.circ(0.9, 0.19, 0.06, 0.35, 14);
    pop.poly([[0.22, -0.18, 0.35], [0.45, 0.05, 0.35], [0.6, -0.08, 0.35], [0.82, 0.12, 0.35], [1.08, -0.18, 0.35]], false);
    const dash = new LB();
    [[0.2, -0.2], [1.1, -0.2], [1.1, 0.3], [0.2, 0.3]].forEach(([x, y]) => dash.seg([x, y, z], [x, y, 0.35]));
    g.add(b.build(BLUE, 0.6)); g.add(o.build(ORANGE, 0.9)); g.add(pop.build(ORANGE, 0.8));
    const d = dash.build(ORANGE, 0.5); d.material = new T.LineDashedMaterial({ color: ORANGE, dashSize: 0.04, gapSize: 0.04, transparent: true, opacity: 0.6 }); d.computeLineDistances(); g.add(d);
    return g;
  }
  function gearShape(teeth, rO, rR) {
    const s = new T.Shape(), n = teeth * 4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, r = (i % 4 === 1 || i % 4 === 2) ? rO : rR;
      const p = [Math.cos(a) * r, Math.sin(a) * r];
      i ? s.lineTo(...p) : s.moveTo(...p);
    }
    return s;
  }
  function gearMesh(teeth, rO, rR, depth, spokes) {
    const s = gearShape(teeth, rO, rR);
    const hub = new T.Path(); hub.absarc(0, 0, rR * 0.28, 0, Math.PI * 2, true); s.holes.push(hub);
    // spoke windows
    for (let k = 0; k < spokes; k++) {
      const a0 = (k / spokes) * Math.PI * 2 + 0.22, a1 = ((k + 1) / spokes) * Math.PI * 2 - 0.22;
      const w = new T.Path(); w.absarc(0, 0, rR * 0.78, a0, a1, false); w.absarc(0, 0, rR * 0.42, a1, a0, true); s.holes.push(w);
    }
    const geo = new T.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 }); geo.center();
    const g = new T.Group(); g.add(edges(geo, BLUE, 0.9, 20));
    const d = new LB(); d.circ(0, 0, rR * 0.9, depth / 2 + 0.005, 40);
    const hex = []; for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; hex.push([Math.cos(a) * rR * 0.2, Math.sin(a) * rR * 0.2, depth / 2 + 0.01]); }
    d.poly(hex);
    g.add(d.build(ORANGE, 0.8));
    return g;
  }
  function gear() {
    const g = new T.Group();
    const big = gearMesh(16, 1.0, 0.88, 0.3, 5); g.add(big);
    const small = gearMesh(10, 0.64, 0.52, 0.3, 4); small.position.set(1.5, 0.05, 0); g.add(small);
    const axle = new LB(); axle.seg([0, 0, -0.4], [0, 0, 0.4]).seg([1.5, 0.05, -0.4], [1.5, 0.05, 0.4]);
    axle.circ(0, 0, 1.25, 0, 64, 0.2, 1.4); // motion arc
    g.add(axle.build(ORANGE, 0.6));
    ticks.push((dt) => { big.rotation.z += dt * 0.5; small.rotation.z -= dt * 0.5 * 16 / 10; });
    return g;
  }
  function gamepad() {
    const s = new T.Shape();
    s.moveTo(-0.55, 0.45); s.lineTo(0.55, 0.45);
    s.bezierCurveTo(1.05, 0.5, 1.35, 0.1, 1.3, -0.45);
    s.bezierCurveTo(1.25, -0.8, 0.95, -0.85, 0.8, -0.6);
    s.bezierCurveTo(0.6, -0.3, 0.35, -0.25, 0, -0.25);
    s.bezierCurveTo(-0.35, -0.25, -0.6, -0.3, -0.8, -0.6);
    s.bezierCurveTo(-0.95, -0.85, -1.25, -0.8, -1.3, -0.45);
    s.bezierCurveTo(-1.35, 0.1, -1.05, 0.5, -0.55, 0.45);
    const geo = new T.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: false, curveSegments: 18 }); geo.center();
    const g = new T.Group(); g.add(edges(geo, BLUE, 0.9, 30));
    const z = 0.16, b = new LB(), o = new LB();
    // d-pad (raised cross)
    const cross = (zz) => [[-0.86, 0.12], [-0.78, 0.12], [-0.78, 0.2], [-0.7, 0.2], [-0.7, 0.12], [-0.62, 0.12], [-0.62, 0.04], [-0.7, 0.04], [-0.7, -0.04], [-0.78, -0.04], [-0.78, 0.04], [-0.86, 0.04]].map(([x, y]) => [x, y, zz]);
    b.poly(cross(z)); o.poly(cross(z + 0.06));
    // face buttons (raised)
    [[0.74, 0.2], [0.86, 0.08], [0.62, 0.08], [0.74, -0.04]].forEach(([x, y]) => { b.circ(x, y, 0.055, z, 16); o.circ(x, y, 0.05, z + 0.05, 16); });
    // thumbsticks: base ring, raised cap and posts
    [[-0.35, -0.08], [0.35, -0.08]].forEach(([x, y]) => {
      b.circ(x, y, 0.17, z, 24); b.circ(x, y, 0.12, z + 0.14, 24); o.circ(x, y, 0.07, z + 0.14, 16);
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; b.seg([x + Math.cos(a) * 0.17, y + Math.sin(a) * 0.17, z], [x + Math.cos(a) * 0.12, y + Math.sin(a) * 0.12, z + 0.14]); }
    });
    // start / select / home
    b.rrect(-0.15, 0.22, 0.12, 0.05, 0.025, z, 2).rrect(0.15, 0.22, 0.12, 0.05, 0.025, z, 2);
    o.circ(0, 0.12, 0.06, z, 16);
    // shoulder bumpers on the top edge
    [-0.75, 0.75].forEach(x => { b.poly([[x - 0.3, 0.47, -0.12], [x + 0.3, 0.47, -0.12], [x + 0.3, 0.47, 0.1], [x - 0.3, 0.47, 0.1]]); b.poly([[x - 0.28, 0.55, -0.08], [x + 0.28, 0.55, -0.08], [x + 0.28, 0.55, 0.06], [x - 0.28, 0.55, 0.06]]); });
    g.add(b.build(BLUE, 0.75)); g.add(o.build(ORANGE, 0.95));
    return g;
  }

  const sats = [];
  function addSat(model, pos, text, scale = 1, side = 1) {
    scale *= 1.35;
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
    const solids = [];
    model.traverse(o => { if (o.userData.src && o.userData.src.type !== "PlaneGeometry") solids.push(o); });
    const holos = solids.map(o => { const h = holo(o.userData.src, BLUE, 0.45); o.add(h); return h; });
    scene.add(g);
    // floor pedestal + light beam
    const ped = new T.Group();
    ped.position.set(pos[0], -2.97, pos[2]);
    const rr = 1.05 * scale;
    const pl = new LB((x, y, z) => [x, z, -y]);
    pl.circ(0, 0, rr, 0, 64).circ(0, 0, rr * 0.72, 0, 48);
    for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; pl.seg([Math.cos(a) * rr, Math.sin(a) * rr, 0], [Math.cos(a) * (rr + 0.15), Math.sin(a) * (rr + 0.15), 0]); }
    ped.add(pl.build(ORANGE, 0.55));
    const beamH = Math.max(0.5, pos[1] + 3 - 0.7 * scale);
    const bm = beamMat(BLUE);
    const beam = new T.Mesh(new T.CylinderGeometry(rr * 0.4, rr * 0.7, beamH, 40, 1, true), bm);
    beam.position.y = beamH / 2;
    beam.geometry.rotateX(Math.PI); // fade toward the model
    ped.add(beam);
    scene.add(ped);
    const s = { g, spin, hit, mats, holos, ped, beam, bm, base: g.position.clone(), phase: Math.random() * 6.28, rs: 0.15 + Math.random() * 0.2, hover: 0, boost: 0, scale };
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

  // Close-up viewer: add ?focus=core or ?focus=1..7 to the page address
  let focus = null;
  { const f = new URLSearchParams(location.search).get("focus"); if (f === "core") focus = "core"; else if (f && sats[+f - 1]) focus = sats[+f - 1]; }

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

  // ---------- data links: core -> every model, with light pulses ----------
  const linkPos = new Float32Array(sats.length * 6);
  const linkGeo = new T.BufferGeometry(); linkGeo.setAttribute("position", new T.BufferAttribute(linkPos, 3));
  const links = new T.LineSegments(linkGeo, lineMat(BLUE, 0.22));
  scene.add(links);
  const PPL = 3, pulsePos = new Float32Array(sats.length * PPL * 3);
  const pulseGeo = new T.BufferGeometry(); pulseGeo.setAttribute("position", new T.BufferAttribute(pulsePos, 3));
  const pulsePts = new T.Points(pulseGeo, new T.PointsMaterial({ color: ORANGE, map: dust.material.map, size: 0.32, transparent: true, opacity: 1, depthWrite: false, blending: T.AdditiveBlending }));
  scene.add(pulsePts);

  // ---------- post-processing (bloom glow) ----------
  let composer = null, bloom = null, finish = null;
  function setupBloom() {
    if (!useBloom || !T.EffectComposer || !T.UnrealBloomPass) { composer = null; return; }
    composer = new T.EffectComposer(renderer);
    composer.addPass(new T.RenderPass(scene, camera));
    bloom = new T.UnrealBloomPass(new T.Vector2(innerWidth / 2, innerHeight / 2), 0.85, 0.45, 0.3);
    composer.addPass(bloom);
    finish = new T.ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
        float rand(vec2 c) { return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
          vec2 d = vUv - 0.5; float r2 = dot(d, d);
          vec2 off = d * r2 * 0.014;
          vec3 c = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
          c *= 1.0 - smoothstep(0.16, 0.7, r2) * 0.6;
          c += (rand(vUv * 917.0 + fract(uTime * 7.0)) - 0.5) * 0.03;
          gl_FragColor = vec4(c, 1.0);
        }`
    });
    composer.addPass(finish);
    composer.setSize(innerWidth, innerHeight);
  }
  setupBloom();

  // ---------- layout: keep the core beside the text on wide screens ----------
  function layout() {
    const w = innerWidth;
    core.position.set(w > 1000 ? 5.2 : w > 700 ? 3.5 : 0.6, w > 700 ? 1.6 : 6.2, w > 700 ? 0 : -6);
    core.userData.base = w > 700 ? 1 : 0.75;
    core.scale.setScalar(core.userData.base);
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
  let hovered = null, explode = 0, explodeT = -1, scrollP = 0, fly = null, mouseGlow = 0;
  const mouseFloor = new T.Vector2(0, 0);
  const isUI = (el) => el && el.closest && el.closest("a,button,input,textarea,select,label,.card,.panel,.look-picker,.bg3d-hud,.site-header");
  const fmt = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(3);

  function onMove(x, y, target) {
    pointer.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
    hudXY.textContent = `X ${fmt(pointer.x)}  Y ${fmt(pointer.y)}`;
    ray.setFromCamera(pointer, camera);
    const fh = ray.intersectObject(floor)[0];
    if (fh) mouseFloor.set(fh.point.x, fh.point.z);
    if (!isUI(target)) {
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
    else if (hovered) { hovered.boost = 1; fly = { s: hovered, t: 0 }; }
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
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const easeOut = (v) => 1 - Math.pow(1 - v, 3);
  const easeInOut = (v) => v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
  const easeBack = (v) => { const c = 1.7; return v <= 0 ? 0 : 1 + (c + 1) * Math.pow(v - 1, 3) + c * Math.pow(v - 1, 2); };
  let introT = (reduceMotion || focus) ? 99 : 0;
  const INTRO = 3.4;
  const camStart = new T.Vector3(-4, 19, 36), camBase = camera.position.clone(), lookBase = new T.Vector3();
  if (introT < INTRO) camera.position.copy(camStart);
  const tmpC = new T.Color();

  function loop() {
    if (!running) return;
    requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    t += dt * speed;
    floorMat.uniforms.uTime.value += dt;
    holoU.uTime.value += dt;
    if (finish) finish.uniforms.uTime.value += dt;
    introT += dt;
    const ip = clamp01(introT / INTRO);
    floorMat.uniforms.uReveal.value = easeOut(clamp01(introT / 2.4)) * 160;
    floorMat.uniforms.uOrigin.value.set(core.position.x, core.position.z);
    mouseGlow += ((introT > INTRO ? 1 : 0) - mouseGlow) * Math.min(1, dt * 3);
    floorMat.uniforms.uMouse.value.set(mouseFloor.x, mouseFloor.y, mouseGlow);

    // FPS readout + automatic quality drop on slow devices
    frames++; fpsTime += dt;
    if (fpsTime > 0.5) {
      const fps = frames / fpsTime;
      hudFps.textContent = Math.round(fps) + " FPS";
      if (!perfChecked && floorMat.uniforms.uTime.value > 2.5) {
        if (fps < 35) slowFrames++;
        if (slowFrames >= 2) {
          perfChecked = true;
          if (composer) { useBloom = false; composer = null; finish = null; renderer.setPixelRatio(1); }
          else if (pixelRatio > 1) { pixelRatio = 1; renderer.setPixelRatio(1); }
        }
        if (floorMat.uniforms.uTime.value > 8) perfChecked = true;
      }
      frames = 0; fpsTime = 0;
    }

    // camera: pointer parallax + scroll travel
    pointerSmooth.lerp(pointer, 1 - Math.pow(0.001, dt));
    if (focus) {
      // close-up mode (?focus=1..6): orbit one model
      const fp = focus === "core" ? core.position : focus.g.position;
      camera.position.set(fp.x + Math.sin(t * 0.3) * 1.5 + pointerSmooth.x * 1.5, fp.y + 0.8 + pointerSmooth.y, fp.z + (focus === "core" ? 9 : 4.5));
      camera.lookAt(fp.x, fp.y, fp.z);
    } else {
    // gentle cinematic drift + mouse parallax + scroll travel
    const camTarget = new T.Vector3(
      pointerSmooth.x * 2.2 + Math.sin(t * 0.07) * 1.4,
      3.2 + pointerSmooth.y * 1.2 - scrollP * 4.5 + Math.sin(t * 0.11) * 0.35,
      14 - scrollP * 4 + Math.sin(t * 0.05) * 0.8);
    lookBase.set(core.position.x * 0.45, 1.2 - scrollP * 3, 0);
    if (ip < 1) camBase.copy(camStart).lerp(camTarget, easeInOut(ip));
    else camBase.lerp(camTarget, 1 - Math.pow(0.02, dt));
    camera.position.copy(camBase);
    const look = lookBase.clone();
    // click a model: fly to it, hold, come back
    if (fly) {
      fly.t += dt;
      const k = fly.t < 1.1 ? easeInOut(fly.t / 1.1) : fly.t < 3.6 ? 1 : 1 - easeInOut(clamp01((fly.t - 3.6) / 1.3));
      const fp = fly.s.g.position;
      const toward = new T.Vector3(fp.x * 0.75, fp.y + 0.9, fp.z + 5.2 * fly.s.scale / 1.35);
      camera.position.lerp(toward, k);
      look.lerp(fp, k);
      if (fly.t > 4.9) fly = null;
    }
    camera.lookAt(look);
    }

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
    core.scale.setScalar((core.userData.base || 1) * Math.max(0.001, easeBack(clamp01((introT - 0.5) / 1.1))));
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
      const k = Math.max(0.001, easeBack(clamp01((introT - 1.1 - sats.indexOf(s) * 0.16) / 0.9)));
      s.spin.scale.setScalar(s.scale * (1 + s.hover * 0.15 + s.boost * 0.1) * k);
      s.ped.scale.setScalar(Math.max(0.001, easeOut(clamp01((introT - 0.9 - sats.indexOf(s) * 0.16) / 0.7))));
      s.bm.uniforms.uStr.value = 0.18 + s.hover * 0.6 + s.boost * 0.4;
      s.holos.forEach(m => { m.material.uniforms.uStr.value = 0.3 + s.hover * 0.6; m.material.uniforms.uColor.value.copy(BLUE).lerp(ORANGE, s.hover * 0.8); });
      s.mats.forEach(({ m, base }) => m.color.copy(base).lerp(ORANGE, s.hover * 0.85));
    });

    ticks.forEach(fn => fn(dt * speed, t));
    const lk = clamp01((introT - 2.2) / 1.0);
    links.material.opacity = 0.22 * lk; pulsePts.material.opacity = lk;
    sats.forEach((s, i) => {
      const a = core.position, b = s.g.position;
      linkPos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
      for (let k = 0; k < PPL; k++) {
        const f = (t * 0.22 + i * 0.37 + k / PPL) % 1;
        pulsePos[(i * PPL + k) * 3] = a.x + (b.x - a.x) * f;
        pulsePos[(i * PPL + k) * 3 + 1] = a.y + (b.y - a.y) * f;
        pulsePos[(i * PPL + k) * 3 + 2] = a.z + (b.z - a.z) * f;
      }
    });
    linkGeo.attributes.position.needsUpdate = true; pulseGeo.attributes.position.needsUpdate = true;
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
