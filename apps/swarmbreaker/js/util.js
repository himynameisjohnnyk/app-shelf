// util.js: shared constants and small helpers. The playfield is a fixed 2560 x 1440 space scaled to the window.
'use strict';

const W = 2560, H = 1440, TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const pick = arr => arr[(Math.random() * arr.length) | 0];
const ease = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));   // frame-rate independent smoothing
const angDiff = (a, b) => ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
const seeded = seed => { let s = (seed * 7919 + 13) % 2147483647; return () => (s = s * 16807 % 2147483647) / 2147483647; };

// A smooth path through waypoints (Catmull-Rom), stored as a polyline with running lengths so a ship
// can travel along it at a steady speed.
function makePath(pts, step = 16) {
  const xs = [], ys = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, n - 1)];
    const segs = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < segs; k++) {
      const t = k / segs, t2 = t * t, t3 = t2 * t;
      xs.push(0.5 * (2 * p1[0] + (p2[0] - p0[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (3 * p1[0] - p0[0] - 3 * p2[0] + p3[0]) * t3));
      ys.push(0.5 * (2 * p1[1] + (p2[1] - p0[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * t3));
    }
  }
  xs.push(pts[n - 1][0]); ys.push(pts[n - 1][1]);
  const len = [0];
  for (let i = 1; i < xs.length; i++) len.push(len[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]));
  return { xs, ys, len, n: xs.length, total: len[len.length - 1] };
}
// Where a traveller that has covered distance o.s along the path is. o.pi caches the segment index.
function pathAt(path, o) {
  let i = o.pi || 0;
  while (i < path.n - 2 && path.len[i + 1] < o.s) i++;
  o.pi = i;
  const seg = path.len[i + 1] - path.len[i] || 1, t = clamp((o.s - path.len[i]) / seg, 0, 1);
  o.px = lerp(path.xs[i], path.xs[i + 1], t); o.py = lerp(path.ys[i], path.ys[i + 1], t);
  o.pang = Math.atan2(path.ys[i + 1] - path.ys[i], path.xs[i + 1] - path.xs[i]);
  return o.s >= path.total;
}
const hexRGB = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
