// State, autosave and undo. Everything lives on this phone (localStorage), with export as backup.
const KEY = 'lifts.v1';
const UNDO_MAX = 40;

export const defaults = () => ({
  v: 1,
  sessions: [],
  body: [],
  active: null,
  offsets: [],          // accepted plan adjustments: {name, kg, from, why}
  dismissed: [],        // insight ids already handled
  lastMeet: null,       // {date, bw, squat, bench, dead}
  meet: { date: '2027-04-13', confirmed: false, attempts: {}, log: {} },
  settings: { theme: 'auto', bar: 20, collar: 2.5, restMain: 240, restOther: 120, restWarm: 60, rest: {}, sound: true, wclass: 74 },
});

export let state = load();
const undo = [];
let timer = null;

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults();
    const s = JSON.parse(raw);
    const d = defaults();
    const meet = { ...d.meet, ...(s.meet || {}) };
    // The meet moved from Sun 25 Apr to Tue 13 Apr 2027 (Itay, 29 Dec 2026): move a phone still on the old date, once.
    if (!meet.moved13 && meet.date === '2027-04-25') { meet.date = '2027-04-13'; meet.confirmed = false; }
    meet.moved13 = true;
    return { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) }, meet };
  } catch (e) { console.error(e); return defaults(); }
}

export function saveNow() {
  clearTimeout(timer); timer = null;
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
  catch (e) { console.error(e); window.dispatchEvent(new CustomEvent('savefail')); return false; }
}
export function save() { clearTimeout(timer); timer = setTimeout(saveNow, 150); }

// Call before any change you want to be undoable.
export function checkpoint(label) {
  undo.push({ label, snap: JSON.stringify(state) });
  if (undo.length > UNDO_MAX) undo.shift();
}
export function canUndo() { return undo.length > 0; }
export function undoLast() {
  const u = undo.pop(); if (!u) return null;
  replace(JSON.parse(u.snap)); return u.label;
}
export function replace(next) {
  const d = defaults();
  state = { ...d, ...next, settings: { ...d.settings, ...(next.settings || {}) }, meet: { ...d.meet, ...(next.meet || {}) } };
  saveNow();
}
export function backup() { return JSON.stringify({ app: 'lifts', exported: new Date().toISOString(), ...state }, null, 1); }

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
