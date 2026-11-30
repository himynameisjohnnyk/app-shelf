// hud.js: the on-screen display and the menu screens. Plain HTML laid over the game canvas, in a
// 2560 x 1440 stage that is scaled with it, so text stays sharp at any window size.
'use strict';

const HUD = (() => {
  const $ = id => document.getElementById(id);
  const el = {}, shown = {}, capIcon = {};
  let bannerT = 0, toastT = 0, screen = '';
  const set = (key, value) => { if (shown[key] !== value) { shown[key] = value; el[key].textContent = value; } };
  const pad = (n, w) => String(Math.max(0, Math.floor(n))).padStart(w, '0');

  // A small picture cut from the sprite atlas (reserve-ship icons, capsule icons).
  function atlasImage(name, height) {
    const [x, y, w, h] = ATLAS.frames[name], c = document.createElement('canvas'), k = height / h;
    c.width = Math.round(w * k); c.height = height;
    const cx = c.getContext('2d'); cx.imageSmoothingQuality = 'high';
    cx.drawImage($('atlas-img'), x, y, w, h, 0, 0, c.width, c.height);
    return c;
  }
  function init() {
    for (const id of ['score', 'hi', 'wave', 'chain', 'lives', 'shield', 'stacks', 'sing', 'charge', 'wname', 'wsub', 'reserve', 'boss', 'boss-name', 'boss-hp', 'banner', 'banner-t', 'banner-s', 'popups', 'toast', 'hud',
      'title', 'pause', 'over', 'over-score', 'over-hi', 'over-wave', 'title-hi', 'legend', 'demo', 'title-quit']) el[id] = $(id);
    const names = { scatter: 'Scatter Cannon', arc: 'Arc Caster', lance: 'Lance Beam', seeker: 'Seeker Swarm', cryo: 'Cryo Burst', sing: 'Singularity (E)', shield: 'Shield Cell' };
    for (const kind in names) {
      const item = document.createElement('div'); item.className = 'cap';
      const label = document.createElement('span'); label.textContent = names[kind];
      const icon = atlasImage('pickup_' + kind, 92);
      capIcon[kind] = icon.toDataURL();
      item.append(icon, label);
      el.legend.append(item);
    }
    el.shipIcon = atlasImage('player_7', 96).toDataURL();
    for (let i = 0; i < Game.MAX_STACK; i++) el.stacks.append(document.createElement('i'));
    for (let i = 0; i < Game.MAX_SING; i++) el.sing.append(document.createElement('i'));
  }
  function update(S, paused) {
    const playing = S.mode === 'play' || S.mode === 'over';
    const want = S.mode === 'title' ? 'title' : S.mode === 'over' ? 'over' : paused ? 'pause' : '';
    if (want !== screen) {
      screen = want;
      for (const k of ['title', 'pause', 'over']) el[k].classList.toggle('on', k === want);
      if (want === 'over') { el['over-score'].textContent = pad(S.score, 7); el['over-wave'].textContent = 'REACHED WAVE ' + pad(S.wave, 2); el['over-hi'].textContent = S.score >= S.hi && S.score > 0 && !S.demo ? 'NEW HIGH SCORE' : 'HIGH SCORE ' + pad(S.hi, 7); }
      if (want === 'title') el['title-hi'].textContent = pad(S.hi, 7);
    }
    el.hud.classList.toggle('on', playing);
    el.demo.classList.toggle('on', S.mode === 'play' && S.demo);
    if (!playing) return;
    const p = S.player;
    set('score', pad(S.score, 7)); set('hi', pad(S.hi, 7)); set('wave', pad(S.wave, 2));
    const mult = Math.min(8, 1 + Math.floor(S.chain / 3));
    set('chain', mult > 1 ? 'x' + mult + ' CHAIN' : '');
    if (shown.livesN !== S.lives) {
      shown.livesN = S.lives;
      el.lives.textContent = '';
      for (let i = 0; i < Math.min(S.lives, 6); i++) { const im = document.createElement('img'); im.src = el.shipIcon; im.alt = ''; el.lives.append(im); }
    }
    const sh = Math.round(p.shield * 100), ch = Math.round((p.weapon === 'pulse' ? 1 : p.charge) * 100);
    if (shown.sh !== sh) { shown.sh = sh; el.shield.style.width = sh + '%'; el.shield.classList.toggle('low', sh < 45); }
    if (shown.ch !== ch) { shown.ch = ch; el.charge.style.width = ch + '%'; }
    if (shown.sing !== S.sing) { shown.sing = S.sing; [...el.sing.children].forEach((pip, i) => pip.classList.toggle('on', i < S.sing)); }
    if (shown.stack !== p.stack) { shown.stack = p.stack; [...el.stacks.children].forEach((pip, i) => pip.classList.toggle('on', i < p.stack)); }
    // the weapon in use, and the ones waiting behind it
    const queue = S.reserve.join();
    if (shown.weapon !== p.weapon || shown.queue !== queue) {
      shown.weapon = p.weapon; shown.queue = queue;
      const w = Game.WEAPONS[p.weapon], c = w.col.map(v => Math.round(v * 255));
      el.wname.textContent = w.name;
      el.wsub.textContent = S.reserve.length ? 'NEXT: ' + Game.WEAPONS[S.reserve[0]].name : p.weapon === 'pulse' ? 'STANDARD ISSUE' : 'SPECIAL WEAPON';
      el.charge.style.background = `rgb(${c[0]},${c[1]},${c[2]})`; el.charge.style.boxShadow = `0 0 18px rgba(${c[0]},${c[1]},${c[2]},0.9)`;
      el.reserve.textContent = '';
      for (const kind of S.reserve) { const im = document.createElement('img'); im.src = capIcon[kind]; im.alt = ''; el.reserve.append(im); }
    }
    // the boss's health
    const q = S.queen, bossOn = !!q && q.bt > 1.2;
    if (shown.bossOn !== bossOn) { shown.bossOn = bossOn; el.boss.classList.toggle('on', bossOn); }
    if (bossOn) set('boss-name', q.def.name);
    if (bossOn) { const hp = Math.round(Math.max(0, q.hp) / q.maxHp * 1000) / 10; if (shown.bossHp !== hp) { shown.bossHp = hp; el['boss-hp'].style.width = hp + '%'; } }
  }
  // Called every frame with real time, so banners and toasts time out even while paused.
  function tick(dt) {
    if (bannerT > 0 && (bannerT -= dt) <= 0) el.banner.classList.remove('on');
    if (toastT > 0 && (toastT -= dt) <= 0) el.toast.classList.remove('on');
  }
  function banner(text, sub = '', seconds = 2, small = false, alert = false) {
    el['banner-t'].textContent = text; el['banner-s'].textContent = sub;
    el.banner.classList.toggle('small', small); el.banner.classList.toggle('alert', alert);
    el.banner.classList.remove('on'); void el.banner.offsetWidth; el.banner.classList.add('on');
    bannerT = seconds;
  }
  function toast(text) { el.toast.textContent = text; el.toast.classList.add('on'); toastT = 1.6; }
  function popup(x, y, text, hot = false) {
    if (el.popups.childElementCount > 24) el.popups.firstChild.remove();
    const d = document.createElement('div');
    d.className = hot ? 'pop hot' : 'pop'; d.textContent = text;
    d.style.left = Math.round(x) + 'px'; d.style.top = Math.round(y) + 'px';
    d.addEventListener('animationend', () => d.remove());
    el.popups.append(d);
  }
  function clear() { el.popups.textContent = ''; el.banner.classList.remove('on'); bannerT = 0; }
  return { init, update, tick, banner, toast, popup, clear, showQuit(on) { el['title-quit'].hidden = !on; } };
})();
