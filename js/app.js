import * as C from './core.js';
import * as P from './program.js';
import { state, save, saveNow, checkpoint, undoLast, replace, backup } from './store.js';
import { weekReport, coachText } from './insights.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const { fmtKg, fmtDate, parseDay, ymd, addDays, display } = C;
const today = () => new Date();
let ui = { tab: sessionStorage.getItem('tab') || 'today', wk: 0, lift: 'squat', other: '', range: 180, q: '', histN: 60 };
// Store a reference that survives replace(): always read state through S().
import * as store from './store.js';
import { APP_VERSION } from './version.js';
const S = () => store.state;

/* ---------- feedback: haptics and sound ---------- */
let actx = null;
function audio() { if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (actx && actx.state === 'suspended') actx.resume(); return actx; }
function beep(freq = 880, dur = 0.12, when = 0) {
  if (!S().settings.sound) return; const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain(); o.frequency.value = freq; o.type = 'sine';
  const t = a.currentTime + when; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
function haptic(n = 1) {
  if (navigator.vibrate) { navigator.vibrate(n > 1 ? [12, 60, 12] : 12); return; }
  // iOS Safari 18+: toggling a native switch gives a light tap.
  const l = $('#hap'); if (l) for (let i = 0; i < n; i++) setTimeout(() => l.click(), i * 90);
}

/* ---------- toast ---------- */
let toastT;
function toast(msg, opt = {}) {
  const t = $('#toast'); t.className = 'on' + (opt.pr ? ' pr' : '');
  t.innerHTML = `<span>${esc(msg)}</span>${opt.undo ? '<button data-act="undo">Undo</button>' : ''}`;
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, opt.ms || (opt.undo ? 5000 : 2600));
}

/* ---------- theme ---------- */
function applyTheme() { const t = S().settings.theme; if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; }

/* ---------- wake lock ---------- */
let lock = null;
async function wake(on) {
  try {
    if (on && !lock && 'wakeLock' in navigator && document.visibilityState === 'visible') { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
    if (!on && lock) { await lock.release(); lock = null; }
  } catch (e) { lock = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { wake(!!S().active); tick(); } });

/* ---------- small renderers ---------- */
const icon = {
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
function plateSVG(total) {
  const st = S().settings; const p = C.plates(total, st.bar, st.collar);
  const W = 340, H = 74, c = H / 2, TH = { 25: 11, 20: 10, 15: 9, 10: 8, 5: 6, 2.5: 5, 1.25: 4, 0.5: 3 }, HT = { 25: 66, 20: 66, 15: 66, 10: 66, 5: 44, 2.5: 34, 1.25: 26, 0.5: 20 };
  let s = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><rect x="0" y="${c - 2.5}" width="${W}" height="5" rx="2" fill="var(--faint)"/>`;
  const side = dir => {
    let x = dir > 0 ? 196 : 144; s += `<rect x="${dir > 0 ? x - 7 : x}" y="${c - 11}" width="7" height="22" rx="1" fill="var(--faint)"/>`;
    for (const pl of p.side) { const t = TH[pl], h = HT[pl]; const rx = dir > 0 ? x : x - t; s += `<rect x="${rx}" y="${c - h / 2}" width="${t}" height="${h}" rx="2" fill="${C.PLATE_COLOR[pl]}" ${pl === 5 || pl === 2.5 ? 'stroke="var(--faint)" stroke-width=".8"' : ''}/>`; x += dir * (t + 1.2); }
    if (p.collar) { const rx = dir > 0 ? x : x - 7; s += `<rect x="${rx}" y="${c - 8}" width="7" height="16" rx="1.5" fill="#8b9097"/>`; }
  };
  side(1); side(-1); s += '</svg>';
  const txt = !p.side.length ? (total <= st.bar ? 'Empty bar' : 'Collars only') : 'Per side: ' + p.side.map(fmtKg).join(' · ') + (p.collar ? ' + collar' : '');
  return `<div class="platebox">${s}<p>${esc(txt)}${p.ok ? '' : ` <span class="acc">(${fmtKg(p.left)} kg short each side)</span>`}</p></div>`;
}
// Planned weight for a set. Max days use the plan's weights. Only the next max day, once it's 7 days away or less,
// takes its single from your estimated max over the last 4 weeks (about 95%), so later max days keep their progression.
function planW(g, it, date) {
  if (!g.kg) return 0;
  const p = P.PLAN.find(x => x.date === date);
  if (p && p.max && g.sets === 1 && g.reps === 1) {
    const td = ymd(today()), next = P.PLAN.find(x => x.max && x.date >= td);
    if (next && next.date === date && date <= ymd(addDays(today(), 7))) { const m = maxNow(C.MAIN[it.family]); if (m) return C.r25(m * 0.95); }
  }
  return P.adjusted(g, it.name, date, S().offsets);
}
const kgText = (g, it, date) => g.kg ? fmtKg(planW(g, it, date)) : 'work up';
const groupsText = (it, date) => P.warmText(it) + it.groups.map(g => `<span>${g.sets} × ${g.reps}</span> @ <span>${kgText(g, it, date)}</span> RPE ${g.rpe}`).join(' · ');

/* ---------- rest timer ---------- */
function restSecs(ex, set) {
  const st = S().settings; if (set.warm) return st.restWarm;
  return st.rest[ex.name] || (C.familyOf(ex.name) ? st.restMain : st.restOther);
}
function startRest(secs) { const a = S().active; if (!a) return; a.rest = { end: Date.now() + secs * 1000, total: secs, rang: false }; save(); tick(); }
const mmss = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function tick() {
  const a = S().active, rb = $('#restbar');
  const clk = $('#clock'); if (clk && a) clk.textContent = mmss((Date.now() - a.started) / 1000);
  if (!a || !a.rest || ui.tab !== 'today') { rb.hidden = true; return; }
  const left = (a.rest.end - Date.now()) / 1000;
  if (left <= 0 && !a.rest.rang) { a.rest.rang = true; save(); beep(880, .14); beep(880, .14, .22); beep(1175, .3, .44); haptic(2); }
  if (left < -8) { a.rest = null; save(); rb.hidden = true; return; }
  rb.hidden = false; rb.className = left <= 0 ? 'end' : '';
  const pct = Math.max(0, Math.min(100, 100 * left / a.rest.total));
  rb.innerHTML = `<div class="in"><span class="t big">${left > 0 ? mmss(left) : 'Go'}</span><span class="tr"><i style="width:${pct}%"></i></span><button class="btn" data-act="rest" data-d="-15">−15</button><button class="btn" data-act="rest" data-d="15">+15</button><button class="btn" data-act="rest" data-d="0">Skip</button></div>`;
}
setInterval(tick, 1000);

/* ---------- views ---------- */
/* ---------- updates ---------- */
// Top of every tab: a Check for updates button and a folded What's new list read from changelog.json.
function updBar() {
  const log = shownLog();
  const busy = ui.upd === 'checking';
  return `<div class="upd"><button class="btn sm full" data-act="checkUpd"${busy ? ' disabled' : ''}>${busy ? 'Checking for updates…' : 'Check for updates'}</button>${log.length ? `<details class="wn"${ui.wnOpen ? ' open' : ''}><summary>What's new</summary>${log.map(e => `<div class="wnv"><div class="small mute">${esc(fmtDate(parseDay(e.date)))}${e.version === APP_VERSION ? ' · this version' : ''}</div><ul>${e.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></div>`).join('')}</details>` : ''}</div>`;
}
// What's new shows only what the last update brought: entries newer than the version you had before
// tapping Check for updates (kept in localStorage), or just this version's entry. Older entries stay in changelog.json.
function shownLog() {
  const log = ui.log || [], i = log.findIndex(e => e.version === APP_VERSION); if (i < 0) return [];
  const from = localStorage.getItem('lifts.wnFrom'), j = from ? log.findIndex(e => e.version === from) : -1;
  return j > i ? log.slice(i, j) : [log[i]];
}
async function loadLog(fresh) {
  const r = await fetch('changelog.json', fresh ? { cache: 'no-store' } : {});
  if (!r.ok) throw new Error('changelog ' + r.status);
  const log = await r.json(); ui.log = log; return log;
}
// Wait for a newer service worker to take over the page, up to ms.
function nextController(ms) {
  return new Promise(res => {
    const done = ok => { clearTimeout(t); navigator.serviceWorker.removeEventListener('controllerchange', on); res(ok); };
    const on = () => done(true); const t = setTimeout(() => done(false), ms);
    navigator.serviceWorker.addEventListener('controllerchange', on);
  });
}
async function checkForUpdates() {
  ui.upd = 'checking'; render();
  try {
    const log = await loadLog(true); const latest = log[0]?.version;
    if (!latest || latest === APP_VERSION) { ui.upd = null; render(); toast('You have the newest version.'); return; }
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    saveNow();
    // The newer version may already be downloaded in the background; then a reload is all it takes.
    const ready = 'caches' in window && (await caches.keys()).includes(latest);
    if (!reg || ready) { sessionStorage.setItem('lifts.updatedFrom', APP_VERSION); localStorage.setItem('lifts.wnFrom', APP_VERSION); location.reload(); return; }
    const changed = nextController(20000);
    await reg.update();
    if (await changed) { saveNow(); sessionStorage.setItem('lifts.updatedFrom', APP_VERSION); localStorage.setItem('lifts.wnFrom', APP_VERSION); location.reload(); return; }
    ui.upd = null; render(); toast('The update isn’t ready yet. Try again in a few minutes.', { ms: 6000 });
  } catch (e) { console.error(e); ui.upd = null; render(); toast('Couldn’t check for updates. Check your connection and try again.', { ms: 6000 }); }
}

function render() {
  sessionStorage.setItem('tab', ui.tab);
  for (const b of document.querySelectorAll('#tabs button')) b.toggleAttribute('aria-current', false), b.dataset.tab === ui.tab && b.setAttribute('aria-current', 'page');
  const v = $('#view');
  v.innerHTML = updBar() + ({ today: S().active ? vWorkout : vToday, history: vHistory, max: vMax, progress: vProgress, body: vBody, meet: vMeet })[ui.tab]();
  if (ui.tab === 'max') drawMax();
  if (ui.tab === 'progress') drawVol();
  if (ui.tab === 'body') drawBody();
  tick();
}

function meetInfo() {
  const md = parseDay(S().meet.date); const days = C.daysBetween(today(), md);
  return { md, days, week: P.weekIndex(today()) };
}

function vToday() {
  const t = today(), m = meetInfo();
  let h = `<div class="top"><span class="sp"></span><button class="iconbtn" data-act="settings" aria-label="Settings">${icon.gear}</button></div>
  <h1>${esc(fmtDate(t))}</h1>
  <button class="meetline" data-tab="meet"><b>${m.days} days</b> to the meet · ${m.week >= 0 && m.week <= 17 ? `week ${m.week} · ${P.phaseOf(m.week).toLowerCase()}` : P.phaseOf(m.week)}</button>`;
  if (!S().sessions.length) h += `<div class="card"><h3>Bring in your Strong history</h3><p class="sub">In Strong: Settings, Export data, then pick the file here. It stays on this phone.</p><div style="margin-top:10px"><button class="btn pri full" data-act="import">Import Strong CSV</button></div></div>`;
  h += vWeek(t);
  h += `<button class="btn full" data-act="startEmpty" style="margin:8px 0 4px">Start an empty workout</button>`;
  if (S().sessions.length && ui.wk === 0) {
    const r = weekReport(S(), t); const lines = r.lines.filter(l => l.kind !== 'e1');
    if (lines.length || r.suggestions.length) {
      h += `<h2>Notes for this week</h2><div class="card">${lines.length ? `<ul class="list ins">${lines.map(l => `<li class="${l.tone}">${esc(l.text)}</li>`).join('')}</ul>` : ''}`;
      for (const s of r.suggestions) h += `<div class="sugg">${esc(s.text)}<div class="row"><button class="btn sm pri" data-act="applySugg" data-id="${esc(s.id)}">${s.kg > 0 ? 'Add' : 'Take off'} ${fmtKg(Math.abs(s.kg))} kg</button><button class="btn sm" data-act="dismissSugg" data-id="${esc(s.id)}">Keep the plan</button></div></div>`;
      h += `</div>`;
    }
    h += `<button class="btn full" data-act="coach">Copy this week for Claude</button>`;
  }
  return h;
}

// The whole week, day by day: what's planned and what you logged.
function vWeek(t) {
  const ref = addDays(t, ui.wk * 7), days = P.weekDays(ref), td = ymd(t), wi = P.weekIndex(ref);
  const first = days[0], last = days[6];
  const byDay = d => S().sessions.filter(s => s.date.slice(0, 10) === ymd(d));
  const planOn = d => P.PLAN.find(p => p.date === ymd(d)) || null;
  const title = ui.wk === 0 ? 'This week' : ui.wk === 1 ? 'Next week' : ui.wk === -1 ? 'Last week' : (wi >= 0 && wi <= 17 ? `Week ${wi}` : `${fmtDate(first, false)}`);
  const firstPlan = P.PLAN[0].date, lastPlan = [P.PLAN[P.PLAN.length - 1].date, S().meet.date].sort().pop();
  let planned = 0, done = 0;
  let rows = '';
  const nextUp = P.nextPlanned(t);
  for (const d of days) {
    const k = ymd(d), p = planOn(d), logs = byDay(d), isToday = k === td, past = k < td;
    const altFor = P.PLAN.find(x => x.alt === k);
    const hasPlan = p && (p.items.length || p.acc !== 'N');
    if (hasPlan && !p.optional) { planned++; if (logs.length) done++; }
    let st = '';
    if (logs.length) st = '<span class="st ok">Done</span>';
    else if (p && p.max) st = '<span class="st now">Max day</span>';
    else if (p && p.test) st = '<span class="st now">Mock meet</span>';
    else if (isToday && p) st = '<span class="st now">Today</span>';
    else if (hasPlan && past) st = `<span class="st miss">${p.optional ? 'Skipped' : 'Not logged'}</span>`;
    else if (p && p.optional) st = '<span class="st">Optional</span>';
    if (!p && !logs.length) {
      rows += `<div class="day rest${isToday ? ' today' : ''}"><div class="dh"><b>${esc(C.dowShort(d.getDay()))} ${d.getDate()}</b><span class="sp mute small">${altFor ? `Rest, or the optional ${esc(fmtDate(parseDay(altFor.date)))} session` : k === S().meet.date ? '<b class="acc">Meet day</b>' : 'Rest'}</span>${isToday ? '<span class="st now">Today</span>' : ''}</div></div>`;
      continue;
    }
    let r = `<div class="dh"><b>${esc(C.dowShort(d.getDay()))} ${d.getDate()}</b><span class="sp"></span>${st}</div>`;
    if (p && p.items.length) {
      if (logs.length) r += `<div class="lbl2">Planned</div>`;
      r += `<ul class="pl">${p.items.map(it => `<li><b>${esc(display(it.name))}</b><span>${P.warmText(it)}${it.groups.map(g => `${g.sets}×${g.reps} @ ${kgText(g, it, p.date)} · RPE ${g.rpe}`).join(', ')}</span></li>`).join('')}</ul>`;
      if (!logs.length) r += `<div class="dn"><b>${esc(P.accLine(p))}</b>${p.optional ? `. Optional${p.alt ? ', or do it ' + esc(fmtDate(parseDay(p.alt))) : ''}` : ''}${p.note ? '. ' + esc(p.note) : ''}</div>`;
    } else if (hasPlan && !logs.length) r += `<div class="dn"><b>${esc(P.accLine(p))}</b>${p.note ? '. ' + esc(p.note) : ''}</div>`;
    else if (p && p.note && !logs.length) r += `<div class="dn">${esc(p.note)}</div>`;
    for (const sess of logs) {
      const main = sess.exercises.filter(e => C.familyOf(e.name)), other = sess.exercises.length - main.length;
      r += `<div class="lbl2">${p && p.items.length ? 'You did' : esc(sess.name)}</div><ul class="lg">${main.map(e => `<li><b>${esc(display(e.name))}</b><span>${C.workingSets(e).map(x => `${fmtKg(x.w)}×${x.r}${x.rpe ? ' @' + x.rpe : ''}`).join(', ')}</span></li>`).join('')}${other ? `<li><b class="mute">+ ${other} other exercise${other > 1 ? 's' : ''}</b><span></span></li>` : ''}</ul>`;
    }
    const canStart = hasPlan && !logs.length && !S().active && (isToday || (nextUp && nextUp.date === p.date && ui.wk >= 0));
    if (canStart) r += `<button class="btn ${isToday ? 'pri' : ''} full" data-act="startPlan" data-date="${p.date}">${isToday ? 'Start workout' : 'Start this workout today'}</button>`;
    const tapId = logs.length ? logs[logs.length - 1].id : '';
    rows += tapId ? `<div class="day${isToday ? ' today' : ''}" role="button" tabindex="0" data-act="session" data-id="${esc(tapId)}">${r}</div>` : `<div class="day${isToday ? ' today' : ''}">${r}</div>`;
  }
  const nLogged = days.reduce((t, d) => t + byDay(d).length, 0);
  const canPrev = ymd(addDays(first, -1)) >= (S().sessions[0] ? S().sessions[0].date.slice(0, 10) : firstPlan);
  const canNext = ymd(addDays(last, 1)) <= lastPlan;
  let h = `<div class="wkhead"><button data-act="wk" data-d="-1" aria-label="Previous week" ${canPrev ? '' : 'disabled'}>‹</button><h2>${esc(title)}</h2><button data-act="wk" data-d="1" aria-label="Next week" ${canNext ? '' : 'disabled'}>›</button></div>`;
  h += `<p class="wksum">${esc(fmtDate(first, false))} to ${esc(fmtDate(last, false))}${wi >= 0 && wi <= 17 ? ' · ' + esc(P.phaseOf(wi)) : ''}${nLogged ? ` · ${nLogged} workout${nLogged > 1 ? 's' : ''} logged` : ''}${planned ? ` · ${done} of ${planned} planned done` : ''}${ui.wk ? ' · <button class="link" data-act="wk" data-d="0">Back to this week</button>' : ''}</p>`;
  return h + rows;
}

/* workout */
function prevFor(name) { return C.lastPerformance(S().sessions, name, S().active?.editOf ? S().active.date : null); }
function vWorkout() {
  const a = S().active;
  let h = `<div class="wohead"><input aria-label="Workout name" value="${esc(a.name)}" data-in="woname"><span class="clock num" id="clock">${mmss((Date.now() - a.started) / 1000)}</span><button class="btn pri sm" data-act="finish">Finish</button></div>`;
  if (a.planNote) h += `<p class="sub small" style="margin-top:8px">${esc(a.planNote)}</p>`;
  a.exercises.forEach((ex, i) => {
    const prev = prevFor(ex.name); const pw = prev ? prev.sets.filter(s => s.warm) : [], pk = prev ? prev.sets.filter(s => !s.warm) : [];
    let wi = 0, ki = 0;
    h += `<section class="ex" data-i="${i}"><div class="eh"><h3>${esc(display(ex.name))}</h3><button class="iconbtn" data-act="exmenu" data-i="${i}" aria-label="Options for ${esc(display(ex.name))}">${icon.more}</button></div>`;
    if (ex.planNote) h += `<p class="pn">${esc(ex.planNote)}</p>`;
    if (ex.notes != null && ex.showNote) h += `<textarea rows="1" placeholder="Notes" data-in="exnote" data-i="${i}">${esc(ex.notes)}</textarea>`;
    h += `<div class="sh"><span>Set</span><span>Previous</span><span>kg</span><span>Reps</span><span>RPE</span><span></span></div>`;
    ex.sets.forEach((st, j) => {
      const p = st.warm ? pw[wi++] : pk[ki++]; const label = st.warm ? 'W' : ex.sets.slice(0, j + 1).filter(x => !x.warm).length;
      const cls = ['set', st.warm ? 'w' : '', st.done ? 'done' : '', st.pr ? 'pr' : ''].join(' ');
      h += `<div class="${cls}" data-i="${i}" data-j="${j}"><div class="del">Delete</div>
        <span class="sn">${label}</span>
        <button class="pv" data-act="usePrev" data-i="${i}" data-j="${j}" ${p ? '' : 'disabled'}>${p ? `${fmtKg(p.w)} × ${p.r}${p.rpe ? ' @' + p.rpe : ''}` : '—'}</button>
        <button class="cell" data-act="edit" data-i="${i}" data-j="${j}" aria-label="Weight">${st.w ? fmtKg(st.w) : '<span class="mute">kg</span>'}</button>
        <button class="cell" data-act="edit" data-i="${i}" data-j="${j}" data-f="r" aria-label="Reps">${st.r || '<span class="mute">0</span>'}</button>
        <button class="cell rpe ${st.rpe ? '' : 'ph'}" data-act="edit" data-i="${i}" data-j="${j}" data-f="rpe" aria-label="RPE">${st.rpe ? st.rpe : st.tRpe ? '@' + st.tRpe : '–'}</button>
        <button class="ck" data-act="done" data-i="${i}" data-j="${j}" aria-label="${st.done ? 'Undo set' : 'Complete set'}" aria-pressed="${!!st.done}">${icon.check}</button>
        ${st.pr ? `<span class="tag">PR</span>` : ''}</div>`;
    });
    h += `<button class="addset" data-act="addSet" data-i="${i}">+ Add set</button>`;
    const fam = C.familyOf(ex.name);
    if (fam && fam !== 'bench' && !ex.sets.some(s => s.warm) && ex.sets.length) h += `<div class="exmore"><button class="btn sm" data-act="addWarm" data-i="${i}">+ Warm-ups from top set</button></div>`;
    h += `</section>`;
  });
  h += `<div style="display:grid;gap:8px;margin-top:16px"><button class="btn full" data-act="addEx">+ Add exercise</button><button class="btn full" data-act="fromPast">+ Add exercises from a past workout</button></div>
  <textarea class="notes" style="width:100%;margin:16px 0 0" rows="2" placeholder="Workout notes" data-in="wonote">${esc(a.notes || '')}</textarea>
  <button class="btn full danger" style="margin-top:16px" data-act="cancelWo">${a.editOf ? 'Stop editing' : 'Cancel workout'}</button>`;
  return h;
}

function newActive(name, planDate) {
  const now = new Date();
  return { id: 'app-' + now.getTime(), date: C.stamp(now), started: now.getTime(), name, planDate: planDate || null, notes: '', exercises: [], rest: null };
}
// Itay's warm-ups (15 Dec 2026): none for bench, only the last 2 for squat and deadlift.
const keepWarm = (list, family) => family === 'bench' ? [] : list.slice(-2);
function exFromPlan(it, date, noWarm) {
  const top = P.topSetOf(it); const bar = S().settings.bar;
  const work = []; for (const g of it.groups) for (let k = 0; k < g.sets; k++) work.push({ w: planW(g, it, date), r: g.reps, tRpe: g.rpe, rpe: null, done: false });
  const warm = noWarm ? [] : it.warm && it.warm.length ? it.warm.flatMap(g => [...Array(g.sets)].map(() => ({ w: g.kg, r: g.reps, warm: true }))) : !work[0].w ? [] : keepWarm(top ? C.warmups(work[0].w, it.family, bar) : C.warmupsLight(work[0].w, it.family, bar), it.family);
  return { name: it.name, notes: '', planNote: P.warmText(it) + it.groups.map(g => `${g.sets}×${g.reps} @ ${kgText(g, it, date)} RPE ${g.rpe}`).join(', '), sets: [...warm.map(w => ({ ...w, done: false })), ...work] };
}
// Your own accessories for the day's focus: the ones you've done most in the last 10 weeks, with your last sets.
const ACC_RPE = '9-10'; // Itay trains accessories at RPE 9-10 (15 Dec 2026).
const ACC_PER = { legs: 3, abs: 1, chest: 2, shoulders: 2, arms: 3, back: 2 };
function usualAccessories(group) {
  const since = ymd(addDays(today(), -70)), count = new Map();
  for (const s of S().sessions) if (s.date >= since) for (const e of s.exercises) if (P.groupOf(e.name) === group && C.workingSets(e).length) count.set(e.name, (count.get(e.name) || 0) + 1);
  return [...count.entries()].sort((x, y) => y[1] - x[1]).map(e => e[0]);
}
function legMondayAccessories(p, slots = P.MON_LEGS) {
  const since = ymd(addDays(today(), -70)), count = new Map();
  for (const s of S().sessions) if (s.date >= since) for (const e of s.exercises) if (C.workingSets(e).length) count.set(e.name, (count.get(e.name) || 0) + 1);
  const ranked = [...count.entries()].sort((x, y) => y[1] - x[1]).map(e => e[0]);
  const out = [];
  for (const slot of slots) {
    const name = ranked.find(n => slot.find.test(n.toLowerCase()) && !/abductor/.test(n.toLowerCase())) || slot.name;
    const prev = prevFor(name);
    let sets = prev ? prev.sets.filter(x => !x.warm).map(x => ({ w: x.w, r: x.r, rpe: null, done: false })) : [];
    if (!sets.length) sets = [...Array(slot.sets || 1)].map(() => ({ w: 0, r: 0, rpe: null, done: false }));
    if (slot.sets) { while (sets.length < slot.sets) sets.push({ ...sets[sets.length - 1] }); sets = sets.slice(0, slot.sets); }
    if (p.acc === 'H' || p.acc === 'L') sets = sets.slice(0, Math.max(1, Math.ceil(sets.length / 2)));
    if (slot.blank) { // sets and reps filled in, weight left for you to type (light slot starts at its weight)
      const r = slot.fixReps || (sets.find(x => x.r) || {}).r || slot.blank;
      sets = [...Array(slot.sets)].map(() => ({ w: slot.light || 0, r, rpe: null, done: false, tRpe: slot.light ? null : ACC_RPE }));
      out.push({ name, notes: '', planNote: slot.light ? `Accessory · ${slot.note}` : `Accessory · ${slot.sets} ${slot.sets > 1 ? 'sets' : 'set'}${slot.repNote ? ' · ' + slot.repNote : ''} · RPE ${ACC_RPE}`, sets });
      continue;
    }
    if (slot.light) { // optional light set (Thu 17 Dec back extension)
      sets = [{ w: slot.light, r: sets[0] && sets[0].r || 0, rpe: null, done: false }];
      out.push({ name, notes: '', planNote: `Accessory · ${slot.note}`, sets });
      continue;
    }
    if (slot.kg) { // fixed sets (back extension): keep a heavier weight you've already moved up to
      const w = Math.max(slot.kg, ...sets.map(x => x.w || 0));
      sets = sets.map(() => ({ w, r: slot.reps, rpe: null, done: false, tRpe: slot.rpe }));
      out.push({ name, notes: '', planNote: `Accessory · ${slot.sets} sets of ${slot.repsText} at ${w} kg · RPE ${slot.rpe} · ${slot.note}`, sets });
      continue;
    }
    sets = sets.map(x => ({ ...x, r: slot.fixReps || x.r, tRpe: ACC_RPE }));
    out.push({ name, notes: '', planNote: `Accessory · ${slot.sets ? (slot.sets > 1 ? '1-2 sets' : '1 set') : 'abs'}${slot.repNote ? ' · ' + slot.repNote : ''} · RPE ${ACC_RPE}`, sets });
  }
  return p.acc === 'L' ? out.slice(0, 2) : out;
}
function accessoriesFor(p) {
  const legs = P.legSlots(p); if (legs) return legMondayAccessories(p, legs);
  const focus = P.accFocus(p); if (!focus.length) return [];
  const out = [], used = new Set();
  for (const g of focus) {
    let n = ACC_PER[g] || 2; if (focus.length >= 4) n = g === 'arms' ? 2 : 1; if (p.acc === 'L') n = 1;
    for (const name of usualAccessories(g)) { if (n <= 0) break; if (used.has(name)) continue; used.add(name); n--;
      const prev = prevFor(name); let sets = prev ? prev.sets.filter(x => !x.warm).map(x => ({ w: x.w, r: x.r, rpe: null, done: false })) : [{ w: 0, r: 0, done: false }];
      if (!sets.length) sets = [{ w: 0, r: 0, done: false }];
      if (p.acc === 'H' || p.acc === 'L') sets = sets.slice(0, Math.max(1, Math.ceil(sets.length / 2)));
      sets = sets.map(x => ({ ...x, tRpe: ACC_RPE }));
      out.push({ name, notes: '', planNote: `Accessory · ${g} · RPE ${ACC_RPE}`, sets });
    }
  }
  return p.acc === 'L' ? out.slice(0, 2) : out;
}
function startWorkout(a) { checkpoint('start'); store.state.active = a; save(); wake(true); ui.tab = 'today'; render(); window.scrollTo(0, 0); }

/* history */
function vHistory() {
  const q = ui.q.trim().toLowerCase();
  let list = [...S().sessions].reverse();
  if (q) list = list.filter(s => s.date.includes(q) || s.name.toLowerCase().includes(q) || fmtDate(parseDay(s.date)).toLowerCase().includes(q) || C.fmtMonth(parseDay(s.date)).toLowerCase().includes(q) || s.exercises.some(e => e.name.toLowerCase().includes(q) || display(e.name).toLowerCase().includes(q)));
  let h = `<div class="search"><h1 style="margin-bottom:8px">History</h1><input class="field" type="search" placeholder="Search exercise, workout or date" value="${esc(ui.q)}" data-in="q" aria-label="Search history"></div>`;
  if (!S().sessions.length) return h + `<div class="empty">No workouts yet.<br><button class="btn pri" style="margin-top:12px" data-act="import">Import Strong CSV</button></div>`;
  if (!list.length) return h + `<div class="empty">Nothing matches “${esc(ui.q)}”.</div>`;
  let month = '';
  for (const s of list.slice(0, ui.histN)) {
    const d = parseDay(s.date), m = C.fmtMonth(d);
    if (m !== month) { month = m; h += `<div class="month">${esc(m)}</div>`; }
    const exs = q ? s.exercises.filter(e => e.name.toLowerCase().includes(q) || display(e.name).toLowerCase().includes(q)) : s.exercises;
    h += `<button class="hs" data-act="session" data-id="${esc(s.id)}"><div class="row"><b class="sp">${esc(s.name)}</b><span class="small mute">${esc(fmtDate(d))}${s.minutes ? ' · ' + s.minutes + ' min' : ''}</span></div><ul>${(exs.length ? exs : s.exercises).slice(0, 8).map(e => { const ws = C.workingSets(e); const b = ws.reduce((a, x) => (!a || C.e1rm(x.w, x.r, x.rpe) > C.e1rm(a.w, a.r, a.rpe)) ? x : a, null); return `<li><span>${ws.length || e.sets.length} × ${esc(display(e.name))}</span><span>${b ? fmtKg(b.w) + ' × ' + b.r : ''}</span></li>`; }).join('')}</ul></button>`;
  }
  if (list.length > ui.histN) h += `<button class="btn full" data-act="more">Show more (${list.length - ui.histN})</button>`;
  return h;
}
function sessionSheet(id) {
  const s = S().sessions.find(x => x.id === id); if (!s) return;
  let h = head(esc(s.name)) + `<p class="sub">${esc(fmtDate(parseDay(s.date)))} ${s.date.slice(0, 4)} · ${s.date.slice(11, 16)}${s.minutes ? ' · ' + s.minutes + ' min' : ''}</p>`;
  if (s.notes) h += `<p>${esc(s.notes)}</p>`;
  for (const e of s.exercises) {
    h += `<h3 style="margin-top:14px">${esc(display(e.name))}</h3>${e.notes ? `<p class="sub small">${esc(e.notes)}</p>` : ''}<table class="dt"><tbody>`;
    let n = 0; for (const st of e.sets) h += `<tr><td>${st.warm ? 'W' : ++n}</td><td>${fmtKg(st.w)} kg × ${st.r}${st.rpe ? ' @ ' + st.rpe : ''}${st.note ? ' · ' + esc(st.note) : ''}</td><td>${st.r && st.r <= 12 && !st.warm ? Math.round(C.e1rm(st.w, st.r, st.rpe)) : ''}</td></tr>`;
    h += `</tbody></table>`;
  }
  h += `<div class="acts"><button class="btn danger" data-act="delSession" data-id="${esc(s.id)}">Delete</button><button class="btn" data-act="editSession" data-id="${esc(s.id)}">Edit</button></div><button class="btn pri full" style="margin-top:8px" data-act="repeat" data-id="${esc(s.id)}">Do this workout again</button>`;
  sheet(h);
}

/* max: estimated one-rep maxes, on their own tab */
function liftName() { return ui.lift === 'other' ? ui.other : C.MAIN[ui.lift]; }
function maxNow(name) { const ser = C.e1Series(S().sessions, name).filter(p => p.date >= ymd(addDays(today(), -28))); return ser.length ? Math.max(...ser.map(p => p.e1)) : 0; }
function vMax() {
  if (ui.lift === 'other') ui.lift = 'squat';
  const name = C.MAIN[ui.lift], ser = C.e1Series(S().sessions, name);
  let h = `<h1>Estimated max</h1><p class="sub" style="margin-bottom:12px">What you could likely lift once, worked out from your sets over the last 4 weeks.</p><div class="maxrow">`;
  for (const [k, l] of [['squat', 'Squat'], ['bench', 'Bench'], ['dead', 'Sumo']]) { const n = maxNow(C.MAIN[k]); h += `<button aria-pressed="${ui.lift === k}" data-act="lift" data-k="${k}"><span>${l}</span><b class="big">${n ? Math.round(n) : '–'}</b><small>kg</small></button>`; }
  const tot = ['squat', 'bench', 'dead'].reduce((t, k) => t + maxNow(C.MAIN[k]), 0);
  h += `</div>${tot ? `<p class="wksum">Estimated total ${Math.round(tot)} kg</p>` : ''}`;
  if (!ser.length) return h + `<div class="empty">No sets of ${esc(display(name))} yet.</div>`;
  const best = ser.reduce((a, p) => p.e1 > a.e1 ? p : a, { e1: 0 });
  h += `<div class="card chart"><div class="row"><h3 class="sp">${esc(display(name))}</h3><div class="seg" style="margin:0;width:auto">${[[90, '3M'], [180, '6M'], [365, '1Y'], [0, 'All']].map(([d, l]) => `<button style="min-width:40px" aria-pressed="${ui.range === d}" data-act="range" data-d="${d}">${l}</button>`).join('')}</div></div><svg id="e1chart" height="210" role="img" aria-label="Estimated one rep max over time"></svg><p class="sub small">Tap a dot to see that day's estimated max and the set it came from. Best set of each session. Highest ever: ${Math.round(best.e1)} kg on ${esc(fmtDate(parseDay(best.date), false))} ${best.date.slice(0, 4)}. RPE counts as reps left; a set with no RPE counts as all-out.</p></div>`;
  const tr = S().sessions.length ? weekReport(S(), today()).lines.filter(l => l.kind === 'e1') : [];
  if (tr.length) h += `<h2>Trend</h2><div class="card"><ul class="list ins">${tr.map(l => `<li class="${l.tone}">${esc(l.text)}</li>`).join('')}</ul></div>`;
  h += lastMeetCard(ui.lift, maxNow(name));
  return h;
}

/* progress */
function vProgress() {
  const names = exerciseNames();
  if (ui.lift === 'other' && !ui.other) ui.other = names.find(n => !C.liftOf(n)) || '';
  const name = liftName(); const ser = C.e1Series(S().sessions, name);
  const board = C.repBoard(S().sessions, name);
  let h = `<h1>Progress</h1><div class="seg" role="group" aria-label="Lift">${[['squat', 'Squat'], ['bench', 'Bench'], ['dead', 'Sumo'], ['other', 'Other']].map(([k, l]) => `<button aria-pressed="${ui.lift === k}" data-act="lift" data-k="${k}">${l}</button>`).join('')}</div>`;
  if (ui.lift === 'other') h += `<select class="field" data-in="other" aria-label="Exercise">${names.filter(n => !C.liftOf(n)).map(n => `<option ${n === ui.other ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  if (!ser.length) return h + `<div class="empty">No sets of ${esc(display(name))} yet.</div>`;
  h += `<h2>Rep maxes</h2><div class="board">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<div><span>${n}RM</span><b class="big">${board[n] ? fmtKg(board[n].w) : '–'}</b><small>${board[n] ? esc(fmtDate(parseDay(board[n].date), false)) : ''}</small></div>`).join('')}</div>`;
  h += `<h2>Weekly volume</h2><div class="card chart"><svg id="volchart" height="160" role="img" aria-label="Weekly volume"></svg><p class="sub small">Bars: kg × reps of work sets each week. Number on top: heaviest set.</p></div>`;
  const top = [...ser].sort((a, b) => b.w - a.w || b.r - a.r).slice(0, 5);
  h += `<h2>Heaviest sets</h2><div class="card"><table class="dt"><tbody>${top.map(p => `<tr><td>${fmtKg(p.w)} × ${p.r}${p.rpe ? ' @ ' + p.rpe : ''}</td><td>${esc(fmtDate(parseDay(p.date), false))} ${p.date.slice(0, 4)}</td></tr>`).join('')}</tbody></table></div>`;
  return h;
}
function lastMeetCard(lk, now) {
  const lm = S().lastMeet;
  if (!lm) return `<h2>Against your last meet</h2><div class="card"><p class="sub">Add your last meet's lifts on the Meet tab to compare.</p></div>`;
  const v = lm[lk]; if (!v) return '';
  const diff = now - v;
  return `<h2>Against your last meet</h2><div class="card"><p>${esc(C.LIFT_LABEL[lk])} at the meet: <b>${fmtKg(v)} kg</b>. Estimated max now: <b>${Math.round(now)} kg</b>, ${diff >= 0 ? `<span class="acc">${Math.round(diff)} kg more</span>` : `${Math.round(-diff)} kg less`}.</p></div>`;
}
function exerciseNames() {
  const c = new Map(); for (const s of S().sessions) for (const e of s.exercises) c.set(e.name, (c.get(e.name) || 0) + 1);
  for (const n of Object.values(P.EX)) if (!c.has(n)) c.set(n, 0);
  return [...c.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
}
function drawMax() {
  const svg = $('#e1chart'); if (!svg) return; const name = C.MAIN[ui.lift] || C.MAIN.squat;
  let ser = C.e1Series(S().sessions, name).map(p => ({ t: +parseDay(p.date), v: p.e1, p }));
  const now = +today(); const from = ui.range ? now - ui.range * 864e5 : (ser[0] ? ser[0].t : now);
  const meetT = +parseDay(S().meet.date); const showMeet = C.liftOf(name) && meetT > now && (meetT - now) < 160 * 864e5 && ui.range && ui.range <= 365;
  let runMax = 0; const prs = new Set(); for (const s of ser) if (s.v > runMax + 0.01) { runMax = s.v; prs.add(s); }
  ser = ser.filter(s => s.t >= from); if (!ser.length) { svg.innerHTML = ''; return; }
  const W = svg.clientWidth || 340, H = 210, L = 34, R = 14, T = 18, B = 22;
  const t0 = from, t1 = showMeet ? meetT : now;
  const vals = ser.map(s => s.v); let y0 = Math.min(...vals), y1 = Math.max(...vals); const pad = Math.max(5, (y1 - y0) * 0.15); y0 = Math.floor((y0 - pad) / 5) * 5; y1 = Math.ceil((y1 + pad) / 5) * 5;
  const X = t => L + (t - t0) / Math.max(1, t1 - t0) * (W - L - R), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  let s = '';
  const step = niceStep((y1 - y0) / 3);
  for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  const d0 = new Date(t0); const months = []; for (let d = new Date(d0.getFullYear(), d0.getMonth() + 1, 1); +d <= t1; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(d);
  const every = Math.ceil(months.length / 6);
  months.forEach((d, i) => { if (i % every === 0) s += `<text x="${X(+d)}" y="${H - 5}" text-anchor="middle">${C.monShort(d.getMonth())}</text>`; });
  s += `<path d="${smooth(ser.map(p => [X(p.t), Y(p.v)]))}" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linejoin="round"/>`;
  for (const p of ser) s += `<circle cx="${X(p.t)}" cy="${Y(p.v)}" r="${prs.has(p) ? 3.5 : 2}" fill="${prs.has(p) ? 'var(--acc-line)' : 'var(--ink)'}"/>`;
  const top = ser.reduce((a, p) => p.v > a.v ? p : a, ser[0]);
  const tx = Math.min(Math.max(X(top.t), L + 30), W - R - 30);
  const selOn = ui.e1Sel && ui.e1Sel.name === name; // the tapped dot's label replaces the top-value label
  if (!selOn) s += `<text x="${tx}" y="${Math.max(12, Y(top.v) - 9)}" text-anchor="middle" style="fill:var(--ink);font-weight:700">${Math.round(top.v)}</text>`;
  if (showMeet) { const mx = X(meetT); s += `<line x1="${mx}" x2="${mx}" y1="${T}" y2="${H - B}" stroke="var(--acc-line)" stroke-width="2"/><text x="${mx - 5}" y="${T + 8}" text-anchor="end" style="fill:var(--acc-ink);font-weight:700">Meet</text>`; const nowX = X(now); s += `<line x1="${nowX}" x2="${nowX}" y1="${T}" y2="${H - B}" stroke="var(--faint)" stroke-dasharray="2 3"/>`; }
  // Tapped dot: a guide line, a ring and a label with the date, estimated max and the set it came from.
  const pts = ser.map(p => ({ x: X(p.t), y: Y(p.v), p }));
  const sel = ui.e1Sel && ui.e1Sel.name === name ? pts.find(q => q.p.p.date === ui.e1Sel.date && q.p.v === ui.e1Sel.v) : null;
  if (sel) {
    const q = sel.p.p, txt = `${fmtDate(parseDay(q.date), false)} · ${Math.round(sel.p.v)} kg · from ${fmtKg(q.w)}×${q.r}${q.rpe ? ' @' + q.rpe : ''}`;
    const bw = Math.min(W - 8, txt.length * 6.6 + 16), bx = Math.min(Math.max(sel.x - bw / 2, 4), W - bw - 4), by = sel.y - 34 < 2 ? sel.y + 12 : sel.y - 34;
    s += `<line x1="${sel.x}" x2="${sel.x}" y1="${T}" y2="${H - B}" stroke="var(--faint)"/><circle cx="${sel.x}" cy="${sel.y}" r="6" fill="none" stroke="var(--acc-line)" stroke-width="2"/>`;
    s += `<rect x="${bx}" y="${by}" width="${bw}" height="22" rx="6" fill="var(--card2)" stroke="var(--line)"/><text x="${bx + bw / 2}" y="${by + 15}" text-anchor="middle" style="fill:var(--ink);font-weight:600">${esc(txt)}</text>`;
  }
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = s;
  svg.style.cursor = 'pointer';
  svg.onclick = ev => {
    const r = svg.getBoundingClientRect(); const x = (ev.clientX - r.left) * W / r.width, y = (ev.clientY - r.top) * H / r.height;
    let best = null, bd = Infinity; for (const q of pts) { const d = Math.hypot(q.x - x, (q.y - y) * 0.5); if (d < bd) { bd = d; best = q; } }
    ui.e1Sel = best && bd < 28 ? { name, date: best.p.p.date, v: best.p.v } : null;
    drawMax();
  };
}
function drawVol() {
  const name = liftName();
  const vs = $('#volchart'); if (!vs) return; const wk = C.weekly(S().sessions, name, 12, today());
  const VW = vs.clientWidth || 340, VH = 160, vmax = Math.max(1, ...wk.map(w => w.vol)); const bw = (VW - 8) / wk.length;
  let v = '';
  wk.forEach((w, i) => { const hh = (VH - 40) * w.vol / vmax; const x = 4 + i * bw; v += `<rect x="${x + 3}" y="${VH - 20 - hh}" width="${bw - 6}" height="${Math.max(hh, w.vol ? 2 : 0)}" rx="3" fill="${i === wk.length - 1 ? 'var(--acc-line)' : 'var(--faint)'}"/>`; if (w.top) v += `<text x="${x + bw / 2}" y="${VH - 24 - hh}" text-anchor="middle">${fmtKg(w.top)}</text>`; if (i % 2 === wk.length % 2) v += `<text x="${x + bw / 2}" y="${VH - 5}" text-anchor="middle">${w.start.getDate()} ${C.monShort(w.start.getMonth())}</text>`; });
  vs.setAttribute('viewBox', `0 0 ${VW} ${VH}`); vs.innerHTML = v;
}
function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(x))); const n = x / p; return (n < 1.5 ? 1 : n < 3.5 ? 2.5 : n < 7.5 ? 5 : 10) * p; }
// Monotone cubic: smooth but never overshoots the data.
function smooth(pts) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : '';
  const n = pts.length, dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0] || 1e-6; m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) { if (m[i] === 0) { t[i] = t[i + 1] = 0; continue; } const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b; if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; } }
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += ` C${pts[i][0] + h},${pts[i][1] + t[i] * h} ${pts[i + 1][0] - h},${pts[i + 1][1] - t[i + 1] * h} ${pts[i + 1][0]},${pts[i + 1][1]}`; }
  return d;
}

/* body */
let bwDraft = null;
function vBody() {
  const tr = C.bodyTrend(S().body); const last = tr[tr.length - 1]; const wc = S().settings.wclass;
  if (bwDraft == null) bwDraft = last ? last.kg : 74;
  const todayEntry = S().body.find(b => b.date === ymd(today()));
  let h = `<h1>Body weight</h1><p class="sub">Morning, after the bathroom, before food.</p>
  <div class="card" style="margin-top:14px"><div class="bwin"><button class="stepb" data-act="bw" data-d="-0.1">−0.1</button><div class="v big" data-act="bwType" role="button" tabindex="0">${bwDraft.toFixed(1)}<small style="font-size:16px;color:var(--mute)"> kg</small></div><button class="stepb" data-act="bw" data-d="0.1">+0.1</button></div>
  <button class="btn pri full" style="margin-top:12px" data-act="bwSave">${todayEntry ? 'Update today' : 'Save for today'}</button></div>`;
  if (last) {
    const gap = last.avg - wc;
    h += `<div class="stats"><div class="stat"><span>Today</span><b class="big">${todayEntry ? todayEntry.kg.toFixed(1) : '–'}</b></div><div class="stat"><span>7-day avg</span><b class="big">${last.avg.toFixed(1)}</b></div><div class="stat"><span>To ${wc} kg</span><b class="big ${gap > 0 ? 'acc' : ''}">${gap > 0 ? '+' + gap.toFixed(1) : gap.toFixed(1)}</b><small>${gap > 0 ? 'over' : 'under'}</small></div></div>
    <div class="card chart"><svg id="bwchart" height="180" role="img" aria-label="Body weight and 7-day average"></svg><p class="sub small">Dots: daily weight. Line: 7-day average. Dashed: the ${wc} kg limit.</p></div>`;
    h += `<h2>Entries</h2><div class="card"><table class="dt"><tbody>${[...tr].reverse().slice(0, 14).map(b => `<tr><td>${esc(fmtDate(parseDay(b.date)))}</td><td><span style="color:var(--ink)">${b.kg.toFixed(1)}</span> · avg ${b.avg.toFixed(1)} <button class="link small" data-act="bwDel" data-d="${b.date}" aria-label="Delete ${esc(b.date)}">Delete</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  h += `<h2>Meet week weigh-in plan</h2><div class="card"><p style="margin-top:0">With a 2-hour weigh-in, a water cut isn't worth the strength it costs. Aim to wake up at or under ${wc}.0 kg on meet day.</p>
  <ul style="padding-left:18px;margin:0">
  <li>Weigh every morning from Sunday of meet week.</li>
  <li>Under ${wc - 0.5} kg on Wednesday morning: eat and drink normally.</li>
  <li>Between ${wc - 0.5} and ${wc + 0.5} kg on Wednesday: lower fibre and salt on Friday and Saturday, keep drinking normally.</li>
  <li>Over ${wc + 1} kg on Wednesday: tell me, and we'll plan the last days together.</li>
  <li>After weighing in: water with electrolytes first, then a familiar carb-heavy meal.</li></ul></div>`;
  return h;
}
function drawBody() {
  const svg = $('#bwchart'); if (!svg) return; const tr = C.bodyTrend(S().body).slice(-60); if (!tr.length) return;
  const W = svg.clientWidth || 340, H = 180, L = 34, R = 10, T = 12, B = 22, wc = S().settings.wclass;
  const t0 = +parseDay(tr[0].date), t1 = Math.max(+parseDay(tr[tr.length - 1].date), t0 + 6 * 864e5);
  const vals = [...tr.map(b => b.kg), wc]; let y0 = Math.floor(Math.min(...vals) - 0.5), y1 = Math.ceil(Math.max(...vals) + 0.5);
  const X = t => L + (t - t0) / (t1 - t0) * (W - L - R), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  let s = ''; const st = niceStep((y1 - y0) / 3) || 1;
  for (let v = Math.ceil(y0 / st) * st; v <= y1; v += st) s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${fmtKg(v)}</text>`;
  s += `<line x1="${L}" x2="${W - R}" y1="${Y(wc)}" y2="${Y(wc)}" stroke="var(--acc-line)" stroke-dasharray="5 4" stroke-width="1.5"/>`;
  for (const b of tr) s += `<circle cx="${X(+parseDay(b.date))}" cy="${Y(b.kg)}" r="2.5" fill="var(--faint)"/>`;
  s += `<path d="${smooth(tr.map(b => [X(+parseDay(b.date)), Y(b.avg)]))}" fill="none" stroke="var(--ink)" stroke-width="2"/>`;
  s += `<text x="${L}" y="${H - 5}">${esc(fmtDate(parseDay(tr[0].date), false))}</text><text x="${W - R}" y="${H - 5}" text-anchor="end">${esc(fmtDate(parseDay(tr[tr.length - 1].date), false))}</text>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = s;
}

/* meet */
const PLAN_OPENERS = { squat: 160, bench: 115, dead: 210 }; // the plan's openers (Itay, 20 Dec 2026)
function estMax(lk) { const ser = C.e1Series(S().sessions, C.MAIN[lk]).filter(p => p.date >= ymd(addDays(today(), -42))); return ser.length ? Math.max(...ser.map(p => p.e1)) : 0; }
function attemptsFor(lk) {
  const m = S().meet; if (m.attempts[lk]) return m.attempts[lk];
  const o = PLAN_OPENERS[lk]; return [o, C.r25(o * 1.05), C.r25(o * 1.09)];
}
function vMeet() {
  const m = meetInfo(), M = S().meet;
  if (M.dayMode) return vMeetDay();
  let h = `<h1>Meet</h1><div class="count"><div class="d big">${Math.max(0, m.days)}<small>${m.days === 1 ? 'day' : 'days'}</small></div>
  <p>${esc(fmtDate(m.md))} ${m.md.getFullYear()} · ILPF, Pesach${M.confirmed ? '' : ' · <span class="acc">date not confirmed</span>'}</p>
  <div class="phase" aria-hidden="true">${[...Array(18)].map((_, w) => `<i class="${w === 17 ? 'm' : w >= 12 && w <= 15 ? 'p' : w === 16 ? 't' : w === 5 || w === 10 ? 'l' : 'b'}${w === m.week ? ' now' : ''}"></i>`).join('')}</div>
  <div class="phasekey"><span>Build</span><span>Peak</span><span>Taper</span><span class="acc">Meet</span></div>
  <div class="row" style="margin-top:12px"><label class="small mute" for="mdate">Meet date</label><input id="mdate" class="field" type="date" value="${esc(M.date)}" data-in="mdate" style="flex:1"><button class="chip" aria-pressed="${!!M.confirmed}" data-act="mconf">Confirmed</button></div></div>`;
  if (M.date !== P.MEET_PLAN_DATE) h += `<div class="card"><p style="margin:0">The program in the app still peaks for ${esc(fmtDate(parseDay(P.MEET_PLAN_DATE)))}. Send me the new date and I'll rebuild the peak and taper backward from it.</p></div>`;
  h += `<h2>Attempts</h2><div class="card">`;
  let tot = [0, 0, 0];
  for (const lk of ['squat', 'bench', 'dead']) {
    const at = attemptsFor(lk), e = estMax(lk);
    at.forEach((w, k) => tot[k] += w);
    h += `<div class="att"><div class="n"><b>${esc(C.LIFT_LABEL[lk])}</b><small>est. max ${e ? Math.round(e) : '–'}</small></div>${at.map((w, k) => `<button data-act="att" data-l="${lk}" data-k="${k}"><b class="big">${fmtKg(w)}</b><small>${['Opener', '2nd', '3rd'][k]}${e ? ' · ' + Math.round(100 * w / e) + '%' : ''}</small></button>`).join('')}</div>`;
  }
  h += `<div class="att"><div class="n"><b>Total</b></div>${tot.map(t => `<div style="text-align:center"><b class="big" style="font-size:19px">${fmtKg(t)}</b></div>`).join('')}</div>
  <p class="sub small">These are the targets in your plan, which expects your maxes to rise by April, so the percentages of today's estimated max look high for now. Aim for an opener you could triple on a bad day, about 90–92% of your max on the day. Tap any number to change it. We'll set the real ones together after the 28 Feb mock meet.</p></div>`;
  h += `<h2>Warm-ups on the day</h2><div class="card">${['squat', 'bench', 'dead'].map(lk => { const o = attemptsFor(lk)[0]; return `<p style="margin:6px 0"><b>${esc(C.LIFT_LABEL[lk])}</b> <span class="mute">to ${fmtKg(o)}:</span> ${C.meetWarmups(o, lk === 'dead' ? 'dead' : lk).map(s => `${fmtKg(s.w)}×${s.r}`).join(', ')}</p>`; }).join('')}
  <p class="sub small">Take the last warm-up about 8–10 minutes before your opener. With a big flight, slow down between the last two.</p></div>`;
  h += `<button class="btn pri full" style="margin:8px 0 18px" data-act="meetDay">Open meet-day screen</button>`;
  h += lastMeetForm();
  h += rules();
  return h;
}
function lastMeetForm() {
  const lm = S().lastMeet || {};
  return `<h2>Your last meet</h2><div class="card"><p class="sub small" style="margin-top:0">For the comparison on Progress.</p>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
  ${[['date', 'Date', 'date'], ['bw', 'Body weight', 'number'], ['squat', 'Squat', 'number'], ['bench', 'Bench', 'number'], ['dead', 'Deadlift', 'number']].map(([k, l, t]) => `<label class="small mute">${l}<input class="field" type="${t}" ${t === 'number' ? 'inputmode="decimal" step="0.5"' : ''} value="${esc(lm[k] ?? '')}" data-in="lm" data-k="${k}"></label>`).join('')}
  </div></div>`;
}
function rules() {
  return `<h2>Rules to remember</h2>
  <details><summary>Commands</summary><ul><li>Squat: wait for “Squat”, then “Rack”.</li><li>Bench: “Start”, a still pause on the chest, “Press”, then “Rack”.</li><li>Deadlift: lock out, stand still, wait for “Down”. Lower it with your hands on the bar.</li></ul></details>
  <details><summary>Bench technique</summary><ul><li>Head, shoulders and glutes stay on the bench; feet flat on the floor.</li><li>The bar has to sink and stop on the chest before “Press”. You already pause every rep, so this is your normal bench.</li><li>No downward movement of the bar during the press.</li></ul></details>
  <details><summary>Equipment</summary><ul><li>Singlet, T-shirt under it, belt, knee sleeves, wrist wraps, socks that cover the shins for deadlift.</li><li>Gear has to be on the IPF approved list for classic (raw) lifting.</li><li>Check ILPF's current rules and bring spares of anything that can break.</li></ul></details>
  <details><summary>Weigh-in and attempts</summary><ul><li>Weigh-in starts 2 hours before your session and lasts 1.5 hours.</li><li>Give your openers and rack heights at weigh-in.</li><li>Each attempt goes up by at least 2.5 kg. You have 1 minute after an attempt to give the next one.</li><li>After the bar is loaded and called, you have 1 minute to start the lift.</li></ul></details>`;
}
function vMeetDay() {
  const M = S().meet; M.log = M.log || {};
  let h = `<div class="top"><button class="link" data-act="meetDayOff">Back</button><span class="sp"></span></div><h1>Meet day</h1>`;
  const since = M.lastAt ? (Date.now() - M.lastAt) / 1000 : null;
  h += `<div class="card" style="text-align:center"><div class="mtimer big num ${since != null && since > 60 ? 'late' : ''}" id="mtimer">${since != null ? mmss(since) : '0:00'}</div><p class="sub">${since == null ? 'Starts after your first attempt' : since < 60 ? 'Give your next attempt within 1:00' : 'Past one minute since your last attempt'}</p></div>`;
  for (const lk of ['squat', 'bench', 'dead']) {
    const at = attemptsFor(lk), lg = M.log[lk] || [];
    const nextK = [0, 1, 2].find(k => !lg[k]);
    h += `<div class="card"><h3>${esc(C.LIFT_LABEL[lk])}</h3><div class="att" style="grid-template-columns:repeat(3,1fr)">${at.map((w, k) => `<button class="${lg[k] === 'good' ? 'good' : lg[k] === 'no' ? 'no' : k === nextK ? 'next' : ''}" data-act="att" data-l="${lk}" data-k="${k}"><b class="big">${fmtKg(w)}</b><small>${['Opener', '2nd', '3rd'][k]}${lg[k] ? ' · ' + (lg[k] === 'good' ? 'good lift' : 'no lift') : ''}</small></button>`).join('')}</div>
    ${nextK != null ? `<div class="row" style="margin-top:8px"><button class="btn sp" data-act="res" data-l="${lk}" data-k="${nextK}" data-r="good">Good lift</button><button class="btn sp" data-act="res" data-l="${lk}" data-k="${nextK}" data-r="no">No lift</button></div>` : ''}</div>`;
  }
  const best = lk => { const at = attemptsFor(lk), lg = (M.log[lk] || []); let b = 0; at.forEach((w, k) => { if (lg[k] === 'good') b = Math.max(b, w); }); return b; };
  const total = ['squat', 'bench', 'dead'].reduce((a, lk) => a + best(lk), 0);
  h += `<div class="card"><div class="row"><b class="sp">Total so far</b><b class="big" style="font-size:28px">${fmtKg(total)}</b></div></div><button class="btn full danger" data-act="meetReset">Clear results</button>`;
  return h;
}
setInterval(() => { const el = $('#mtimer'); const M = S().meet; if (el && M.lastAt) { const s = (Date.now() - M.lastAt) / 1000; el.textContent = mmss(s); el.classList.toggle('late', s > 60); } }, 1000);

/* ---------- sheets ---------- */
const head = t => `<div class="grab"></div><div class="sheethead"><h3>${t}</h3><button class="iconbtn" data-act="closeSheet" aria-label="Close">${icon.close}</button></div>`;
let onClose = null;
function sheet(html, close) { const s = $('#sheet'); s.querySelector('.panel').innerHTML = html; s.hidden = false; onClose = close || null; }
function closeSheet() { const s = $('#sheet'); if (s.hidden) return; s.hidden = true; const f = onClose; onClose = null; if (f) f(); }
function confirmSheet(title, text, yes, fn, danger = true) {
  sheet(head(esc(title)) + `<p>${esc(text)}</p><div class="acts"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn ${danger ? 'danger' : 'pri'}" data-act="confirmYes">${esc(yes)}</button></div>`);
  confirmFn = fn;
}
let confirmFn = null;

/* set editor */
let ed = null;
function openEditor(i, j, focus) {
  const a = S().active, ex = a.exercises[i], st = ex.sets[j];
  checkpoint('edit'); ed = { i, j, typing: focus === 'w' ? 'w' : null };
  renderEditor();
}
function renderEditor() {
  const a = S().active; if (!a || !ed) return; const ex = a.exercises[ed.i], st = ex.sets[ed.j]; if (!st) return;
  const n = st.warm ? 'Warm-up' : 'Set ' + ex.sets.slice(0, ed.j + 1).filter(x => !x.warm).length;
  const rpes = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];
  let h = head(esc(display(ex.name)) + ` <span class="mute" style="font-weight:500">· ${n}</span>`);
  h += `<div class="wt"><button class="stepb" data-act="w" data-d="-5">−5</button><button class="stepb" data-act="w" data-d="-2.5">−2.5</button>${ed.typing === 'w' ? `<input inputmode="decimal" value="${fmtKg(st.w)}" data-in="ew" aria-label="Weight in kg">` : `<button class="v big" data-act="typeW">${fmtKg(st.w) || 0}<small>kg</small></button>`}<button class="stepb" data-act="w" data-d="2.5">+2.5</button><button class="stepb" data-act="w" data-d="5">+5</button></div>`;
  h += plateSVG(st.w || 0);
  h += `<div class="rp"><button class="stepb" data-act="r" data-d="-1" aria-label="One rep fewer">−</button><div class="v big">${st.r || 0}<small>reps</small></div><button class="stepb" data-act="r" data-d="1" aria-label="One rep more">+</button></div>`;
  h += `<div class="lbl">RPE${st.tRpe ? ` · target ${st.tRpe}` : ''}</div><div class="chips">${rpes.map(r => `<button class="chip ${st.tRpe === r ? 't' : ''}" aria-pressed="${st.rpe === r}" data-act="rpe" data-v="${r}">${r}</button>`).join('')}</div>`;
  h += `<div class="chips"><button class="chip" aria-pressed="${!!st.warm}" data-act="warmTog">Warm-up set</button></div>`;
  h += `<input class="field" placeholder="Note for this set" value="${esc(st.note || '')}" data-in="enote">`;
  h += `<div class="acts"><button class="btn danger" data-act="delSet">Delete set</button><button class="btn pri" data-act="edDone">${st.done ? 'Save' : 'Complete set'}</button></div>`;
  sheet(h, () => { ed = null; render(); });
  if (ed.typing === 'w') setTimeout(() => { const el = document.querySelector('[data-in=ew]'); if (el) { el.focus(); el.select(); } }, 30);
}

function completeSet(i, j, fromEditor) {
  const a = S().active, ex = a.exercises[i], st = ex.sets[j];
  if (st.done) { checkpoint('undo set'); st.done = false; st.pr = null; save(); render(); return; }
  checkpoint('complete');
  if (!st.r) st.r = 1;
  st.done = true; st.at = Date.now();
  const pr = st.warm ? null : C.prFor(S().sessions, ex.name, st, a.editOf ? a.date : null);
  st.pr = pr;
  save(); haptic(pr ? 2 : 1);
  startRest(restSecs(ex, st));
  render();
  const row = document.querySelector(`.set[data-i="${i}"][data-j="${j}"]`); if (row) { row.classList.add('just'); if (pr) row.classList.add('prnow'); }
  if (pr) { toast(`${pr}: ${fmtKg(st.w)} × ${st.r} ${display(ex.name).toLowerCase()}`, { pr: true, ms: 3500 }); beep(988, .1); beep(1319, .18, .12); }
}

function finishWorkout() {
  const a = S().active;
  const exs = a.exercises.map(e => ({ name: e.name, notes: e.notes || '', sets: e.sets.filter(s => s.done).map(s => ({ w: s.w || 0, r: s.r || 0, rpe: s.rpe || null, warm: !!s.warm, done: true, note: s.note || '' })) })).filter(e => e.sets.length);
  if (!exs.length) { confirmSheet('Nothing logged', 'No sets are ticked, so there is nothing to save. Discard this workout?', 'Discard', () => { checkpoint('discard'); store.state.active = null; save(); wake(false); render(); }); return; }
  const prs = []; a.exercises.forEach(e => e.sets.forEach(s => { if (s.done && s.pr) prs.push(`${display(e.name)} ${fmtKg(s.w)} × ${s.r} (${s.pr})`); }));
  checkpoint('finish');
  const sess = { id: a.editOf || a.id, date: a.date, name: a.name || 'Workout', minutes: a.editOf ? a.minutes : Math.max(1, Math.round((Date.now() - a.started) / 60000)), notes: a.notes || '', source: a.source || 'app', planDate: a.planDate, exercises: exs };
  const list = S().sessions.filter(s => s.id !== sess.id); list.push(sess); list.sort((x, y) => x.date < y.date ? -1 : 1);
  store.state.sessions = list; store.state.active = null; saveNow(); wake(false);
  const vol = exs.reduce((t, e) => t + e.sets.filter(s => !s.warm).reduce((u, s) => u + s.w * s.r, 0), 0);
  render();
  sheet(head(a.editOf ? 'Workout updated' : 'Workout saved') + `<div class="stats"><div class="stat"><span>Time</span><b class="big">${sess.minutes}</b><small>min</small></div><div class="stat"><span>Sets</span><b class="big">${exs.reduce((t, e) => t + e.sets.filter(s => !s.warm).length, 0)}</b><small>work sets</small></div><div class="stat"><span>Volume</span><b class="big">${Math.round(vol / 100) / 10}</b><small>tonnes</small></div></div>
  ${prs.length ? `<div class="card" style="background:var(--card2)"><h3 class="acc">${prs.length} PR${prs.length > 1 ? 's' : ''}</h3>${prs.map(p => `<p style="margin:4px 0">${esc(p)}</p>`).join('')}</div>` : ''}
  <button class="btn full" data-act="copySess" data-id="${esc(sess.id)}">Copy this workout for Claude</button><button class="btn full" style="margin-top:8px" data-act="coach">Copy this week for Claude</button><button class="btn pri full" style="margin-top:8px" data-act="closeSheet">Done</button>`);
}

/* ---------- copy for Claude ---------- */
const setsText = ex => ex.sets.filter(x => x.done !== false).map(x => `${x.warm ? 'w ' : ''}${fmtKg(x.w)}x${x.r}${x.rpe ? '@' + x.rpe : ''}${x.note ? ' (' + x.note + ')' : ''}`).join(', ');
function sessText(s) {
  const out = [`Workout, ${fmtDate(parseDay(s.date))}: ${s.name}${s.minutes ? ` (${s.minutes} min)` : ''}${s.notes ? ' | ' + s.notes : ''}`];
  const p = s.planDate && P.PLAN.find(x => x.date === s.planDate);
  if (p) out.push(`Plan: ${p.items.map(it => `${display(it.name)} ${it.groups.map(g => `${g.sets}x${g.reps} @ ${kgText(g, it, p.date)} RPE ${g.rpe}`).join(', ')}`).join('; ')}${p.items.length ? '. ' : ''}${P.accLine(p)}.`);
  for (const ex of s.exercises) out.push(`  ${display(ex.name)}: ${setsText(ex)}${ex.notes ? ' | ' + ex.notes : ''}`);
  const tr = C.bodyTrend(S().body).filter(b => b.date >= ymd(addDays(today(), -6)));
  const last = tr[tr.length - 1];
  out.push('', last ? `Body weight, last 7 days: ${tr.map(b => `${b.date.slice(5)} ${b.kg}`).join(', ')} (7-day average ${last.avg.toFixed(1)} kg)` : 'Body weight: none logged in the last 7 days.');
  return out.join('\n');
}

/* ---------- export / import ---------- */
async function shareFile(name, text, type) {
  const blob = new Blob([text], { type });
  try { const f = new File([blob], name, { type }); if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: name }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied. Paste it in our chat.'); }
  catch (e) { sheet(head('Copy this') + `<textarea class="field" rows="12" readonly>${esc(text)}</textarea><p class="sub small">Select all and copy, then paste it in our chat.</p>`); }
}
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const text = await f.text();
  try {
    if (f.name.endsWith('.json') || text.trim().startsWith('{')) {
      const d = JSON.parse(text); if (!Array.isArray(d.sessions)) throw new Error('This file isn’t a Lifts backup.');
      confirmSheet('Restore backup?', `Replaces everything on this phone with the backup from ${d.exported ? d.exported.slice(0, 10) : 'the file'}: ${d.sessions.length} workouts.`, 'Restore', () => { checkpoint('restore'); const { app, exported, ...rest } = d; replace(rest); applyTheme(); render(); toast('Backup restored', { undo: true }); });
      return;
    }
    const { sessions, skipped } = C.importStrong(text);
    checkpoint('import');
    const r = C.mergeSessions(S().sessions, sessions); store.state.sessions = r.sessions; saveNow(); render();
    const sets = sessions.reduce((t, s) => t + s.exercises.reduce((u, e) => u + e.sets.length, 0), 0);
    sheet(head('Strong history imported') + `<p>${sessions.length} workouts and ${sets} sets, from ${esc(fmtDate(parseDay(sessions[0].date), false))} ${sessions[0].date.slice(0, 4)} to ${esc(fmtDate(parseDay(sessions[sessions.length - 1].date), false))} ${sessions[sessions.length - 1].date.slice(0, 4)}.</p><p class="sub">${r.added} new, ${r.replaced} updated from an earlier import${r.kept ? `, ${r.kept} kept because you logged them in this app` : ''}${skipped ? `, ${skipped} rows skipped` : ''}.</p><button class="btn pri full" data-act="closeSheet">Done</button>`);
  } catch (err) { toast(err.message || 'Couldn’t read that file.', { ms: 5000 }); }
});
function settingsSheet() {
  const st = S().settings;
  const restChips = (key, opts) => opts.map(s => `<button class="chip" aria-pressed="${st[key] === s}" data-act="setv" data-k="${key}" data-v="${s}">${mmss(s)}</button>`).join('');
  sheet(head('Settings') + `<div class="lbl">Appearance</div><div class="seg">${['auto', 'dark', 'light'].map(t => `<button aria-pressed="${st.theme === t}" data-act="setv" data-k="theme" data-v="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div>
  <div class="lbl">Rest after squat, bench and deadlift sets</div><div class="chips">${restChips('restMain', [120, 180, 240, 300])}</div>
  <div class="lbl">Rest after other exercises</div><div class="chips">${restChips('restOther', [60, 90, 120, 180])}</div>
  <div class="lbl">Rest after warm-up sets</div><div class="chips">${restChips('restWarm', [30, 60, 90])}</div>
  <div class="lbl">Bar and collars</div><div class="chips">${[15, 20].map(b => `<button class="chip" aria-pressed="${st.bar === b}" data-act="setv" data-k="bar" data-v="${b}">${b} kg bar</button>`).join('')}${[0, 2.5].map(b => `<button class="chip" aria-pressed="${st.collar === b}" data-act="setv" data-k="collar" data-v="${b}">${b ? '2.5 kg collars' : 'No collars'}</button>`).join('')}</div>
  <div class="lbl">Timer sound</div><div class="chips"><button class="chip" aria-pressed="${st.sound}" data-act="setv" data-k="sound" data-v="1">On</button><button class="chip" aria-pressed="${!st.sound}" data-act="setv" data-k="sound" data-v="0">Off</button></div>
  <div class="lbl">Your data (${S().sessions.length} workouts, kept on this phone)</div>
  <div style="display:grid;gap:8px"><button class="btn full" data-act="import">Import Strong CSV</button><button class="btn full" data-act="exportJson">Back up everything</button><button class="btn full" data-act="exportCsv">Export as Strong CSV</button><button class="btn full" data-act="restore">Restore a backup</button><button class="btn full danger" data-act="wipe">Erase all data</button></div>
  <p class="sub small" style="margin-top:12px">Back up every week or two. If iPhone storage is cleared, a backup is the only copy.</p>`);
}

/* ---------- pickers ---------- */
function addExerciseSheet(q = '') {
  const names = exerciseNames(); const ql = q.toLowerCase();
  const list = (ql ? names.filter(n => n.toLowerCase().includes(ql) || display(n).toLowerCase().includes(ql)) : names).slice(0, 60);
  sheet(head('Add exercise') + `<input class="field" type="search" placeholder="Search or type a new name" value="${esc(q)}" data-in="exq" aria-label="Search exercises">
  <div style="margin-top:8px">${q && !names.some(n => n.toLowerCase() === ql) ? `<button class="hs" data-act="pickEx" data-n="${esc(q)}"><b>Create “${esc(q)}”</b></button>` : ''}${list.map(n => `<button class="hs" data-act="pickEx" data-n="${esc(n)}"><b>${esc(display(n))}</b>${display(n) !== n ? ` <span class="mute small">${esc(n)}</span>` : ''}</button>`).join('')}</div>`);
  const el = document.querySelector('[data-in=exq]'); if (el && q) { el.focus(); el.setSelectionRange(q.length, q.length); }
}
function addExercise(name, sets) {
  const a = S().active; const prev = prevFor(name);
  const base = sets || (prev ? prev.sets.filter(s => !s.warm).map(s => ({ w: s.w, r: s.r, tRpe: null, rpe: null, done: false })) : [{ w: 0, r: 0, done: false }]);
  a.exercises.push({ name, notes: '', sets: base.length ? base : [{ w: 0, r: 0, done: false }] }); save();
}
function fromPastSheet() {
  const seen = new Set(), picks = [];
  for (let i = S().sessions.length - 1; i >= 0 && picks.length < 8; i--) { const s = S().sessions[i]; if (seen.has(s.name)) continue; seen.add(s.name); picks.push(s); }
  sheet(head('Add from a past workout') + `<p class="sub small" style="margin-top:0">Adds that workout's other exercises with the sets you did, skipping squat, bench and deadlift.${S().active?.acc === 'H' || S().active?.acc === 'L' ? ' This is a lighter day, so I halve the sets.' : ''}</p>` + picks.map(s => `<button class="hs" data-act="pickPast" data-id="${esc(s.id)}"><div class="row"><b class="sp">${esc(s.name)}</b><span class="small mute">${esc(fmtDate(parseDay(s.date)))}</span></div><ul>${s.exercises.filter(e => !C.familyOf(e.name)).map(e => `<li><span>${esc(display(e.name))}</span></li>`).join('')}</ul></button>`).join(''));
}

/* ---------- actions ---------- */
const A = {
  checkUpd: () => checkForUpdates(),
  closeSheet: () => closeSheet(),
  confirmYes: () => { const f = confirmFn; confirmFn = null; closeSheet(); if (f) f(); },
  undo: () => { const l = undoLast(); if (l) { applyTheme(); render(); toast('Undone'); wake(!!S().active); } },
  settings: () => settingsSheet(),
  setv: t => { const k = t.dataset.k; let v = t.dataset.v; if (['restMain', 'restOther', 'restWarm', 'bar', 'collar'].includes(k)) v = +v; if (k === 'sound') v = v === '1'; store.state.settings[k] = v; save(); applyTheme(); settingsSheet(); },
  import: () => $('#file').click(),
  restore: () => $('#file').click(),
  exportJson: () => shareFile(`lifts-backup-${ymd(today())}.json`, backup(), 'application/json'),
  exportCsv: () => shareFile(`lifts-${ymd(today())}.csv`, C.toStrongCSV(S().sessions), 'text/csv'),
  wipe: () => confirmSheet('Erase all data?', 'Deletes every workout, body weight entry and setting on this phone. Back up first if you might want them.', 'Erase everything', () => { checkpoint('wipe'); replace(store.defaults()); applyTheme(); render(); toast('Erased', { undo: true }); }),
  coach: () => copy(coachText(S(), today())),
  copySess: t => { const s = S().sessions.find(x => x.id === t.dataset.id); if (s) copy(sessText(s)); else toast('That workout is no longer saved.'); },
  applySugg: t => { const r = weekReport(S(), today()).suggestions.find(s => s.id === t.dataset.id); if (!r) return; checkpoint('adjust'); store.state.offsets.push({ name: r.name, kg: r.kg, from: r.from, why: r.text }); store.state.dismissed.push(r.id); save(); render(); toast(`${display(r.name)} weights ${r.kg > 0 ? 'up' : 'down'} ${fmtKg(Math.abs(r.kg))} kg from here`, { undo: true }); },
  dismissSugg: t => { checkpoint('dismiss'); store.state.dismissed.push(t.dataset.id); save(); render(); },
  startPlan: t => {
    const p = P.PLAN.find(x => x.date === t.dataset.date); if (!p) return;
    const a = newActive(p.items.length ? p.items.map(i => display(i.name)).join(' + ') : 'Accessories', p.date); a.acc = p.acc;
    a.planNote = `${P.accLine(p)}.${p.note ? ' ' + p.note : ''}`;
    a.exercises = [...p.items.map((it, i) => exFromPlan(it, p.date, p.items.slice(0, i).some(x => x.family === it.family))), ...accessoriesFor(p)]; startWorkout(a);
  },
  startEmpty: () => startWorkout(newActive('Workout')),
  finish: () => { const a = S().active; const open = a.exercises.reduce((t, e) => t + e.sets.filter(s => !s.done).length, 0); if (open) confirmSheet('Finish workout?', `${open} set${open > 1 ? 's are' : ' is'} not ticked and won't be saved.`, 'Finish', finishWorkout, false); else finishWorkout(); },
  cancelWo: () => confirmSheet(S().active.editOf ? 'Stop editing?' : 'Cancel workout?', S().active.editOf ? 'Your changes to this workout won’t be saved. The original stays in History.' : 'Nothing from this workout will be saved.', S().active.editOf ? 'Stop editing' : 'Cancel workout', () => { checkpoint('cancel'); store.state.active = null; save(); wake(false); render(); toast(S().active ? '' : 'Workout cancelled', { undo: true }); }),
  edit: t => openEditor(+t.dataset.i, +t.dataset.j, t.dataset.f ? null : 'w'),
  done: t => completeSet(+t.dataset.i, +t.dataset.j),
  usePrev: t => { const i = +t.dataset.i, j = +t.dataset.j; const ex = S().active.exercises[i], st = ex.sets[j]; const prev = prevFor(ex.name); if (!prev) return; const list = prev.sets.filter(s => !!s.warm === !!st.warm); const k = ex.sets.slice(0, j).filter(s => !!s.warm === !!st.warm).length; const p = list[k]; if (!p) return; checkpoint('prev'); st.w = p.w; st.r = p.r; save(); render(); },
  addSet: t => { const ex = S().active.exercises[+t.dataset.i]; const last = ex.sets[ex.sets.length - 1] || { w: 0, r: 0 }; checkpoint('add set'); ex.sets.push({ w: last.w, r: last.r, tRpe: last.tRpe || null, rpe: null, warm: false, done: false }); save(); render(); },
  addWarm: t => { const ex = S().active.exercises[+t.dataset.i]; const top = Math.max(...ex.sets.map(s => s.w || 0)); checkpoint('warm-ups'); ex.sets.unshift(...keepWarm(C.warmups(top, C.familyOf(ex.name), S().settings.bar), C.familyOf(ex.name)).map(w => ({ ...w, done: false }))); save(); render(); },
  exmenu: t => {
    const i = +t.dataset.i, ex = S().active.exercises[i], cur = S().settings.rest[ex.name];
    const def = C.familyOf(ex.name) ? S().settings.restMain : S().settings.restOther;
    sheet(head(esc(display(ex.name))) + `<div class="lbl">Rest timer for this exercise</div><div class="chips">${[60, 90, 120, 180, 240, 300].map(s => `<button class="chip" aria-pressed="${(cur || def) === s}" data-act="exRest" data-i="${i}" data-v="${s}">${mmss(s)}</button>`).join('')}</div>
    <div style="display:grid;gap:8px;margin-top:12px"><button class="btn full" data-act="exNote" data-i="${i}">${ex.showNote ? 'Hide note' : 'Add a note'}</button><button class="btn full" data-act="plates" data-i="${i}">Plate calculator</button><div class="row"><button class="btn sp" data-act="exMove" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''}>Move up</button><button class="btn sp" data-act="exMove" data-i="${i}" data-d="1" ${i === S().active.exercises.length - 1 ? 'disabled' : ''}>Move down</button></div><button class="btn full danger" data-act="exDel" data-i="${i}">Remove exercise</button></div>`);
  },
  exRest: t => { const ex = S().active.exercises[+t.dataset.i]; store.state.settings.rest[ex.name] = +t.dataset.v; save(); A.exmenu(t); },
  exNote: t => { const ex = S().active.exercises[+t.dataset.i]; ex.showNote = !ex.showNote; if (ex.notes == null) ex.notes = ''; save(); closeSheet(); render(); },
  exMove: t => { const a = S().active, i = +t.dataset.i, d = +t.dataset.d; checkpoint('move'); const [x] = a.exercises.splice(i, 1); a.exercises.splice(i + d, 0, x); save(); closeSheet(); render(); },
  exDel: t => { checkpoint('remove'); S().active.exercises.splice(+t.dataset.i, 1); save(); closeSheet(); render(); toast('Exercise removed', { undo: true }); },
  plates: t => { const ex = S().active.exercises[+t.dataset.i]; const w = Math.max(...ex.sets.map(s => s.w || 0), S().settings.bar); plateCalc(w); },
  pw: t => plateCalc(Math.max(0, +t.dataset.w + +t.dataset.d)),
  addEx: () => addExerciseSheet(),
  pickEx: t => { checkpoint('add exercise'); addExercise(t.dataset.n); closeSheet(); render(); setTimeout(() => window.scrollTo(0, document.body.scrollHeight), 30); },
  fromPast: () => fromPastSheet(),
  pickPast: t => {
    const s = S().sessions.find(x => x.id === t.dataset.id); if (!s) return; const half = ['H', 'L'].includes(S().active.acc);
    checkpoint('add from past');
    for (const e of s.exercises) { if (C.familyOf(e.name) || S().active.exercises.some(x => x.name === e.name)) continue; let sets = C.workingSets(e).map(x => ({ w: x.w, r: x.r, rpe: null, done: false })); if (half) sets = sets.slice(0, Math.max(1, Math.ceil(sets.length / 2))); S().active.exercises.push({ name: e.name, notes: '', sets }); }
    save(); closeSheet(); render();
  },
  // editor
  w: t => { const st = edSet(); st.w = Math.max(0, Math.round(((st.w || 0) + +t.dataset.d) * 100) / 100); save(); renderEditor(); },
  r: t => { const st = edSet(); st.r = Math.max(0, (st.r || 0) + +t.dataset.d); save(); renderEditor(); },
  rpe: t => { const st = edSet(); const v = +t.dataset.v; st.rpe = st.rpe === v ? null : v; save(); renderEditor(); },
  typeW: () => { ed.typing = 'w'; renderEditor(); },
  warmTog: () => { const st = edSet(); st.warm = !st.warm; save(); renderEditor(); },
  delSet: () => { const { i, j } = ed; const ex = S().active.exercises[i]; ex.sets.splice(j, 1); save(); ed = null; closeSheet(); toast('Set deleted', { undo: true }); },
  edDone: () => { const { i, j } = ed; const st = edSet(); const wasDone = st.done; ed = null; onClose = null; $('#sheet').hidden = true; if (!wasDone) completeSet(i, j, true); else render(); },
  rest: t => { const a = S().active; if (!a || !a.rest) return; const d = +t.dataset.d; if (!d) a.rest = null; else { a.rest.end += d * 1000; a.rest.total = Math.max(a.rest.total + d, 1); a.rest.rang = false; } save(); tick(); },
  // history
  session: t => sessionSheet(t.dataset.id),
  more: () => { ui.histN += 80; render(); },
  delSession: t => { const id = t.dataset.id; confirmSheet('Delete workout?', 'You can undo this right after.', 'Delete', () => { checkpoint('delete workout'); store.state.sessions = S().sessions.filter(s => s.id !== id); save(); render(); toast('Workout deleted', { undo: true }); }); },
  repeat: t => { const s = S().sessions.find(x => x.id === t.dataset.id); if (!s) return; closeSheet(); const a = newActive(s.name); a.exercises = s.exercises.map(e => ({ name: e.name, notes: '', sets: e.sets.map(x => ({ w: x.w, r: x.r, warm: !!x.warm, rpe: null, done: false })) })); startWorkout(a); },
  editSession: t => {
    const s = S().sessions.find(x => x.id === t.dataset.id); if (!s) return; if (S().active) { toast('Finish the current workout first.'); return; }
    closeSheet(); const a = { id: s.id, editOf: s.id, date: s.date, started: Date.now(), minutes: s.minutes, name: s.name, notes: s.notes || '', source: s.source, planDate: s.planDate || null, rest: null, exercises: s.exercises.map(e => ({ name: e.name, notes: e.notes || '', showNote: !!e.notes, sets: e.sets.map(x => ({ ...x, done: true, pr: null })) })) };
    startWorkout(a);
  },
  // progress
  lift: t => { ui.lift = t.dataset.k; render(); },
  wk: t => { const d = +t.dataset.d; ui.wk = d ? ui.wk + d : 0; render(); },
  range: t => { ui.range = +t.dataset.d; render(); },
  // body
  bw: t => { bwDraft = Math.round((bwDraft + +t.dataset.d) * 10) / 10; const v = document.querySelector('.bwin .v'); if (v) v.firstChild.textContent = bwDraft.toFixed(1); },
  bwType: () => { const v = document.querySelector('.bwin .v'); v.outerHTML = `<input inputmode="decimal" value="${bwDraft.toFixed(1)}" data-in="bwv" aria-label="Body weight in kg">`; const el = document.querySelector('[data-in=bwv]'); el.focus(); el.select(); },
  bwSave: () => { if (!(bwDraft > 30 && bwDraft < 250)) { toast('That weight looks off.'); return; } checkpoint('body weight'); const d = ymd(today()); store.state.body = S().body.filter(b => b.date !== d).concat({ date: d, kg: bwDraft }).sort((a, b) => a.date < b.date ? -1 : 1); save(); render(); toast(`Saved ${bwDraft.toFixed(1)} kg`, { undo: true }); },
  bwDel: t => { checkpoint('delete weight'); store.state.body = S().body.filter(b => b.date !== t.dataset.d); save(); render(); toast('Entry deleted', { undo: true }); },
  // meet
  mconf: () => { store.state.meet.confirmed = !S().meet.confirmed; save(); render(); },
  att: t => attemptSheet(t.dataset.l, +t.dataset.k),
  attW: t => { const { l, k } = t.dataset; const at = [...attemptsFor(l)]; at[+k] = Math.max(20, at[+k] + +t.dataset.d); store.state.meet.attempts[l] = at; save(); attemptSheet(l, +k); },
  meetDay: () => { store.state.meet.dayMode = true; save(); wake(true); render(); window.scrollTo(0, 0); },
  meetDayOff: () => { store.state.meet.dayMode = false; save(); wake(!!S().active); render(); },
  res: t => { const { l, k, r } = t.dataset; checkpoint('attempt'); const M = store.state.meet; M.log = M.log || {}; M.log[l] = M.log[l] || []; M.log[l][+k] = r; M.lastAt = Date.now(); save(); haptic(r === 'good' ? 2 : 1); render(); },
  meetReset: () => confirmSheet('Clear meet-day results?', 'Clears good and no lift marks and the timer. Your attempt weights stay.', 'Clear', () => { checkpoint('reset'); store.state.meet.log = {}; store.state.meet.lastAt = null; save(); render(); toast('Cleared', { undo: true }); }),
};
const edSet = () => S().active.exercises[ed.i].sets[ed.j];
function plateCalc(w) {
  sheet(head('Plate calculator') + `<div class="wt"><button class="stepb" data-act="pw" data-w="${w}" data-d="-5">−5</button><button class="stepb" data-act="pw" data-w="${w}" data-d="-2.5">−2.5</button><div class="v big">${fmtKg(w)}<small>kg</small></div><button class="stepb" data-act="pw" data-w="${w}" data-d="2.5">+2.5</button><button class="stepb" data-act="pw" data-w="${w}" data-d="5">+5</button></div>${plateSVG(w)}<p class="sub small">Bar ${S().settings.bar} kg${S().settings.collar ? ', collars 2.5 kg each' : ''}. Change these in Settings.</p>`);
}
function attemptSheet(l, k) {
  const at = attemptsFor(l), e = estMax(l), w = at[k];
  sheet(head(`${esc(C.LIFT_LABEL[l])} · ${['Opener', 'Second attempt', 'Third attempt'][k]}`) + `<div class="wt"><button class="stepb" data-act="attW" data-l="${l}" data-k="${k}" data-d="-5">−5</button><button class="stepb" data-act="attW" data-l="${l}" data-k="${k}" data-d="-2.5">−2.5</button><div class="v big">${fmtKg(w)}<small>kg</small></div><button class="stepb" data-act="attW" data-l="${l}" data-k="${k}" data-d="2.5">+2.5</button><button class="stepb" data-act="attW" data-l="${l}" data-k="${k}" data-d="5">+5</button></div>${plateSVG(w)}<p class="sub">${e ? `${Math.round(100 * w / e)}% of your estimated max (${Math.round(e)} kg, last 6 weeks).` : 'No recent sets to compare with.'}${k > 0 && w <= at[k - 1] ? ' <span class="acc">Must be heavier than the attempt before.</span>' : ''}</p><button class="btn pri full" data-act="closeSheet">Done</button>`);
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  audio();
  const tab = e.target.closest('[data-tab]');
  if (tab) { if (tab.dataset.tab === 'today' && ui.tab === 'today') ui.wk = 0; ui.tab = tab.dataset.tab; closeSheet(); render(); window.scrollTo(0, 0); return; }
  const t = e.target.closest('[data-act]'); if (!t || t.disabled) return;
  if (swipeBlock) { swipeBlock = false; return; }
  const f = A[t.dataset.act]; if (f) f(t, e);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeSheet();
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button][data-act]')) { e.preventDefault(); e.target.click(); }
  if (e.key === 'Enter' && e.target.matches('[data-in=ew]')) { ed.typing = null; renderEditor(); }
  if (e.key === 'Enter' && e.target.matches('[data-in=bwv]')) e.target.blur();
});
document.addEventListener('input', e => {
  const t = e.target, k = t.dataset.in; if (!k) return; const a = S().active;
  if (k === 'woname') { a.name = t.value; save(); }
  else if (k === 'wonote') { a.notes = t.value; save(); }
  else if (k === 'exnote') { a.exercises[+t.dataset.i].notes = t.value; save(); }
  else if (k === 'enote') { edSet().note = t.value; save(); }
  else if (k === 'ew') { const v = parseFloat(t.value.replace(',', '.')); if (!isNaN(v)) { edSet().w = v; save(); const pb = document.querySelector('#sheet .platebox'); if (pb) pb.outerHTML = plateSVG(v); } }
  else if (k === 'bwv') { const v = parseFloat(t.value.replace(',', '.')); if (!isNaN(v)) bwDraft = v; }
  else if (k === 'q') { ui.q = t.value; ui.histN = 60; const pos = t.selectionStart; render(); const el = document.querySelector('[data-in=q]'); el.focus(); el.setSelectionRange(pos, pos); }
  else if (k === 'exq') addExerciseSheet(t.value);
  else if (k === 'mdate') { if (t.value) { store.state.meet.date = t.value; save(); } }
  else if (k === 'lm') { const lm = store.state.lastMeet || {}; const key = t.dataset.k; lm[key] = t.type === 'number' ? (t.value === '' ? null : +t.value) : t.value; store.state.lastMeet = lm; save(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.in === 'other') { ui.other = t.value; render(); }
  if (t.dataset.in === 'mdate') render();
  if (t.dataset.in === 'ew') { ed.typing = null; renderEditor(); }
});

// Swipe a set row left to delete it.
let sw = null, swipeBlock = false;
document.addEventListener('touchstart', e => { const r = e.target.closest('.set'); if (!r) return; sw = { r, x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, on: false }; }, { passive: true });
document.addEventListener('touchmove', e => {
  if (!sw) return; const dx = e.touches[0].clientX - sw.x, dy = e.touches[0].clientY - sw.y;
  if (!sw.on && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.5 && dx < 0) { sw.on = true; sw.r.classList.add('swiping'); }
  if (sw.on) { sw.dx = Math.min(0, dx); for (const c of sw.r.children) if (!c.classList.contains('del')) c.style.transform = `translateX(${sw.dx}px)`; }
}, { passive: true });
document.addEventListener('touchend', () => {
  if (!sw) return; const s = sw; sw = null; if (!s.on) return; swipeBlock = true; setTimeout(() => swipeBlock = false, 350);
  if (s.dx < -90) { const i = +s.r.dataset.i, j = +s.r.dataset.j; checkpoint('delete set'); S().active.exercises[i].sets.splice(j, 1); save(); haptic(); render(); toast('Set deleted', { undo: true }); }
  else { s.r.classList.remove('swiping'); for (const c of s.r.children) c.style.transform = ''; }
});

window.addEventListener('savefail', () => toast('Couldn’t save on this phone. Back up now from Settings.', { ms: 8000 }));
window.addEventListener('resize', () => { if (ui.tab === 'max') drawMax(); if (ui.tab === 'progress') drawVol(); if (ui.tab === 'body') drawBody(); });

/* ---------- start ---------- */
applyTheme();
if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
render();
if (S().active) wake(true);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
// What's new: load the list, and after an update say so (the list stays folded until tapped).
document.addEventListener('toggle', e => { if (e.target.matches && e.target.matches('details.wn')) ui.wnOpen = e.target.open; }, true);
{ const from = sessionStorage.getItem('lifts.updatedFrom'); sessionStorage.removeItem('lifts.updatedFrom');
  loadLog(false).then(() => { render(); if (from && from !== APP_VERSION) toast('Updated. Tap What’s new at the top to see what changed.', { ms: 6000 }); }).catch(() => {}); }
window.__lifts = { state: S, A, render };
