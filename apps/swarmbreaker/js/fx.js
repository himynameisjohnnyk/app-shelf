// fx.js: particles and the effects built from them (explosions, sparks, smoke, ice, shock rings).
'use strict';

const FX = (() => {
  const parts = [];
  const MAX = 4200;
  let shake = 0;

  // A particle: sprite frame f, moving and slowing by drag, growing from s0 to s1 over its life, fading out.
  // mode: 0 normal blend, 1 additive. stretch > 0 draws it as a streak along its velocity.
  function add(f, x, y, vx, vy, life, s0, s1, r, g, b, a, mode = 1, drag = 0, rot = 0, vr = 0, stretch = 0, fadeIn = 0) {
    if (parts.length >= MAX) return;
    parts.push({ f, x, y, vx, vy, life, t: 0, s0, s1, r, g, b, a, mode, drag, rot, vr, stretch, fadeIn });
  }
  function update(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.t += dt;
      if (p.t >= p.life) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
      if (p.drag) { const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    }
    shake = Math.max(0, shake - dt * 60 - shake * dt * 4);
  }
  function draw() {
    for (let pass = 0; pass < 2; pass++) for (const p of parts) {   // smoke and debris first, light on top
      if (p.mode !== pass) continue;
      const k = p.t / p.life, size = p.s0 + (p.s1 - p.s0) * (1 - (1 - k) * (1 - k));
      let a = p.a * (1 - k * k);
      if (p.fadeIn) a *= Math.min(1, p.t / p.fadeIn);
      if (p.stretch) {
        const sp = Math.hypot(p.vx, p.vy), l = Math.max(size, sp * p.stretch);
        GFX.sized(p.f, p.x, p.y, l, size, Math.atan2(p.vy, p.vx), p.r, p.g, p.b, a, p.mode);
      } else GFX.sized(p.f, p.x, p.y, size, size, p.rot, p.r, p.g, p.b, a, p.mode);
    }
  }
  const F = () => GFX.frames;

  function sparks(x, y, n, speed, r, g, b, life = 0.5, size = 9) {
    for (let i = 0; i < n; i++) { const a = rand(TAU), v = speed * rand(0.35, 1); add(F().spark, x, y, Math.cos(a) * v, Math.sin(a) * v, life * rand(0.5, 1), size, size * 0.4, r, g, b, 1, 1, 2.6, 0, 0, 0.05); }
  }
  // A small bright burst where a shot lands.
  function hit(x, y, r, g, b, size = 1) {
    add(F().flare, x, y, 0, 0, 0.14, 150 * size, 60 * size, r, g, b, 0.9, 1);
    add(F().glow, x, y, 0, 0, 0.18, 90 * size, 30 * size, r * 1.5, g * 1.5, b * 1.5, 0.9, 1);
    sparks(x, y, 5, 520 * size, r, g, b, 0.28, 7);
  }
  // A ship coming apart: flash, fireball, sparks, shock ring, smoke and hull fragments. size ~1 for a fighter.
  function explosion(x, y, size = 1, quiet = false) {
    const R = 120 * size, hot = 120 * Math.sqrt(size);
    add(F().flare, x, y, 0, 0, 0.22, hot * 5, hot * 1.5, 1.6, 1.3, 1.0, 1, 1);
    add(F().glow, x, y, 0, 0, 0.28, hot * 2.0, hot * 3.4, 2.0, 1.6, 1.1, 0.9, 1);
    add(F().glow, x, y, 0, 0, 0.55, R * 1.2, R * 2.4, 1.7, 0.9, 0.3, 0.8, 1);
    for (let i = 0; i < 10 * size + 4; i++) {
      const a = rand(TAU), d = rand(R * 0.5), v = rand(40, 190) * size;
      add(F().glow, x + Math.cos(a) * d, y + Math.sin(a) * d, Math.cos(a) * v, Math.sin(a) * v, rand(0.35, 0.75), R * rand(0.5, 0.9), R * rand(1.0, 1.7), 1.7, rand(0.5, 0.85), 0.16, 0.8, 1, 1.5);
    }
    for (let i = 0; i < 7 * size + 3; i++) {
      const a = rand(TAU), d = rand(R * 0.7), v = rand(30, 120) * size, tone = rand(0.1, 0.2);
      add(F().smoke, x + Math.cos(a) * d, y + Math.sin(a) * d, Math.cos(a) * v, Math.sin(a) * v - 20, rand(0.9, 1.7), R * rand(0.7, 1.0), R * rand(1.6, 2.5), tone * 1.25, tone, tone * 0.95, 0.55, 0, 1.2, rand(TAU), rand(-0.8, 0.8), 0, 0.12);
    }
    for (let i = 0; i < 22 * size + 6; i++) {
      const a = rand(TAU), v = rand(380, 1250) * Math.sqrt(size);
      add(F().spark, x, y, Math.cos(a) * v, Math.sin(a) * v, rand(0.3, 0.75), 10, 4, 1.7, rand(0.9, 1.3), 0.45, 1, 1, 2.2, 0, 0, 0.055);
    }
    add(F().ring, x, y, 0, 0, 0.42, R * 0.9, R * 4.4, 1.3, 1.0, 0.75, 0.55, 1);
    for (let i = 0; i < 5 * size + 2; i++) {
      const a = rand(TAU), v = rand(160, 520);
      add(F()['debris_' + (i % 3)], x, y, Math.cos(a) * v, Math.sin(a) * v, rand(0.7, 1.4), rand(22, 40) * Math.sqrt(size), rand(16, 26), 1, 1, 1, 1, 0, 0.8, rand(TAU), rand(-9, 9));
    }
    if (!quiet) shake = Math.min(26, shake + 7 * size);
  }
  // A frozen ship breaking up.
  function shatter(x, y, size = 1) {
    add(F().flare, x, y, 0, 0, 0.2, 420 * size, 160 * size, 0.9, 1.3, 1.6, 1, 1);
    add(F().ring, x, y, 0, 0, 0.35, 80 * size, 420 * size, 0.7, 1.0, 1.3, 0.6, 1);
    for (let i = 0; i < 16 * size + 4; i++) {
      const a = rand(TAU), v = rand(240, 820);
      add(F().shard, x, y, Math.cos(a) * v, Math.sin(a) * v, rand(0.45, 0.9), rand(26, 54) * size, 12, 0.8, 1.1, 1.3, 0.95, 1, 1.6, a + Math.PI / 2, rand(-7, 7));
    }
    sparks(x, y, 14, 900, 0.7, 1.0, 1.4, 0.5, 8);
    shake = Math.min(26, shake + 4 * size);
  }
  // The burst of a cryo charge.
  function frost(x, y, radius) {
    add(F().ring, x, y, 0, 0, 0.5, radius * 0.4, radius * 2.25, 0.75, 1.1, 1.4, 0.9, 1);
    add(F().glow, x, y, 0, 0, 0.5, radius * 1.2, radius * 2.6, 0.5, 0.95, 1.3, 0.55, 1);
    for (let i = 0; i < 46; i++) { const a = rand(TAU), v = rand(0.5, 1) * radius * 2.4; add(F().core, x, y, Math.cos(a) * v, Math.sin(a) * v, rand(0.4, 0.8), 16, 4, 0.8, 1.15, 1.4, 0.9, 1, 3.2); }
  }
  function smokePuff(x, y, size, a = 0.35) {
    const t = rand(0.55, 0.75);
    add(F().smoke, x + rand(-4, 4), y + rand(-4, 4), rand(-14, 14), rand(-14, 14), rand(0.5, 0.9), size, size * 2.3, t, t * 1.02, t * 1.08, a, 0, 0.6, rand(TAU), rand(-1, 1), 0, 0.05);
  }
  const kick = n => { shake = Math.min(30, shake + n); };
  return { add, update, draw, sparks, hit, explosion, shatter, frost, smokePuff, kick, clear() { parts.length = 0; shake = 0; }, get shake() { return shake; }, get count() { return parts.length; } };
})();
