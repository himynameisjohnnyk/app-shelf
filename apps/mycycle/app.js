// My Cycle: period tracker. Everything is stored on the device (localStorage), nothing is uploaded.
(() => {
  'use strict';

  const APP_NAME = 'My Cycle';
  const APP_VERSION = '1.2'; // bump with every update so the right build is easy to confirm
  const APP_UPDATED = 'Nov 17, 2026';
  const IS_LOCAL = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  // Inside the Android app (my-cycle.apk) the page talks to the phone through this bridge
  const ANDROID = (typeof window.MyCycleAndroid === 'object' && window.MyCycleAndroid) || null;
  const STORE_KEY = 'mycycle.v1';

  // ---------- prediction settings (see Settings → How predictions work) ----------
  const LUTEAL_DAYS = 14;        // ovulation is estimated 14 days before the next period
  const MAX_PERIOD = 30;         // longest period accepted (guards against date typos)
  const SPOT_LEAD_MAX = 5;       // spotting up to 5 days before a period counts as "before your period"

  // ---------- age ----------
  // Typical cycle length and how much one person's cycles vary (SD, days) by age, from the
  // Apple Women's Health Study (npj Digital Medicine, 2023; 165,668 cycles).
  const AGE_GROUPS = [
    { max: 19, cycle: 30, sd: 5.3 },
    { max: 24, cycle: 30, sd: 5.1 },
    { max: 29, cycle: 30, sd: 4.7 },
    { max: 34, cycle: 29, sd: 4.3 },
    { max: 39, cycle: 29, sd: 3.8 },
    { max: 44, cycle: 28, sd: 4.0 },
    { max: 49, cycle: 28, sd: 5.4 },
    { max: 200, cycle: 31, sd: 11.2 },
  ];
  function currentAge() {
    const s = db.settings;
    if (!s.age) return null;
    const yrs = s.ageOn && ISO_RE.test(s.ageOn) ? Math.floor((today() - num(s.ageOn)) / 365.25) : 0;
    return s.age + Math.max(0, yrs);
  }
  // Normal ranges: teens 21–45 days (ACOG Committee Opinion 651), adults 24–38 days (Office on
  // Women's Health). From 45 (the years before menopause, average age 51) cycles vary more, so
  // My Cycle averages fewer, more recent cycles and shows a wider range.
  function ageInfo() {
    const age = currentAge();
    if (age == null) return { age: null, stage: 'unknown', who: 'adults', min: 24, max: 38, typical: null, sd: null, outlier: 10, avgOver: 6, minSpread: 1 };
    const g = AGE_GROUPS.find((x) => age <= x.max);
    const wide = age < 20 || age >= 45;
    let stage = 'adult', min = 24, max = 38, who = 'adults';
    if (age < 18) { stage = 'teen'; min = 21; max = 45; who = 'teens'; }
    else if (age >= 45) { stage = 'transition'; min = 21; max = 38; }
    else if (age >= 40) stage = 'forties';
    return { age, stage, who, min, max, typical: g.cycle, sd: g.sd, outlier: wide ? 15 : 10, avgOver: age >= 45 ? 3 : 6, minSpread: wide ? 2 : 1 };
  }
  function ageCopy(ag) {
    if (ag.age == null) return 'Add your age in Settings so My Cycle can use the typical cycle and normal ranges for your age.';
    if (ag.stage === 'teen') return `In the first few years after periods start, cycles are often irregular. For teens, cycles of ${ag.min} to ${ag.max} days are considered normal, and they usually settle within about 3 years.`;
    if (ag.age < 30) return `At ${ag.age}, cycles average about ${ag.typical} days and one person's cycles typically vary by about ${Math.round(ag.sd)} days. Cycles of ${ag.min} to ${ag.max} days are considered regular.`;
    if (ag.age < 40) return `At ${ag.age}, cycles average about ${ag.typical} days. The mid-to-late 30s are when cycles are usually steadiest. Cycles of ${ag.min} to ${ag.max} days are considered regular.`;
    if (ag.age < 45) return `In the early 40s cycles often get a little shorter (about ${ag.typical} days on average). A lasting change of 7 days or more can be an early sign of perimenopause.`;
    if (ag.age < 55) return `In the years before menopause (average age 51), cycles vary more, gaps of 60 days or more can happen, and ovulation is less predictable. My Cycle uses your 3 most recent cycles and shows a wider range.`;
    return 'Most people have reached menopause by 55. After 12 months without a period, any bleeding or spotting should be checked by a doctor.';
  }

  const FLOWS = {
    light: { label: 'Light', drops: 1, hint: 'Spotting or a little' },
    medium: { label: 'Medium', drops: 2, hint: 'A regular day' },
    heavy: { label: 'Heavy', drops: 3, hint: 'Changing often' },
  };
  const FLOW_IDS = ['light', 'medium', 'heavy'];
  const FLOW_COLOR = { light: '#F4A7BC', medium: '#DE6489', heavy: '#A2335C' };

  // ---------- spotting ----------
  const SPOT_COLORS = { pink: 'Pink', red: 'Red', brown: 'Brown' };
  const SPOT_TYPES = {
    before: { label: 'Before your period', text: 'Light spotting in the few days before a period is common.' },
    soon: { label: 'Close to your expected period', text: 'Spotting this close to your expected period often means it’s on its way.' },
    after: { label: 'As your period ended', text: 'A little spotting for a day or two as a period tapers off is common.' },
    ovulation: { label: 'Around ovulation (estimate)', text: 'Very light spotting in the middle of the cycle is common and usually harmless.' },
    between: { label: 'Between periods', text: 'Spotting between periods now and then can be normal, for example in the first 3 months of hormonal birth control. It’s worth a check if it keeps happening.' },
    late: { label: 'While your period is late', text: 'Spotting instead of a period can happen early in pregnancy, or with stress, illness or big changes in routine.' },
    post: { label: 'After menopause', text: 'More than a year after your last period, any bleeding or spotting should be checked by a doctor.' },
    unknown: { label: 'Not sure yet', text: 'Log your periods so My Cycle can tell where this falls in your cycle.' },
  };
  function spotText(type, ag) {
    let t = SPOT_TYPES[type].text;
    if (type === 'between' && ag.stage === 'teen') t = 'Irregular bleeding, including spotting, is common in the first few years after periods start. It’s worth a check if it keeps happening.';
    if (type === 'between' && ag.age != null && ag.age >= 45) t = 'Spotting between periods is common in the years before menopause, but doctors still recommend getting it checked at your age.';
    if (type === 'late' && ag.age != null && ag.age >= 40) t += ' In your 40s and 50s, perimenopause can also delay a period.';
    return t;
  }

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- dates: ISO strings 'YYYY-MM-DD' are stored; whole day numbers are used for math ----------
  const DAY_MS = 86400000;
  const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
  const pad = (n) => String(n).padStart(2, '0');
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const num = (s) => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY_MS); };
  const iso = (n) => { const d = new Date(n * DAY_MS); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  const today = () => num(todayISO());
  const fmts = {};
  const fmt = (n, key, opts) => {
    if (!fmts[key]) fmts[key] = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts });
    return fmts[key].format(new Date(n * DAY_MS));
  };
  const fShort = (n) => fmt(n, 's', { month: 'short', day: 'numeric' });                     // Nov 17
  const fDay = (n) => fmt(n, 'd', { weekday: 'short', month: 'short', day: 'numeric' });     // Tue, Nov 17
  const fLong = (n) => fmt(n, 'l', { weekday: 'long', month: 'long', day: 'numeric' });      // Tuesday, November 17
  const fFull = (n) => fmt(n, 'f', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const fYear = (n) => fmt(n, 'y', { month: 'short', day: 'numeric', year: 'numeric' });     // Nov 17, 2026
  const fDayYear = (n) => fmt(n, 'dy', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const fWk = (n) => fmt(n, 'w', { weekday: 'short' });
  const yearOf = (n) => new Date(n * DAY_MS).getUTCFullYear();
  const monthOf = (n) => new Date(n * DAY_MS).getUTCMonth();
  const dateOf = (n) => new Date(n * DAY_MS).getUTCDate();
  const days = (n) => `${n} day${n === 1 ? '' : 's'}`;
  const range = (a, b) => {
    if (a === b) return fShort(a);
    if (monthOf(a) === monthOf(b) && yearOf(a) === yearOf(b)) return `${fShort(a)} – ${dateOf(b)}`;
    return `${fShort(a)} – ${fShort(b)}`;
  };
  const rangeYear = (a, b) => `${range(a, b)}, ${yearOf(b)}`;
  const listDates = (ns) => (ns.length <= 2 ? ns.map(fShort).join(' and ') : `${ns.slice(0, -1).map(fShort).join(', ')} and ${fShort(ns[ns.length - 1])}`);

  // ---------- small math helpers ----------
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const median = (a) => { const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const stdev = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---------- saved data ----------
  const DEFAULT_SETTINGS = { cycleLen: 28, cycleLenCustom: false, periodLen: 5, fertile: true, age: null, ageOn: null, installHidden: false };
  function cleanDays(d) {
    const out = {};
    if (d && typeof d === 'object') for (const [k, v] of Object.entries(d)) if (ISO_RE.test(k) && FLOWS[v]) out[k] = v;
    return out;
  }
  function cleanSpots(d) {
    const out = {};
    if (d && typeof d === 'object') {
      for (const [k, v] of Object.entries(d)) {
        if (!ISO_RE.test(k) || !v || typeof v !== 'object') continue;
        out[k] = { color: SPOT_COLORS[v.color] ? v.color : null, sex: v.sex === true, note: typeof v.note === 'string' ? v.note.slice(0, 200) : '' };
      }
    }
    return out;
  }
  function clean(raw) {
    const out = { periods: [], spots: {}, settings: { ...DEFAULT_SETTINGS } };
    if (!raw || typeof raw !== 'object') return out;
    if (Array.isArray(raw.periods)) {
      out.periods = raw.periods
        .filter((p) => p && ISO_RE.test(p.start) && (p.end == null || ISO_RE.test(p.end)))
        .map((p) => ({ id: typeof p.id === 'string' ? p.id : uid(), start: p.start, end: p.end || null, flow: FLOWS[p.flow] ? p.flow : 'medium', days: cleanDays(p.days) }));
    }
    out.spots = cleanSpots(raw.spots);
    const s = raw.settings;
    if (s && typeof s === 'object') {
      if (Number.isFinite(s.cycleLen)) out.settings.cycleLen = clamp(Math.round(s.cycleLen), 20, 45);
      // version 1.0 had no flag: a length other than the 28-day default was set by hand
      out.settings.cycleLenCustom = typeof s.cycleLenCustom === 'boolean' ? s.cycleLenCustom : out.settings.cycleLen !== 28;
      if (Number.isFinite(s.periodLen)) out.settings.periodLen = clamp(Math.round(s.periodLen), 2, 10);
      if (typeof s.fertile === 'boolean') out.settings.fertile = s.fertile;
      if (Number.isFinite(s.age)) { out.settings.age = clamp(Math.round(s.age), 9, 90); out.settings.ageOn = ISO_RE.test(s.ageOn || '') ? s.ageOn : todayISO(); }
      if (typeof s.installHidden === 'boolean') out.settings.installHidden = s.installHidden;
    }
    return out;
  }
  function load() {
    try { return clean(JSON.parse(localStorage.getItem(STORE_KEY))); } catch (e) { return clean(null); }
  }
  let db = load();
  function persist() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ v: 1, periods: db.periods, spots: db.spots, settings: db.settings }));
    } catch (e) {
      toast("Couldn't save on this device. Your browser may be blocking storage.");
    }
  }
  function commit() { persist(); render(); }
  const sortPeriods = (list) => list.slice().sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  const dayFlow = (p, n) => p.days[iso(n)] || p.flow;
  function trimDays(p, t) {
    const s = num(p.start), e = p.end ? num(p.end) : t;
    for (const k of Object.keys(p.days)) { const n = num(k); if (n < s || n > e) delete p.days[k]; }
  }

  // Checks the whole list: no future days, no overlaps, only the latest period may still be going.
  function validateAll(list) {
    const t = today();
    const ps = sortPeriods(list);
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i], s = num(p.start);
      if (s > t) return `${fDay(s)} hasn't happened yet. Pick today or an earlier day.`;
      if (p.end) {
        const e = num(p.end);
        if (e < s) return 'The last day has to be on or after the first day.';
        if (e > t) return "The last day can't be in the future.";
        if (e - s + 1 > MAX_PERIOD) return `That would be a ${e - s + 1}-day period. Please check the dates.`;
      } else if (i < ps.length - 1) {
        return `Your period that started ${fShort(s)} has no last day yet. Add its last day first.`;
      }
      if (i > 0) {
        const q = ps[i - 1], qs = num(q.start), qe = q.end ? num(q.end) : t;
        if (s <= qe) return qs === s ? `You already have a period starting ${fShort(s)}.` : `That overlaps your period from ${range(qs, qe)}.`;
      }
    }
    return null;
  }

  // Runs a change on a copy and only keeps it if the result is valid. Returns an error message or null.
  function apply(mutate) {
    const draft = JSON.parse(JSON.stringify(db.periods));
    const res = mutate(draft);
    if (typeof res === 'string') return res;
    const err = validateAll(draft);
    if (err) return err;
    const t = today();
    draft.forEach((p) => trimDays(p, t));
    db.periods = draft;
    commit();
    return null;
  }

  function loggedMap(ps, t) {
    const m = new Map();
    for (const p of ps) {
      const s = num(p.start), e = p.end ? num(p.end) : t;
      for (let d = s; d <= e; d++) m.set(d, { p, k: d - s + 1 });
    }
    return m;
  }

  // ---------- predictions ----------
  function analyze() {
    const t = today();
    const s = db.settings;
    const ag = ageInfo();
    const ps = sortPeriods(db.periods);
    const cycles = [];
    for (let i = 0; i < ps.length - 1; i++) {
      const st = num(ps[i].start);
      cycles.push({ p: ps[i], start: st, len: num(ps[i + 1].start) - st, plen: ps[i].end ? num(ps[i].end) - st + 1 : null });
    }
    // average the most recent cycles (6, or 3 from age 45); leave out a cycle far off the median
    const recent = cycles.slice(-ag.avgOver);
    let used = recent;
    if (recent.length >= 3) {
      const med = median(recent.map((c) => c.len));
      used = recent.filter((c) => Math.abs(c.len - med) < ag.outlier);
    }
    const lens = used.map((c) => c.len);
    // until there's history: your own setting, or the typical cycle for your age
    const baseCycle = s.cycleLenCustom || ag.age == null ? s.cycleLen : ag.typical;
    const avgCycle = lens.length ? Math.round(mean(lens)) : baseCycle;
    const sd = lens.length >= 2 ? stdev(lens) : null;
    const plens = ps.filter((p) => p.end).slice(-6).map((p) => num(p.end) - num(p.start) + 1);
    const avgPeriod = plens.length ? Math.round(mean(plens)) : s.periodLen;
    const a = {
      t, ag, ps, cycles, lens, avgCycle, baseCycle, sd, plens, avgPeriod,
      skipped: recent.length - used.length,
      last: ps[ps.length - 1] || null,
      logged: loggedMap(ps, t),
      predDays: new Set(), fertileDays: new Set(), ovuDays: new Set(),
      spots: [], spotByDay: new Map(),
    };
    if (a.last) {
      const ls = num(a.last.start);
      a.lastStart = ls;
      a.open = !a.last.end;
      a.cycleDay = t - ls + 1;
      a.lastPeriodLen = a.open ? null : num(a.last.end) - ls + 1;
      a.lastBleed = a.open ? t : num(a.last.end);
      // 12 months without a period from age 45 usually means menopause: predictions pause
      a.post = ag.age != null && ag.age >= 45 && !a.open && t - a.lastBleed >= 365;
      a.normalNext = ls + avgCycle;                      // first day of last period + average cycle
      a.nextStart = a.normalNext;
    }

    classifySpots(a);

    if (a.last && !a.post) {
      // Spotting is never day 1 of a period. But if you usually spot a few days before your period,
      // spotting near the expected date moves the estimate to match your pattern.
      const leads = [];
      for (const p of ps.slice(-6)) {
        const st = num(p.start);
        let k = 0;
        while (k < SPOT_LEAD_MAX && a.spotByDay.has(st - k - 1) && a.spotByDay.get(st - k - 1).type === 'before') k++;
        if (k) leads.push(k);
      }
      if (leads.length >= 2) a.spotPattern = { lead: Math.round(median(leads)), count: leads.length, of: Math.min(6, ps.length) };
      if (!a.open) {
        const L = a.spots.filter((x) => x.n > a.lastBleed).pop();
        if (L && L.n >= t - 2 && L.n >= a.normalNext - 7) {
          let R = L.n;
          while (a.spotByDay.has(R - 1) && R - 1 > a.lastBleed) R--;
          a.spotNow = { start: R, last: L.n };
          if (a.spotPattern) {
            const adj = Math.max(t, R + a.spotPattern.lead);
            if (adj !== a.normalNext && Math.abs(adj - a.normalNext) <= 7) { a.nextStart = adj; a.spotAdjusted = true; }
          }
        }
      }

      const ls = a.lastStart;
      a.daysUntil = a.nextStart - t;
      a.late = !a.open && a.daysUntil < 0 ? -a.daysUntil : 0;
      if (lens.length >= 2) a.spread = clamp(Math.round(sd), ag.minSpread, 7);
      else if (ag.age != null) { a.spread = clamp(Math.round(ag.sd), 2, 7); a.spreadFromAge = true; }
      else a.spread = null;
      if (a.spotAdjusted) a.spread = Math.min(a.spread || 2, 2);
      a.expectedEnd = a.open ? ls + avgPeriod - 1 : null;
      a.ovulation = a.nextStart - LUTEAL_DAYS;
      a.fertileStart = a.ovulation - 5;
      a.fertileEnd = a.ovulation + 1;

      if (a.open) for (let d = t + 1; d <= a.expectedEnd; d++) a.predDays.add(d);
      const base = a.late ? t : a.nextStart;             // a late period is expected any day now
      a.future = [0, 1, 2].map((k) => base + k * avgCycle);
      a.future.forEach((st) => { for (let d = st; d < st + avgPeriod; d++) if (d >= t) a.predDays.add(d); });
      if (s.fertile) {
        const starts = a.late ? [a.nextStart, a.future[1], a.future[2]] : a.future;
        starts.forEach((st) => {
          const ov = st - LUTEAL_DAYS;
          for (let d = ov - 5; d <= ov + 1; d++) if (d > ls) a.fertileDays.add(d);
          a.ovuDays.add(ov);
        });
      }
    }
    a.alerts = buildAlerts(a);
    return a;
  }

  // Where does each spotting day fall in the cycle?
  function classifySpots(a) {
    const { t, ag, ps } = a;
    const ns = Object.keys(db.spots).map(num).filter((n) => n <= t).sort((x, y) => x - y);
    for (const n of ns) {
      if (a.logged.has(n)) continue; // part of a period: the period's flow is what counts
      const e = db.spots[iso(n)];
      let P = null, Q = null;
      for (const p of ps) { if (num(p.start) < n) P = p; else { Q = p; break; } }
      const pEnd = P ? (P.end ? num(P.end) : t) : null;
      const isCurrent = P && P === a.last && !a.open;
      let type;
      if (ag.age != null && ag.age >= 45 && P && n - pEnd >= 365) type = 'post';
      else if (Q && num(Q.start) - n <= SPOT_LEAD_MAX) type = 'before';
      else if (P && n - pEnd <= 3) type = 'after';
      else if (isCurrent && n > a.normalNext) type = 'late';
      else if (isCurrent && n >= a.normalNext - SPOT_LEAD_MAX) type = 'soon';
      else {
        const cycleEnd = Q ? num(Q.start) : isCurrent ? a.normalNext : null;
        if (cycleEnd != null && Math.abs(n - (cycleEnd - LUTEAL_DAYS)) <= 2) type = 'ovulation';
        else if (!P && !Q) type = 'unknown';
        else type = 'between';
      }
      const spot = { n, type, color: e.color, sex: e.sex, note: e.note, cycle: P ? P.id : 'none' };
      a.spots.push(spot);
      a.spotByDay.set(n, spot);
    }
  }

  // Health notes: spotting checks first, then cycles and periods, all adjusted for age.
  // level: 'urgent' (see a doctor soon), 'check' (worth a doctor visit), 'info' (good to know)
  function buildAlerts(a) {
    const out = [];
    const { ag, t } = a;
    const add = (level, title, text, opts = {}) => out.push({ level, title, text, ...opts });

    // ---- spotting (last 6 months) ----
    const recent = a.spots.filter((s) => t - s.n <= 180);
    const post = recent.filter((s) => s.type === 'post');
    if (post.length) {
      add('urgent', 'Please see a doctor about this spotting', `You logged spotting on ${listDates(post.slice(-3).map((s) => s.n))}, more than a year after your last period. Bleeding after menopause should always be checked by a doctor, even when it's light. Most of the time the cause isn't serious, but it needs a look.`, { spot: true, key: 'post', today: true });
    }
    if (ag.age != null && ag.age >= 45) {
      for (let i = 1; i < a.ps.length; i++) {
        const prevEnd = a.ps[i - 1].end ? num(a.ps[i - 1].end) : num(a.ps[i - 1].start);
        const st = num(a.ps[i].start);
        if (st - prevEnd >= 365 && t - st <= 180) {
          add('urgent', 'Bleeding after a year without periods', `Your period on ${fShort(st)} came more than a year after the one before. After 12 months without a period, any bleeding should be checked by a doctor.`, { today: true });
          break;
        }
      }
    }
    const sexSpots = recent.filter((s) => s.sex);
    if (sexSpots.length) {
      add('check', 'Spotting after sex', `You noted spotting after sex on ${listDates(sexSpots.slice(-3).map((s) => s.n))}. Doctors recommend getting bleeding after sex checked, even if it's light.`, { spot: true, key: 'sex', today: true });
    }
    const between = recent.filter((s) => s.type === 'between');
    if (between.length) {
      const cyclesWith = new Set(between.map((s) => s.cycle)).size;
      const lastN = between[between.length - 1].n;
      if (ag.age != null && ag.age >= 45) {
        add('check', 'Spotting between periods', `You spotted between periods on ${fShort(lastN)}. This is common in the years before menopause, but at your age doctors recommend getting spotting between periods checked.`, { spot: true, key: 'between', today: true });
      } else if (cyclesWith >= 2) {
        add('check', 'Spotting between periods keeps happening', ag.stage === 'teen'
          ? `You've spotted between periods in ${cyclesWith} different cycles. Irregular bleeding is common in the first few years after periods start, but when spotting keeps coming back it's worth mentioning to a doctor.`
          : `You've spotted between periods in ${cyclesWith} different cycles. When spotting keeps coming back, it's worth a check with your doctor.`, { spot: true, key: 'between', today: true });
      } else {
        add('info', 'Spotting between periods', `You spotted between periods on ${fShort(lastN)}. Once is usually nothing to worry about. My Cycle will let you know if it keeps happening.`, { spot: true, key: 'between' });
      }
    }
    // spotting that goes on for days (not counting the days right before or after a period)
    let run = 0, longest = 0, prev = null;
    for (const s of recent) {
      if (['before', 'after', 'soon'].includes(s.type)) { run = 0; prev = null; continue; }
      run = prev != null && s.n === prev + 1 ? run + 1 : 1;
      prev = s.n;
      longest = Math.max(longest, run);
    }
    if (longest >= 5) add('check', 'Spotting that lasts several days', `You've had ${longest} days of spotting in a row outside your period. Spotting that lasts or keeps coming back is worth checking with a doctor.`, { spot: true, key: 'run', today: true });
    if (a.late && recent.some((s) => s.type === 'late')) {
      add('info', 'Spotting while your period is late', `Spotting instead of a period can happen early in pregnancy. If there's any chance you're pregnant, a home test can tell you. Stress, illness and travel${ag.age != null && ag.age >= 40 ? ', and perimenopause,' : ''} can also delay a period.`, { spot: true, key: 'late', today: true });
    }
    if (a.spotPattern) {
      add('info', 'Your spotting pattern', `You've spotted about ${days(a.spotPattern.lead)} before ${a.spotPattern.count} of your last ${a.spotPattern.of} periods. When you spot near your expected date, My Cycle uses this to fine-tune the prediction.`, { spot: true });
    }

    // ---- cycles and periods ----
    if (a.last) {
      const since = t - a.lastStart;
      if (a.post) {
        add('info', 'More than a year without a period', "That usually means menopause (the average age is 51), so predictions are paused. If you bleed or spot from now on, log it here and see a doctor.", { today: true });
      } else if (!a.open && ag.age != null && ag.age >= 45 && since >= 60) {
        add('info', 'A long gap between periods', `It's been ${since} days since your last period started. Gaps of 60 days or more are common in late perimenopause, and a full year without a period means menopause. If there's any chance you're pregnant, take a test.`, { today: true });
      } else if (!a.open && since >= 90) {
        add('check', 'No period for 90 days', `It's been ${since} days since your last period started. If you're not pregnant or breastfeeding, health experts suggest checking in with a doctor or nurse after 90 days without a period.`, { today: true });
      }
      if (a.open && a.cycleDay > 10) {
        add('info', 'Still going?', `Your period has been marked as going for ${days(a.cycleDay)}. If it already ended, tap “My period ended” and pick the last day.`, { today: true });
      }
      if (a.lens.length >= 3) {
        if (a.avgCycle < ag.min) {
          add('check', 'Short cycles', ag.age != null && ag.age >= 45
            ? `Your periods come about every ${days(a.avgCycle)}. Bleeding more often than every 3 weeks is worth checking with a doctor.`
            : `Your average cycle is ${days(a.avgCycle)}. For ${ag.who}, cycles usually come every ${ag.min} to ${ag.max} days, so it's worth mentioning at your next checkup.`);
        } else if (a.avgCycle > ag.max) {
          if (ag.age != null && ag.age >= 45) add('info', 'Longer cycles', `Your cycles average ${days(a.avgCycle)}. Longer, less regular cycles are common in the years before menopause.`);
          else add('check', 'Long cycles', `Your average cycle is ${days(a.avgCycle)}. For ${ag.who}, cycles usually come every ${ag.min} to ${ag.max} days, so it's worth mentioning at your next checkup.`);
        }
      }
      if (ag.age != null && ag.age >= 40 && a.cycles.length >= 6) {
        const l = a.cycles.map((c) => c.len);
        const now = mean(l.slice(-3)), before = mean(l.slice(-6, -3));
        if (Math.abs(now - before) >= 7) {
          add('info', 'Your cycles are changing', `Your last 3 cycles averaged ${Math.round(now)} days, compared with ${Math.round(before)} days before that. A lasting change of 7 days or more can be an early sign of perimenopause, which usually starts in the 40s.`);
        }
      }
      const lastTwo = a.plens.slice(-2);
      if (lastTwo.length === 2 && lastTwo.every((l) => l > 7)) {
        add('check', 'Long periods', 'Your last two periods each lasted more than 7 days. Doctors suggest getting that checked when it happens two cycles in a row.');
      }
      const lastThree = a.ps.slice(-3);
      if (lastThree.length === 3 && lastThree.every((p) => p.flow === 'heavy')) {
        add('check', 'Heavy periods', 'Your last 3 periods were heavy. If you soak through a pad or tampon every 1 to 2 hours, or pass clots bigger than a quarter, talk with your doctor.');
      }
    }
    const rank = { urgent: 0, check: 1, info: 2 };
    return out.sort((x, y) => rank[x.level] - rank[y.level]);
  }
  const ALERT_ICON = { urgent: '!', check: '!', info: '✿' };
  const noteHTML = (n) => `<div class="card note ${n.level}"><span class="note-ico" aria-hidden="true">${ALERT_ICON[n.level]}</span>
    <div>${n.title ? `<b class="note-title">${esc(n.title)}</b>` : ''}<p>${esc(n.text)}</p></div></div>`;

  // ---------- little pieces of markup ----------
  const DROP = 'M6 1.3C6 1.3 1.6 6.4 1.6 9.6a4.4 4.4 0 0 0 8.8 0C10.4 6.4 6 1.3 6 1.3z';
  const drops = (f) => `<span class="drops flow-${f}" aria-hidden="true">${[1, 2, 3].map((i) => `<svg viewBox="0 0 12 15"><path class="${i <= FLOWS[f].drops ? 'on' : 'off'}" d="${DROP}"/></svg>`).join('')}</span>`;
  const spotIcon = '<span class="spot-ico" aria-hidden="true"><svg viewBox="0 0 12 15"><path d="M6 1.3C6 1.3 1.6 6.4 1.6 9.6a4.4 4.4 0 0 0 8.8 0C10.4 6.4 6 1.3 6 1.3z"/></svg></span>';
  const flowPicker = (sel) => `<div class="flow-pick" role="group" aria-label="Flow">${FLOW_IDS.map((f) => `
      <button type="button" class="flow-opt" data-flow="${f}" aria-pressed="${f === sel}">${drops(f)}<b>${FLOWS[f].label}</b><span>${FLOWS[f].hint}</span></button>`).join('')}</div>`;
  const pickedFlow = () => { const b = document.querySelector('#sheet-body .flow-opt[aria-pressed="true"]'); return b ? b.dataset.flow : 'medium'; };
  const CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  const spotMeta = (s, ag) => [SPOT_TYPES[s.type].label, s.color ? SPOT_COLORS[s.color] : '', s.sex ? 'after sex' : ''].filter(Boolean).join(' · ');

  const CARE = {
    period: [
      { img: 'hotwater', title: 'Cozy up', text: 'Cramps? A heating pad or hot water bottle on your lower belly can help them ease.' },
      { img: 'tea', title: 'Something warm', text: 'Sip a warm drink and keep water close. Staying hydrated helps you feel your best.' },
      { img: 'candle', title: 'Slow evening', text: 'Light a candle, stretch gently and give yourself an early night.' },
      { img: 'macarons', title: 'Treat yourself', text: 'A little sweet treat counts as self-care this week.' },
    ],
    soon: [
      { img: 'handbag', title: 'Pack your bag', text: 'Your period may start soon. Tuck pads or tampons in your bag, just in case.' },
    ],
    other: [
      { img: 'perfume', title: 'Feel-good day', text: 'Spritz your favorite scent and wear the outfit that makes you smile.' },
      { img: 'flowers', title: 'Fresh air', text: 'A walk outside lifts your mood, and regular exercise can ease cramps when your period comes.' },
      { img: 'nailpolish', title: 'Me-time', text: 'Paint your nails, put on a playlist and plan something fun for the week.' },
      { img: 'lipstick', title: 'Bold and bright', text: 'Try a new shade, call a friend and make plans you will love.' },
      { img: 'ring', title: "You're doing great", text: 'Every period you log makes your predictions more accurate.' },
    ],
  };
  function careHTML(a) {
    let list = CARE.other;
    if (a.last && a.open) list = CARE.period;
    else if (a.last && !a.post && (a.late || a.daysUntil <= 3 || a.spotNow)) list = CARE.soon;
    const c = list[a.t % list.length];
    return `<div class="card care"><img src="img/${c.img}.svg" alt=""><div><h3 class="care-title">${c.title}</h3><p>${c.text}</p></div></div>`;
  }

  // ---------- TODAY ----------
  function ringHTML(a) {
    const s = db.settings;
    const N = clamp(Math.max(a.avgCycle, a.cycleDay), 14, 60);
    const todayIdx = Math.min(a.cycleDay, N);
    const C = 150, R = 128;
    const r = clamp((2 * Math.PI * R / N) * 0.34, 2.6, 7);
    const loggedTo = a.open ? a.cycleDay : a.lastPeriodLen;
    const fs = a.fertileStart - a.lastStart + 1, fe = a.fertileEnd - a.lastStart + 1, ov = a.ovulation - a.lastStart + 1;
    let dots = '', todayDot = '';
    for (let d = 1; d <= N; d++) {
      const ang = -Math.PI / 2 + ((d - 1) * 2 * Math.PI) / N;
      const x = (C + R * Math.cos(ang)).toFixed(1), y = (C + R * Math.sin(ang)).toFixed(1);
      const n = a.lastStart + d - 1;
      let fill, extra = '';
      if (d <= loggedTo) fill = FLOW_COLOR[dayFlow(a.last, n)];
      else if (a.spotByDay.has(n)) { fill = '#FFFFFF'; extra = ' stroke="#C64873" stroke-width="2.4"'; }
      else if (a.open && d <= a.avgPeriod) { fill = '#FFF1F5'; extra = ' stroke="#EC86A1" stroke-width="1.6" stroke-dasharray="2 2"'; }
      else if (d > a.avgCycle) fill = '#F9C7A6';
      else if (s.fertile && d === ov) fill = '#8F69C6';
      else if (s.fertile && d >= fs && d <= fe) fill = '#C9B2EA';
      else fill = d < a.cycleDay ? '#F3C2D0' : '#FBE1E9';
      if (d === todayIdx) {
        const rt = Math.max(r * 1.8, 9);
        const ring = extra ? extra.replace('stroke-width="2.4"', 'stroke-width="3"') : ' stroke="#fff" stroke-width="3"';
        todayDot = `<circle cx="${x}" cy="${y}" r="${rt + 6}" fill="${fill === '#FFFFFF' ? '#C64873' : fill}" opacity=".22"/>
          <circle cx="${x}" cy="${y}" r="${rt}" fill="${fill}"${ring} filter="url(#ringShadow)"/>`;
      } else {
        dots += `<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="${fill}"${extra}/>`;
      }
    }
    let kicker, big, sub, subCls = '';
    if (a.open) {
      kicker = 'Period'; big = `<small>Day</small> ${a.cycleDay}`; sub = `Started ${fShort(a.lastStart)}`;
    } else {
      kicker = 'Cycle day'; big = String(a.cycleDay);
      if (a.late) { sub = `Period ${days(a.late)} late`; subCls = 'late'; }
      else if (a.daysUntil === 0) sub = 'Period expected today';
      else if (a.daysUntil === 1) sub = 'Period may start tomorrow';
      else sub = `Period in ${days(a.daysUntil)}`;
    }
    const label = a.open ? `Period day ${a.cycleDay}.` : `Cycle day ${a.cycleDay}. ${sub}.`;
    return `<div class="ring-wrap" role="img" aria-label="${esc(label)}">
        <svg viewBox="0 0 300 300" aria-hidden="true">
          <defs><filter id="ringShadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#A2335C" flood-opacity=".3"/></filter></defs>
          <circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="#FDE3EB" stroke-width="2"/>
          ${dots}${todayDot}
        </svg>
        <div class="ring-center">
          <div class="ring-kicker">${kicker}</div>
          <div class="ring-big">${big}</div>
          <div class="ring-sub ${subCls}">${esc(sub)}</div>
        </div>
      </div>`;
  }

  function predictHTML(a) {
    let main, sub;
    if (a.open) {
      main = a.expectedEnd > a.t ? `Expected to end around <b>${fDay(a.expectedEnd)}</b>`
        : a.expectedEnd === a.t ? 'Expected to end around <b>today</b>'
        : `Longer than your usual ${days(a.avgPeriod)}`;
      sub = `Next period about ${fDay(a.nextStart)}`;
    } else if (a.spotAdjusted) {
      main = a.nextStart === a.t ? 'Period likely <b>today</b>' : `Next period <b>${fDay(a.nextStart)}</b>`;
      sub = `Moved from ${fShort(a.normalNext)} because of your spotting: you usually spot about ${days(a.spotPattern.lead)} before your period.`;
    } else if (a.late) {
      main = `Expected <b>${fDay(a.nextStart)}</b>`;
      sub = a.spotNow ? 'Spotting can mean it’s on the way. Log “My period started” on the first day of real flow.' : 'Cycles can shift with stress, travel or illness. Log it when it starts.';
    } else {
      main = `Next period <b>${fDay(a.nextStart)}</b>`;
      if (a.spotNow) sub = 'Spotting this close to your expected date often means your period is on its way.';
      else if (a.spread && !a.spreadFromAge) sub = `Likely between ${fShort(a.nextStart - a.spread)} and ${fShort(a.nextStart + a.spread)}`;
      else if (a.spread) sub = `Early estimate: likely between ${fShort(a.nextStart - a.spread)} and ${fShort(a.nextStart + a.spread)}, based on how much cycles vary at ${a.ag.age}.`;
      else if (a.lens.length === 1) sub = 'Early estimate. It gets sharper with every period you log.';
      else sub = `Based on a ${a.baseCycle}-day cycle. Log your next period for a personal estimate.`;
    }
    return `<div class="predict"><div class="predict-main">${main}</div><div class="predict-sub">${esc(sub)}</div></div>`;
  }

  function welcomeHTML() {
    return `<div class="card welcome">
      <div class="art"><img src="img/tea.svg" alt=""><img src="img/flowers.svg" alt=""><img src="img/perfume.svg" alt=""></div>
      <h2>Welcome to My Cycle</h2>
      <p>Log the first day of your last period and My Cycle will estimate when the next one starts.</p>
      <div class="btn-col">
        <button class="btn primary" data-action="start">Log my last period</button>
        <button class="btn ghost" data-action="past">Add an older period</button>
      </div>
      <p class="hint" style="margin:14px 0 0">Tip: add your last 3 periods and your age for a more accurate prediction. Everything stays private on this device.</p>
    </div>`;
  }

  function postHTML(a) {
    return `<div class="card welcome">
      <div class="art"><img src="img/candle.svg" alt=""><img src="img/flowers.svg" alt=""><img src="img/tea.svg" alt=""></div>
      <h2>Predictions paused</h2>
      <p>It's been more than a year since your last period ended (${fYear(a.lastBleed)}), which usually means menopause. If you bleed or spot, log it here: My Cycle will remind you to get it checked.</p>
      <div class="btn-col">
        <button class="btn primary" data-action="spot">Log spotting</button>
        <button class="btn ghost" data-action="start">My period started</button>
      </div>
    </div>`;
  }

  const agePromptHTML = () => `<div class="card care prompt"><img src="img/cupcake.svg" alt=""><div>
      <h3 class="care-title">How old are you?</h3><p>Your age tunes your predictions, the normal ranges and the spotting checks.</p>
      <button class="btn small soft" data-action="age" style="margin-top:8px">Add my age</button></div></div>`;

  function renderToday(a) {
    const t = a.t;
    $('today-date').textContent = fDay(t);
    const h = new Date().getHours();
    $('greet').textContent = `${h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'} ✿`;
    const top = a.alerts.filter((x) => x.level !== 'info');
    $('today-alerts').innerHTML = top.map(noteHTML).join('');
    if (!a.last) {
      $('today-main').innerHTML = welcomeHTML();
      $('today-facts').innerHTML = '';
      $('today-care').innerHTML = (a.ag.age == null ? agePromptHTML() : '') + careHTML(a);
      $('today-notes').innerHTML = a.alerts.filter((x) => x.level === 'info' && x.today).map(noteHTML).join('');
      return;
    }
    if (a.post) {
      $('today-main').innerHTML = postHTML(a);
      $('today-facts').innerHTML = '';
      $('today-care').innerHTML = careHTML(a);
      $('today-notes').innerHTML = a.alerts.filter((x) => x.level === 'info' && x.today).map(noteHTML).join('');
      return;
    }
    let actions;
    if (a.open) {
      const tf = a.last.days[iso(t)] || '';
      actions = `<button class="btn primary" data-action="end">My period ended</button>
        <div><div class="mini-title" style="margin:6px 0 8px">Today's flow</div>
        <div class="chips" style="justify-content:center">${FLOW_IDS.map((f) => `<button class="chip" data-action="today-flow" data-flow="${f}" aria-pressed="${tf === f}">${drops(f)} ${FLOWS[f].label}</button>`).join('')}</div></div>`;
    } else {
      const spotted = a.spotByDay.has(t);
      actions = `<button class="btn primary" data-action="start">My period started</button>
        <div class="row"><button class="btn ghost" data-action="spot"${spotted ? ` data-n="${t}"` : ''}>${spotIcon}${spotted ? 'Spotted today ✓' : 'Spotting'}</button>
        <button class="btn ghost" data-action="past">Past period</button></div>`;
    }
    $('today-main').innerHTML = `<div class="card ring-card">${ringHTML(a)}${predictHTML(a)}<div class="actions">${actions}</div></div>`;

    let nextVal, nextSub;
    if (a.late) { nextVal = fShort(a.nextStart); nextSub = `${days(a.late)} late`; }
    else { nextVal = fShort(a.nextStart); nextSub = a.daysUntil === 0 ? 'today' : `in ${days(a.daysUntil)}`; }
    const cycleSrc = a.lens.length ? `${a.lens.length} cycle${a.lens.length === 1 ? '' : 's'}` : db.settings.cycleLenCustom || a.ag.age == null ? 'your setting' : `typical at ${a.ag.age}`;
    let facts = `<div class="facts">
      <div class="fact"><div class="fact-label">Next period</div><div class="fact-value">${nextVal}</div><div class="fact-sub">${nextSub}</div></div>
      <div class="fact"><div class="fact-label">Avg cycle</div><div class="fact-value">${a.avgCycle}<small> d</small></div><div class="fact-sub">${cycleSrc}</div></div>
      <div class="fact"><div class="fact-label">Avg period</div><div class="fact-value">${a.avgPeriod}<small> d</small></div><div class="fact-sub">${a.plens.length ? `${a.plens.length} period${a.plens.length === 1 ? '' : 's'}` : 'your setting'}</div></div>
    </div>`;
    if (db.settings.fertile && !a.open && !a.late && a.fertileEnd >= t) {
      const inside = a.fertileStart <= t;
      const less = a.ag.age != null && a.ag.age >= 45 ? ' Less predictable from 45.' : '';
      facts += `<div class="fertile-line"><span class="dot"></span><span>${inside ? 'You may be in your fertile window' : 'Fertile window'} (estimate): ${range(a.fertileStart, a.fertileEnd)} · ovulation around ${fShort(a.ovulation)}.${less}</span></div>`;
    }
    $('today-facts').innerHTML = facts;
    $('today-care').innerHTML = (a.ag.age == null ? agePromptHTML() : '') + careHTML(a);
    $('today-notes').innerHTML = a.alerts.filter((x) => x.level === 'info' && x.today).map(noteHTML).join('');
  }

  // ---------- CALENDAR ----------
  let cal = null; // { y, m } of the month on screen
  function renderCalendar(a) {
    const t = a.t;
    if (!cal) cal = { y: yearOf(t), m: monthOf(t) };
    $('cal-title').textContent = fmt(Math.round(Date.UTC(cal.y, cal.m, 1) / DAY_MS), 'mo', { month: 'long', year: 'numeric' });
    const first = Math.round(Date.UTC(cal.y, cal.m, 1) / DAY_MS);
    const dow = new Date(first * DAY_MS).getUTCDay();
    const inMonth = new Date(Date.UTC(cal.y, cal.m + 1, 0)).getUTCDate();
    const cells = Math.ceil((dow + inMonth) / 7) * 7;
    let html = '';
    for (let i = 0; i < cells; i++) {
      const n = first - dow + i;
      const cls = ['cal-day'];
      const words = [fFull(n)];
      if (monthOf(n) !== cal.m) cls.push('out');
      const L = a.logged.get(n);
      if (L) { const f = dayFlow(L.p, n); cls.push('period', `f-${f}`); words.push(`period day ${L.k}, ${FLOWS[f].label.toLowerCase()} flow`); }
      else if (a.predDays.has(n)) { cls.push('pred'); words.push('predicted period'); }
      else if (a.ovuDays.has(n)) { cls.push('ovu'); words.push('estimated ovulation'); }
      else if (a.fertileDays.has(n)) { cls.push('fertile'); words.push('fertile window, estimate'); }
      if (!L && a.spotByDay.has(n)) { cls.push('spot'); words.push('spotting'); }
      if (n === t) { cls.push('today'); words.push('today'); }
      if (n > t) cls.push('future');
      html += `<button class="${cls.join(' ')}" data-n="${n}" aria-label="${esc(words.join(', '))}"><span class="n">${dateOf(n)}</span></button>`;
    }
    $('cal-grid').innerHTML = html;
    $('cal-today-btn').hidden = cal.y === yearOf(t) && cal.m === monthOf(t);
    $('cal-legend').innerHTML = `
      <span><i class="lg light"></i><i class="lg medium" style="margin-left:-4px"></i><i class="lg heavy" style="margin-left:-4px"></i>Period (light to heavy)</span>
      <span><i class="lg spot"></i>Spotting</span>
      <span><i class="lg pred"></i>Predicted period</span>
      ${db.settings.fertile && !a.post ? '<span><i class="lg fertile"></i>Fertile window (estimate)</span><span><i class="lg ovu"></i>Ovulation (estimate)</span>' : ''}
      <span><i class="lg today"></i>Today</span>`;
  }

  function openDay(n) {
    const a = analyze();
    const t = a.t;
    const L = a.logged.get(n);
    let html = `<h2 id="sheet-title">${fLong(n)}</h2>`;
    if (L) {
      const { p, k } = L;
      const ps = num(p.start), pe = p.end ? num(p.end) : null;
      html += `<p class="lead">Period day ${k} · started ${fDay(ps)}${pe ? ` · ended ${fDay(pe)}` : ' · still going'}</p>
        <div class="field"><span>Flow on this day</span>${flowPicker(dayFlow(p, n))}</div>
        <div class="sheet-actions">
          ${pe !== n ? `<button class="btn soft" data-action="end-here" data-id="${p.id}" data-n="${n}">My period ended this day</button>` : ''}
          <button class="btn ghost" data-action="edit" data-id="${p.id}">Edit this period</button>
        </div>
        <div class="err" id="f-err" hidden></div>`;
      openSheet(html, {
        onFlow: (f) => {
          const err = apply((list) => { list.find((x) => x.id === p.id).days[iso(n)] = f; });
          if (err) return showErr(err);
          toast(`${fShort(n)}: ${FLOWS[f].label.toLowerCase()} flow`);
        },
      });
      return;
    }
    if (n > t) {
      const info = [];
      if (a.predDays.has(n)) info.push(`<div><i class="lg pred"></i>Your period may come around this day</div>`);
      if (a.ovuDays.has(n)) info.push(`<div><i class="lg ovu"></i>Estimated ovulation</div>`);
      else if (a.fertileDays.has(n)) info.push(`<div><i class="lg fertile"></i>Estimated fertile window</div>`);
      html += `<p class="lead">${n - t === 1 ? 'Tomorrow.' : `In ${days(n - t)}.`} You can log this day once it arrives.</p>
        ${info.length ? `<div class="day-info">${info.join('')}</div>` : ''}
        <div class="art-row"><img src="img/${a.predDays.has(n) ? 'handbag' : 'flowers'}.svg" alt=""></div>`;
      openSheet(html);
      return;
    }
    // a past day (or today) that isn't part of a period
    const before = a.ps.filter((p) => num(p.start) < n);
    const prev = before[before.length - 1];
    const next = a.ps.find((p) => num(p.start) > n);
    const canEnd = prev && prev.end && n > num(prev.end) && n - num(prev.end) <= 7 && n - num(prev.start) < MAX_PERIOD && (!next || n < num(next.start));
    const sp = a.spotByDay.get(n);
    html += sp
      ? `<div class="day-info"><div><i class="lg spot"></i>Spotting: ${esc(spotMeta(sp, a.ag))}</div></div>${sp.note ? `<p class="lead">“${esc(sp.note)}”</p>` : ''}`
      : '<p class="lead">Nothing logged on this day.</p>';
    html += `<div class="option-list">
        <button class="option" data-action="spot" data-n="${n}"><img src="img/spotting.svg" alt=""><span><b>${sp ? 'Edit spotting' : 'Spotting on this day'}</b><span>${sp ? 'Change or remove it' : 'Light bleeding outside your period'}</span></span></button>
        <button class="option" data-action="start" data-n="${n}"><img src="img/flowers.svg" alt=""><span><b>My period started this day</b><span>Pick the flow next</span></span></button>
        ${canEnd ? `<button class="option" data-action="end-here" data-id="${prev.id}" data-n="${n}"><img src="img/tea.svg" alt=""><span><b>My period ended this day</b><span>Makes your period from ${fShort(num(prev.start))} end here</span></span></button>` : ''}
      </div>
      <div class="err" id="f-err" hidden></div>`;
    openSheet(html);
  }

  // ---------- HISTORY ----------
  let showAllCycles = false, showTable = false;
  function renderHistory(a) {
    const box = $('history-body');
    const ag = a.ag;
    if (!a.ps.length && !a.spots.length) {
      box.innerHTML = `<div class="card empty"><img src="img/ring.svg" alt=""><h2>No periods yet</h2>
        <p>When you log your periods, you'll see how many days they last and how many days pass between them.</p>
        <button class="btn primary" data-action="start">Log a period</button></div>`;
      return;
    }
    const lo = a.lens.length ? Math.min(...a.lens) : null, hi = a.lens.length ? Math.max(...a.lens) : null;
    const plo = a.plens.length ? Math.min(...a.plens) : null, phi = a.plens.length ? Math.max(...a.plens) : null;
    const counted = (n, w) => `last ${n} ${w}${n === 1 ? '' : 's'}`;
    const spot90 = a.spots.filter((s) => a.t - s.n < 90).length;
    let html = `<div class="stats">
      <div class="stat"><div class="stat-label">Days between periods</div><div class="stat-value">${a.lens.length ? `${a.avgCycle}<small>days</small>` : '–'}</div><div class="stat-sub">${a.lens.length ? `average, ${counted(a.lens.length, 'cycle')}` : 'Log 2 periods to see this'}</div></div>
      <div class="stat"><div class="stat-label">Period length</div><div class="stat-value">${a.plens.length ? `${a.avgPeriod}<small>days</small>` : '–'}</div><div class="stat-sub">${a.plens.length ? `average, ${counted(a.plens.length, 'period')}` : 'Log a last day to see this'}</div></div>
      <div class="stat"><div class="stat-label">Cycle range</div><div class="stat-value">${a.lens.length >= 2 ? `${lo}–${hi}<small>days</small>` : '–'}</div><div class="stat-sub">${a.lens.length >= 2 ? 'shortest to longest' : 'Needs 2 cycles'}</div></div>
      <div class="stat"><div class="stat-label">Periods logged</div><div class="stat-value">${a.ps.length}</div><div class="stat-sub">${a.ps.length ? `since ${fYear(num(a.ps[0].start))}` : 'none yet'}</div></div>
      <div class="stat"><div class="stat-label">Spotting days</div><div class="stat-value">${spot90}</div><div class="stat-sub">last 3 months</div></div>
      <button class="stat stat-btn" data-action="age"><div class="stat-label">Normal for your age</div><div class="stat-value">${ag.min}–${ag.max}<small>days</small></div><div class="stat-sub">${ag.age != null ? `cycle range at ${ag.age}` : 'add your age ›'}</div></button>
    </div>`;

    const notes = [];
    notes.push({ level: 'info', title: ag.age != null ? `At ${ag.age}` : 'Your age', text: ageCopy(ag) });
    if (a.lens.length >= 3) {
      const v = hi - lo;
      notes.push({ level: 'info', title: v <= 7 ? 'Fairly regular' : 'Some variation', text: v <= 7
        ? `Your recent cycles are ${lo} to ${hi} days apart${a.plens.length ? `, with periods lasting ${plo === phi ? days(plo) : `${plo} to ${phi} days`}` : ''}.`
        : `Your recent cycles range from ${lo} to ${hi} days, so treat the predicted date as a rough guide.` });
    }
    if (a.skipped > 0) notes.push({ level: 'info', text: `${a.skipped === 1 ? 'One unusual cycle was' : `${a.skipped} unusual cycles were`} left out of the average. That often means a period wasn't logged.` });
    html += a.alerts.filter((x) => x.level !== 'info').map(noteHTML).join('');
    html += notes.concat(a.alerts.filter((x) => x.level === 'info')).map(noteHTML).join('');

    if (a.ps.length) {
      // cycle-by-cycle chart: each bar is one cycle, the coloured part is the period, rings are spotting
      const rows = a.cycles.map((c) => ({ start: c.start, len: c.len, plen: c.plen, flow: c.p.flow, cur: false }));
      rows.push({ start: a.lastStart, len: a.cycleDay, plen: a.open ? a.cycleDay : a.lastPeriodLen, flow: a.last.flow, cur: true, open: a.open });
      rows.forEach((r) => { r.spots = a.spots.filter((s) => s.n >= r.start && s.n < r.start + r.len).map((s) => s.n - r.start); });
      rows.reverse();
      const shown = showAllCycles ? rows : rows.slice(0, 12);
      const maxLen = Math.max(42, a.avgCycle, ag.max, ...shown.map((r) => Math.max(Math.min(r.len, 90), r.cur && !a.post ? a.avgCycle : 0)));
      const max = Math.ceil((maxLen + 1) / 7) * 7;
      const pos = (d) => `calc(62px + (100% - 112px) * ${(d / max).toFixed(4)})`;
      let chart = `<div class="chart">
        <div class="chart-band" style="left:${pos(ag.min)};width:calc((100% - 112px) * ${((ag.max - ag.min) / max).toFixed(4)})"></div>`;
      if (a.lens.length) chart += `<div class="chart-avg" style="left:${pos(a.avgCycle)}"><span class="chart-avg-label">avg ${a.avgCycle}</span></div>`;
      for (const r of shown) {
        const len = Math.min(r.len, 90);
        const pl = r.plen ? Math.min(r.plen, len) : 0;
        let segs = '';
        if (pl) segs += `<i class="seg p-${r.flow}" style="flex:${pl}"></i>`;
        if (len - pl > 0) segs += `<i class="seg rest" style="flex:${len - pl}"></i>`;
        let width = len;
        if (r.cur && !a.post && a.avgCycle > len) { segs += `<i class="seg ahead" style="flex:${a.avgCycle - len}"></i>`; width = a.avgCycle; }
        segs += r.spots.filter((d) => d < width).map((d) => `<i class="sdot" style="left:${(((d + 0.5) / width) * 100).toFixed(2)}%"></i>`).join('');
        const spotLine = r.spots.length ? `Spotting: ${days(r.spots.length)}` : '';
        const lines = r.cur
          ? [`${fYear(r.start)} (now)`, r.open ? `Period day ${r.len}` : `Cycle day ${r.len}${a.post ? '' : ` of about ${a.avgCycle}`}`, r.plen && !r.open ? `Period: ${days(r.plen)}, ${FLOWS[r.flow].label.toLowerCase()} flow` : `${FLOWS[r.flow].label} flow`, spotLine]
          : [rangeYear(r.start, r.start + r.len - 1), `Cycle: ${days(r.len)}`, r.plen ? `Period: ${days(r.plen)}, ${FLOWS[r.flow].label.toLowerCase()} flow` : 'Period: last day not logged', spotLine];
        const tipLines = lines.filter(Boolean);
        chart += `<div class="crow"><span class="crow-label">${fShort(r.start)}</span>
          <div class="crow-bar" style="width:${((width / max) * 100).toFixed(2)}%" data-tip="${esc(tipLines.join('|'))}" tabindex="0" aria-label="${esc(tipLines.join('. '))}">${segs}</div>
          <span class="crow-val">${r.cur ? `day ${r.len}` : `${r.len} d`}</span></div>`;
      }
      let ticks = '';
      for (let d = 0; d <= max; d += 7) ticks += `<span style="left:${((d / max) * 100).toFixed(2)}%">${d}</span>`;
      chart += `<div class="chart-axis" aria-hidden="true">${ticks}</div></div>`;

      const table = `<table class="data-table"><thead><tr><th>Started</th><th>Period</th><th>Flow</th><th>Cycle</th><th>Spotting</th></tr></thead><tbody>${
        rows.map((r) => `<tr><td>${fYear(r.start)}</td><td>${r.cur && r.open ? `day ${r.len}` : r.plen ? days(r.plen) : '–'}</td><td>${FLOWS[r.flow].label}</td><td>${r.cur ? `day ${r.len} (now)` : days(r.len)}</td><td>${r.spots.length ? days(r.spots.length) : '–'}</td></tr>`).join('')
      }</tbody></table>`;

      html += `<div class="card">
        <h2 class="card-title">Cycle by cycle</h2>
        <p class="hint">Each bar is one cycle. The pink part is your period, the rest is the days until the next one, and rings are spotting. Tap a bar for details.</p>
        ${showTable ? table : chart}
        <div class="chart-legend">
          <span><i style="background:var(--flow-light)"></i>Light</span><span><i style="background:var(--flow-medium)"></i>Medium</span><span><i style="background:var(--flow-heavy)"></i>Heavy</span>
          <span><i style="background:var(--rose-100);box-shadow:inset 0 0 0 1px var(--rose-200)"></i>Days between</span>
          <span><i class="lg spot" style="width:11px;height:11px"></i>Spotting</span>
          <span><i style="background:rgba(226,211,245,.8)"></i>Normal for ${ag.age != null ? `age ${ag.age}` : 'adults'} (${ag.min}–${ag.max} days)</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap" class="table-toggle">
          <button class="link-btn" data-action="toggle-table">${showTable ? 'Show as a chart' : 'Show as a table'}</button>
          ${rows.length > 12 && !showTable ? `<button class="link-btn" data-action="toggle-all">${showAllCycles ? 'Show the last 12' : `Show all ${rows.length}`}</button>` : ''}
        </div>
      </div>`;

      html += `<h2 class="section-title">All periods</h2><div class="plist">`;
      const cyc = new Map(a.cycles.map((c) => [c.p.id, c.len]));
      for (const p of a.ps.slice().reverse()) {
        const s = num(p.start), e = p.end ? num(p.end) : null;
        const dates = e ? rangeYear(s, e) : `${fYear(s)} – now`;
        const meta = [];
        if (e) meta.push(`${days(e - s + 1)}`); else meta.push(`day ${a.t - s + 1}, still going`);
        meta.push(`${FLOWS[p.flow].label} flow`);
        if (cyc.has(p.id)) meta.push(`${cyc.get(p.id)} days to next period`);
        else if (p.end) meta.push(`now on cycle day ${a.cycleDay}`);
        const dayDots = Object.keys(p.days).length
          ? `<span class="pitem-days" aria-hidden="true">${Array.from({ length: (e ?? a.t) - s + 1 }, (_, i) => `<i class="${p.days[iso(s + i)] || ''}"></i>`).join('')}</span>` : '';
        html += `<button class="pitem" data-action="edit" data-id="${p.id}">
          <span class="pitem-badge">${drops(p.flow)}</span>
          <span class="pitem-main"><span class="pitem-dates">${dates}</span><span class="pitem-meta">${meta.join(' · ')}</span>${dayDots}</span>
          <span class="pitem-chev">${CHEV}</span></button>`;
      }
      html += '</div>';
    }

    if (a.spots.length) {
      html += `<h2 class="section-title">Spotting</h2><div class="plist">`;
      for (const s of a.spots.slice().reverse().slice(0, 40)) {
        html += `<button class="pitem" data-action="spot" data-n="${s.n}">
          <span class="pitem-badge spot">${spotIcon}</span>
          <span class="pitem-main"><span class="pitem-dates">${fDayYear(s.n)}</span><span class="pitem-meta">${esc(spotMeta(s, ag))}</span>${s.note ? `<span class="pitem-note">“${esc(s.note)}”</span>` : ''}</span>
          <span class="pitem-chev">${CHEV}</span></button>`;
      }
      html += '</div>';
    }
    box.innerHTML = html;
  }

  // chart tooltip
  const tip = $('chart-tip');
  let tipTimer;
  function showTip(bar) {
    const lines = (bar.dataset.tip || '').split('|');
    tip.innerHTML = `<b>${esc(lines[0])}</b>${lines.slice(1).map((l) => `<br>${esc(l)}`).join('')}`;
    tip.hidden = false;
    const r = bar.getBoundingClientRect();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${clamp(r.left + Math.min(r.width, 160) / 2 - w / 2, 8, window.innerWidth - w - 8)}px`;
    tip.style.top = `${r.top - h - 10 < 8 ? r.bottom + 10 : r.top - h - 10}px`;
    document.querySelectorAll('.crow-bar.hl').forEach((b) => b.classList.remove('hl'));
    bar.classList.add('hl');
  }
  function hideTip() { tip.hidden = true; document.querySelectorAll('.crow-bar.hl').forEach((b) => b.classList.remove('hl')); }
  document.addEventListener('pointerover', (e) => {
    const bar = e.target.closest && e.target.closest('.crow-bar');
    if (bar && e.pointerType === 'mouse') showTip(bar);
  });
  document.addEventListener('pointerout', (e) => {
    const bar = e.target.closest && e.target.closest('.crow-bar');
    if (bar && e.pointerType === 'mouse' && !bar.contains(e.relatedTarget)) hideTip();
  });
  document.addEventListener('focusin', (e) => { if (e.target.classList && e.target.classList.contains('crow-bar')) showTip(e.target); });
  document.addEventListener('focusout', (e) => { if (e.target.classList && e.target.classList.contains('crow-bar')) hideTip(); });
  window.addEventListener('scroll', hideTip, { passive: true });

  // ---------- SETTINGS ----------
  function renderSettings(a) {
    const s = db.settings, ag = a.ag;
    const ageInput = $('set-age');
    if (document.activeElement !== ageInput) ageInput.value = ag.age != null ? String(ag.age) : '';
    const copy = ageCopy(ag);
    $('age-copy').textContent = ag.age != null
      ? (copy.includes(`${ag.min} to ${ag.max}`) ? copy : `${copy} Normal cycle range used for your health notes: ${ag.min} to ${ag.max} days.`)
      : 'Your age tunes your typical cycle, the normal ranges for health notes, how wide the likely range is, and the spotting checks.';
    $('set-cycleLen').textContent = `${a.baseCycle} days`;
    $('cycle-src').textContent = s.cycleLenCustom || ag.age == null ? 'First day of one period to the first day of the next' : `The typical cycle at ${ag.age}. Tap − or + to set your own.`;
    $('cycle-age-btn').hidden = !(s.cycleLenCustom && ag.age != null);
    $('cycle-age-btn').textContent = ag.age != null ? `Use the typical length at ${ag.age} (${ag.typical} days)` : '';
    $('set-periodLen').textContent = `${s.periodLen} days`;
    $('set-fertile').checked = s.fertile;
    renderInstall();
  }
  $('set-fertile').addEventListener('change', (e) => { db.settings.fertile = e.target.checked; commit(); });
  function setAge(v) {
    const n = parseInt(v, 10);
    if (v === '' || v == null) { db.settings.age = null; db.settings.ageOn = null; commit(); toast('Age removed'); return null; }
    if (!Number.isFinite(n) || n < 9 || n > 90) return 'Enter an age from 9 to 90.';
    db.settings.age = n;
    db.settings.ageOn = todayISO();
    commit();
    toast(`Age saved: ${n} ✿`);
    return null;
  }
  $('set-age').addEventListener('change', (e) => {
    const err = setAge(e.target.value.trim());
    if (err) { toast(err); e.target.value = db.settings.age || ''; }
  });

  function exportData() {
    const data = JSON.stringify({ app: APP_NAME, v: 1, exported: new Date().toISOString(), periods: db.periods, spots: db.spots, settings: db.settings }, null, 2);
    const name = `my-cycle-backup-${todayISO()}.json`;
    if (ANDROID) { ANDROID.saveFile(name, data); return; } // the phone asks where to save it, then says "Backup file saved"
    const blob = new Blob([data], { type: 'application/json' });
    const touch = window.matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.canShare && typeof File === 'function') {
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: 'My Cycle backup' }).catch(() => {});
        return;
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = name;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('Backup file saved');
  }

  $('import-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let incoming;
    try { const raw = JSON.parse(await file.text()); incoming = clean(raw); if (!Array.isArray(raw.periods)) throw new Error('no periods'); }
    catch (err) { toast("That file isn't a My Cycle backup."); return; }
    const err = validateAll(incoming.periods);
    if (err) { toast(`That backup has a problem: ${err}`); return; }
    const ps = sortPeriods(incoming.periods);
    const nSpots = Object.keys(incoming.spots).length;
    const span = ps.length ? `, from ${fYear(num(ps[0].start))} to ${fYear(num(ps[ps.length - 1].start))}` : '';
    openSheet(`<div class="art-row"><img src="img/ring.svg" alt=""></div>
      <h2 id="sheet-title">Restore this backup?</h2>
      <p class="lead">It has ${ps.length} period${ps.length === 1 ? '' : 's'}${span}${nSpots ? ` and ${days(nSpots).replace('day', 'spotting day')}` : ''}. It will replace the ${db.periods.length} period${db.periods.length === 1 ? '' : 's'} on this device.</p>
      <div class="sheet-actions"><button class="btn primary" data-action="confirm-import">Restore backup</button><button class="btn ghost" data-action="close-sheet">Cancel</button></div>`,
    { incoming });
  });

  // ---------- install ----------
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let installEvt = null;
  function renderInstall() {
    const card = $('install-card');
    if (isStandalone()) { card.hidden = true; return; }
    if (installEvt) {
      card.hidden = false;
      $('install-text').textContent = 'Install My Cycle so it opens like an app and works without internet.';
      $('install-btn').hidden = false;
    } else if (isIOS) {
      card.hidden = false;
      $('install-text').innerHTML = 'In Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>.';
      $('install-btn').hidden = true;
    } else card.hidden = true;
  }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; renderInstall(); });
  window.addEventListener('appinstalled', () => { installEvt = null; renderInstall(); });
  $('install-btn').addEventListener('click', async () => {
    if (!installEvt) return;
    installEvt.prompt();
    try { await installEvt.userChoice; } catch (e) { /* ignore */ }
    installEvt = null;
    renderInstall();
  });

  // ---------- bottom sheet ----------
  let sheetCtx = null, lastFocus = null;
  const sheetEl = $('sheet'), sheetBody = $('sheet-body'), sheetPanel = sheetEl.querySelector('.sheet');
  sheetPanel.tabIndex = -1;
  function openSheet(html, ctx) {
    sheetCtx = ctx || {};
    sheetBody.innerHTML = html;
    if (sheetEl.hidden) lastFocus = document.activeElement;
    sheetEl.hidden = false;
    sheetPanel.scrollTop = 0;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => requestAnimationFrame(() => { sheetEl.classList.add('open'); sheetPanel.focus({ preventScroll: true }); }));
  }
  function closeSheet() {
    sheetEl.classList.remove('open');
    document.body.style.overflow = '';
    sheetCtx = null;
    setTimeout(() => { if (!sheetEl.classList.contains('open')) sheetEl.hidden = true; }, 300);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  function showErr(msg) {
    const box = $('f-err');
    if (!box) { toast(msg); return; }
    box.textContent = msg; box.hidden = false;
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheetEl.hidden) closeSheet(); });

  // ---------- log a period (start, or a past period with both days) ----------
  function quickChips(target, list, value) {
    return `<div class="chips" style="margin-bottom:2px">${list.map(([n, label]) => `<button type="button" class="chip" data-quick="${n}" data-target="${target}" aria-pressed="${n === value}">${label}</button>`).join('')}</div>`;
  }
  function openPeriodForm(mode, n) {
    const a = analyze();
    const t = a.t;
    const past = mode === 'past';
    // a past period defaults to about one cycle before the earliest one logged
    const startN = n != null ? n : past ? (a.ps.length ? num(a.ps[0].start) : t) - a.avgCycle : t;
    const endN = Math.min(startN + a.avgPeriod - 1, t);
    const ended = past || (n != null && t - n >= a.avgPeriod + 3);
    const html = `<div class="art-row"><img src="img/${past ? 'macarons' : 'flowers'}.svg" alt=""></div>
      <h2 id="sheet-title">${past ? 'Add a past period' : 'When did your period start?'}</h2>
      ${past ? '<p class="lead">Adding your last few periods makes predictions more accurate.</p>' : quickChips('f-start', [[t, 'Today'], [t - 1, 'Yesterday'], [t - 2, '2 days ago']], startN)}
      ${past ? '' : '<p class="calc" style="margin:8px 0 0">Pick the first day of real flow. Spotting before it isn’t counted as day 1.</p>'}
      <label class="field"><span>First day</span><input type="date" id="f-start" value="${iso(startN)}" max="${iso(t)}"></label>
      ${past ? '' : `<label class="check"><input type="checkbox" id="f-ended" ${ended ? 'checked' : ''}> It has already ended</label>`}
      <label class="field" id="f-end-wrap"><span>Last day</span><input type="date" id="f-end" value="${iso(endN)}" max="${iso(t)}"></label>
      <p class="calc" id="f-calc"></p>
      <div class="field"><span>${past ? 'How heavy was the flow?' : 'How heavy is the flow?'}</span>${flowPicker('medium')}</div>
      <div class="err" id="f-err" hidden></div>
      <div class="sheet-actions"><button class="btn primary" data-action="save-form">Save</button></div>`;
    openSheet(html, { mode, periodLen: a.avgPeriod, endTouched: false, onInput: formRefresh });
    formRefresh();
  }
  function formRefresh(e) {
    const past = sheetCtx && sheetCtx.mode === 'past';
    if (e && e.target && e.target.id === 'f-end') sheetCtx.endTouched = true;
    const s = $('f-start').value;
    const ended = past || $('f-ended').checked;
    $('f-end-wrap').hidden = !ended;
    if (ISO_RE.test(s)) {
      $('f-end').min = s;
      // the last day follows the first day (first day + usual period length) until it's changed by hand
      if (!sheetCtx.endTouched) $('f-end').value = iso(Math.min(num(s) + sheetCtx.periodLen - 1, today()));
    }
    sheetBody.querySelectorAll('[data-quick]').forEach((c) => c.setAttribute('aria-pressed', String(ISO_RE.test(s) && +c.dataset.quick === num(s))));
    let calc = '';
    if (ISO_RE.test(s)) {
      if (ended) {
        const e2 = $('f-end').value;
        if (ISO_RE.test(e2) && e2 >= s) calc = `A ${num(e2) - num(s) + 1}-day period.`;
      } else {
        const d = today() - num(s) + 1;
        if (d > 8) calc = `That was ${days(d - 1)} ago. If your period is over, tick “It has already ended” and add the last day.`;
        else if (d >= 1) calc = `Today is day ${d} of your period. Log the last day when it ends.`;
      }
    }
    $('f-calc').textContent = calc;
  }
  function saveForm() {
    const a = analyze();
    const past = sheetCtx.mode === 'past';
    const s = $('f-start').value;
    const ended = past || $('f-ended').checked;
    const e = ended ? $('f-end').value : null;
    const flow = pickedFlow();
    if (!ISO_RE.test(s)) return showErr('Pick the first day of your period.');
    if (ended && !ISO_RE.test(e)) return showErr('Pick the last day of your period.');
    let note = '';
    const err = apply((list) => {
      const sorted = sortPeriods(list);
      const latest = sorted[sorted.length - 1];
      if (!ended && latest && s < latest.start) {
        return `That's before your latest period (${fShort(num(latest.start))}). Tick “It has already ended” and add its last day.`;
      }
      const open = list.find((p) => !p.end);
      if (open && open.start < s) {
        // close an earlier period that was left open
        const end = Math.min(num(open.start) + a.avgPeriod - 1, num(s) - 1, today());
        open.end = iso(end);
        note = `Your period from ${fShort(num(open.start))} was set to end ${fShort(end)}. You can change it in History.`;
      }
      list.push({ id: uid(), start: s, end: e, flow, days: {} });
      return null;
    });
    if (err) return showErr(err);
    closeSheet();
    toast(note || (ended ? 'Period saved ✿' : 'Period logged. Take it easy today ✿'));
  }

  // ---------- log the last day ----------
  function openEnd(n) {
    const open = db.periods.find((p) => !p.end);
    if (!open) return;
    const t = today(), s = num(open.start);
    const def = n != null ? n : t;
    const quick = [[t, 'Today'], [t - 1, 'Yesterday']].filter(([x]) => x >= s);
    const html = `<div class="art-row"><img src="img/tea.svg" alt=""></div>
      <h2 id="sheet-title">When did your period end?</h2>
      <p class="lead">It started ${fDay(s)}.</p>
      ${quickChips('f-end', quick, def)}
      <label class="field"><span>Last day</span><input type="date" id="f-end" value="${iso(def)}" min="${iso(s)}" max="${iso(t)}"></label>
      <p class="calc" id="f-calc"></p>
      <div class="field"><span>How heavy was the flow overall?</span>${flowPicker(open.flow)}</div>
      <div class="err" id="f-err" hidden></div>
      <div class="sheet-actions"><button class="btn primary" data-action="save-end" data-id="${open.id}">Save</button></div>`;
    const refresh = () => {
      const e = $('f-end').value;
      sheetBody.querySelectorAll('[data-quick]').forEach((c) => c.setAttribute('aria-pressed', String(ISO_RE.test(e) && +c.dataset.quick === num(e))));
      $('f-calc').textContent = ISO_RE.test(e) && num(e) >= s ? `A ${num(e) - s + 1}-day period.` : '';
    };
    openSheet(html, { onInput: refresh });
    refresh();
  }

  // ---------- edit a period ----------
  function openEdit(id) {
    const p = db.periods.find((x) => x.id === id);
    if (!p) return;
    const a = analyze();
    const t = a.t;
    const isLatest = a.last && a.last.id === id;
    const s = num(p.start), e = p.end ? num(p.end) : null;
    const html = `<h2 id="sheet-title">Edit period</h2>
      <p class="lead">${e ? rangeYear(s, e) : `${fYear(s)} – still going`}</p>
      <label class="field"><span>First day</span><input type="date" id="f-start" value="${p.start}" max="${iso(t)}"></label>
      ${isLatest ? `<label class="check"><input type="checkbox" id="f-going" ${e ? '' : 'checked'}> Still going</label>` : ''}
      <label class="field" id="f-end-wrap"><span>Last day</span><input type="date" id="f-end" value="${p.end || iso(t)}" max="${iso(t)}"></label>
      <p class="calc" id="f-calc"></p>
      <div class="field"><span>Overall flow</span>${flowPicker(p.flow)}</div>
      <div class="field"><span>Day by day <small style="font-weight:600;color:var(--ink-2)">(optional: tap a day to change it)</small></span><div class="daylist" id="f-days"></div></div>
      <div class="err" id="f-err" hidden></div>
      <div class="sheet-actions">
        <button class="btn primary" data-action="save-edit">Save changes</button>
        <button class="btn danger-ghost" data-action="delete" data-id="${p.id}">Delete this period</button>
      </div>`;
    openSheet(html, {
      id, dayMap: { ...p.days },
      onInput: editRefresh,
      onDayFlow: (n) => {
        const k = iso(n), cur = sheetCtx.dayMap[k];
        const nextF = cur ? FLOW_IDS[FLOW_IDS.indexOf(cur) + 1] : 'light';
        if (nextF) sheetCtx.dayMap[k] = nextF; else delete sheetCtx.dayMap[k];
        editRefresh();
      },
    });
    editRefresh();
  }
  function editRefresh() {
    const going = $('f-going') ? $('f-going').checked : false;
    $('f-end-wrap').hidden = going;
    const s = $('f-start').value, e = $('f-end').value;
    if (ISO_RE.test(s)) $('f-end').min = s;
    const t = today();
    const sN = ISO_RE.test(s) ? num(s) : null;
    const eN = going ? t : ISO_RE.test(e) ? num(e) : null;
    let calc = '', chips = '';
    if (sN != null && eN != null && eN >= sN) {
      calc = going ? `Day ${eN - sN + 1} so far.` : `A ${eN - sN + 1}-day period.`;
      for (let d = sN; d <= Math.min(eN, sN + MAX_PERIOD - 1); d++) {
        const f = sheetCtx.dayMap[iso(d)];
        chips += `<button type="button" class="dayflow ${f ? 'set' : ''}" data-dayn="${d}" aria-label="${esc(fFull(d))}: ${f ? FLOWS[f].label : 'not set'}">
          <span>${fWk(d)}</span><b>${dateOf(d)}</b>${f ? drops(f) : '<span>–</span>'}</button>`;
      }
    }
    $('f-calc').textContent = calc;
    $('f-days').innerHTML = chips || '<span class="hint">Pick the dates first.</span>';
  }
  function saveEdit() {
    const id = sheetCtx.id;
    const going = $('f-going') ? $('f-going').checked : false;
    const s = $('f-start').value, e = going ? null : $('f-end').value;
    if (!ISO_RE.test(s)) return showErr('Pick the first day.');
    if (!going && !ISO_RE.test(e)) return showErr('Pick the last day.');
    const flow = pickedFlow(), dayMap = sheetCtx.dayMap;
    const err = apply((list) => {
      const p = list.find((x) => x.id === id);
      if (!p) return 'That period was already deleted.';
      p.start = s; p.end = e; p.flow = flow; p.days = { ...dayMap };
      return null;
    });
    if (err) return showErr(err);
    closeSheet();
    toast('Changes saved ✿');
  }

  // ---------- spotting ----------
  function openSpot(n) {
    const t = today();
    const def = n != null ? n : t;
    const k = iso(def);
    const ex = db.spots[k];
    const html = `<div class="art-row"><img src="img/spotting.svg" alt=""></div>
      <h2 id="sheet-title">${ex ? 'Edit spotting' : 'Log spotting'}</h2>
      <p class="lead">Light bleeding outside your period. It isn't counted as a period day.</p>
      ${quickChips('f-date', [[t, 'Today'], [t - 1, 'Yesterday'], [t - 2, '2 days ago']], def)}
      <label class="field"><span>Day</span><input type="date" id="f-date" value="${k}" max="${iso(t)}"></label>
      <div class="field"><span>Color <small style="font-weight:600;color:var(--ink-2)">(optional)</small></span>
        <div class="chips">${Object.entries(SPOT_COLORS).map(([c, label]) => `<button type="button" class="chip" data-color="${c}" aria-pressed="${ex && ex.color === c}"><i class="swatch ${c}"></i>${label}</button>`).join('')}</div></div>
      <label class="check"><input type="checkbox" id="f-sex" ${ex && ex.sex ? 'checked' : ''}> It happened after sex</label>
      <label class="field"><span>Note <small style="font-weight:600;color:var(--ink-2)">(optional)</small></span><textarea id="f-note" rows="2" maxlength="200" placeholder="Cramps, started new birth control, anything else">${ex ? esc(ex.note) : ''}</textarea></label>
      <div class="err" id="f-err" hidden></div>
      <div class="sheet-actions">
        <button class="btn primary" data-action="save-spot">Save</button>
        ${ex ? `<button class="btn danger-ghost" data-action="delete-spot" data-k="${k}">Remove this spotting</button>` : ''}
      </div>`;
    openSheet(html, {
      orig: ex ? k : null,
      onInput: () => {
        const v = $('f-date').value;
        sheetBody.querySelectorAll('[data-quick]').forEach((c) => c.setAttribute('aria-pressed', String(ISO_RE.test(v) && +c.dataset.quick === num(v))));
      },
    });
  }
  function saveSpot() {
    const k = $('f-date').value;
    if (!ISO_RE.test(k)) return showErr('Pick the day you spotted.');
    const n = num(k), t = today();
    if (n > t) return showErr("That day hasn't happened yet.");
    const a = analyze();
    if (a.logged.has(n)) return showErr(`${fShort(n)} is already one of your period days. Open it in the calendar and set its flow to Light instead.`);
    const btn = sheetBody.querySelector('[data-color][aria-pressed="true"]');
    const entry = { color: btn ? btn.dataset.color : null, sex: $('f-sex').checked, note: $('f-note').value.trim().slice(0, 200) };
    const orig = sheetCtx.orig;
    if (orig && orig !== k) delete db.spots[orig];
    db.spots[k] = entry;
    commit();
    openSpotResult(n);
  }
  // shown right after saving: where the spotting falls, whether it's worth a doctor visit, and the effect on the next period
  function openSpotResult(n) {
    const a = analyze();
    const sp = a.spotByDay.get(n);
    if (!sp) { closeSheet(); toast('Spotting saved'); return; }
    let effect;
    if (a.post) effect = "Predictions are paused, because it's been more than a year since your last period.";
    else if (!a.last) effect = 'Log your periods to get a prediction. Spotting is never counted as the first day of a period.';
    else if (a.spotAdjusted && a.spotNow && n >= a.spotNow.start) effect = `Yes. You usually spot about ${days(a.spotPattern.lead)} before your period, so My Cycle now expects it around ${fDay(a.nextStart)} instead of ${fDay(a.normalNext)}.`;
    else if (sp.type === 'soon' || sp.type === 'late') effect = `Not yet. Spotting isn't counted as day 1, so your period is still expected ${a.late ? 'any day now' : fDay(a.nextStart)}. Tap “My period started” on the first day of real flow. Once you've spotted before 2 periods, My Cycle will use your pattern to fine-tune the date.`;
    else if (sp.type === 'before') effect = 'It came before a period you already logged, so it doesn’t move your dates. It helps My Cycle learn whether you usually spot before your period.';
    else if (n < a.lastStart) effect = "It's in an earlier cycle, so it doesn't change your next prediction. It's saved in your history.";
    else effect = `No. Spotting isn't counted as the first day of a period, so your next period is still expected ${fDay(a.nextStart)}.`;
    // which checks are about this spotting, and which are still open from earlier spotting
    const inRun = (d) => { const x = a.spotByDay.get(d); return !!x && !['before', 'after', 'soon'].includes(x.type); };
    let lo = n, hi = n;
    while (inRun(lo - 1)) lo--;
    while (inRun(hi + 1)) hi++;
    const rel = { post: sp.type === 'post', sex: sp.sex, between: sp.type === 'between', run: inRun(n) && hi - lo + 1 >= 5, late: sp.type === 'late' };
    const mine = a.alerts.filter((x) => x.spot && rel[x.key]);
    const others = a.alerts.filter((x) => x.spot && x.level !== 'info' && !mine.includes(x));
    const okNote = `<div class="card note ok"><span class="note-ico" aria-hidden="true">✓</span><div><b class="note-title">Looks common</b><p>Nothing about this spotting looks unusual${a.ag.age == null ? '. Add your age so the checks fit you' : ` at ${a.ag.age}`}. My Cycle will let you know if your spotting starts to look unusual.</p></div></div>`;
    const html = `<div class="art-row"><img src="img/spotting.svg" alt=""></div>
      <h2 id="sheet-title">Spotting saved</h2>
      <p class="lead">${fLong(n)}${sp.color ? ` · ${SPOT_COLORS[sp.color]}` : ''}${sp.sex ? ' · after sex' : ''}</p>
      <div class="result"><span class="pill">${esc(SPOT_TYPES[sp.type].label)}</span><p>${esc(spotText(sp.type, a.ag))}</p></div>
      ${mine.length ? mine.map(noteHTML).join('') : okNote}
      <div class="result"><b class="note-title">Does it change your next period?</b><p>${esc(effect)}</p></div>
      ${others.length ? `<h3 class="mini-title">Still worth a look from before</h3>${others.map(noteHTML).join('')}` : ''}
      <div class="sheet-actions"><button class="btn primary" data-action="close-sheet">Done</button></div>`;
    openSheet(html);
  }

  // ---------- age ----------
  function openAge() {
    const ag = ageInfo();
    openSheet(`<div class="art-row"><img src="img/cupcake.svg" alt=""></div>
      <h2 id="sheet-title">How old are you?</h2>
      <p class="lead">Your age tunes your typical cycle, the normal ranges, how wide the predicted range is, and the spotting checks. It stays on this device.</p>
      <label class="field"><span>Age</span><input type="number" id="f-age" inputmode="numeric" min="9" max="90" value="${ag.age != null ? ag.age : ''}" placeholder="Your age"></label>
      <div class="err" id="f-err" hidden></div>
      <div class="sheet-actions"><button class="btn primary" data-action="save-age">Save</button></div>`);
    setTimeout(() => { const f = $('f-age'); if (f) f.focus(); }, 320);
  }

  // ---------- the + button ----------
  function openLog() {
    const open = db.periods.find((p) => !p.end);
    const forgot = open && today() - num(open.start) + 1 > 10; // probably forgot to log the last day
    const opts = open
      ? `<button class="option" data-action="end"><img src="img/tea.svg" alt=""><span><b>My period ended</b><span>Log the last day</span></span></button>
         <button class="option" data-action="day-today"><img src="img/hotwater.svg" alt=""><span><b>Today's flow</b><span>Light, medium or heavy</span></span></button>
         ${forgot ? `<button class="option" data-action="start"><img src="img/flowers.svg" alt=""><span><b>A new period started</b><span>Your ${fShort(num(open.start))} period gets an end day of about ${days(analyze().avgPeriod)}</span></span></button>` : ''}`
      : `<button class="option" data-action="start"><img src="img/flowers.svg" alt=""><span><b>My period started</b><span>Log the first day</span></span></button>
         <button class="option" data-action="spot"><img src="img/spotting.svg" alt=""><span><b>Spotting</b><span>Light bleeding outside your period</span></span></button>`;
    openSheet(`<h2 id="sheet-title">What would you like to log?</h2>
      <p class="lead">${open ? `Your period started ${fDay(num(open.start))}.` : 'Your next period, spotting, or a period from before.'}</p>
      <div class="option-list">${opts}
        <button class="option" data-action="past"><img src="img/macarons.svg" alt=""><span><b>Add a past period</b><span>With its first and last day</span></span></button>
      </div>`);
  }

  // ---------- toast ----------
  let toastTimer;
  function toast(msg, actionLabel, onAction) {
    $('toast-text').textContent = msg;
    const b = $('toast-btn');
    b.hidden = !actionLabel;
    b.textContent = actionLabel || '';
    b.onclick = actionLabel ? () => { hideToast(); onAction(); } : null;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, actionLabel ? 6000 : 3400);
  }
  function hideToast() { $('toast').hidden = true; }

  // ---------- one click handler for everything ----------
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action], [data-tab], .flow-opt, [data-quick], [data-color], .dayflow, .cal-day, .crow-bar');
    if (!el) return;
    if (sheetEl.contains(el) && !sheetCtx) return; // the sheet is closing
    if (el.dataset.tab) { setTab(el.dataset.tab); return; }
    if (el.classList.contains('cal-day')) { openDay(+el.dataset.n); return; }
    if (el.classList.contains('crow-bar')) {
      showTip(el); clearTimeout(tipTimer); tipTimer = setTimeout(hideTip, 3500); return;
    }
    if (el.classList.contains('flow-opt')) {
      el.parentElement.querySelectorAll('.flow-opt').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
      if (sheetCtx && sheetCtx.onFlow) sheetCtx.onFlow(el.dataset.flow);
      return;
    }
    if (el.dataset.color) {
      const on = el.getAttribute('aria-pressed') !== 'true';
      el.parentElement.querySelectorAll('[data-color]').forEach((b) => b.setAttribute('aria-pressed', String(on && b === el)));
      return;
    }
    if (el.dataset.quick) {
      const input = $(el.dataset.target);
      if (input) { input.value = iso(+el.dataset.quick); if (sheetCtx && sheetCtx.onInput) sheetCtx.onInput(); }
      return;
    }
    if (el.classList.contains('dayflow')) { if (sheetCtx && sheetCtx.onDayFlow) sheetCtx.onDayFlow(+el.dataset.dayn); return; }

    const id = el.dataset.id, n = el.dataset.n != null ? +el.dataset.n : null;
    switch (el.dataset.action) {
      case 'close-sheet': closeSheet(); break;
      case 'log': openLog(); break;
      case 'start': openPeriodForm('start', n); break;
      case 'past': openPeriodForm('past'); break;
      case 'end': openEnd(); break;
      case 'spot': openSpot(n); break;
      case 'save-spot': saveSpot(); break;
      case 'delete-spot': {
        const k = el.dataset.k, before = db.spots[k];
        delete db.spots[k];
        commit();
        closeSheet();
        toast('Spotting removed', 'Undo', () => { db.spots[k] = before; commit(); });
        break;
      }
      case 'age': openAge(); break;
      case 'save-age': {
        const v = $('f-age').value.trim();
        if (v === '') { showErr('Enter your age.'); break; }
        const err = setAge(v);
        if (err) { showErr(err); break; }
        closeSheet();
        break;
      }
      case 'cycle-age': db.settings.cycleLenCustom = false; commit(); break;
      case 'save-form': saveForm(); break;
      case 'save-end': {
        const v = $('f-end').value;
        if (!ISO_RE.test(v)) { showErr('Pick the last day.'); break; }
        const flow = pickedFlow();
        const err = apply((list) => { const p = list.find((x) => x.id === id); if (!p) return 'That period was deleted.'; p.end = v; p.flow = flow; return null; });
        if (err) { showErr(err); break; }
        closeSheet();
        const p = db.periods.find((x) => x.id === id);
        toast(`Period ended. That was ${days(num(p.end) - num(p.start) + 1)} ✿`);
        break;
      }
      case 'end-here': {
        const err = apply((list) => { const p = list.find((x) => x.id === id); if (!p) return 'That period was deleted.'; p.end = iso(n); return null; });
        if (err) { showErr(err); break; }
        closeSheet();
        const p = db.periods.find((x) => x.id === id);
        toast(`Period ended ${fShort(n)}: ${days(n - num(p.start) + 1)}`);
        break;
      }
      case 'today-flow': {
        const open = db.periods.find((p) => !p.end);
        if (!open) break;
        const f = el.dataset.flow, k = todayISO();
        const err = apply((list) => { const p = list.find((x) => x.id === open.id); if (p.days[k] === f) delete p.days[k]; else p.days[k] = f; return null; });
        if (err) toast(err);
        break;
      }
      case 'day-today': openDay(today()); break;
      case 'edit': openEdit(id); break;
      case 'save-edit': saveEdit(); break;
      case 'delete': {
        const before = JSON.parse(JSON.stringify(db.periods));
        db.periods = db.periods.filter((x) => x.id !== id);
        commit();
        closeSheet();
        toast('Period deleted', 'Undo', () => { db.periods = before; commit(); });
        break;
      }
      case 'cal-prev': shiftMonth(-1); break;
      case 'cal-next': shiftMonth(1); break;
      case 'cal-today': cal = null; render(); break;
      case 'toggle-table': showTable = !showTable; hideTip(); render(); break;
      case 'toggle-all': showAllCycles = !showAllCycles; render(); break;
      case 'step': {
        const key = el.dataset.key;
        if (key === 'cycleLen') {
          db.settings.cycleLen = clamp(analyze().baseCycle + Number(el.dataset.d), 20, 45);
          db.settings.cycleLenCustom = true;
        } else {
          db.settings.periodLen = clamp(db.settings.periodLen + Number(el.dataset.d), 2, 10);
        }
        commit();
        break;
      }
      case 'export': exportData(); break;
      case 'import': $('import-file').click(); break;
      case 'confirm-import': {
        const inc = sheetCtx && sheetCtx.incoming;
        if (!inc) break;
        db = inc;
        commit();
        closeSheet();
        toast('Backup restored ✿');
        break;
      }
      case 'wipe':
        openSheet(`<div class="art-row"><img src="img/candle.svg" alt=""></div>
          <h2 id="sheet-title">Delete all your data?</h2>
          <p class="lead">This removes all ${db.periods.length} period${db.periods.length === 1 ? '' : 's'}, your spotting and your settings from this device. It can't be undone.</p>
          <div class="sheet-actions">
            <button class="btn soft" data-action="export">Save a backup first</button>
            <button class="btn danger" data-action="confirm-wipe">Delete everything</button>
          </div>`);
        break;
      case 'confirm-wipe':
        db = clean(null);
        try { localStorage.removeItem(STORE_KEY); } catch (err) { /* ignore */ }
        commit();
        closeSheet();
        toast('All data deleted');
        break;
      default: break;
    }
  });
  sheetBody.addEventListener('input', (e) => { if (sheetCtx && sheetCtx.onInput) sheetCtx.onInput(e); });
  sheetBody.addEventListener('change', (e) => { if (sheetCtx && sheetCtx.onInput) sheetCtx.onInput(e); });
  sheetBody.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'f-age') { e.preventDefault(); sheetBody.querySelector('[data-action="save-age"]').click(); } });

  function shiftMonth(d) {
    if (!cal) { const t = today(); cal = { y: yearOf(t), m: monthOf(t) }; }
    const m = cal.m + d;
    cal = { y: cal.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 };
    render();
  }

  // ---------- tabs & rendering ----------
  const TABS = ['today', 'calendar', 'history', 'settings'];
  let tab = (location.hash || '').slice(1);
  if (!TABS.includes(tab)) tab = 'today';
  function setTab(next) {
    if (!TABS.includes(next)) return;
    const changed = next !== tab;
    tab = next;
    history.replaceState(null, '', next === 'today' ? location.pathname + location.search : `#${next}`);
    hideTip();
    render();
    if (changed) window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => { const h = location.hash.slice(1) || 'today'; if (TABS.includes(h) && h !== tab) setTab(h); });

  function render() {
    const a = analyze();
    document.querySelectorAll('.view').forEach((v) => { v.hidden = v.dataset.view !== tab; });
    document.querySelectorAll('.tab').forEach((b) => { if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    // a dot on History when something is worth a doctor's look
    document.querySelector('.tab[data-tab="history"]').classList.toggle('alert', a.alerts.some((x) => x.level !== 'info'));
    if (tab === 'today') renderToday(a);
    else if (tab === 'calendar') renderCalendar(a);
    else if (tab === 'history') renderHistory(a);
    else renderSettings(a);
  }

  // a new day may have started while the app was in the background
  let renderedDay = today();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && today() !== renderedDay) { renderedDay = today(); cal = null; render(); }
  });

  $('version').innerHTML = `${APP_NAME} v${APP_VERSION} · updated ${APP_UPDATED}<br>Made with love ✿ Not medical advice and not a birth control method.`;

  // Android app hooks: the phone's Back button closes an open sheet, then goes to Today, then leaves the app
  window.myCycleBack = () => {
    if (sheetCtx) { closeSheet(); return true; } // a sheet is open (or still sliding up)
    if (tab !== 'today') { setTab('today'); return true; }
    return false;
  };
  window.myCycleToast = (msg) => toast(String(msg));
  // When the on-screen keyboard shrinks the page (the Android app does this), hide the tab bar so it doesn't sit on top of the form
  let fullW = window.innerWidth, fullH = window.innerHeight;
  window.addEventListener('resize', () => {
    if (window.innerWidth !== fullW) { fullW = window.innerWidth; fullH = window.innerHeight; } // turned sideways
    fullH = Math.max(fullH, window.innerHeight);
    document.body.classList.toggle('kb-open', window.innerHeight < fullH * 0.78);
  });

  render();

  if ('serviceWorker' in navigator && location.protocol === 'https:' && !IS_LOCAL && !ANDROID) {
    // On the real (https) site: works offline
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  } else if ('serviceWorker' in navigator && IS_LOCAL) {
    // On the PC test server: no offline cache, so a refresh always shows the newest files
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
    if (window.caches) caches.keys().then((ks) => ks.forEach((k) => caches.delete(k))).catch(() => {});
  }
})();
