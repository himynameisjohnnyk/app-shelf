// audio.js: every sound is synthesised with Web Audio (no sound files): one-shot effects, three looping
// weapon/beam tones, and a small step sequencer for the background music.
'use strict';

const SFX = (() => {
  let ac = null, master, sfx, music, noise, delay;
  let sfxOn = true, musicOn = true, timer = 0, step = 0, nextT = 0, intensity = 0;
  const last = {}, loops = {};

  function boot() {   // called from the first key press: browsers only start audio after a gesture
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; return; }
    master = ac.createGain(); master.gain.value = 0.85;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5;
    master.connect(comp); comp.connect(ac.destination);
    sfx = ac.createGain(); sfx.gain.value = sfxOn ? 1 : 0; sfx.connect(master);
    music = ac.createGain(); music.gain.value = musicOn ? 0.5 : 0; music.connect(master);
    delay = ac.createDelay(1); delay.delayTime.value = 0.31;
    const fb = ac.createGain(); fb.gain.value = 0.34; delay.connect(fb); fb.connect(delay); delay.connect(music);
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    nextT = ac.currentTime + 0.1;
    timer = setInterval(schedule, 50);
  }
  const ok = (name, gap) => { if (!ac) return false; const t = ac.currentTime; if (t - (last[name] || -9) < gap) return false; last[name] = t; return true; };

  function tone(type, f0, f1, dur, vol, at = 0, dest = sfx, attack = 0.004) {
    const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.03);
  }
  function burst(dur, vol, kind, f0, f1, q = 0.9, at = 0, dest = sfx) {
    const t = ac.currentTime + at, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noise; s.loop = true; f.type = kind; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.03);
  }
  const S = {
    pulse() { if (ok('pulse', 0.07)) { tone('square', 940, 250, 0.09, 0.045); tone('sawtooth', 1500, 520, 0.05, 0.025); } },
    scatter() { if (ok('scatter', 0.09)) { burst(0.13, 0.13, 'bandpass', 1900, 600); tone('sawtooth', 520, 140, 0.11, 0.05); } },
    eshot() { if (ok('eshot', 0.08)) tone('sine', 380, 190, 0.15, 0.05); },
    hit() { if (ok('hit', 0.04)) { burst(0.05, 0.09, 'highpass', 2600, 2600); tone('triangle', 520, 260, 0.06, 0.05); } },
    boom(size = 1) { if (ok('boom', 0.05)) { burst(0.45 + 0.35 * size, 0.32 + 0.1 * size, 'lowpass', 1500, 80); tone('sine', 120, 34, 0.4 + 0.2 * size, 0.4); } },
    die() { if (ok('die', 0.3)) { burst(1.2, 0.5, 'lowpass', 2200, 60); tone('sawtooth', 420, 40, 0.9, 0.2); tone('sine', 100, 28, 1.0, 0.5); } },
    shield() { if (ok('shield', 0.1)) { tone('sine', 540, 130, 0.32, 0.2); burst(0.2, 0.12, 'bandpass', 900, 300); } },
    pickup() { if (ok('pickup', 0.1)) [660, 990, 1320].forEach((f, i) => tone('triangle', f, f, 0.12, 0.09, i * 0.07)); },
    missile() { if (ok('missile', 0.12)) burst(0.32, 0.1, 'bandpass', 500, 2400, 1.4); },
    cryo() { if (ok('cryo', 0.15)) { tone('sine', 2400, 600, 0.36, 0.08); burst(0.3, 0.07, 'highpass', 4200, 4200); } },
    shatter() { if (ok('shatter', 0.05)) { burst(0.26, 0.18, 'highpass', 3200, 2400); tone('triangle', 1900, 900, 0.12, 0.06); } },
    sing() { if (ok('sing', 0.3)) { tone('sine', 92, 30, 1.3, 0.32); tone('sawtooth', 62, 40, 1.0, 0.07); } },
    capture() { if (ok('capture', 0.5)) [0, 0.28, 0.56].forEach(at => tone('sawtooth', 300, 920, 0.26, 0.07, at)); },
    rescue() { if (ok('rescue', 0.5)) [523, 659, 784, 1047, 1319].forEach((f, i) => tone('triangle', f, f, 0.16, 0.1, i * 0.08)); },
    wave() { if (ok('wave', 0.5)) [220, 330, 440].forEach((f, i) => tone('sine', f, f * 1.5, 0.9, 0.09, i * 0.06, sfx, 0.25)); },
    over() { if (ok('over', 1)) [440, 349, 262, 196].forEach((f, i) => tone('triangle', f, f * 0.5, 0.7, 0.12, i * 0.3)); },
    extra() { if (ok('extra', 0.5)) [880, 1109, 1319, 1760].forEach((f, i) => tone('square', f, f, 0.11, 0.05, i * 0.08)); },
    alarm() { if (ok('alarm', 1)) for (let i = 0; i < 4; i++) { tone('sawtooth', 620, 620, 0.26, 0.08, i * 0.6); tone('sawtooth', 440, 440, 0.26, 0.08, i * 0.6 + 0.3); } },
    ui() { if (ok('ui', 0.05)) tone('triangle', 700, 900, 0.07, 0.06); }
  };
  function play(name, arg) { if (ac && S[name]) S[name](arg); }

  // Sustained tones, faded in and out: the arc, the lance and the tractor beam.
  function loop(name, active) {
    if (!ac) return;
    let L = loops[name];
    if (!L) {
      if (!active) return;
      const g = ac.createGain(); g.gain.value = 0; g.connect(sfx);
      if (name === 'arc') {
        const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 71;
        const n = ac.createBufferSource(); n.buffer = noise; n.loop = true;
        const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 1.2;
        const trem = ac.createGain(), lfo = ac.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 37;
        lfo.connect(trem.gain); n.connect(f); f.connect(trem); trem.connect(g); o.connect(g); o.start(); n.start(); lfo.start();
        L = { g, vol: 0.085 };
      } else if (name === 'lance') {
        const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1300;
        for (const hz of [146, 147.6, 293]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz; o.connect(f); o.start(); }
        f.connect(g); L = { g, vol: 0.07 };
      } else {
        const o = ac.createOscillator(), lfo = ac.createOscillator(), depth = ac.createGain();
        o.type = 'sine'; o.frequency.value = 430; lfo.frequency.value = 7; depth.gain.value = 70;
        lfo.connect(depth); depth.connect(o.frequency); o.connect(g); o.start(); lfo.start();
        L = { g, vol: 0.09 };
      }
      loops[name] = L;
    }
    if (L.on === active) return;   // only on a change: these are called every frame
    L.on = active;
    L.g.gain.setTargetAtTime(active ? L.vol : 0, ac.currentTime, 0.05);
  }
  function quiet() { for (const k in loops) loop(k, false); }

  // ---- music: A minor, four chords of two bars each, in sixteenth-note steps
  const CHORDS = [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]];
  const hz = n => 110 * Math.pow(2, n / 12);
  function schedule() {
    if (!ac || ac.state !== 'running') return;
    const stepDur = 60 / 96 / 4;
    while (nextT < ac.currentTime + 0.18) {
      if (musicOn) {
        const at = nextT - ac.currentTime, bar = Math.floor(step / 16), s = step % 16, ch = CHORDS[Math.floor(bar / 2) % 4];
        if (s === 0 && bar % 2 === 0) for (const n of ch) tone('triangle', hz(n + 12), hz(n + 12), 5.0, 0.03, at, music, 1.2);
        if ([0, 3, 6, 8, 11, 14].includes(s)) tone('sawtooth', hz(ch[0] - 12), hz(ch[0] - 12) * 0.99, 0.22, 0.05 + 0.03 * intensity, at, music, 0.01);
        if (s % 2 === 0) { const k = (s / 2 + bar) % 6, n = ch[k % 3] + (k >= 3 ? 24 : 12) + (bar % 4 === 3 && s > 11 ? 12 : 0); tone('triangle', hz(n), hz(n), 0.2, 0.022 + 0.014 * intensity, at, delay, 0.008); }
        if (intensity > 0.3) {
          if (s % 8 === 0) tone('sine', 120, 40, 0.16, 0.16 * intensity, at, music);
          if (s % 4 === 2) burst(0.04, 0.03 * intensity, 'highpass', 7000, 7000, 0.7, at, music);
        }
      }
      nextT += stepDur; step++;
    }
  }
  return {
    boot, play, loop, quiet,
    setIntensity(v) { intensity = v; },
    toggleMusic() { musicOn = !musicOn; if (ac) music.gain.setTargetAtTime(musicOn ? 0.5 : 0, ac.currentTime, 0.1); return musicOn; },
    toggleSound() { sfxOn = !sfxOn; if (ac) sfx.gain.setTargetAtTime(sfxOn ? 1 : 0, ac.currentTime, 0.05); return sfxOn; },
    set(soundOn, musicIsOn) { sfxOn = soundOn; musicOn = musicIsOn; },
    get musicOn() { return musicOn; }, get sfxOn() { return sfxOn; }, get state() { return ac ? ac.state + ' step ' + step : 'off'; }
  };
})();
