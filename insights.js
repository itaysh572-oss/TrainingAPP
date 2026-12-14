import { MAIN, LIFT_LABEL, e1rm, parseDay, addDays, ymd, weekStart, fmtDate, workingSets, fmtKg, display, bodyTrend } from './core.js';
import { PLAN, adjusted, topSetOf } from './program.js';

const sessionsOn = (sessions, day) => sessions.filter(s => s.date.slice(0, 10) === day);

// Find the logged version of a planned lift: same day, or the day before/after.
function loggedFor(sessions, plan, name) {
  for (const off of [0, 1, -1, 2]) {
    const d = ymd(addDays(parseDay(plan.date), off));
    for (const s of sessionsOn(sessions, d)) { const ex = s.exercises.find(e => e.name === name); if (ex && workingSets(ex).length) return { s, ex }; }
    if (plan.alt) { const d2 = ymd(addDays(parseDay(plan.alt), off)); for (const s of sessionsOn(sessions, d2)) { const ex = s.exercises.find(e => e.name === name); if (ex && workingSets(ex).length) return { s, ex }; } }
  }
  return null;
}

export function weekReport(state, today = new Date()) {
  const { sessions, offsets, dismissed } = state;
  const ws = weekStart(today); const lastWs = addDays(ws, -7);
  const lines = []; const suggestions = []; const td = ymd(today);
  const inRange = (s, a, b) => s.date.slice(0, 10) >= ymd(a) && s.date.slice(0, 10) < ymd(b);
  const thisWeek = sessions.filter(s => inRange(s, ws, addDays(ws, 7)));
  const lastWeek = sessions.filter(s => inRange(s, lastWs, ws));

  // 1. e1RM trend per competition lift, last 2 weeks vs the 4 weeks before.
  for (const [k, name] of Object.entries(MAIN)) {
    const best = (from, to) => { let b = 0; for (const s of sessions) if (inRange(s, from, to)) for (const ex of s.exercises) if (ex.name === name) for (const st of workingSets(ex)) if (st.r <= 10) b = Math.max(b, e1rm(st.w, st.r, st.rpe)); return b; };
    const recent = best(addDays(ws, -7), addDays(ws, 7)), before = best(addDays(ws, -35), addDays(ws, -7));
    if (!recent) continue;
    const label = LIFT_LABEL[k];
    if (!before) lines.push({ kind: 'e1', tone: 'n', text: `${label}: estimated max ${Math.round(recent)} kg from your recent sets.` });
    else if (recent > before + 2) lines.push({ kind: 'e1', tone: 'up', text: `${label} is going up: estimated max ${Math.round(recent)} kg, ${Math.round(recent - before)} kg above the month before.` });
    else if (recent < before - 4) lines.push({ kind: 'e1', tone: 'down', text: `${label} is below last month: ${Math.round(recent)} kg against ${Math.round(before)} kg. Fine if these were lighter or paused weeks.` });
    else lines.push({ kind: 'e1', tone: 'n', text: `${label} is holding at about ${Math.round(recent)} kg.` });
  }

  // 2. Fatigue: same weight, RPE at least 1 higher than in the 6 weeks before.
  for (const [k, name] of Object.entries(MAIN)) {
    const recent = [], older = [];
    for (const s of sessions) for (const ex of s.exercises) if (ex.name === name) for (const st of workingSets(ex)) {
      if (!st.rpe) continue; const d = s.date.slice(0, 10);
      if (d >= ymd(addDays(ws, -7))) recent.push({ ...st, d });
      else if (d >= ymd(addDays(ws, -49))) older.push({ ...st, d });
    }
    for (const r of recent) {
      const o = older.find(x => x.w === r.w && x.r >= r.r && x.rpe <= r.rpe - 1);
      if (o) { lines.push({ tone: 'warn', text: `${LIFT_LABEL[k]}: ${fmtKg(r.w)} × ${r.r} felt RPE ${r.rpe}, against RPE ${o.rpe} on ${fmtDate(parseDay(o.d))}. One heavy day is normal; if it repeats next week, take it as a sign of fatigue.` }); break; }
    }
  }

  // 3. Planned sessions that passed with nothing logged.
  const missed = PLAN.filter(p => !p.optional && p.items.length && p.date >= ymd(lastWs) && p.date < td && ymd(addDays(parseDay(p.date), 1)) < td)
    .filter(p => !p.items.some(it => loggedFor(sessions, p, it.name)));
  if (missed.length) lines.push({ tone: 'warn', text: `Not logged: ${missed.map(p => fmtDate(parseDay(p.date)) + ' (' + p.items.map(i => display(i.name).toLowerCase()).join(', ') + ')').join('; ')}.` });

  // 4. Progression: compare each planned top set with what was lifted.
  for (const p of PLAN) {
    if (p.date >= td || p.date < ymd(addDays(ws, -14))) continue;
    for (const it of p.items) {
      const top = topSetOf(it); if (!top) continue;
      const got = loggedFor(sessions, p, it.name); if (!got) continue;
      const planned = adjusted(top, it.name, p.date, offsets);
      const sets = workingSets(got.ex); const best = sets.reduce((a, s) => (s.w > a.w || (s.w === a.w && s.r > a.r)) ? s : a, sets[0]);
      const id = `adj-${it.name}-${p.date}`; if (dismissed.includes(id)) continue;
      const from = ymd(addDays(parseDay(p.date), 1)); const L = display(it.name);
      if (best.w >= planned && best.r < top.reps) suggestions.push({ id, name: it.name, kg: -5, from, text: `${L} top set: ${best.r} of ${top.reps} reps at ${fmtKg(best.w)}. I suggest taking 5 kg off your ${L.toLowerCase()} weights from here and building back up.` });
      else if (best.w < planned - 0.1) continue;
      else if (best.rpe && best.rpe >= top.rpe + 1.5) suggestions.push({ id, name: it.name, kg: -2.5, from, text: `${L} top set was RPE ${best.rpe} against a target of ${top.rpe}. I suggest repeating this weight next week instead of adding 2.5 kg.` });
      else if (best.rpe && best.rpe <= top.rpe - 1.5 && best.r >= top.reps) suggestions.push({ id, name: it.name, kg: 2.5, from, text: `${L} top set was RPE ${best.rpe}, well under the target of ${top.rpe}. You could add an extra 2.5 kg from here.` });
    }
  }

  // 5. Body weight against the class limit.
  const bt = bodyTrend(state.body); const lastB = bt[bt.length - 1];
  if (lastB && lastB.date >= ymd(addDays(today, -7))) {
    const gap = lastB.avg - state.settings.wclass;
    lines.push({ tone: gap > 0.5 ? 'warn' : 'n', text: gap > 0 ? `Body weight 7-day average ${lastB.avg.toFixed(1)} kg, ${gap.toFixed(1)} kg over ${state.settings.wclass}.` : `Body weight 7-day average ${lastB.avg.toFixed(1)} kg, ${(-gap).toFixed(1)} kg under ${state.settings.wclass}.` });
  }

  const head = thisWeek.length ? `${thisWeek.length} session${thisWeek.length > 1 ? 's' : ''} this week, ${lastWeek.length} last week.` : `${lastWeek.length} session${lastWeek.length === 1 ? '' : 's'} last week.`;
  return { head, lines, suggestions };
}

// Plain text for pasting to the coach in chat.
export function coachText(state, today = new Date()) {
  const r = weekReport(state, today);
  const from = ymd(addDays(today, -7));
  const out = [`Training log, ${fmtDate(addDays(today, -7))} to ${fmtDate(today)}`, r.head, ...r.lines.map(l => '- ' + l.text), ''];
  for (const s of state.sessions.filter(s => s.date.slice(0, 10) >= from)) {
    out.push(`${fmtDate(parseDay(s.date))}: ${s.name}${s.minutes ? ` (${s.minutes} min)` : ''}${s.notes ? ' | ' + s.notes : ''}`);
    for (const ex of s.exercises) {
      const sets = ex.sets.filter(x => x.done !== false).map(x => `${x.warm ? 'w ' : ''}${fmtKg(x.w)}x${x.r}${x.rpe ? '@' + x.rpe : ''}${x.note ? ' (' + x.note + ')' : ''}`);
      out.push(`  ${display(ex.name)}: ${sets.join(', ')}${ex.notes ? ' | ' + ex.notes : ''}`);
    }
  }
  const bt = bodyTrend(state.body).filter(b => b.date >= from);
  if (bt.length) out.push('', 'Body weight: ' + bt.map(b => `${b.date.slice(5)} ${b.kg}`).join(', '));
  return out.join('\n');
}
