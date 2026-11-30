// boot.js: starts everything, runs the frame loop, and turns keys and gamepad into game input.
'use strict';

(() => {
  const canvas = document.getElementById('game'), stage = document.getElementById('stage');
  const q = new URLSearchParams(location.search), shell = window.shell || null;
  const keys = new Set();
  let last = 0, paused = false, idle = 0, overT = 0, padStart = false, padSing = false;

  function layout() {
    const r = GFX.resize();
    stage.style.transform = `translate(${r.x}px, ${r.y}px) scale(${r.scale})`;
  }
  function fullscreen() {
    if (shell) shell.toggleFullscreen();
    else if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  }
  const S = () => Game.S;
  // Test and demo runs: ?wave=5 starts at that wave, &boss goes straight to the boss that follows it,
  // and ?give=arc,lance,shield hands the player capsules as if collected.
  function setUp() {
    const skip = () => { S().enemies.length = 0; S().squads.forEach(s => { s.done = true; }); S().phase = 'clear'; S().phaseT = 9; Game.update(1 / 60); };
    while (S().wave < (Number(q.get('wave')) || 1)) skip();
    if (q.has('boss')) skip();
    (q.get('give') || '').split(',').filter(Boolean).forEach(k => Game.collect(k, S().player.x, S().player.y - 200));
  }
  function start() { paused = false; idle = 0; HUD.clear(); Game.newGame(false); }
  function toTitle() { paused = false; idle = 0; HUD.clear(); Game.toTitle(); }
  function setPaused(on) { if (S().mode !== 'play' || S().demo) return; paused = on; if (on) SFX.quiet(); SFX.play('ui'); }

  // One "confirm" or "back" press, from the keyboard or a gamepad.
  function press(kind) {
    const mode = S().mode;
    idle = 0;
    if (mode === 'title') { if (kind === 'ok') start(); else if (shell) shell.quit(); }
    else if (mode === 'over') { if (S().demo || kind === 'back') toTitle(); else if (overT > 0.8) start(); }
    else if (S().demo) { if (kind === 'ok') start(); else toTitle(); }
    else if (paused) { if (kind === 'quit') toTitle(); else setPaused(false); }
    else if (kind === 'back') setPaused(true);
  }
  addEventListener('keydown', e => {
    SFX.boot();
    if (e.repeat) return;
    const k = e.code;
    keys.add(k);
    if (k === 'F11' || (e.altKey && (k === 'Enter' || k === 'NumpadEnter'))) { e.preventDefault(); fullscreen(); }
    else if (k === 'KeyM') HUD.toast(SFX.toggleMusic() ? 'MUSIC ON' : 'MUSIC OFF');
    else if (k === 'KeyN') HUD.toast(SFX.toggleSound() ? 'SOUND ON' : 'SOUND OFF');
    else if (k === 'Enter' || k === 'NumpadEnter') press('ok');
    else if (k === 'Space') { if (S().mode !== 'play' || S().demo || paused) press('ok'); }
    else if (k === 'Escape') press('back');
    else if (k === 'KeyP') { if (S().mode === 'play') press('back'); }
    else if (k === 'KeyQ' && paused) press('quit');
    else if (k === 'KeyE') { if (S().mode === 'play' && !S().demo && !paused) Game.input.sing = true; }
    if (k.startsWith('Arrow') || k === 'Space') e.preventDefault();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); if (S().mode === 'play' && !S().demo && !paused) setPaused(true); });
  addEventListener('resize', () => { layout(); if (q.has('test')) render(); });   // a test run has no frame loop to redraw it
  addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('beforeunload', () => Game.saveHi());

  function readInput() {
    if (S().demo) return;
    const has = (...codes) => codes.some(c => keys.has(c));
    let x = (has('ArrowRight', 'KeyD') ? 1 : 0) - (has('ArrowLeft', 'KeyA') ? 1 : 0), y = (has('ArrowDown', 'KeyS') ? 1 : 0) - (has('ArrowUp', 'KeyW') ? 1 : 0);
    let fire = has('Space', 'KeyZ', 'KeyJ', 'ControlLeft');
    const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(g => g && g.connected) : null;
    if (gp) {
      const dz = v => (Math.abs(v) < 0.25 ? 0 : v), b = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
      x = clamp(x + dz(gp.axes[0] || 0) + (b(15) ? 1 : 0) - (b(14) ? 1 : 0), -1, 1);
      y = clamp(y + dz(gp.axes[1] || 0) + (b(13) ? 1 : 0) - (b(12) ? 1 : 0), -1, 1);
      fire = fire || b(0) || b(2) || b(7);
      const sg = b(1) || b(3) || b(5);   // B, Y or right bumper: singularity
      if (sg && !padSing && S().mode === 'play' && !paused) Game.input.sing = true;
      padSing = sg;
      const st = b(9);
      if (st && !padStart) { SFX.boot(); press(S().mode === 'play' && !paused && !S().demo ? 'back' : 'ok'); }
      else if (b(0) && S().mode !== 'play' && !padStart) { SFX.boot(); press('ok'); }
      padStart = st || (b(0) && S().mode !== 'play');
    }
    Game.input.x = x; Game.input.y = y; Game.input.fire = fire;
  }
  function step(dt) {
    readInput();
    if (!paused) {
      BG.update(dt, S().mode === 'play' ? 1 : 0.45);
      Game.update(dt);
      FX.update(dt);
    }
    const mode = S().mode;
    overT = mode === 'over' ? overT + dt : 0;
    if (mode === 'title') { if ((idle += dt) > 16) { idle = 0; HUD.clear(); Game.newGame(true); } }
    else if (mode === 'over' && S().demo && overT > 3) toTitle();
    HUD.tick(dt);
    HUD.update(S(), paused);
    document.body.classList.toggle('playing', mode === 'play' && !paused);   // hides the mouse pointer
  }
  function render() {
    const sh = paused ? 0 : FX.shake;
    GFX.begin(rand(-sh, sh), rand(-sh, sh));
    Game.draw();
    GFX.end(S().t, { fade: paused ? 0.6 : 1 });
  }
  let perfN = 0, perfSum = 0, perfMax = 0;
  function frame(now) {
    const raw = now - last, dt = Math.min(0.034, Math.max(0.001, raw / 1000));
    last = now;
    if (q.has('fps')) { perfN++; perfSum += raw; perfMax = Math.max(perfMax, raw); if (perfN === 240) { console.log('frames: avg ' + (perfSum / perfN).toFixed(2) + ' ms, worst ' + perfMax.toFixed(1) + ' ms, particles ' + FX.count + ', canvas ' + canvas.width + 'x' + canvas.height + ', audio ' + SFX.state); perfN = 0; perfSum = 0; perfMax = 0; } }
    step(dt); render();
    requestAnimationFrame(frame);
  }

  addEventListener('load', () => {
    try {
      const test = q.has('test');
      if (q.has('seed')) Math.random = seeded(Number(q.get('seed')));   // repeatable test runs
      GFX.init(canvas, document.getElementById('atlas-img'), { preserve: test || q.has('demo') });
      BG.init(); HUD.init(); Game.init();
      HUD.showQuit(!!shell);
      layout();
      if (test) {
        // ?test=SECONDS[&weapon=arc][&wave=5]: the bot plays that long with no display, then one frame is drawn.
        Game.newGame(true);
        const want = q.get('weapon');
        S().force = q.get('force'); S().still = q.has('still');
        setUp();
        document.body.classList.add('test');
        for (let i = 0, n = Math.round(Number(q.get('test')) * 60); i < n; i++) {
          if (want && S().player.alive) { S().player.weapon = want; S().player.charge = 1; }
          if (q.has('god') && S().player) { S().player.inv = Math.max(S().player.inv, 0.2); }
          BG.update(1 / 60); Game.update(1 / 60); FX.update(1 / 60); HUD.tick(1 / 60);
        }
        HUD.update(S(), false);
        render();
        document.title = `done wave=${S().wave} score=${S().score} lives=${S().lives} enemies=${S().enemies.length} mode=${S().mode} boss=${S().queen ? Math.round(S().queen.hp) : '-'} reserve=${S().reserve.length} hdr=${GFX.hdr}`;
        console.log(document.title);
        return;
      }
      if (q.has('audio')) SFX.boot();   // test runs: exercise the sound code without a key press
      if (q.has('demo')) { Game.newGame(true); setUp(); }
      requestAnimationFrame(t => { last = t; requestAnimationFrame(frame); });
    } catch (err) {
      const f = document.getElementById('fatal');
      f.hidden = false; f.textContent = 'Swarmbreaker could not start.\n\n' + (err && err.message ? err.message : err);
      document.title = 'error ' + (err && err.stack ? err.stack : err);
    }
  });
})();
