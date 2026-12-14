// Pure logic: no DOM. Shared by the app and the tests.

export const MAIN = {
  squat: 'Squat (Barbell)',
  bench: 'Bench Press (Barbell)',
  dead: 'Deadlift (Barbell)',
};
export const LIFT_LABEL = { squat: 'Squat', bench: 'Bench', dead: 'Sumo deadlift' };
export const DISPLAY = {
  'Squat (Barbell)': 'Squat',
  'Bench Press (Barbell)': 'Bench press',
  'Deadlift (Barbell)': 'Sumo deadlift',
  'Paused Squat (Barbell)': 'Paused squat',
  'Paused Deadlift (Barbell)': 'Paused sumo deadlift',
};
export const display = n => DISPLAY[n] || n;
export const liftOf = name => Object.keys(MAIN).find(k => MAIN[k] === name) || null;
export const familyOf = name => {
  const n = (name || '').toLowerCase();
  if (n.includes('smith') || n.includes('incline')) return null;
  if (n.includes('squat') && n.includes('barbell')) return 'squat';
  if (n.startsWith('bench press') && n.includes('barbell')) return 'bench';
  if (n.includes('deadlift') && n.includes('barbell')) return 'dead';
  return null;
};

/* ---------- numbers and dates ---------- */
export const r25 = x => Math.round(x / 2.5) * 2.5;
export const fmtKg = x => (x == null || x === '' || isNaN(x)) ? '' : (Math.round(x * 100) / 100).toString();
export const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const stamp = d => `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
export const parseDay = s => { const [a, b, c] = s.slice(0, 10).split('-').map(Number); return new Date(a, b - 1, c); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const daysBetween = (a, b) => Math.round((parseDay(ymd(b)) - parseDay(ymd(a))) / 864e5);
export const weekStart = d => { const x = parseDay(ymd(d)); x.setDate(x.getDate() - x.getDay()); return x; }; // Sunday
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DOW = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
export const fmtDate = (d, withDow = true) => `${withDow ? DOW[d.getDay()] + ' ' : ''}${d.getDate()} ${MON[d.getMonth()]}`;
export const fmtMonth = d => `${['January','February','March','April','May','June','July','August','September','October','November','December'][d.getMonth()]} ${d.getFullYear()}`;
export const monShort = i => MON[i];
export const dowShort = i => DOW[i];

/* ---------- estimated 1RM ---------- */
// Epley, with RPE treated as reps in reserve. No RPE: treated as a set to failure.
export function e1rm(w, r, rpe) {
  if (!w || !r || r < 1) return 0;
  const rir = rpe ? Math.max(0, 10 - rpe) : 0;
  const total = Math.min(r + rir, 15);
  if (total <= 1) return w;
  return w * (1 + total / 30);
}

/* ---------- CSV ---------- */
export function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false, i = 0;
  text = text.replace(/^﻿/, '');
  while (i < text.length) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = [];
    } else f += c;
    i++;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}

const durMin = s => { if (!s) return 0; const h = /(\d+)h/.exec(s), m = /(\d+)m/.exec(s); return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0); };
const num = s => { const v = parseFloat(s); return isNaN(v) ? null : v; };

// Strong export -> sessions. Returns { sessions, skipped }.
export function importStrong(text) {
  const rows = parseCSV(text);
  if (!rows.length) throw new Error('The file is empty.');
  const head = rows[0].map(h => h.trim().toLowerCase());
  const col = n => head.indexOf(n);
  const need = ['date', 'exercise name', 'set order', 'weight', 'reps'];
  for (const n of need) if (col(n) < 0) throw new Error('This doesn’t look like a Strong export (no "' + n + '" column).');
  const C = { date: col('date'), name: col('workout name'), dur: col('duration'), ex: col('exercise name'), ord: col('set order'),
    w: col('weight'), r: col('reps'), dist: col('distance'), sec: col('seconds'), note: col('notes'), wnote: col('workout notes'), rpe: col('rpe') };
  const map = new Map(); let skipped = 0;
  for (let i = 1; i < rows.length; i++) {
    const v = rows[i]; if (v.length < 5) { skipped++; continue; }
    const date = (v[C.date] || '').trim(); const exn = (v[C.ex] || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}/.test(date) || !exn) { skipped++; continue; }
    let s = map.get(date);
    if (!s) {
      s = { id: 'strong-' + date.replace(/\D/g, ''), date, name: (v[C.name] || '').trim() || 'Workout', minutes: durMin(v[C.dur]),
        notes: C.wnote >= 0 ? (v[C.wnote] || '').trim() : '', source: 'strong', exercises: [] };
      map.set(date, s);
    } else if (!s.notes && C.wnote >= 0 && v[C.wnote]) s.notes = v[C.wnote].trim();
    let ex = s.exercises.find(e => e.name === exn);
    if (!ex) { ex = { name: exn, notes: '', sets: [] }; s.exercises.push(ex); }
    const ord = (v[C.ord] || '').trim();
    const note = C.note >= 0 ? (v[C.note] || '').trim() : '';
    if (note && !ex.notes) ex.notes = note;
    const rpe = C.rpe >= 0 ? num(v[C.rpe]) : null;
    ex.sets.push({ w: num(v[C.w]) || 0, r: Math.round(num(v[C.r]) || 0), rpe: rpe && rpe >= 5 ? rpe : null,
      warm: ord.toUpperCase() === 'W', fail: ord.toUpperCase() === 'F', drop: ord.toUpperCase() === 'D', done: true,
      sec: C.sec >= 0 ? num(v[C.sec]) || 0 : 0, dist: C.dist >= 0 ? num(v[C.dist]) || 0 : 0 });
  }
  const sessions = [...map.values()].sort((a, b) => a.date < b.date ? -1 : 1);
  return { sessions, skipped };
}

// Merge imported sessions: same start time replaces the old copy from Strong, never app-logged ones.
export function mergeSessions(existing, incoming) {
  const byDate = new Map(existing.map(s => [s.date, s]));
  let added = 0, replaced = 0, kept = 0;
  for (const s of incoming) {
    const old = byDate.get(s.date);
    if (!old) { byDate.set(s.date, s); added++; }
    else if (old.source === 'strong') { byDate.set(s.date, s); replaced++; }
    else kept++;
  }
  const out = [...byDate.values()].sort((a, b) => a.date < b.date ? -1 : 1);
  return { sessions: out, added, replaced, kept };
}

export function toStrongCSV(sessions) {
  const q = s => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  const lines = ['Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE'];
  for (const s of sessions) {
    const dur = `${Math.floor((s.minutes || 0) / 60)}h ${(s.minutes || 0) % 60}m`;
    for (const ex of s.exercises) {
      let n = 0;
      ex.sets.forEach((st, i) => {
        if (st.done === false) return;
        const ord = st.warm ? 'W' : st.fail ? 'F' : st.drop ? 'D' : String(++n);
        lines.push([s.date, q(s.name), dur, q(ex.name), ord, st.w || 0, st.r || 0, st.dist || 0, st.sec || 0,
          q(i === 0 ? ex.notes : st.note || ''), q(i === 0 ? s.notes : ''), st.rpe || ''].join(','));
      });
    }
  }
  return lines.join('\n');
}

/* ---------- history queries ---------- */
export const workingSets = ex => ex.sets.filter(s => s.done !== false && !s.warm && s.r > 0);

// Every session's best e1RM for one exercise name.
export function e1Series(sessions, name) {
  const out = [];
  for (const s of sessions) for (const ex of s.exercises) if (ex.name === name) {
    let best = null;
    for (const st of workingSets(ex)) {
      if (st.r > 12) continue;
      const v = e1rm(st.w, st.r, st.rpe);
      if (!best || v > best.e1) best = { e1: v, w: st.w, r: st.r, rpe: st.rpe };
    }
    if (best) out.push({ date: s.date, ...best });
  }
  return out;
}

// n-RM board: heaviest weight lifted for at least n reps, n = 1..10.
export function repBoard(sessions, name, before) {
  const b = {};
  for (const s of sessions) {
    if (before && s.date >= before) continue;
    for (const ex of s.exercises) if (ex.name === name) for (const st of workingSets(ex)) {
      for (let n = 1; n <= Math.min(st.r, 10); n++) if (!b[n] || st.w > b[n].w) b[n] = { w: st.w, r: st.r, date: s.date };
    }
  }
  return b;
}

export function bestE1(sessions, name, before) {
  let best = 0;
  for (const p of e1Series(sessions, name)) if ((!before || p.date < before) && p.e1 > best) best = p.e1;
  return best;
}

// Did this set beat history? Returns a label or null.
export function prFor(sessions, name, set, before) {
  if (!set.w || !set.r || set.warm) return null;
  const board = repBoard(sessions, name, before);
  const prev = board[Math.min(set.r, 10)];
  const hadAny = Object.keys(board).length > 0;
  if (!hadAny) return null;
  const e = e1rm(set.w, set.r, set.rpe), be = bestE1(sessions, name, before);
  if (be && e > be + 0.01) return 'e1RM PR';
  if (set.r <= 10 && (!prev || set.w > prev.w)) return `${Math.min(set.r, 10)}RM PR`;
  return null;
}

export function lastPerformance(sessions, name, beforeDate) {
  for (let i = sessions.length - 1; i >= 0; i--) {
    const s = sessions[i]; if (beforeDate && s.date >= beforeDate) continue;
    const ex = s.exercises.find(e => e.name === name);
    if (ex && ex.sets.some(x => x.done !== false)) return { date: s.date, sets: ex.sets.filter(x => x.done !== false) };
  }
  return null;
}

export function weekly(sessions, name, weeks, today) {
  const end = weekStart(today); const out = [];
  for (let k = weeks - 1; k >= 0; k--) out.push({ start: addDays(end, -7 * k), vol: 0, sets: 0, wsum: 0, reps: 0, top: 0, rpe: [] });
  const first = ymd(out[0].start);
  for (const s of sessions) {
    if (s.date.slice(0, 10) < first) continue;
    const ws = weekStart(parseDay(s.date)); const b = out.find(o => +o.start === +ws); if (!b) continue;
    for (const ex of s.exercises) if (ex.name === name) for (const st of workingSets(ex)) {
      b.vol += st.w * st.r; b.sets++; b.wsum += st.w * st.r; b.reps += st.r; b.top = Math.max(b.top, st.w); if (st.rpe) b.rpe.push(st.rpe);
    }
  }
  for (const b of out) b.avgW = b.reps ? b.wsum / b.reps : 0;
  return out;
}

/* ---------- plates ---------- */
export const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5];
export const PLATE_COLOR = { 25: '#d7261e', 20: '#1f56c8', 15: '#f2c200', 10: '#1e8c3a', 5: '#f2f2ef', 2.5: '#1d1d1f', 1.25: '#b9bdc3', 0.5: '#b9bdc3' };
export function plates(total, bar = 20, collar = 2.5) {
  let side = (total - bar - 2 * collar) / 2;
  if (side < 0) { side = (total - bar) / 2; collar = 0; }
  if (side < 0) return { side: [], left: 0, collar: 0, ok: total === bar };
  const out = []; let rest = Math.round(side * 100) / 100;
  for (const p of PLATES) while (rest + 1e-9 >= p) { out.push(p); rest = Math.round((rest - p) * 100) / 100; }
  return { side: out, left: rest, collar, ok: rest < 0.01 };
}

/* ---------- warm-ups ---------- */
export function warmups(top, family, bar = 20) {
  if (!top || top <= bar + 10) return [];
  const steps = family === 'dead'
    ? [[0.4, 5], [0.55, 3], [0.7, 2], [0.8, 1], [0.9, 1]]
    : [[0, 8], [0.4, 5], [0.55, 3], [0.7, 2], [0.8, 1], [0.9, 1]];
  const out = []; let last = 0;
  for (const [p, r] of steps) {
    let w = p === 0 ? bar : Math.max(bar, r25(top * p));
    if (family === 'dead' && w < 60) w = 60;
    if (w <= last || w >= top) continue;
    if (top < 100 && p === 0.9) continue;
    out.push({ w, r, warm: true }); last = w;
  }
  return out;
}
// Shorter ramp when the day has no heavy top set (back-off-only or paused days).
export function warmupsLight(work, family, bar = 20) {
  return warmups(work / 0.9, family, bar).filter(s => s.w < work);
}

/* ---------- meet ---------- */
export function attemptPlan(e1) {
  if (!e1) return null;
  return { opener: r25(e1 * 0.91), second: r25(e1 * 0.96), third: r25(e1 * 1.0) };
}
export function meetWarmups(opener, family, bar = 20) {
  const steps = family === 'dead' ? [[0.4, 3], [0.6, 2], [0.75, 1], [0.85, 1], [0.93, 1]] : [[0, 5], [0.4, 3], [0.6, 2], [0.75, 1], [0.85, 1], [0.93, 1]];
  const out = []; let last = 0;
  for (const [p, r] of steps) { const w = p === 0 ? bar : Math.max(bar, r25(opener * p)); if (w > last && w < opener) { out.push({ w, r }); last = w; } }
  return out;
}

/* ---------- body weight ---------- */
export function bodyTrend(body) {
  const sorted = [...body].sort((a, b) => a.date < b.date ? -1 : 1);
  return sorted.map((p, i) => {
    const d0 = addDays(parseDay(p.date), -6); const win = sorted.filter(q => parseDay(q.date) >= d0 && q.date <= p.date);
    return { ...p, avg: win.reduce((a, q) => a + q.kg, 0) / win.length };
  });
}
