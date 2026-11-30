// game.js: the rules. Waves fly in along curved paths and settle into a formation that sways; ships
// peel off to dive at the player; Overlords stop to cast a tractor beam; kills drop weapon capsules;
// and after every fifth wave a boss arrives.
'use strict';

const Game = (() => {
  const F = GFX.frames;
  // r: hit radius. pts / dive: score in formation / while attacking. boom: explosion size.
  const TYPES = {
    stinger: { hp: 1, r: 46, pts: 50, dive: 100, boom: 0.8 },
    reaver: { hp: 4, r: 58, pts: 80, dive: 160, boom: 1.05 },
    overlord: { hp: 16, r: 96, pts: 150, dive: 400, boom: 1.6 },
    // A boss is hit on any of its circles [dx, dy, r]. half: half its span. spin: the circles turn with it.
    queen: { hp: 360, r: 200, pts: 5000, dive: 5000, boom: 3, half: 450, parts: [[0, 0, 200], [0, 235, 115], [-260, -15, 130], [260, -15, 130], [-380, 150, 95], [380, 150, 95]] },
    bastion: { hp: 440, r: 215, pts: 5000, dive: 5000, boom: 3, half: 430, spin: true, parts: [[0, 0, 205], [290, 0, 60], [-290, 0, 60], [0, 290, 60], [0, -290, 60], [403, 0, 72], [-403, 0, 72], [0, 403, 72], [0, -403, 72]] },
    reaper: { hp: 400, r: 160, pts: 5000, dive: 5000, boom: 3, half: 330, parts: [[0, 0, 150], [0, 200, 85], [0, 320, 55], [-200, 10, 115], [200, 10, 115]] },
    titan: { hp: 420, r: 180, pts: 5000, dive: 5000, boom: 3, half: 420, parts: [[0, 0, 130], [-200, -150, 95], [200, -150, 95], [-200, 40, 95], [200, 40, 95], [-200, 230, 70], [200, 230, 70], [-330, -60, 80], [330, -60, 80]] },
    eclipse: { hp: 460, r: 170, pts: 5000, dive: 5000, boom: 3, half: 400, parts: [[0, 20, 150], [0, -335, 72], [335, 0, 72], [-335, 0, 72], [237, -237, 72], [-237, -237, 72], [270, 200, 66], [-270, 200, 66], [200, 300, 45], [-200, 300, 45]] },
    mine: { hp: 2, r: 44, pts: 30, dive: 30, boom: 0.7 },
    drone: { hp: 1, r: 34, pts: 20, dive: 20, boom: 0.5 }
  };
  const ROWS = [{ type: 'overlord', y: 262, n: 4, dx: 310 }, { type: 'reaver', y: 452, n: 8, dx: 180 }, { type: 'stinger', y: 585, n: 10, dx: 148 }, { type: 'stinger', y: 692, n: 10, dx: 148 }];
  const WEAPONS = {
    pulse: { name: 'PULSE CANNON', col: [0.44, 0.89, 1.0] },
    scatter: { name: 'SCATTER CANNON', col: [1.0, 0.69, 0.29] },
    arc: { name: 'ARC CASTER', col: [0.62, 0.82, 1.0] },
    lance: { name: 'LANCE BEAM', col: [1.0, 0.31, 0.53] },
    seeker: { name: 'SEEKER SWARM', col: [1.0, 0.69, 0.38] },
    cryo: { name: 'CRYO BURST', col: [0.62, 0.93, 1.0] },
    sing: { name: 'SINGULARITY', col: [0.66, 0.55, 1.0] },
    shield: { name: 'SHIELD CELL', col: [0.38, 1.0, 0.69] }
  };
  const DROPS = ['scatter', 'arc', 'lance', 'seeker', 'cryo', 'sing'];
  // Entry paths for a stream coming in on the left; the right-hand stream flies the mirror image.
  const ENTRY = [
    [[1060, -140], [1000, 260], [700, 640], [420, 900], [330, 1100], [520, 1230], [800, 1130], [900, 860]],
    [[-160, 1040], [300, 1120], [760, 1030], [1010, 800], [900, 560]],
    [[1180, -140], [1160, 330], [820, 560], [560, 760], [620, 1010], [940, 1060], [1080, 820]]
  ];
  const TRACTOR = [0.38, 1.0, 0.69], ENEMY_SHOT = [1.7, 0.42, 0.2];
  const CEILING = 760, FLOOR = 1300;        // how high and how low the player's ship may fly
  const MAX_STACK = 3, MAX_RESERVE = 4;     // extra shield layers; weapons waiting in reserve
  const MAX_SING = 5, SING_PER_CAPSULE = 2; // singularity charges: the most you can hold; how many a capsule adds
  const BOSS_EVERY = 5;
  const P2 = [0, 0];

  const S = { mode: 'title', t: 0, hi: 0, demo: false };
  const input = { x: 0, y: 0, fire: false, sing: false };   // sing: set for one frame when the singularity key is pressed

  // ------------------------------------------------------------------ set-up
  function newPlayer() {
    return { x: W / 2, y: 1235, vx: 0, vy: 0, bank: 0, alive: true, inv: 2.6, shield: 1, stack: 0, shieldT: 0, shieldFlash: 0, cd: 0, cd2: 0, weapon: 'pulse', charge: 0, slow: 0 };
  }
  function newGame(demo = false) {
    Object.assign(S, { mode: 'play', demo, t: 0, score: 0, lives: 2, wave: 0, chain: 0, chainT: 0, formT: 0,
      enemies: [], eshots: [], bolts: [], missiles: [], orbs: [], wells: [], pickups: [], rescues: [], reserve: [], sing: 1,
      player: newPlayer(), wing: null, capture: null, queen: null, bossFor: 0, bossDown: false, respawnT: 0, overT: 0, nextExtra: 30000, sinceDrop: 0,
      arc: null, lanceOn: false, kills: 0 });
    FX.clear(); SFX.quiet();
    nextWave();
  }
  function nextWave() {
    const n = ++S.wave, sector = Math.floor((n - 1) / BOSS_EVERY);
    Object.assign(S, { phase: 'intro', phaseT: 0, fightT: 0, squads: buildSquads(n), diveT: 2.4, bossDown: false,
      enemySpeed: 740 * (1 + Math.min(n - 1, 14) * 0.03), shotSpeed: Math.min(960, 500 + n * 26), diveGap: Math.max(0.75, 2.9 - n * 0.19),
      maxDivers: Math.min(8, 2 + Math.floor(n * 0.6)), sway: Math.min(120, 60 + n * 5), formFire: clamp((n - 2) * 0.07, 0, 0.55) });
    const sec = BG.setSector(sector);
    HUD.banner('WAVE ' + String(n).padStart(2, '0'), (n - 1) % BOSS_EVERY === 0 ? 'SECTOR ' + (sector + 1) + '  ·  ' + sec.name : '', 2.1);
    SFX.play('wave');
  }
  const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  // Who is in this wave, and in what order they fly in: each squad is two mirrored streams.
  function buildSquads(n) {
    const cols = [n < 3 ? [1, 2] : span(0, 3), n < 2 ? span(1, 6) : span(0, 7), n < 2 ? span(1, 8) : span(0, 9), n === 1 ? span(2, 7) : n === 2 ? span(1, 8) : span(0, 9)];
    const gap = Math.max(1.5, 2.5 - n * 0.08), squads = [];
    [3, 2, 1, 0].forEach((row, k) => {
      const half = ROWS[row].n / 2, members = cols[row].map(col => ({ row, col, side: col < half ? -1 : 1 }));
      squads.push({ t: 0.3 + k * gap, members, path: ENTRY[(k + n) % ENTRY.length], done: false });
    });
    return squads;
  }
  function makeEnemy(type, row, col) {
    const T = TYPES[type];
    return { type, T, row, col, x: 0, y: -400, bx: 0, by: -400, ox: 0, oy: 0, rot: 0, roll: 0, sc: 1, hp: T.hp + (type === 'overlord' ? Math.floor(S.wave / 5) : type === 'reaver' ? Math.floor(S.wave / 8) : 0),
      state: 'wait', delay: 0, path: null, s: 0, pi: 0, speed: S.enemySpeed, flash: 0, frozen: 0, alive: true, diving: false, onEnd: '', fire: [], pend: null,
      captive: false, minion: false, dying: 0, bt: 0, capT: 0, beamOn: 0, ice: rand(TAU), smokeT: 0 };
  }
  function launchSquad(q) {
    q.done = true;
    const count = { '-1': 0, '1': 0 };
    for (const m of q.members) {
      const e = makeEnemy(ROWS[m.row].type, m.row, m.col);
      e.path = makePath(q.path.map(([x, y]) => [m.side < 0 ? x : W - x, y]));
      e.delay = count[m.side]++ * 0.17;
      if (S.wave >= 3 && Math.random() < 0.3) e.fire = [e.path.total * rand(0.3, 0.6)];
      S.enemies.push(e);
    }
  }
  function slotXY(e, out) {
    const R = ROWS[e.row], spread = 1 + 0.035 * Math.sin(S.formT * 0.9);
    out[0] = W / 2 + (e.col - (R.n - 1) / 2) * R.dx * spread + Math.sin(S.formT * 0.55) * S.sway;
    out[1] = R.y + Math.sin(S.formT * 1.3 + e.col * 0.7 + e.row) * 5;
  }
  const targetable = e => e.alive && !e.dying && e.state !== 'wait' && e.y > -70 && e.y < H + 60;
  // Is (x, y) within pad of the ship's hull? A boss is several circles; every other ship is one.
  function near(e, x, y, pad) {
    const parts = e.T.parts;
    if (!parts) return Math.hypot(e.x - x, e.y - y) < e.T.r * 0.82 + pad;
    const c = e.T.spin ? Math.cos(e.rot) : 1, s = e.T.spin ? Math.sin(e.rot) : 0;
    for (const q of parts) if (Math.hypot(e.x + q[0] * c - q[1] * s - x, e.y + q[0] * s + q[1] * c - y) < q[2] + pad) return true;
    return false;
  }
  // The direction from (x, y) to the player, kept pointing down the screen.
  function aimAt(x, y) {
    const p = S.player;
    let a = Math.atan2(p.y - y, p.x - x);
    if (a < 0) a = p.x >= x ? 0 : Math.PI;   // the player is above: fire down toward their side
    return clamp(a, 0.45, Math.PI - 0.45);
  }

  // ------------------------------------------------------------------ enemies
  function startDive(e, pts, speed, onEnd, fireAt) {
    for (const p of pts) p[0] = clamp(p[0], 70, W - 70);
    e.path = makePath(pts); e.s = 0; e.pi = 0; e.speed = speed; e.state = 'path'; e.diving = true; e.onEnd = onEnd;
    e.fire = fireAt.map(k => e.path.total * k);
  }
  const strikeY = () => clamp(S.player.y - 60, 960, 1150);   // divers swoop to the player's height, as far up as they can turn
  function diveStinger(e, tx, delay) {
    const s = e.bx < W / 2 ? -1 : 1, x0 = e.bx, y0 = e.by;
    e.pend = { t: delay, go() { const ty = strikeY(); startDive(e, [[x0, y0], [x0 + s * 110, y0 - 90], [x0 + s * 270, y0 + 30], [lerp(x0 + s * 270, tx, 0.45) + s * 60, Math.max(ty - 330, y0 + 110)], [tx, ty], [tx - s * 190, ty + 230], [tx - s * 330, 1660]],
      S.enemySpeed * 1.08, 'exit', S.wave > 3 ? [0.38, 0.52] : [0.42]); } };
  }
  function diveReaver(e, tx, delay, ox = 0, oy = 0) {
    const s = e.bx < W / 2 ? -1 : 1, x0 = e.bx, y0 = e.by;
    e.pend = { t: delay, go() { const ty = strikeY(); startDive(e, [[x0, y0], [x0 - s * 80, y0 - 80], [x0 - s * 210 + ox, y0 + 110 + oy], [lerp(x0, tx, 0.6) + ox, Math.max(ty - 380, y0 + 200) + oy], [tx + ox, ty + 70 + oy], [tx + s * 230 + ox, 1680]],
      S.enemySpeed * 0.92, 'exit', [0.34, 0.5]); } };
  }
  function director(dt) {
    const p = S.player;
    S.diveT -= dt;
    if (S.diveT > 0 || S.phase !== 'fight' || !p.alive) return;
    const formed = S.enemies.filter(e => e.state === 'form' && e.frozen <= 0 && !e.pend), divers = S.enemies.reduce((n, e) => n + (e.diving || e.pend ? 1 : 0), 0);
    if (!formed.length || divers >= S.maxDivers || S.squads.some(q => !q.done)) { S.diveT = 0.25; return; }
    const of = t => formed.filter(e => e.type === t), st = of('stinger'), rv = of('reaver'), ov = of('overlord');
    const beaming = S.enemies.some(e => e.state === 'beam' || e.onEnd === 'beam' && e.diving);
    const opts = [];
    if (st.length) opts.push(['st', 5]);
    if (rv.length) opts.push(['rv', 3]);
    if (ov.length && !beaming && !S.capture && p.inv <= 0) opts.push(['beam', S.wave === 1 ? 1.2 : 2.2]);
    if (ov.length && S.wave >= 2) opts.push(['escort', 1.3]);
    if (!opts.length) { S.diveT = 0.3; return; }
    let roll = Math.random() * opts.reduce((n, o) => n + o[1], 0), choice = opts[0][0];
    for (const o of opts) { roll -= o[1]; if (roll <= 0) { choice = o[0]; break; } }
    if (S.force && opts.some(o => o[0] === S.force)) choice = S.force;
    const tx = clamp(p.x + rand(-150, 150), 160, W - 160);
    if (choice === 'st') {
      const lead = pick(st), mates = st.filter(e => e !== lead).sort((a, b) => Math.hypot(a.bx - lead.bx, a.by - lead.by) - Math.hypot(b.bx - lead.bx, b.by - lead.by)).slice(0, S.wave < 2 ? 1 : 2);
      [lead, ...mates].forEach((e, i) => diveStinger(e, tx + i * 40 * (lead.bx < W / 2 ? 1 : -1), i * 0.2));
    } else if (choice === 'rv') diveReaver(pick(rv), tx, 0);
    else if (choice === 'beam') {
      const e = pick(ov), hx = clamp(p.x + rand(-130, 130), 430, W - 430), x0 = e.bx, y0 = e.by;
      e.pend = { t: 0, go() { startDive(e, [[x0, y0], [x0, y0 + 70], [lerp(x0, hx, 0.5), y0 + 260], [hx, 770]], 520, 'beam', []); } };
    } else {
      const e = pick(ov), s = e.bx < W / 2 ? -1 : 1, x0 = e.bx, y0 = e.by;
      e.pend = { t: 0, go() { const ty = strikeY(); startDive(e, [[x0, y0], [x0 - s * 60, y0 - 70], [x0 - s * 190, y0 + 140], [lerp(x0, tx, 0.6), Math.max(ty - 340, y0 + 300)], [tx, ty + 50], [tx + s * 260, 1700]], S.enemySpeed * 0.78, 'exit', [0.3, 0.45, 0.6]); } };
      rv.sort((a, b) => Math.abs(a.bx - x0) - Math.abs(b.bx - x0)).slice(0, 2).forEach((m, i) => diveReaver(m, tx, 0.25, (i ? 1 : -1) * 150, -110));
    }
    const few = S.enemies.length <= 5;
    S.diveT = S.diveGap * rand(0.65, 1.3) * (few ? 0.45 : 1);
  }
  function enemyFire(e) {
    const p = S.player;
    if (!p.alive || e.y > 1040 || e.y < 20 || e.frozen > 0) return;
    const base = aimAt(e.x, e.y);
    const fan = e.type === 'overlord' ? [-0.34, -0.17, 0, 0.17, 0.34] : e.type === 'reaver' ? [-0.15, 0, 0.15] : [0];
    for (const a of fan) { const ang = base + a + rand(-0.04, 0.04); S.eshots.push({ x: e.x, y: e.y + e.T.r * 0.5, vx: Math.cos(ang) * S.shotSpeed, vy: Math.sin(ang) * S.shotSpeed, t: 0 }); }
    FX.add(F.glow, e.x, e.y + e.T.r * 0.5, 0, 0, 0.12, 120, 50, ...ENEMY_SHOT, 0.8, 1);
    SFX.play('eshot');
  }
  function inBeam(e, x, y, pad = 0) {
    const y0 = e.y + 96, y1 = 1280;
    if (y < y0 || y > y1 + 50) return false;
    return Math.abs(x - e.x) < lerp(30, 172, clamp((y - y0) / (y1 - y0), 0, 1)) + pad;
  }
  function updateBeam(e, dt) {
    const p = S.player;
    e.bt += dt;
    e.rot += angDiff(e.rot, 0) * (1 - Math.exp(-dt * 8)); e.roll = ease(e.roll, 0, 5, dt);
    const active = e.bt > 0.9 && e.bt < 4.3;
    e.beamOn = e.bt <= 0.9 ? e.bt / 0.9 * 0.3 : active ? 1 : Math.max(0, 1 - (e.bt - 4.3) / 0.4);
    if (active && !S.capture) {
      if (S.wing && inBeam(e, S.wing.x, S.wing.y, 10)) { e.capT += dt; if (e.capT > 0.5) beginCapture(e, true); }
      else if (p.alive && p.inv <= 0 && inBeam(e, p.x, p.y, 16)) { e.capT += dt; p.slow = 0.2; if (e.capT > 0.6) beginCapture(e, false); }
      else e.capT = Math.max(0, e.capT - dt * 0.6);
    }
    if (e.bt > 4.7 && !(S.capture && S.capture.e === e)) { e.state = 'settle'; e.diving = false; e.beamOn = 0; e.speed = S.enemySpeed * 0.8; }
  }
  function updateEnemy(e, dt) {
    e.flash = Math.max(0, e.flash - dt * 7);
    e.sc = ease(e.sc, e.diving ? 1.1 : 1, 5, dt);
    if (!S.wells.length) { e.ox = ease(e.ox, 0, 2.6, dt); e.oy = ease(e.oy, 0, 2.6, dt); }
    if (e.state === 'boss') updateBoss(e, dt);
    else if (e.frozen > 0) { if ((e.frozen -= dt) <= 0 && e.state === 'form') e.state = 'settle'; }   // a thawed ship glides back to its slot
    else if (e.state === 'wait') {
      e.delay -= dt;
      if (e.delay <= 0) { e.state = 'path'; e.s = 0; e.pi = 0; pathAt(e.path, e); e.bx = e.px; e.by = e.py; e.rot = e.pang - Math.PI / 2; }
    } else if (e.state === 'path') {
      e.s += e.speed * dt;
      const done = pathAt(e.path, e), turn = angDiff(e.rot, e.pang - Math.PI / 2);
      e.rot += turn * (1 - Math.exp(-dt * 14));
      e.roll = ease(e.roll, clamp(turn * 7, -1, 1), 8, dt);
      e.bx = e.px; e.by = e.py;
      while (e.fire.length && e.s >= e.fire[0]) { e.fire.shift(); enemyFire(e); }
      if (done || (e.diving && e.by > H + 170)) {
        if (e.minion) e.alive = false;   // the Queen's fighters do not come back
        else if (e.onEnd === 'beam' && e.diving) { e.state = 'beam'; e.bt = 0; e.capT = 0; e.onEnd = ''; }
        else if (e.diving) { e.diving = false; slotXY(e, P2); e.bx = P2[0]; e.by = -170; e.rot = 0; e.state = 'settle'; e.speed = S.enemySpeed; }   // gone off the bottom: back in from the top
        else e.state = 'settle';
      }
    } else if (e.state === 'settle') {
      slotXY(e, P2);
      const dx = P2[0] - e.bx, dy = P2[1] - e.by, d = Math.hypot(dx, dy);
      if (d < 7) { e.state = 'form'; e.bx = P2[0]; e.by = P2[1]; }
      else {
        const v = Math.min(e.speed, d * 5 + 70), k = clamp(d / 260, 0, 1);
        e.bx += dx / d * v * dt; e.by += dy / d * v * dt;
        e.rot += angDiff(e.rot, (Math.atan2(dy, dx) - Math.PI / 2) * k) * (1 - Math.exp(-dt * 9));   // straightens up as it arrives
        e.roll = ease(e.roll, 0, 6, dt);
      }
    } else if (e.state === 'form') {
      slotXY(e, P2); e.bx = P2[0]; e.by = P2[1];
      e.rot += angDiff(e.rot, 0) * (1 - Math.exp(-dt * 8));
      e.roll = ease(e.roll, Math.cos(S.formT * 0.55) * 0.3, 4, dt);
      if (e.pend && (e.pend.t -= dt) <= 0) { const go = e.pend.go; e.pend = null; go(); }
    } else if (e.state === 'beam') updateBeam(e, dt);
    else if (e.state === 'mine') {    // drifts down, then bursts into a ring of shots
      e.bx += e.vx * dt; e.by += e.vy * dt; e.rot += dt * 1.2; e.vy = Math.max(70, e.vy - 40 * dt);
      if ((e.fuse -= dt) <= 0 || e.by > H - 140) {
        for (let k = 0; k < 10; k++) bossShot(e.bx, e.by, k / 10 * TAU + e.rot, bossSpeed() * 0.6);
        FX.explosion(e.bx, e.by, 0.7, true); SFX.play('boom', 0.7); e.alive = false;
      }
    } else if (e.state === 'drone') {   // homes on the player until it burns out
      const p = S.player;
      e.life -= dt; e.sp = Math.min(560, e.sp + 260 * dt);
      if (p.alive) e.ang += clamp(angDiff(e.ang, Math.atan2(p.y - e.by, p.x - e.bx)), -2.4 * dt, 2.4 * dt);
      e.bx += Math.cos(e.ang) * e.sp * dt; e.by += Math.sin(e.ang) * e.sp * dt; e.rot = e.ang;
      if ((e.smokeT -= dt) <= 0) { e.smokeT = 0.03; FX.smokePuff(e.bx - Math.cos(e.ang) * 30, e.by - Math.sin(e.ang) * 30, 26, 0.25); }
      if (e.life <= 0 || e.by > H + 100 || e.bx < -100 || e.bx > W + 100) { FX.explosion(e.bx, e.by, 0.5, true); e.alive = false; }
    }
    e.x = e.bx + e.ox; e.y = e.by + e.oy;
    if (e.type === 'overlord' && e.hp < e.T.hp * 0.5 && targetable(e) && (e.smokeT -= dt) <= 0) { e.smokeT = 0.07; FX.smokePuff(e.x + rand(-50, 50), e.y + rand(-40, 20), 46, 0.3); if (Math.random() < 0.3) FX.sparks(e.x + rand(-50, 50), e.y, 2, 300, 1.6, 1.0, 0.4, 0.3, 6); }
  }

  // ------------------------------------------------------------------ bosses: one after every fifth wave, in rotation
  // gun: how far below its centre the main gun sits. guns: how far out its side batteries are.
  // rate, span: how fast and how far it sweeps from side to side.
  // menu: the attacks it picks from at full health, below two thirds, and below one third.
  const BOSSES = [
    { type: 'queen', name: 'HIVE QUEEN', hp: 360, y: 340, gun: 285, guns: 300, menu: [['fan', 'rain', 'spawn'], ['fan', 'rain', 'spawn', 'beam', 'beam'], ['fan', 'ring', 'spawn', 'beam', 'ring', 'rain']] },
    { type: 'bastion', name: 'IRON BASTION', hp: 440, y: 330, gun: 0, guns: 400, menu: [['spiral', 'mines', 'ring'], ['spiral', 'mines', 'spawn', 'sweep'], ['spiral', 'sweep', 'mines', 'ring', 'spawn', 'sweep']] },
    { type: 'reaper', name: 'VOID REAPER', hp: 360, y: 300, gun: 300, guns: 230, menu: [['wall', 'fan', 'lunge'], ['wall', 'lunge', 'homing', 'fan'], ['lunge', 'homing', 'wall', 'rain', 'lunge']] },
    { type: 'titan', name: 'STORM TITAN', hp: 420, y: 330, gun: 255, guns: 200, rate: 0.32, span: 560, menu: [['storm', 'orbs', 'fan'], ['storm', 'orbs', 'blink', 'spawn'], ['storm', 'blink', 'orbs', 'storm', 'fan']] },
    { type: 'eclipse', name: 'ECLIPSE CORE', hp: 520, y: 380, gun: 180, guns: 335, rate: 0.26, span: 480, menu: [['nova', 'orbit', 'pull'], ['nova', 'orbit', 'pull', 'beam'], ['pull', 'nova', 'orbit', 'beam', 'nova']] }
  ];
  function startBoss() {
    const n = Math.max(0, Math.round(S.wave / BOSS_EVERY) - 1);
    Object.assign(S, { bossFor: S.wave, phase: 'warn', phaseT: 0, squads: [], bossDef: BOSSES[n % BOSSES.length], bossLevel: Math.floor(n / BOSSES.length) + 1 });
    HUD.banner('WARNING', S.bossDef.name + ' APPROACHING', 2.6, false, true);
    SFX.play('alarm');
  }
  function spawnBoss() {
    const def = S.bossDef, level = S.bossLevel, e = makeEnemy(def.type, 0, 0);
    Object.assign(e, { def, level, soft: level === 1 && def.type === 'queen', hp: Math.round(def.hp * (1 + 0.45 * (level - 1))), state: 'boss', bx: W / 2, by: -520, x: W / 2, y: -520,
      bt: 0, stage: 0, atk: null, cool: 1.2, dropAt: 0.75, sway: 0, wob: 0, last: '' });
    calm(e);
    e.maxHp = e.hp;
    S.enemies.push(e); S.queen = e;
  }
  const bossShot = (x, y, ang, speed) => S.eshots.push({ x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, t: 0 });
  const bossSpeed = () => Math.min(S.shotSpeed, 700) * 0.9;
  // A fighter, mine or drone sent out by a boss. They are cleared away when it dies.
  function minion(type, x, y, extra) {
    const m = makeEnemy(type, 0, 0);
    Object.assign(m, { minion: true, bx: x, by: y, x, y }, extra);
    S.enemies.push(m);
    return m;
  }
  // Each attack is stepped once a frame (a.t: seconds since it began, a.n: shots or volleys so far)
  // and returns true when it is over. dt60 is the length of the current frame.
  let dt60 = 1 / 60;
  const ATTACKS = {
    fan(e, a, stage) {         // aimed fans from both side batteries
      if (a.t >= a.n * 0.5) {
        a.n++;
        const wide = stage || !e.soft ? 2 : 1;
        for (const s of [-1, 1]) {
          const ox = e.x + s * e.def.guns, oy = e.y + 80, base = aimAt(ox, oy);
          for (let k = -wide; k <= wide; k++) bossShot(ox, oy, base + k * 0.16, bossSpeed());
          FX.add(F.glow, ox, oy, 0, 0, 0.14, 170, 70, ...ENEMY_SHOT, 0.8, 1);
        }
        SFX.play('eshot');
      }
      return a.n >= 3 + (stage ? 1 : 0);
    },
    rain(e, a, stage) {        // a stream swept from one side to the other
      const total = (e.soft ? 13 : 16) + stage * 4, y = e.y + Math.max(e.def.gun - 25, 120);
      while (a.n < total && a.t >= a.n * 0.1) {
        const k = a.n++ / (total - 1), dir = e.bx < W / 2 ? k : 1 - k;
        bossShot(e.x, y, lerp(0.5, Math.PI - 0.5, dir), bossSpeed() * 0.85);
        if (stage === 2) bossShot(e.x, y, lerp(0.5, Math.PI - 0.5, 1 - dir), bossSpeed() * 0.7);
        SFX.play('eshot');
      }
      return a.n >= total;
    },
    ring(e, a, stage) {        // offset half-rings from the core
      if (a.t >= a.n * 0.55) {
        const n = 15, off = a.n % 2 ? 0.5 : 0;
        for (let k = 0; k < n; k++) bossShot(e.x, e.y + 60, 0.18 + (k + off) / n * (Math.PI - 0.36), bossSpeed() * 0.72);
        a.n++; FX.add(F.ring, e.x, e.y + 60, 0, 0, 0.4, 120, 700, ...ENEMY_SHOT, 0.6, 1); SFX.play('scatter');
      }
      return a.n >= 2 + (stage === 2 ? 1 : 0);
    },
    spawn(e, a, stage, p) {    // fighters launched from the flanks: Stingers from the Queen, Reavers from the Bastion
      const heavy = e.def.type === 'bastion';
      if (a.t >= a.n * (heavy ? 0.5 : 0.28)) {
        const s = a.n % 2 ? 1 : -1, x0 = e.x + s * e.def.guns * (heavy ? 0.7 : 1), y0 = e.y + 60, ty = strikeY(), tx = clamp(p.x + rand(-160, 160), 160, W - 160);
        const m = minion(heavy ? 'reaver' : 'stinger', x0, y0);
        startDive(m, [[x0, y0], [x0 + s * 130, y0 + 150], [lerp(x0, tx, 0.5) + s * 90, Math.max(ty - 300, y0 + 260)], [tx, ty], [tx - s * 190, ty + 230], [tx - s * 330, 1660]], S.enemySpeed * (heavy ? 0.9 : 1.1), 'exit', heavy ? [0.4, 0.55] : [0.5]);
        a.n++;
        FX.add(F.glow, x0, y0, 0, 0, 0.2, 200, 80, 1.6, 0.6, 0.3, 0.8, 1);
      }
      return a.n >= (heavy ? 2 : 3) + stage;
    },
    beam(e, a, stage, p) {     // the Queen's main gun: a warning line, then a beam that creeps after the player
      const WARN = 1.15, HOLD = 1.5 + 0.2 * stage;
      if (!a.n) { a.n = 1; SFX.play('capture'); }
      e.warn = a.t < WARN ? a.t / WARN : 0;
      e.beam = a.t >= WARN ? Math.min(1, (a.t - WARN) / 0.12) * clamp((WARN + HOLD - a.t) / 0.2, 0, 1) : 0;
      if (e.beam > 0.5) {
        FX.kick(1.2);
        if (p.alive && Math.abs(p.x - e.x) < 80) hurtPlayer();
        if (S.wing && Math.abs(S.wing.x - e.x) < 70) loseWing();
      }
      return a.t >= WARN + HOLD;
    },
    spiral(e, a, stage) {      // the Bastion: turning arms of shots, four at first and six once its core is exposed
      const arms = stage === 2 ? 6 : 4;
      if (!a.dir) a.dir = Math.random() < 0.5 ? 1 : -1;
      while (a.t >= a.n * 0.11) {
        const th = a.dir * a.n * 0.11 * 1.5;
        for (let k = 0; k < arms; k++) { const ang = th + k * TAU / arms; if (Math.sin(ang) > -0.1) bossShot(e.x + Math.cos(ang) * 150, e.y + Math.sin(ang) * 150, ang, bossSpeed() * 0.6); }
        if (a.n++ % 3 === 0) SFX.play('eshot');
      }
      return a.t >= 3 + 0.5 * stage;
    },
    mines(e, a, stage) {       // the Bastion: slow mines that burst into a ring of shots unless they are shot first
      if (a.t >= a.n * 0.45) {
        minion('mine', e.x + rand(-320, 320), e.y + 210, { state: 'mine', vx: rand(-90, 90), vy: rand(170, 230), fuse: rand(3.0, 4.2), rot: rand(TAU) });
        a.n++; SFX.play('missile');
      }
      return a.n >= 3 + stage;
    },
    sweep(e, a, stage, p) {    // the Bastion: a beam swung across a marked arc
      const WARN = 1.25, RUN = 1.35 - 0.15 * stage;
      if (!a.n) {
        const mid = clamp(Math.atan2(p.y - e.y, p.x - e.x), 0.55, Math.PI - 0.55), dir = Math.random() < 0.5 ? 1 : -1;
        a.n = 1; a.a0 = mid - dir * 0.5; a.a1 = mid + dir * 0.5; SFX.play('capture');
      }
      const on = a.t >= WARN && a.t <= WARN + RUN, ang = lerp(a.a0, a.a1, clamp((a.t - WARN) / RUN, 0, 1));
      e.warn = a.t < WARN ? a.t / WARN : 0;
      e.sweep = { a0: a.a0, a1: a.a1, ang, on };
      if (on) {
        FX.kick(1.2);
        const hit = (x, y, pad) => { const d = Math.hypot(x - e.x, y - e.y); return d > 200 && Math.abs(angDiff(ang, Math.atan2(y - e.y, x - e.x))) * d < pad; };
        if (p.alive && hit(p.x, p.y, 80)) hurtPlayer();
        if (S.wing && hit(S.wing.x, S.wing.y, 66)) loseWing();
      }
      return a.t >= WARN + RUN + 0.15;
    },
    wall(e, a, stage, p) {     // the Reaper: curtains of shots, each with one gap to fly through
      if (a.t >= a.n * 0.95) {
        const gap = clamp(p.x + rand(-600, 600), 260, W - 260);
        for (let x = 50; x < W; x += 104) if (Math.abs(x - gap) > 195) bossShot(x, e.y + 150, Math.PI / 2, bossSpeed() * 0.55);
        a.n++; SFX.play('scatter');
      }
      return a.n >= 2 + (stage ? 1 : 0);
    },
    lunge(e, a, stage, p) {    // the Reaper: lines up on the player, dives the length of the screen and climbs back
      const AIM = 1.1, DOWN = 0.45, UP = 0.85, t = a.t - AIM;
      if (!a.n) { a.n = 1; a.lx = e.bx; SFX.play('capture'); }
      if (a.t < AIM * 0.65) a.lx = clamp(p.x, 260, W - 260);   // the lane locks before the dive
      e.warn = t < 0 ? a.t / AIM : 0;
      a.dy = t < 0 ? -46 * Math.sin(a.t / AIM * Math.PI) : t < DOWN ? 860 * (t / DOWN) * (t / DOWN) : 860 * (1 - Math.pow(clamp((t - DOWN) / UP, 0, 1), 1.6));
      if (t >= DOWN && !a.hit) { a.hit = true; FX.kick(9); SFX.play('boom', 1); }
      return t >= DOWN + UP;
    },
    homing(e, a, stage) {      // the Reaper: seeker drones that chase the player until they are shot down or burn out
      if (a.t >= a.n * 0.42) {
        const s = a.n % 2 ? 1 : -1;
        minion('drone', e.x + s * e.def.guns, e.y + 30, { state: 'drone', ang: Math.PI / 2 + s * 0.9, life: 5.5, sp: 360 });
        a.n++; SFX.play('missile');
      }
      return a.n >= 2 + stage;
    },
    storm(e, a, stage, p) {    // the Titan: columns are marked, then lightning comes down every one of them
      const WARN = 1.05, HOLD = 0.4;
      if (!a.n) {
        a.n = 1; a.cols = [clamp(p.x, 130, W - 130)];
        for (let tries = 0; a.cols.length < 3 + stage && tries < 80; tries++) { const x = rand(140, W - 140); if (a.cols.every(c => Math.abs(c - x) > 300)) a.cols.push(x); }
        SFX.play('capture');
      }
      const on = a.t >= WARN && a.t < WARN + HOLD;
      e.warn = a.t < WARN ? a.t / WARN : 0;
      e.storm = { cols: a.cols, on };
      if (on) {
        if (!a.hit) { a.hit = true; FX.kick(11); SFX.play('boom', 1.3); SFX.play('shatter'); }
        for (const x of a.cols) { if (p.alive && Math.abs(p.x - x) < 72) hurtPlayer(); if (S.wing && Math.abs(S.wing.x - x) < 60) loseWing(); }
      }
      return a.t >= WARN + HOLD + 0.1;
    },
    orbs(e, a, stage) {        // the Titan: slow shells that burst into rings of shots
      if (a.t >= a.n * 0.55) {
        const ang = aimAt(e.x, e.y + e.def.gun) + (a.n % 3 - 1) * 0.32, v = bossSpeed() * 0.5;
        S.eshots.push({ x: e.x, y: e.y + e.def.gun, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, t: 0, shell: 1.15 + 0.2 * a.n });
        a.n++; SFX.play('cryo');
      }
      return a.n >= 3 + (stage === 2 ? 1 : 0);
    },
    blink(e, a, stage, p) {    // the Titan: vanishes in a flash, reappears somewhere else and fires as it arrives
      if (!a.n) { a.n = 1; a.to = clamp(p.x + (Math.random() < 0.5 ? -1 : 1) * rand(320, 720), 430, W - 430); FX.add(F.flare, e.x, e.y, 0, 0, 0.3, 1100, 240, 1.6, 1.5, 0.8, 1, 1); SFX.play('cryo'); }
      e.fade = a.t < 0.35 ? 1 - a.t / 0.35 : a.t < 0.5 ? 0 : Math.min(1, (a.t - 0.5) / 0.3);
      if (a.t >= 0.42 && a.n === 1) { a.n = 2; e.bx = a.to; e.sway = Math.asin(clamp((a.to - W / 2) / e.def.span, -1, 1)); FX.add(F.flare, a.to, e.by, 0, 0, 0.3, 240, 1100, 1.6, 1.5, 0.8, 1, 1); }
      if (a.t >= 0.85 && a.n === 2) {
        a.n = 3;
        for (const s of [-1, 1]) { const ox = e.x + s * e.def.guns, oy = e.y + 200, base = aimAt(ox, oy); for (let k = -2; k <= 2; k++) bossShot(ox, oy, base + k * 0.17, bossSpeed()); }
        SFX.play('eshot');
      }
      return a.t >= 1.3;
    },
    nova(e, a, stage) {        // the Eclipse: wide rings of shots, each with one gap
      if (a.t >= a.n * 0.72) {
        const n = 24, gap = 3 + Math.floor(Math.random() * (n - 6));
        for (let k = 0; k < n; k++) if (Math.abs(k - gap) > 1) bossShot(e.x, e.y + 40, 0.12 + k / (n - 1) * (Math.PI - 0.24), bossSpeed() * 0.6);
        a.n++; FX.add(F.ring, e.x, e.y + 40, 0, 0, 0.5, 200, 1000, 0.9, 0.5, 1.5, 0.6, 1); SFX.play('scatter');
      }
      return a.n >= 2 + stage;
    },
    orbit(e, a, stage, p) {    // the Eclipse: shots gather in a circle round it, then every one flies at the player
      const HOLD = 1.5, n = 10 + stage * 2, turn = a.t * 2.4, R = 310;
      if (!a.n) { a.n = 1; SFX.play('cryo'); }
      if (a.t < HOLD) { e.orbit = { n, turn, r: R * Math.min(1, a.t / 0.5) }; return false; }
      for (let k = 0; k < n; k++) {
        const th = turn + k / n * TAU, ox = e.x + Math.cos(th) * R, oy = e.y + Math.sin(th) * R;
        bossShot(ox, oy, Math.atan2(p.y - oy, p.x - ox) + rand(-0.05, 0.05), bossSpeed() * 0.8);
      }
      e.orbit = null; SFX.play('scatter');
      return true;
    },
    pull(e, a, stage, p) {     // the Eclipse: drags the player in under it while its gun fires straight down
      const LEN = 2.6 + 0.3 * stage;
      if (!a.n) { a.n = 1; SFX.play('sing'); }
      e.pull = Math.min(1, a.t / 0.4) * clamp((LEN - a.t) / 0.3, 0, 1);
      if (p.alive) p.x = clamp(p.x + clamp(e.x - p.x, -1, 1) * Math.min(Math.abs(e.x - p.x), (380 + 40 * stage) * e.pull * dt60), 100, W - 100);
      while (a.t > 0.7 && a.t - 0.7 >= (a.n - 1) * 0.13) { a.n++; bossShot(e.x + rand(-40, 40), e.y + e.def.gun, Math.PI / 2 + rand(-0.1, 0.1), bossSpeed() * 0.95); if (a.n % 3 === 0) SFX.play('eshot'); }
      if (Math.random() < 0.5) { const x = rand(0, W), y = rand(H * 0.5, H); FX.add(F.core, x, y, (e.x - x) * 1.4, (e.y - y) * 1.4, 0.5, 14, 3, 0.8, 0.5, 1.5, 0.8, 1); }
      return a.t >= LEN;
    }
  };  const calm = e => Object.assign(e, { beam: 0, warn: 0, sweep: null, storm: null, orbit: null, pull: 0, fade: 1 });   // nothing left switched on
  function updateBoss(e, dt) {
    const p = S.player, def = e.def;
    e.bt += dt; dt60 = dt;
    if (e.dying > 0) {   // coming apart
      e.by += 30 * dt; e.rot += 0.06 * dt;
      if ((e.smokeT -= dt) <= 0) { e.smokeT = 0.1; FX.explosion(e.x + rand(-420, 420), e.y + rand(-220, 240), rand(0.6, 1.3), true); SFX.play('boom', 1); FX.kick(6); }
      if ((e.dying -= dt) <= 0) finishBoss(e);
      return;
    }
    const frac = e.hp / e.maxHp, stage = frac > 0.66 ? 0 : frac > 0.33 ? 1 : 2, a = e.atk, kind = a ? a.kind : '';
    if (stage !== e.stage) {
      e.stage = stage;
      FX.explosion(e.x + rand(-260, 260), e.y + rand(-60, 120), 1.5); SFX.play('boom', 1.5);
      HUD.banner(stage === 1 ? 'ARMOR BREACHED' : 'CORE EXPOSED', '', 1.4, true);
    }
    // movement: the Queen sweeps slowly from side to side, the Bastion drifts and turns, the Reaper weaves fast
    if (def.type === 'bastion') {
      e.sway += dt * 0.3; e.bx = ease(e.bx, W / 2 + Math.sin(e.sway) * 430, 1.2, dt);
      e.rot += dt * (0.2 + 0.08 * stage) * (kind === 'sweep' ? 0.25 : 1);
    } else if (kind === 'lunge') e.bx = ease(e.bx, a.lx === undefined ? e.bx : a.lx, 7, dt);
    else if (kind === 'beam') e.bx += clamp(p.x - e.bx, -1, 1) * Math.min(Math.abs(p.x - e.bx), (150 + 40 * stage) * dt);
    else if (def.type === 'reaper') { e.sway += dt * (0.7 + 0.15 * stage); e.bx = ease(e.bx, W / 2 + Math.sin(e.sway) * 760, 2.4, dt); }
    else if (kind !== 'blink') { e.sway += dt * ((def.rate || 0.4) + 0.1 * stage); e.bx = ease(e.bx, W / 2 + Math.sin(e.sway) * (def.span || 620), 1.4, dt); }
    e.wob = ease(e.wob, def.type === 'reaper' && kind !== 'lunge' ? Math.sin(e.sway * 2) * 60 : 0, 4, dt);
    e.by = Math.min(def.y, -520 + e.bt * 310) + Math.sin(e.bt * 0.8) * 26 + e.wob + (kind === 'lunge' ? a.dy || 0 : 0);
    e.roll = ease(e.roll, kind === 'beam' || kind === 'lunge' ? 0 : Math.cos(e.sway) * 0.9, 2, dt);
    if (stage && (e.smokeT -= dt) <= 0) {
      e.smokeT = 0.12 / stage; FX.smokePuff(e.x + rand(-380, 380), e.y + rand(-120, 140), 70, 0.3);
      if (Math.random() < 0.4) FX.sparks(e.x + rand(-300, 300), e.y + rand(-80, 120), 3, 420, 1.7, 1.0, 0.4, 0.35, 7);
    }
    if (e.bt < 2.8) return;   // still arriving
    if (frac < e.dropAt) { e.dropAt -= 0.25; S.pickups.push({ kind: dropKind(), x: clamp(e.x + rand(-220, 220), 120, W - 120), y: e.y + 200, t: rand(TAU) }); }   // capsules shaken loose
    if (!a) {
      calm(e);
      if (!p.alive || (e.cool -= dt) > 0) return;
      let next = pick(def.menu[stage].filter(k => k !== e.last));
      if ((next === 'spawn' || next === 'mines' || next === 'homing') && S.enemies.length > 5) next = def.menu[0][0];   // enough of its helpers are out already
      e.last = next; e.atk = { kind: next, t: 0, n: 0 };
      return;
    }
    a.t += dt;
    if (ATTACKS[a.kind](e, a, stage, p)) { e.atk = null; calm(e); e.cool = [1.5, 1.15, 0.85][stage] * (e.soft ? 1.3 : 1); }
  }
  function finishBoss(e) {
    e.alive = false; S.queen = null; S.bossDown = true;
    FX.explosion(e.x, e.y, 3.4); FX.explosion(e.x - 320, e.y, 1.9, true); FX.explosion(e.x + 320, e.y, 1.9, true); FX.explosion(e.x, e.y + 230, 1.6, true);
    FX.add(F.ring, e.x, e.y, 0, 0, 1.0, 240, 3000, 1.7, 1.2, 0.8, 0.9, 1); FX.kick(30); SFX.play('die');
    const pts = 5000 * Math.max(1, Math.round(S.wave / BOSS_EVERY));
    addScore(pts); HUD.popup(e.x, e.y, String(pts), true); HUD.banner(e.def.name + ' DESTROYED', '+' + pts, 2.6);
    for (let k = -1; k <= 1; k++) S.pickups.push({ kind: k ? pick(DROPS) : 'shield', x: clamp(e.x + k * 190, 120, W - 120), y: e.y + 60, t: rand(TAU) });
    for (const m of S.enemies) if (m.minion && m.alive) { m.alive = false; FX.explosion(m.x, m.y, 0.8, true); }
  }
  // ------------------------------------------------------------------ damage, kills, drops
  function addScore(n) {
    S.score += n;
    if (S.score > S.hi && !S.demo) S.hi = S.score;
    if (S.score >= S.nextExtra) { S.lives++; S.nextExtra += S.nextExtra < 100000 ? 50000 : 100000; SFX.play('extra'); HUD.banner('EXTRA SHIP', '', 1.6, true); }
  }
  function damage(e, dmg, x, y, dot = false) {
    if (!e.alive || e.dying) return;
    if (e.frozen > 0) { kill(e, true); return; }
    e.hp -= dmg; e.flash = dot ? Math.max(e.flash, e.T.parts ? 0.18 : 0.3) : e.T.parts ? 0.3 : 0.6;
    if (e.hp <= 0) kill(e, false);
    else if (!dot) { FX.hit(x, y, 1.4, 1.1, 0.7, 0.8); SFX.play('hit'); }
  }
  // What a destroyed ship leaves behind: a Shield Cell while there is room for one, otherwise a weapon you are not using.
  function dropKind() {
    const p = S.player, room = p.stack < MAX_STACK || p.shield < 1;
    if (room && Math.random() < (p.shield < 0.6 || !p.stack ? 0.32 : 0.18)) return 'shield';
    return pick(DROPS.filter(k => k !== p.weapon && (k !== 'sing' || S.sing < MAX_SING)));
  }
  function kill(e, shattered) {
    if (e.def) {   // a boss dies slowly: see updateBoss
      Object.assign(calm(e), { dying: 2.6, hp: 0, atk: null, smokeT: 0 });
      for (const s of S.eshots) FX.sparks(s.x, s.y, 2, 240, ...ENEMY_SHOT, 0.3, 6);
      S.eshots.length = 0; S.chain++; S.chainT = 2.5;
      return;
    }
    e.alive = false;
    const attacking = e.diving || e.state === 'beam', mult = Math.min(8, 1 + Math.floor(++S.chain / 3));
    S.chainT = 2.5; S.kills++;
    const pts = ((attacking ? e.T.dive : e.T.pts) + (shattered ? 50 : 0)) * mult;
    addScore(pts);
    HUD.popup(e.x, e.y, String(pts), mult > 1);
    if (shattered) { FX.shatter(e.x, e.y, e.T.boom); SFX.play('shatter'); }
    FX.explosion(e.x, e.y, shattered ? e.T.boom * 0.6 : e.T.boom); SFX.play('boom', e.T.boom);
    if (e.captive) { S.rescues.push({ x: e.x, y: e.y - 112, t: 0, x0: e.x, y0: e.y - 112 }); addScore(1000); HUD.popup(e.x, e.y - 90, 'RESCUE +1000', true); SFX.play('rescue'); }
    if (S.capture && S.capture.e === e) releaseCapture();
    // capsules: always from an Overlord, sometimes from the rest, more likely the longer it has been
    S.sinceDrop++;
    const chance = e.type === 'overlord' ? 1 : (attacking ? 0.15 : 0.06) + S.sinceDrop * 0.012;
    if (S.pickups.length < 3 && Math.random() < chance) {
      S.sinceDrop = 0;
      S.pickups.push({ kind: dropKind(), x: clamp(e.x, 120, W - 120), y: e.y, t: rand(TAU) });
    }
  }
  // A hit on the player's ship: stacked shield layers go first, then the ship's own shield, then the ship.
  function hurtPlayer() {
    const p = S.player;
    if (!p.alive || p.inv > 0) return;
    if (p.stack > 0 || p.shield >= 0.45) {
      if (p.stack > 0) p.stack--; else { p.shield = Math.max(0, p.shield - 0.5); p.shieldT = 6; }
      p.shieldFlash = 1; p.inv = 0.7;
      SFX.play('shield'); FX.kick(10); FX.sparks(p.x, p.y - 30, 14, 700, 0.5, 0.9, 1.5, 0.4);
    } else {
      p.alive = false; FX.explosion(p.x, p.y, 2.1); FX.explosion(p.x, p.y - 80, 1.0, true); SFX.play('die');
      loseShip();
    }
  }
  function loseShip() {   // the weapon in use goes down with the ship; the reserve carries over to the next one
    const p = S.player;
    p.alive = false; p.weapon = 'pulse'; p.charge = 0; p.stack = 0; S.arc = null; S.lanceOn = false;
    if (S.lives > 0) { S.lives--; S.respawnT = 2.2; } else { S.respawnT = 0; S.overT = 2.6; }
  }
  // An Overlord's beam has caught a ship: it is drawn up into the carrier.
  function beginCapture(e, wing) {
    const src = wing ? S.wing : S.player;
    S.capture = { e, wing, x: src.x, y: src.y, x0: src.x, y0: src.y, t: 0 };
    if (wing) S.wing = null; else { S.player.alive = false; S.arc = null; S.lanceOn = false; }
    SFX.play('capture'); HUD.banner(wing ? 'WINGMAN CAPTURED' : 'SHIP CAPTURED', '', 1.8, true);
  }
  function releaseCapture() {   // the carrier died mid-capture: the ship drops free, as it was
    const c = S.capture, old = S.player;
    S.capture = null;
    if (c.wing) S.rescues.push({ x: c.x, y: c.y, t: 0, x0: c.x, y0: c.y });
    else S.player = Object.assign(newPlayer(), { x: clamp(c.x, 100, W - 100), y: clamp(c.y, CEILING, FLOOR), inv: 2, weapon: old.weapon, charge: old.charge, stack: old.stack, shield: old.shield });
  }
  function updateCapture(dt) {
    const c = S.capture;
    if (!c) return;
    c.t += dt;
    const k = clamp(c.t / 1.5, 0, 1), q = k * k * (3 - 2 * k);
    c.x = lerp(c.x0, c.e.x, q); c.y = lerp(c.y0, c.e.y + 70, q);
    if (k >= 1) {
      c.e.captive = true; c.e.bt = Math.max(c.e.bt, 4.3);
      S.capture = null;
      if (!c.wing) loseShip();
    }
  }

  // ------------------------------------------------------------------ the player's weapons
  const nose = p => p.y - 128;
  function bolt(x, y, vx, vy, dmg, kind) { S.bolts.push({ x, y, vx, vy, dmg, kind, t: 0 }); }
  // The weapon in use is spent (or lost): load the next one waiting in reserve, or fall back to the pulse cannon.
  function nextWeapon(p, announce = true) {
    if (!S.reserve.length) { p.weapon = 'pulse'; p.charge = 0; return; }
    p.weapon = S.reserve.shift(); p.charge = 1; p.cd2 = 0;
    if (announce) { HUD.popup(p.x, p.y - 190, WEAPONS[p.weapon].name, true); SFX.play('pickup'); }
  }
  function spend(amount) {
    const p = S.player;
    if ((p.charge -= amount) <= 0) nextWeapon(p);
  }
  // A capsule collected. A Shield Cell adds a layer (three at most, then it repairs the ship's own shield).
  // A Singularity capsule adds charges for the separate singularity attack. Any other weapon is used at once
  // if you are on the pulse cannon; otherwise it waits in reserve.
  function collect(kind, x, y) {
    const p = S.player;
    let note = WEAPONS[kind].name;
    if (kind === 'shield') {
      if (p.stack < MAX_STACK) { p.stack++; note = 'SHIELD x' + p.stack; } else { p.shield = Math.min(1, p.shield + 0.5); note = 'SHIELD REPAIRED'; }
      p.shieldFlash = 1;
    } else if (kind === 'sing') { note = S.sing >= MAX_SING ? 'SINGULARITY FULL' : 'SINGULARITY x' + (S.sing = Math.min(MAX_SING, S.sing + SING_PER_CAPSULE)); }
    else if (p.weapon === 'pulse') { p.weapon = kind; p.charge = 1; p.cd2 = 0; }
    else if (S.reserve.length < MAX_RESERVE) { S.reserve.push(kind); note += '  »  RESERVE'; }
    else { p.charge = 1; note = 'CHARGE RESTORED'; }
    SFX.play('pickup'); HUD.popup(x, y - 30, note, true);
    FX.add(F.ring, x, y, 0, 0, 0.35, 60, 380, ...WEAPONS[kind].col, 0.9, 1);
  }
  function pulse(p) {
    if (p.cd > 0) return;
    p.cd = 0.135;
    bolt(p.x - 17, nose(p) + 18, 0, -1950, 1, 'pulse'); bolt(p.x + 17, nose(p) + 18, 0, -1950, 1, 'pulse');
    FX.add(F.glow, p.x, nose(p) + 10, 0, -300, 0.07, 120, 50, 0.6, 1.2, 1.6, 0.8, 1);
    SFX.play('pulse');
  }
  function fireArc(p, dt) {
    const pts = [[p.x, nose(p)]], used = [];
    let cx = p.x, cy = nose(p), range = 840, dps = 11.5;
    for (let hop = 0; hop < 5; hop++) {
      let best = null, bd = range * range;
      for (const e of S.enemies) {
        if (!targetable(e) || used.includes(e) || (hop === 0 && e.y > p.y - 60)) continue;
        const d = (e.x - cx) * (e.x - cx) + (e.y - cy) * (e.y - cy);
        if (d < bd) { bd = d; best = e; }
      }
      if (!best) break;
      used.push(best); pts.push([best.x, best.y]); cx = best.x; cy = best.y;
      damage(best, dps * dt, cx, cy, true);
      if (Math.random() < dt * 22) FX.sparks(cx, cy, 2, 520, 0.7, 0.9, 1.5, 0.3, 7);
      range = 370; dps *= 0.86;
    }
    S.arc = pts;
    spend(pts.length > 1 ? dt / 8.5 : dt / 34);
  }
  function fireLance(p, dt) {
    S.lanceOn = true;
    for (const e of S.enemies) if (targetable(e) && e.y < p.y - 70 && Math.abs(e.x - p.x) < (e.T.half || e.T.r * 0.8) + 24) {
      damage(e, 20 * dt, p.x, e.y, true);
      if (Math.random() < dt * 30) FX.sparks(p.x, e.y + e.T.r * 0.5, 2, 620, 1.6, 0.5, 0.8, 0.3, 7);
    }
    for (let i = S.eshots.length - 1; i >= 0; i--) { const s = S.eshots[i]; if (Math.abs(s.x - p.x) < 30 && s.y < p.y - 110) { FX.sparks(s.x, s.y, 3, 300, 1.6, 0.5, 0.8, 0.2, 6); S.eshots.splice(i, 1); } }
    spend(dt / 7);
  }
  function fireWeapons(p, dt) {
    p.cd -= dt; p.cd2 -= dt;
    S.arc = null; S.lanceOn = false;
    if (S.wing) S.wing.cd -= dt;
    if (!input.fire) return;
    if (S.wing && S.wing.cd <= 0) { S.wing.cd = 0.135; bolt(S.wing.x, S.wing.y - 78, 0, -1950, 1, 'pulse'); }
    const w = p.weapon;
    if (w === 'pulse') pulse(p);
    else if (w === 'scatter') {
      if (p.cd <= 0) {
        p.cd = 0.2;
        for (let k = -2; k <= 2; k++) { const a = -Math.PI / 2 + k * 0.2; bolt(p.x + k * 6, nose(p) + 10, Math.cos(a) * 1500, Math.sin(a) * 1500, 1.6, 'scatter'); }
        SFX.play('scatter'); spend(1 / 55);
      }
    } else if (w === 'arc') fireArc(p, dt);
    else if (w === 'lance') fireLance(p, dt);
    else {
      pulse(p);
      if (p.cd2 > 0) return;
      if (w === 'seeker') {
        p.cd2 = 0.36;
        for (const s of [-1, 1]) S.missiles.push({ x: p.x + s * 38, y: p.y - 10, ang: -Math.PI / 2 + s * 0.85, sp: 520, t: 0, target: null, puff: 0 });
        SFX.play('missile'); spend(1 / 20);
      } else if (w === 'cryo') { p.cd2 = 0.9; S.orbs.push({ kind: 'cryo', x: p.x, y: nose(p), vy: -1050, t: 0 }); SFX.play('cryo'); spend(1 / 7); }
    }
  }
  // The singularity is its own attack, apart from the weapon in use: one key press launches one charge,
  // and only one gravity well can be in play at a time.
  function launchSing(p) {
    if (S.sing <= 0) { SFX.play('ui'); return; }
    if (S.wells.length || S.orbs.some(o => o.kind === 'sing')) return;
    S.sing--;
    S.orbs.push({ kind: 'sing', x: p.x, y: nose(p), vy: -720, t: 0 });
    FX.add(F.ring, p.x, nose(p), 0, 0, 0.3, 60, 340, ...WEAPONS.sing.col, 0.9, 1);
    SFX.play('missile');
  }
  function missileTarget(m) {
    let best = null, bs = 1e12;
    for (const e of S.enemies) {
      if (!targetable(e)) continue;
      const taken = e.T.parts ? 0 : S.missiles.reduce((n, o) => n + (o !== m && o.target === e ? 1 : 0), 0);
      const sc = Math.hypot(e.x - m.x, e.y - m.y) + taken * 520;
      if (sc < bs) { bs = sc; best = e; }
    }
    return best;
  }
  function burstMissile(m, direct) {
    FX.explosion(m.x, m.y, 0.5, true); SFX.play('boom', 0.5); FX.kick(2);
    for (const e of S.enemies.slice()) if (targetable(e)) { if (e === direct) damage(e, 4, m.x, m.y); else if (near(e, m.x, m.y, 100)) damage(e, 2, e.x, e.y); }
  }
  function cryoBurst(x, y) {
    const R = 255;
    FX.frost(x, y, R); SFX.play('shatter'); FX.kick(3);
    for (const e of S.enemies) if (targetable(e) && !e.T.parts && Math.hypot(e.x - x, e.y - y) < R + e.T.r * 0.5) e.frozen = e.type === 'overlord' ? 2.8 : 4.8;   // the Queen is too big to freeze
    for (let i = S.eshots.length - 1; i >= 0; i--) if (Math.hypot(S.eshots[i].x - x, S.eshots[i].y - y) < R) S.eshots.splice(i, 1);
  }
  function updateShots(dt) {
    const p = S.player;
    for (let i = S.bolts.length - 1; i >= 0; i--) {
      const b = S.bolts[i];
      b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt;
      let gone = b.y < -80 || b.x < -80 || b.x > W + 80;
      if (!gone) for (const e of S.enemies) if (targetable(e) && near(e, b.x, b.y, 12)) {
        damage(e, b.kind === 'scatter' ? b.dmg * (1 - 0.6 * clamp(b.t / 0.5, 0, 1)) : b.dmg, b.x, b.y); gone = true; break;
      }
      if (gone) S.bolts.splice(i, 1);
    }
    for (let i = S.missiles.length - 1; i >= 0; i--) {
      const m = S.missiles[i];
      m.t += dt; m.sp = Math.min(1500, m.sp + 1700 * dt);
      if (!m.target || !targetable(m.target)) m.target = missileTarget(m);
      if (m.target && m.t > 0.1) m.ang += clamp(angDiff(m.ang, Math.atan2(m.target.y - m.y, m.target.x - m.x)), -7 * dt, 7 * dt);
      m.x += Math.cos(m.ang) * m.sp * dt; m.y += Math.sin(m.ang) * m.sp * dt;
      if ((m.puff -= dt) <= 0) { m.puff = 0.012; FX.smokePuff(m.x - Math.cos(m.ang) * 26, m.y - Math.sin(m.ang) * 26, 30, 0.3); }
      let hit = null;
      for (const e of S.enemies) if (targetable(e) && near(e, m.x, m.y, 16)) { hit = e; break; }
      if (hit || m.t > 3.2 || m.y < -200 || m.y > H + 200 || m.x < -200 || m.x > W + 200) { if (hit || m.t > 3.2) burstMissile(m, hit); S.missiles.splice(i, 1); }
    }
    for (let i = S.orbs.length - 1; i >= 0; i--) {
      const o = S.orbs[i];
      o.t += dt; o.y += o.vy * dt;
      let trip = o.y < (o.kind === 'cryo' ? 210 : 430);
      if (!trip) for (const e of S.enemies) if (targetable(e) && near(e, o.x, o.y, 44)) { trip = true; break; }
      if (!trip) continue;
      if (o.kind === 'cryo') cryoBurst(o.x, o.y); else { S.wells.push({ x: o.x, y: o.y, t: 0, dur: 3.1 }); SFX.play('sing'); }
      S.orbs.splice(i, 1);
    }
    for (let i = S.wells.length - 1; i >= 0; i--) {
      const w = S.wells[i], R = 480;
      w.t += dt;
      for (const e of S.enemies) {
        if (!targetable(e)) continue;
        if (e.T.parts) { if (near(e, w.x, w.y, 60)) damage(e, 17 * dt, e.x, e.y, true); continue; }   // the Queen is torn at, not dragged
        const dx = w.x - e.x, dy = w.y - e.y, d = Math.hypot(dx, dy);
        if (d > R) continue;
        const step = Math.min((260 + 640 * (1 - d / R)) * dt, d);
        if (d > 1) { e.ox += dx / d * step; e.oy += dy / d * step; }
        if (d < 100) damage(e, 17 * dt, e.x, e.y, true);
      }
      for (let k = S.eshots.length - 1; k >= 0; k--) {
        const s = S.eshots[k], dx = w.x - s.x, dy = w.y - s.y, d = Math.hypot(dx, dy);
        if (d < 70) S.eshots.splice(k, 1); else if (d < R) { s.vx += dx / d * 2600 * dt; s.vy += dy / d * 2600 * dt; }
      }
      if (Math.random() < dt * 60) { const a = rand(TAU), d = rand(180, 420); FX.add(F.core, w.x + Math.cos(a) * d, w.y + Math.sin(a) * d, -Math.cos(a) * d * 1.6 - Math.sin(a) * 260, -Math.sin(a) * d * 1.6 + Math.cos(a) * 260, 0.5, 14, 3, 0.8, 0.6, 1.5, 0.9, 1); }
      if (w.t >= w.dur) {
        FX.explosion(w.x, w.y, 1.5); FX.add(F.ring, w.x, w.y, 0, 0, 0.5, 100, 900, 0.9, 0.7, 1.6, 0.8, 1); SFX.play('boom', 1.6);
        for (const e of S.enemies.slice()) if (targetable(e) && near(e, w.x, w.y, 200)) damage(e, 6, e.x, e.y);
        S.wells.splice(i, 1);
      }
    }
    // the swarm's shots
    for (let i = S.eshots.length - 1; i >= 0; i--) {
      const s = S.eshots[i];
      s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.y > H + 40 || s.y < -60 || s.x < -60 || s.x > W + 60) { S.eshots.splice(i, 1); continue; }
      if (s.shell && s.t >= s.shell) {   // the Titan's shells burst
        for (let k = 0; k < 8; k++) bossShot(s.x, s.y, k / 8 * TAU + 0.39, bossSpeed() * 0.55);
        FX.add(F.ring, s.x, s.y, 0, 0, 0.3, 60, 420, 1.6, 1.4, 0.5, 0.8, 1); FX.sparks(s.x, s.y, 8, 500, 1.6, 1.4, 0.5, 0.3, 7); SFX.play('hit');
        S.eshots.splice(i, 1); continue;
      }
      if (S.wing && Math.hypot(s.x - S.wing.x, s.y - S.wing.y) < 34) { loseWing(); S.eshots.splice(i, 1); continue; }
      if (p.alive && p.inv <= 0 && Math.abs(s.x - p.x) < 34 && s.y > p.y - 126 && s.y < p.y + 118) { S.eshots.splice(i, 1); hurtPlayer(); }
    }
  }
  function loseWing() {
    if (!S.wing) return;
    FX.explosion(S.wing.x, S.wing.y, 1.0); SFX.play('boom', 1);
    S.wing = null;
  }

  // ------------------------------------------------------------------ the player
  function updatePlayer(dt) {
    const p = S.player, sing = input.sing;
    input.sing = false;
    if (!p.alive) {
      if (S.respawnT > 0 && !S.capture && (S.respawnT -= dt) <= 0) { S.player = newPlayer(); nextWeapon(S.player, false); }
      else if (S.overT > 0 && !S.capture && (S.overT -= dt) <= 0) gameOver();
      S.arc = null; S.lanceOn = false;
      return;
    }
    p.slow = Math.max(0, p.slow - dt);
    const k = p.slow > 0 ? 0.45 : 1;
    p.vx = ease(p.vx, input.x * 1020 * k, 13, dt); p.vy = ease(p.vy, input.y * 760 * k, 13, dt);
    p.x = clamp(p.x + p.vx * dt, 100, W - 100); p.y = clamp(p.y + p.vy * dt, CEILING, FLOOR);
    p.bank = ease(p.bank, clamp(p.vx / 900, -1, 1), 9, dt);
    p.inv = Math.max(0, p.inv - dt); p.shieldFlash = Math.max(0, p.shieldFlash - dt * 2.4);
    if ((p.shieldT -= dt) <= 0 && p.shield < 1) p.shield = Math.min(1, p.shield + dt * 0.07);
    fireWeapons(p, dt);
    if (sing) launchSing(p);
    if (S.wing) { S.wing.x = ease(S.wing.x, p.x + (p.x > W - 215 ? -92 : 92), 12, dt); S.wing.y = ease(S.wing.y, p.y + 30, 12, dt); }
    // collisions with ships
    for (const e of S.enemies) {
      if (!targetable(e) || e.frozen > 0 && e.state === 'form') continue;
      if (S.wing && near(e, S.wing.x, S.wing.y, 30)) { loseWing(); damage(e, 3, e.x, e.y); continue; }
      if (p.inv > 0) continue;
      if (e.T.parts ? near(e, p.x, p.y - 100, 26) || near(e, p.x, p.y, 26) || near(e, p.x, p.y + 90, 26) : near(e, p.x, clamp(e.y, p.y - 110, p.y + 100), 26)) { damage(e, 3, e.x, e.y); hurtPlayer(); break; }
    }
    for (let i = S.pickups.length - 1; i >= 0; i--) {
      const c = S.pickups[i];
      if (Math.hypot(c.x - p.x, c.y - (p.y - 20)) > 96) continue;
      S.pickups.splice(i, 1);
      collect(c.kind, c.x, c.y);
    }
  }
  function saveHi() { try { localStorage.setItem('swarmbreaker-hi', String(S.hi)); } catch (e) { /* storage unavailable */ } }
  function gameOver() { S.mode = 'over'; SFX.quiet(); SFX.play('over'); saveHi(); }

  // ------------------------------------------------------------------ one step of the game
  function update(dt) {
    S.t += dt;
    if (S.mode !== 'play') return;
    S.formT += dt;
    if (S.phase === 'intro') { if ((S.phaseT += dt) > 1.9) S.phase = 'fight'; }
    else if (S.phase === 'warn') { if ((S.phaseT += dt) > 2.6) { spawnBoss(); S.phase = 'fight'; } }
    else if (S.phase === 'fight') {
      S.fightT += dt;
      for (const q of S.squads) if (!q.done && S.fightT >= q.t) launchSquad(q);
      if (S.squads.every(q => q.done) && !S.enemies.length && S.player.alive && !S.capture) { S.phase = 'clear'; S.phaseT = 0; if (!S.bossDown) HUD.banner('WAVE CLEAR', '', 1.5); }
    } else if ((S.phaseT += dt) > (S.bossDown ? 3.4 : 2.1)) {
      if (S.wave % BOSS_EVERY === 0 && S.bossFor !== S.wave) startBoss(); else nextWave();
    }
    if (S.demo) bot();
    director(dt);
    for (const e of S.enemies) updateEnemy(e, dt);
    if (S.formFire > 0 && S.player.alive && Math.random() < S.formFire * dt) { const c = S.enemies.filter(e => e.state === 'form' && e.type !== 'stinger' && e.frozen <= 0); if (c.length) enemyFire(pick(c)); }
    updateCapture(dt);
    updatePlayer(dt);
    updateShots(dt);
    for (let i = S.enemies.length - 1; i >= 0; i--) if (!S.enemies[i].alive) S.enemies.splice(i, 1);
    for (let i = S.pickups.length - 1; i >= 0; i--) { const c = S.pickups[i]; c.t += dt; c.y += 135 * dt; c.x += Math.sin(c.t * 2) * 34 * dt; if (c.y > H + 80) S.pickups.splice(i, 1); }
    for (let i = S.rescues.length - 1; i >= 0; i--) {   // a freed ship flying down to join up
      const r = S.rescues[i], p = S.player;
      if (!p.alive) r.t = Math.min(r.t, 1.1);            // it waits for you if you are between ships
      const k = clamp((r.t += dt) / 1.5, 0, 1), q = k * k * (3 - 2 * k);
      r.x = lerp(r.x0, p.x + 92, q); r.y = lerp(r.y0, p.y + 30, q);
      if (k >= 1) { S.rescues.splice(i, 1); if (!S.wing && p.alive) S.wing = { x: r.x, y: r.y, cd: 0 }; else addScore(500); }
    }
    if (S.chainT > 0 && (S.chainT -= dt) <= 0) S.chain = 0;
    const q = S.queen;
    SFX.loop('tractor', S.enemies.some(e => e.state === 'beam' && e.beamOn > 0.3)); SFX.loop('arc', !!S.arc); SFX.loop('lance', S.lanceOn || !!q && q.beam > 0.3);
    SFX.setIntensity(q ? 1 : S.phase === 'fight' ? clamp(0.45 + S.enemies.filter(e => e.diving).length * 0.14, 0, 1) : 0.2);
  }
  // Plays the game by itself: for the attract mode and for automated checks.
  function bot() {
    const p = S.player;
    input.fire = !S.still; input.y = 0; input.x = 0;
    if (!p.alive || S.still) return;
    if (S.sing > 0 && !S.wells.length && Math.random() < 0.012 && (S.queen ? S.queen.bt > 4 : S.enemies.filter(e => e.state === 'form').length >= 9)) input.sing = true;
    let dodge = 0;
    for (const s of S.eshots) { const dx = p.x - s.x, dy = p.y - s.y; if (dy > -80 && dy < 460 && Math.abs(dx) < 120) dodge += (dx >= 0 ? 1 : -1) * (1 - Math.abs(dx) / 120) * (1.2 - dy / 460); }
    for (const e of S.enemies) {
      if (!targetable(e)) continue;
      const dx = p.x - e.x, dy = p.y - e.y;
      if (e.diving && dy > -100 && dy < 420 && Math.abs(dx) < 190) dodge += (dx >= 0 ? 1 : -1) * (1 - Math.abs(dx) / 190);
      if (e.state === 'beam' && inBeam(e, p.x, p.y, 110)) dodge += (dx >= 0 ? 1 : -1) * 2;
      if (e.atk && e.atk.kind === 'beam' && Math.abs(dx) < 190) dodge += (dx >= 0 ? 1 : -1) * 3;   // out from under the Queen's main gun
      if (e.atk && e.atk.kind === 'lunge' && e.atk.lx !== undefined && Math.abs(p.x - e.atk.lx) < 420) dodge += (p.x >= e.atk.lx ? 1 : -1) * 3;
      if (e.storm) for (const x of e.storm.cols) if (Math.abs(p.x - x) < 120) dodge += (p.x >= x ? 1 : -1) * 3;
      if (e.pull > 0 && Math.abs(dx) < 240) dodge += (dx >= 0 ? 1 : -1) * 2.5;
      if (e.sweep) { const off = angDiff((e.sweep.a0 + e.sweep.a1) / 2, Math.atan2(dy, dx)); if (Math.abs(off) < 0.66) dodge += (off > 0 ? -1 : 1) * 3; }
    }
    if (Math.abs(dodge) > 0.12) { input.x = clamp(dodge * 3, -1, 1); return; }
    let goal = null, gs = 1e9;
    for (const c of S.pickups) if (c.y > 500) { goal = c; gs = -1; }
    if (gs > 0) for (const e of S.enemies) if (targetable(e)) { const sc = Math.abs(e.x - p.x) - e.y * 0.6 - (e.diving ? 500 : 0); if (sc < gs) { gs = sc; goal = e; } }
    if (goal) input.x = clamp((goal.x - p.x) / 70, -1, 1);
    if (p.x < 180) input.x = Math.max(input.x, 0.4); if (p.x > W - 180) input.x = Math.min(input.x, -0.4);
  }

  // ------------------------------------------------------------------ drawing
  const jit = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s) - 0.5; };
  // Lightning between two points: a jagged line that reshapes ~28 times a second, drawn in three widths.
  function lightning(ax, ay, bx, by, col, seed, width = 1) {
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1, n = Math.max(4, Math.round(len / 34)), tick = Math.floor(S.t * 28), amp = Math.min(46, len * 0.11);
    let px = ax, py = ay;
    for (let i = 1; i <= n; i++) {
      const t = i / n, off = i === n ? 0 : (jit(seed + i, tick) * 2 + jit(seed + i * 3, tick + 9)) * amp * Math.sin(t * Math.PI + 0.25);
      const x = ax + dx * t - dy / len * off, y = ay + dy * t + dx / len * off;
      GFX.line(px, py, x, y, 120 * width, col[0], col[1], col[2], 0.3);
      GFX.line(px, py, x, y, 42 * width, col[0] * 1.5, col[1] * 1.5, col[2] * 1.5, 0.9);
      GFX.line(px, py, x, y, 15 * width, 2.2, 2.2, 2.2, 1);
      if (i % 4 === 2 && i < n) { const a = Math.atan2(dy, dx) + jit(seed + i, tick + 3) * 2.4, l = 50 + 90 * Math.abs(jit(seed, tick + i)); GFX.line(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, 26 * width, col[0] * 1.4, col[1] * 1.4, col[2] * 1.4, 0.7); }
      px = x; py = y;
    }
  }
  function shipFrame(name, roll) {
    const sh = GFX.ships[name];
    return sh.list[clamp(Math.round((roll * 0.5 + 0.5) * (sh.n - 1)), 0, sh.n - 1)];
  }
  // The things a boss launches: mines and seeker drones.
  function drawGadget(e) {
    const cold = e.frozen > 0, r = cold ? 0.6 : 1, g = cold ? 0.9 : 1, b = cold ? 1.3 : 1, flash = cold ? 0.3 : e.flash;
    if (e.type === 'mine') {
      const blink = cold ? 0 : 0.5 + 0.5 * Math.sin(S.t * (e.fuse < 1.2 ? 30 : 9));
      GFX.glow(e.x, e.y, 170, 1.8, 0.35, 0.2, 0.3 + 0.55 * blink);
      GFX.spr(F.mine, e.x, e.y, 1, 1, e.rot, r, g, b, 1, 0, flash);
    } else {
      GFX.glow(e.x - Math.cos(e.rot) * 34, e.y - Math.sin(e.rot) * 34, 140, 1.9, 0.5, 1.6, cold ? 0.2 : 0.9);
      GFX.spr(F.missile, e.x, e.y, 1.9, 1.9, e.rot, r * 1.4, g * 0.7, b * 1.4, 1, 0, flash);
    }
  }
  function drawEnemy(e) {
    if (e.type === 'mine' || e.type === 'drone') { drawGadget(e); return; }
    const f = shipFrame(e.type, e.roll);
    if (e.diving && e.state === 'path' && e.frozen <= 0) { const l = e.T.r * 4.6; GFX.line(e.x, e.y, e.x + Math.sin(e.rot) * l, e.y - Math.cos(e.rot) * l, e.T.r * 2.2, 1.5, 0.36, 0.16, 0.3); }   // exhaust streak
    if (e.frozen > 0) {
      const melt = e.frozen < 0.7 ? 0.5 + 0.5 * Math.sin(S.t * 40) : 1;
      GFX.spr(f, e.x, e.y, e.sc, e.sc, e.rot, 0.6, 0.9, 1.3, 1, 0, 0.3 * melt);
      for (let k = 0; k < 5; k++) { const a = e.ice + k * 1.257, d = e.T.r * 0.5; GFX.spr(F.shard, e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, e.T.r / 70, e.T.r / 70, a + Math.PI / 2, 0.8, 1.1, 1.35, 0.75 * melt, 1); }
      GFX.glow(e.x, e.y, e.T.r * 3.4, 0.35, 0.7, 1.0, 0.3);
    } else GFX.spr(f, e.x, e.y, e.sc, e.sc, e.rot, 1, 1, 1, e.fade === undefined ? 1 : e.fade, 0, e.flash);
    if (e.captive) { const c = Math.cos(e.rot), s = Math.sin(e.rot); GFX.spr(shipFrame('player', 0), e.x + 112 * s, e.y - 112 * c, 0.6, 0.6, e.rot, 1.25, 0.55, 0.55, 1, 0, 0); }
  }
  function drawBeam(e) {
    const a = e.beamOn, y0 = e.y + 96, y1 = 1280, w0 = 30, w1 = 172, [r, g, b] = TRACTOR, flick = 0.9 + 0.1 * Math.sin(S.t * 31);
    GFX.quad(F.cone, e.x - w0, y0, e.x + w0, y0, e.x + w1, y1, e.x - w1, y1, r, g, b, a * 0.8 * flick, 1);
    for (let i = 0; i < 9; i++) {
      const t = ((i - S.t * 1.5) % 9 + 9) % 9 / 9, y = lerp(y0, y1, t), w = lerp(w0, w1, t);
      GFX.sized(F.ring, e.x, y, w * 2.25, w * 0.5, 0, r, g, b, a * 0.55 * (1 - t * 0.55), 1);
    }
    GFX.glow(e.x, y0, 190, r, g, b, a * 0.8);
  }
  // A boss's warning marks and beams: the Bastion's arc, the Reaper's lane, the Queen's main gun.
  function drawBossFx(e) {
    const pulse = 0.35 + 0.65 * Math.abs(Math.sin(S.t * 22)), fl = 0.88 + 0.12 * Math.sin(S.t * 70);
    if (e.storm) {   // the Titan's lightning: a thin mark down each column, then the strike
      for (const x of e.storm.cols) {
        if (e.storm.on) { lightning(x, -40, x, H + 40, [1.0, 0.95, 0.55], x, 1.6); GFX.line(x, -40, x, H + 40, 340, 1.1, 0.95, 0.4, 0.3); GFX.glow(x, H - 80, 500, 1.6, 1.4, 0.6, 0.8); }
        else { GFX.line(x, 0, x, H, 26, 1.7, 1.5, 0.4, 0.55 * pulse); GFX.line(x, 0, x, H, 150, 1.5, 1.3, 0.3, 0.08 * e.warn); GFX.glow(x, H - 60, 240, 1.7, 1.5, 0.4, 0.5 * e.warn); }
      }
      return;
    }
    if (e.orbit) {   // the Eclipse's gathered shots
      for (let k = 0; k < e.orbit.n; k++) { const th = e.orbit.turn + k / e.orbit.n * TAU, x = e.x + Math.cos(th) * e.orbit.r, y = e.y + Math.sin(th) * e.orbit.r; GFX.glow(x, y, 110, ...ENEMY_SHOT, 0.95); GFX.sized(F.core, x, y, 34, 34, 0, 2.4, 2.0, 1.7, 1, 1); }
    }
    if (e.pull > 0) {   // the Eclipse's drag: light bending in toward it
      GFX.glow(e.x, e.y + 20, 900, 0.6, 0.35, 1.3, 0.45 * e.pull);
      for (let i = -5; i <= 5; i++) if (i) GFX.line(e.x + i * 250, H + 40, e.x + i * 40, e.y + 240, 70, 0.7, 0.4, 1.5, 0.1 * e.pull);
    }
    if (e.sweep) {
      const sw = e.sweep, ray = (ang, w, r, g, b, al) => GFX.line(e.x + Math.cos(ang) * 150, e.y + Math.sin(ang) * 150, e.x + Math.cos(ang) * 2500, e.y + Math.sin(ang) * 2500, w, r, g, b, al);
      if (e.warn > 0) {
        ray(sw.a0, 28, 1.9, 0.32, 0.2, 0.6 * pulse); ray(sw.a1, 28, 1.9, 0.32, 0.2, 0.6 * pulse);
        for (let k = 1; k < 8; k++) ray(lerp(sw.a0, sw.a1, k / 8), 170, 1.6, 0.25, 0.15, 0.07 * e.warn);
      }
      if (sw.on) { ray(sw.ang, 520 * fl, 1.5, 0.25, 0.12, 0.4); ray(sw.ang, 230 * fl, 2.2, 0.7, 0.3, 0.95); ray(sw.ang, 90, 2.6, 2.3, 2.0, 1); }
      GFX.glow(e.x, e.y, 320 + 260 * e.warn, 1.9, 0.5, 0.3, 0.8);
      return;
    }
    if (e.atk && e.atk.kind === 'lunge') {
      if (e.warn > 0 && e.atk.lx !== undefined) {
        const x = e.atk.lx, y0 = e.y + 160, end = H + 60;
        GFX.line(x - 320, y0, x - 320, end, 24, 1.9, 0.32, 0.2, 0.55 * pulse); GFX.line(x + 320, y0, x + 320, end, 24, 1.9, 0.32, 0.2, 0.55 * pulse);
        GFX.line(x, y0, x, end, 640, 1.6, 0.25, 0.15, 0.1 * e.warn);
        GFX.glow(e.x, e.y + 120, 560, 1.9, 0.4, 0.3, 0.55 * e.warn);
      }
      return;
    }
    const x = e.x, y = e.y + e.def.gun, end = H + 80;
    if (e.warn > 0) {
      GFX.line(x, y, x, end, 30, 1.9, 0.32, 0.2, 0.6 * pulse); GFX.line(x, y, x, end, 220 * e.warn, 1.6, 0.25, 0.15, 0.14);
      GFX.glow(x, y, 160 + 300 * e.warn, 1.9, 0.5, 0.3, 0.9);
    }
    if (e.beam > 0) {
      const b = e.beam;
      GFX.line(x, y, x, end, 520 * fl * b, 1.5, 0.25, 0.12, 0.4); GFX.line(x, y, x, end, 230 * fl * b, 2.2, 0.7, 0.3, 0.95); GFX.line(x, y, x, end, 90 * b, 2.6, 2.3, 2.0, 1);
      for (let i = 0; i < 8; i++) GFX.sized(F.ring, x, y + (i * 170 + S.t * 1100) % 1360, 300 * b, 70, 0, 1.8, 0.5, 0.25, 0.6, 1);
      GFX.glow(x, y, 520, 2.2, 0.8, 0.4, 1);
    }
  }  function drawPlayerShip(x, y, bank, scale, alpha, power, tint) {
    const f = shipFrame('player', bank), fl = 0.82 + 0.18 * Math.sin(S.t * 47) * Math.sin(S.t * 31);
    for (const [dx, w, l] of [[-33, 46, 190], [33, 46, 190], [0, 34, 120]])
      GFX.sized(F.glow, x + (dx + bank * 5) * scale, y + (122 + l * 0.22 * power) * scale, w * scale, l * scale * power * fl, 0, 0.45, 0.95, 1.9, alpha * 0.9, 1);
    GFX.spr(f, x, y, scale, scale, 0, tint[0], tint[1], tint[2], alpha, 0, 0);
  }
  const WHITE = [1, 1, 1];
  function draw() {
    const p = S.player, t = S.t;
    BG.draw(t);
    if (S.mode === 'title') return;
    for (const e of S.enemies) if (e.state === 'beam' && e.beamOn > 0) drawBeam(e);
    for (const w of S.wells) {
      const k = Math.min(1, w.t / 0.35) * Math.min(1, (w.dur - w.t) / 0.25), sz = 250 * k;
      GFX.glow(w.x, w.y, 900 * k, 0.5, 0.36, 1.1, 0.5);
      GFX.sized(F.swirl, w.x, w.y, sz * 3.2, sz * 3.2, -t * 3.2, 0.9, 0.7, 1.7, 0.9, 1);
      GFX.sized(F.swirl, w.x, w.y, sz * 2.2, sz * 2.2, -t * 5 + 2, 1.6, 1.4, 2.0, 0.8, 1);
      GFX.sized(F.hole, w.x, w.y, sz, sz, 0, 1.6, 1.4, 2.2, 1, 0);
    }
    for (const e of S.enemies) if (e.state === 'boss' ? e.alive : e.state === 'form' && targetable(e)) drawEnemy(e);
    if (S.queen) drawBossFx(S.queen);
    for (const e of S.enemies) if (e.state !== 'form' && e.state !== 'boss' && targetable(e)) drawEnemy(e);
    for (const c of S.pickups) {
      const col = WEAPONS[c.kind].col, pul = 0.5 + 0.5 * Math.sin(c.t * 5);
      GFX.glow(c.x, c.y, 230 + 50 * pul, col[0], col[1], col[2], 0.45);
      GFX.spr(F['pickup_' + c.kind], c.x, c.y, 0.8 + 0.05 * pul, 0.8 + 0.05 * pul, Math.sin(c.t * 1.5) * 0.12);
    }
    for (const b of S.bolts) {
      const k = b.kind === 'scatter' ? 0.026 : 0.031, col = WEAPONS[b.kind].col, x1 = b.x - b.vx * k, y1 = b.y - b.vy * k;
      GFX.line(b.x, b.y, x1, y1, 46, col[0], col[1], col[2], 0.9); GFX.line(b.x, b.y, x1, y1, 15, 2, 2, 2, 1);
      GFX.glow(b.x, b.y, 80, col[0], col[1], col[2], 0.8);
    }
    for (const s of S.eshots) {
      if (s.shell) { const k = 1 + 0.25 * Math.sin(t * 30); GFX.glow(s.x, s.y, 230 * k, 1.6, 1.4, 0.5, 0.95); GFX.sized(F.core, s.x, s.y, 70, 70, 0, 2.4, 2.3, 1.8, 1, 1); GFX.sized(F.ring, s.x, s.y, 120, 120, 0, 1.6, 1.4, 0.5, 0.7, 1); }
      else { GFX.glow(s.x, s.y, 92, ...ENEMY_SHOT, 0.95); GFX.sized(F.core, s.x, s.y, 30, 30, 0, 2.4, 2.0, 1.7, 1, 1); }
    }
    for (const m of S.missiles) {
      GFX.glow(m.x - Math.cos(m.ang) * 30, m.y - Math.sin(m.ang) * 30, 110, 1.8, 1.0, 0.4, 0.95);
      GFX.spr(F.missile, m.x, m.y, 1.25, 1.25, m.ang);
    }
    for (const o of S.orbs) {
      if (o.kind === 'cryo') { GFX.glow(o.x, o.y, 170, 0.5, 0.95, 1.4, 0.9); GFX.sized(F.core, o.x, o.y, 44, 44, 0, 2, 2.2, 2.4, 1, 1); GFX.sized(F.ring, o.x, o.y, 84, 84, 0, 0.7, 1.1, 1.4, 0.8, 1); }
      else { GFX.glow(o.x, o.y, 210, 0.7, 0.5, 1.5, 0.9); GFX.sized(F.hole, o.x, o.y, 56, 56, 0, 1.6, 1.4, 2.2, 1, 0); }
    }
    for (const r of S.rescues) drawPlayerShip(r.x, r.y, 0, 0.62, 1, 0.7, WHITE);
    if (S.capture) { const c = S.capture; GFX.spr(shipFrame('player', 0), c.x, c.y, lerp(c.wing ? 0.62 : 1, 0.6, clamp(c.t / 1.5, 0, 1)), undefined, c.t * 7, TRACTOR[0] * 1.2 + 0.4, TRACTOR[1], TRACTOR[2] + 0.2, 1, 0, 0.25); }
    if (S.wing) drawPlayerShip(S.wing.x, S.wing.y, p.bank * 0.7, 0.62, 1, 0.8, WHITE);
    if (p.alive) {
      const blink = p.inv > 0 && Math.sin(t * 34) > 0.2 ? 0.35 : 1;
      if (p.shield > 0.02) {
        const a = (0.16 + 0.75 * p.shieldFlash + (p.inv > 0.8 ? 0.2 : 0)) * (0.5 + 0.5 * p.shield);
        GFX.sized(F.shield, p.x, p.y - 6, 214, 356, 0, 0.44, 0.85, 1.25, a, 1);
      }
      for (let k = 1; k <= p.stack; k++) GFX.sized(F.shield, p.x, p.y - 6, 214 + 42 * k, 356 + 48 * k, 0, TRACTOR[0], TRACTOR[1], TRACTOR[2], 0.24 + 0.6 * p.shieldFlash, 1);   // stacked layers
      drawPlayerShip(p.x, p.y, p.bank, 1, blink, 0.75 + 0.5 * clamp(-p.vy / 760, -0.4, 1) + (input.fire ? 0.06 : 0), WHITE);
      if (S.lanceOn) {
        const col = WEAPONS.lance.col, x = p.x, y0 = nose(p) + 8, fl = 0.85 + 0.15 * Math.sin(t * 60);
        GFX.line(x, y0, x, -60, 260 * fl, col[0], col[1], col[2], 0.35); GFX.line(x, y0, x, -60, 96 * fl, col[0] * 1.6, col[1] * 1.6, col[2] * 1.6, 0.95); GFX.line(x, y0, x, -60, 34, 2.4, 2.2, 2.3, 1);
        for (let i = 0; i < 8; i++) { const y = y0 - ((i * 170 + t * 900) % 1360); GFX.sized(F.ring, x, y, 120, 34, 0, col[0], col[1], col[2], 0.6, 1); }
        GFX.glow(x, y0, 260, col[0] * 1.5, col[1] * 1.5, col[2] * 1.5, 1);
      }
      if (S.arc) {
        const col = WEAPONS.arc.col, pts = S.arc;
        if (pts.length === 1) lightning(pts[0][0], pts[0][1], pts[0][0] + jit(1, Math.floor(t * 20)) * 240, pts[0][1] - 170, col, 3, 0.6);
        for (let i = 0; i < pts.length - 1; i++) {
          lightning(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], col, i * 17 + 5, 1 - i * 0.12);
          GFX.sized(F.flare, pts[i + 1][0], pts[i + 1][1], 330 - i * 30, 330 - i * 30, jit(i, Math.floor(t * 24)) * 3, col[0] * 1.5, col[1] * 1.5, col[2] * 1.5, 0.95, 1);
        }
        GFX.glow(pts[0][0], pts[0][1], 200, col[0] * 1.6, col[1] * 1.6, col[2] * 1.6, 1);
      }
    }
    FX.draw();
  }

  function init() { try { S.hi = Number(localStorage.getItem('swarmbreaker-hi')) || 0; } catch (e) { S.hi = 0; } }
  return { S, input, WEAPONS, MAX_STACK, MAX_SING, init, newGame, update, draw, saveHi, collect, toTitle() { saveHi(); S.mode = 'title'; S.demo = false; SFX.quiet(); FX.clear(); } };
})();
