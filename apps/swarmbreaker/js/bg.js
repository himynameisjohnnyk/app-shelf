// bg.js: the backdrop. A drifting nebula and a planet are painted once per sector (every four waves the
// colours change), and three layers of stars scroll past at different speeds to give the sense of flight.
'use strict';

const BG = (() => {
  const SECTORS = [
    { name: 'KEPLER DRIFT', seed: 11, neb: { a: [14, 96, 138], b: [44, 50, 150], hot: [214, 150, 118] }, planet: ['#7fb2cc', '#346a8c', '#10283c', '#02060b'], rim: '#7fdcff', at: [0.955, 1.3, 0.56] },
    { name: 'EMBER REACH', seed: 23, neb: { a: [150, 56, 30], b: [96, 30, 76], hot: [255, 196, 120] }, planet: ['#e8b080', '#a4502e', '#3c1610', '#080303'], rim: '#ffb787', at: [0.06, 1.24, 0.5] },
    { name: 'VERDANT VEIL', seed: 37, neb: { a: [18, 118, 92], b: [22, 62, 134], hot: [196, 232, 160] }, planet: ['#c4acec', '#5e4ea4', '#1c1642', '#04030b'], rim: '#c8b0ff', at: [0.9, -0.2, 0.42] },
    { name: 'VIOLET EXPANSE', seed: 51, neb: { a: [92, 44, 150], b: [150, 44, 112], hot: [244, 176, 222] }, planet: ['#dcf0f8', '#84aec4', '#284250', '#040a0e'], rim: '#d4f2ff', at: [0.1, -0.16, 0.4] }
  ];
  let nebTex = null, planetTex = null, sector = null, scroll = 0, drift = 0;
  const stars = [];

  function makeNoise(seed) {
    const r = seeded(seed), G = new Float32Array(4096);
    for (let i = 0; i < 4096; i++) G[i] = r();
    return (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const a = G[((xi & 63) << 6) | (yi & 63)], b = G[(((xi + 1) & 63) << 6) | (yi & 63)], c = G[((xi & 63) << 6) | ((yi + 1) & 63)], d = G[(((xi + 1) & 63) << 6) | ((yi + 1) & 63)];
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
  }
  const fbm = (n, x, y, o) => { let a = 0.5, s = 0, f = 1; for (let i = 0; i < o; i++) { s += a * n(x * f, y * f); a *= 0.5; f *= 2.03; } return s / (1 - Math.pow(0.5, o)); };
  const sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // Two screens tall, so it can scroll for a long time before the (mirrored) repeat comes round.
  function paintNebula(sec) {
    const w = 640, h = 720, n1 = makeNoise(sec.seed), n2 = makeNoise(sec.seed + 1), n3 = makeNoise(sec.seed + 2);
    const cloud = document.createElement('canvas'); cloud.width = w; cloud.height = h;
    const cx = cloud.getContext('2d'), im = cx.createImageData(w, h), d = im.data, P = sec.neb;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const u = i / w * 5, v = j / w * 5;
      const qx = fbm(n1, u + 1.7, v + 9.2, 4), qy = fbm(n1, u + 8.3, v + 2.8, 4);
      const dn = fbm(n2, u + 2.4 * qx, v + 2.4 * qy, 5), t = sm(0.38, 0.62, fbm(n3, u * 0.5 + 3, v * 0.5 + 1, 3)), hot = sm(0.68, 0.9, dn), o = (j * w + i) * 4;
      for (let k = 0; k < 3; k++) d[o + k] = (P.a[k] + (P.b[k] - P.a[k]) * t) * (1 - hot) + P.hot[k] * hot;
      d[o + 3] = 255 * clamp(sm(0.4, 0.8, dn) * 0.5, 0, 1);
    }
    cx.putImageData(im, 0, 0);
    const out = document.createElement('canvas'); out.width = w; out.height = h;
    const x = out.getContext('2d');
    x.fillStyle = '#05070f'; x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = 'screen'; x.filter = 'blur(1.3px)'; x.drawImage(cloud, 0, 0);
    return out;
  }
  function paintPlanet(sec) {
    const S = 1024, R = 440, c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d'), r = seeded(sec.seed + 5), m = S / 2;
    x.save(); x.shadowColor = sec.rim; x.shadowBlur = 44; x.strokeStyle = sec.rim; x.globalAlpha = 0.55; x.lineWidth = 5;
    x.beginPath(); x.arc(m, m, R + 1, Math.PI * 0.86, Math.PI * 1.66); x.stroke(); x.stroke(); x.restore();
    x.save(); x.beginPath(); x.arc(m, m, R, 0, TAU); x.clip();
    const g = x.createRadialGradient(m - R * 0.6, m - R * 0.62, R * 0.05, m, m, R * 1.08);
    sec.planet.forEach((col, i) => g.addColorStop([0, 0.3, 0.62, 1][i], col));
    x.fillStyle = g; x.fillRect(0, 0, S, S);
    x.translate(m, m); x.rotate(-0.42);
    for (let i = 0; i < 30; i++) { x.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.055)' : 'rgba(0,6,18,0.13)'; x.fillRect(-R, -R + r() * R * 2, R * 2, 5 + r() * 26); }
    x.restore();
    return c;
  }

  function setSector(index) {
    const sec = SECTORS[index % SECTORS.length];
    if (sec === sector) return sec;
    sector = sec;
    GFX.freeTexture(nebTex); GFX.freeTexture(planetTex);
    nebTex = GFX.makeTexture(paintNebula(sec), { wrap: 'mirror' });
    planetTex = GFX.makeTexture(paintPlanet(sec));
    drift = 0;
    return sec;
  }
  function init() {
    const r = seeded(77);
    for (let i = 0; i < 340; i++) {
      const layer = i < 190 ? 0 : i < 300 ? 1 : 2, tone = r();
      stars.push({ x: r() * W, y: r() * H, layer, size: [3.2, 5, 8][layer] * (0.7 + r() * 0.9), a: [0.4, 0.62, 0.9][layer] * (0.45 + 0.55 * r()),
        col: tone < 0.16 ? [1, 0.84, 0.66] : tone < 0.42 ? [0.64, 0.8, 1] : [1, 1, 1], tw: r() * TAU, flare: layer === 2 && r() < 0.3 });
    }
    setSector(0);
  }
  function update(dt, speed = 1) {
    scroll += dt * 9 * speed; drift += dt * speed;
    const v = [26, 58, 120];
    for (const s of stars) { s.y += v[s.layer] * dt * speed; if (s.y > H + 20) { s.y -= H + 40; s.x = Math.random() * W; } }
  }
  function draw(time) {
    GFX.backdrop(nebTex, 0, 0, W, H, 0, -scroll / (H * 2), 1, 0.5);
    for (const s of stars) {
      const a = s.a * (0.82 + 0.18 * Math.sin(time * 2.1 + s.tw));
      GFX.sized(GFX.frames.core, s.x, s.y, s.size, s.size, 0, s.col[0], s.col[1], s.col[2], a, 1);
      if (s.flare) GFX.sized(GFX.frames.flare, s.x, s.y, s.size * 9, s.size * 9, 0, s.col[0], s.col[1], s.col[2], a * 0.5, 1);
    }
    GFX.flush();
    const [ax, ay, ar] = sector.at, R = H * ar / 0.86;   // the texture's planet fills 86% of it
    GFX.backdrop(planetTex, W * ax - R, H * ay - R + drift * 0.6, R * 2, R * 2, 0, 0, 1, 1);
  }
  return { init, update, draw, setSector, SECTORS, get sector() { return sector; } };
})();
