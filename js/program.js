// The meet prep plan, from the "Powerlifting meet prep program" doc (Dec 14 2026).
// Line: date | flags | lifts | note.  Flags: O optional (alt day after ~), A full accessories,
// M max-out day (singles at RPE 8.5-9), T mock meet (3 attempts per lift), H half accessory sets, L 1-2 accessories at half sets, N no accessories.
// Lifts: KEY:sets x reps @ kg / RPE, groups split by commas, lifts by semicolons.
import { parseDay, addDays, ymd, r25 } from './core.js';

export const EX = {
  SQ: 'Squat (Barbell)', PSQ: 'Paused Squat (Barbell)', BP: 'Bench Press (Barbell)',
  SD: 'Deadlift (Barbell)', PSD: 'Paused Deadlift (Barbell)',
};
const FAMILY = { SQ: 'squat', PSQ: 'squat', BP: 'bench', SD: 'dead', PSD: 'dead' };
export const PLAN_START = '2026-12-13'; // Sunday, week 0

const RAW = `
2026-12-16|A|BP:1x5@85/8,3x5@80/7|No squat today, so bench is heavier. Top set at RPE 8 to 8.5. Back-offs at 77.5 if 85x5 felt RPE 9 or harder, or 82.5 if it felt RPE 7.
2026-12-17|A|SD:1x3@172.5/8,2x3@162.5/7;PSD:1x3@162.5/9|Sumo: if 172.5x3 feels RPE 7, do a triple at 177.5. Back-offs: 2x3 at 162.5 to 165 by feel, about RPE 7. If you did the 177.5 triple, do only 1 back-off at 167.5 instead. Then paused sumo deadlift: 2-second pause just below the knee, 1 set of 3 at 162.5, RPE 9.
2026-12-19|A|BP:1x4@85/8,2x4@82.5/7.5
2026-12-20|N|SQ:1x4@122.5/7,1x4@120/7;BP:1x3@87.5/8,1x3@85/7;SD:1x2@177.5/8,1x2@172.5/7|SBD day: one top set at RPE 8, then one lighter set. Low volume on purpose. Squat: 122.5x4, then back-off 120x4.
2026-12-21|A||
2026-12-22|A|BP:1x3@87.5/8,2x5@82.5/7.5,1x4@82.5/7.5|Bench moved here from Wed 23 this week. 87.5: try 4 reps, stop at 3 if rep 3 feels RPE 8. Then 2x5 at 82.5, RPE 7.5. 4th set: 82.5x4, or 80x5 at RPE 7 if the 82.5x5 sets felt harder than 7.5.
2026-12-23|A|SQ:1x4@130/8,2x4@117.5/7|This week: squat, then your pull workout moved here from Thursday. Bench was on Tue 22.
2026-12-24|A|SD:1x3@185/8,2x3@167.5/7;PSD:1x3@0/9|Paused sumo deadlift after your sumo sets: 2-second pause just below the knee. Work up to 1 triple at RPE 9. This week: hip thrust after, pull was on Wed 23.
2026-12-26|A|BP:1x3@90/8,2x4@85/7.5|This week Sunday's bench moved here: 90x3 at RPE 8, or 87.5x3 if the 85 warm-up feels heavy. Then 2x4 at 85, RPE 7.5.
2026-12-27|N|SQ:1x3@135/8,1x3@130/7;SD:1x2@190/8,1x2@185/7|Squat and sumo only this week, bench was on Sat 26. One top set at RPE 8, then one lighter set. If you miss today, skip it: Wed and Thu stay as planned.
2026-12-28|A||
2026-12-29|A|BP:1x5@87.5/8,2x5@82.5/7|This week Wednesday's bench moved here, with push accessories. Wed 30 is squat and pull.
2026-12-30|A|SQ:1x4@132.5/8,2x4@125/7|This week: squat, then your pull workout. Bench was on Tue 29. Back-offs at 125 only if the 132.5 was full depth and RPE 8 or easier, otherwise 120.
2026-12-31|A|SD:1x3@187.5/8,2x3@170/7;PSD:1x3@0/9|Paused sumo deadlift after your sumo sets: 2-second pause just below the knee. Work up to 1 triple at RPE 9. This week: abs and forearms after, pull was on Wed 30.
2027-01-02|A|BP:1x4@90/8,2x4@87.5/7.5
2027-01-03|N|SQ:1x3@137.5/8,1x3@132.5/7;BP:1x3@92.5/8,1x3@90/7;SD:1x2@195/8,1x2@187.5/7|SBD day: one top set at RPE 8, then one lighter set. Low volume on purpose.
2027-01-04|A||
2027-01-06|A|SQ:1x4@135/8,2x4@122.5/7;BP:1x5@90/8,2x5@85/7
2027-01-07|A|SD:1x3@190/8,2x3@172.5/7;PSD:1x3@0/9|Paused sumo deadlift after your sumo sets: 2-second pause just below the knee. Work up to 1 triple at RPE 9.
2027-01-09|A|BP:1x4@92.5/8,1x4@90/7.5|Max day tomorrow, so 2 sets.
2027-01-10|M,N|SQ:1x1@152.5/9;BP:1x1@105/9;SD:1x1@210/9|Max day: work up to one heavy single on squat, bench and sumo, RPE 8.5 to 9. Stop at 9, no grinders and no back-off sets. In the week before, the app may adjust these weights from your recent sets.
2027-01-11|A||
2027-01-13|A|SQ:1x4@137.5/8,2x4@125/7;BP:1x5@92.5/8,2x5@87.5/7
2027-01-14|A|SD:1x3@192.5/8,2x3@175/7;PSD:1x3@0/9|Paused sumo deadlift after your sumo sets: 2-second pause just below the knee. Work up to 1 triple at RPE 9.
2027-01-16|A|BP:1x4@95/8,2x4@92.5/7.5
2027-01-17|N|SQ:2x3@137.5/7;BP:2x3@95/7;SD:2x2@192.5/7|Lighter week: easy sets, RPE 7.
2027-01-18|H||Lighter week.
2027-01-20|H|SQ:2x4@125/7;BP:2x5@82.5/7
2027-01-21|H|SD:2x3@172.5/7
2027-01-23|H|BP:2x4@85/7
2027-01-24|N|SQ:1x3@142.5/8,1x3@137.5/7;BP:1x3@97.5/8,1x3@95/7;SD:1x2@200/8,1x2@192.5/7|SBD day: one top set at RPE 8, then one lighter set. Low volume on purpose.
2027-01-25|A||
2027-01-27|A|SQ:1x4@140/8.5,2x4@127.5/7;BP:1x5@95/8.5,2x5@90/7
2027-01-28|A|SD:1x3@195/8.5,2x3@177.5/7;PSD:1x3@0/9|Paused sumo deadlift after your sumo sets: 2-second pause just below the knee. Work up to 1 triple at RPE 9.
2027-01-30|A|BP:1x4@97.5/8,2x4@95/7.5
2027-01-31|N|SQ:1x3@145/8,1x3@140/7;BP:1x3@100/8,1x3@97.5/7;SD:1x2@202.5/8,1x2@195/7|SBD day: one top set at RPE 8, then one lighter set. Low volume on purpose.
2027-02-01|A||
2027-02-03|A|SQ:1x4@142.5/8.5,2x4@130/7;BP:1x5@97.5/8.5,2x5@92.5/7
2027-02-04|A|SD:1x3@197.5/8.5,2x3@180/7;PSD:1x3@0/9|Paused sumo deadlift after your sumo sets: 2-second pause just below the knee. Work up to 1 triple at RPE 9.
2027-02-06|A|BP:1x4@100/8,2x4@97.5/7.5
2027-02-07|N|SQ:1x3@147.5/8,1x3@142.5/7;BP:1x3@102.5/8,1x3@100/7;SD:1x2@205/8,1x2@197.5/7|SBD day: one top set at RPE 8, then one lighter set. Low volume on purpose.
2027-02-08|A||
2027-02-10|A|SQ:1x4@145/8.5,2x4@132.5/7;BP:1x5@100/8.5,2x5@95/7
2027-02-11|A|SD:1x3@200/8.5,2x3@182.5/7;PSD:1x3@0/9|Paused sumo deadlift after your sumo sets: 2-second pause just below the knee. Work up to 1 triple at RPE 9.
2027-02-13|A|BP:1x4@102.5/8,1x4@100/7.5|Max day tomorrow, so 2 sets.
2027-02-14|M,N|SQ:1x1@162.5/9;BP:1x1@115/9;SD:1x1@217.5/9|Max day: work up to one heavy single on squat, bench and sumo, RPE 8.5 to 9. Stop at 9, no grinders and no back-off sets. In the week before, the app may adjust these weights from your recent sets.
2027-02-15|A||
2027-02-17|A|SQ:1x4@147.5/8.5,2x4@135/7;BP:1x5@102.5/8.5,2x5@97.5/7
2027-02-18|A|SD:1x3@202.5/8.5,2x3@185/7;PSD:1x3@0/9|Paused sumo deadlift after your sumo sets: 2-second pause just below the knee. Work up to 1 triple at RPE 9.
2027-02-20|A|BP:1x4@105/8,2x4@102.5/7.5
2027-02-21|N|SQ:2x3@145/7;BP:2x3@105/7;SD:2x2@200/7|Lighter week: easy sets, RPE 7.
2027-02-22|H||Lighter week.
2027-02-24|H|SQ:2x4@132.5/7;BP:2x5@92.5/7
2027-02-25|H|SD:2x3@182.5/7
2027-02-27|H|BP:2x4@95/7
2027-02-28|N|SQ:1x3@152.5/8,1x3@147.5/7;BP:1x3@107.5/8,1x3@105/7;SD:1x2@210/8,1x2@202.5/7|SBD day: one top set at RPE 8, then one lighter set. Low volume on purpose.
2027-03-01|A||
2027-03-03|A|SQ:1x4@150/9,2x4@137.5/7;BP:1x5@105/9,2x5@100/7
2027-03-04|A|SD:1x3@205/9,2x3@187.5/7;PSD:1x3@0/9|Paused sumo deadlift after your sumo sets: 2-second pause just below the knee. Work up to 1 triple at RPE 9.
2027-03-06|A|BP:2x3@100/7|Kept light before tomorrow's mock meet.
2027-03-07|T,N|SQ:1x1@160/8,1x1@167.5/9,1x1@172.5/9.5;BP:1x1@115/8,1x1@120/9,1x1@122.5/9.5;SD:1x1@210/8,1x1@220/9,1x1@227.5/9.5|Mock meet: 3 attempts per lift, with competition commands. Opener about RPE 8, second about RPE 9. Take the third only if the second moved well, and skip it if the second grinds. Bench third: 122.5 to 125 by feel. These weights get rechecked after the 14 Feb max day.
2027-03-08|A||
2027-03-10|H|SQ:2x4@137.5/7;BP:2x5@95/7|Lighter week after the mock meet: easy sets, RPE 7.
2027-03-11|H|SD:2x3@187.5/7|Lighter week after the mock meet: easy sets, RPE 7, no paused sumo.
2027-03-13|H|BP:2x4@102.5/7|Lighter week after the mock meet: easy sets, RPE 7.
2027-03-14|N|SQ:1x2@147.5/7,1x2@140/7;BP:1x2@105/7,1x2@100/7;SD:1x2@192.5/7,1x2@185/7|Sunday is the lighter day in the peak: all RPE 7 or easier.
2027-03-15|L||Or rest if you feel tired.
2027-03-17|L|SQ:3x3@152.5/8;BP:3x3@107.5/8
2027-03-18|L|SD:2x3@200/8;PSD:1x3@0/9|Paused sumo deadlift after your sumo sets: 2-second pause just below the knee. Work up to 1 triple at RPE 9.
2027-03-20|L|BP:1x4@105/8,2x4@102.5/7.5
2027-03-21|N|SQ:1x2@150/7,1x2@142.5/7;BP:1x2@107.5/7,1x2@102.5/7;SD:1x2@197.5/7,1x2@187.5/7|Sunday is the lighter day in the peak: all RPE 7 or easier.
2027-03-22|L||Or rest if you feel tired.
2027-03-24|L|SQ:1x1@160/8,3x2@152.5/7.5;BP:1x1@115/8,3x2@107.5/7.5
2027-03-25|L|SD:1x1@212.5/8,2x2@200/7.5;PSD:1x3@0/9|Paused sumo deadlift after your sumo sets: 2-second pause just below the knee. Work up to 1 triple at RPE 9.
2027-03-27|L|BP:1x3@107.5/8,2x3@105/7.5
2027-03-28|N|SQ:1x2@155/7.5,1x2@147.5/7;BP:1x2@110/7.5,1x2@105/7;SD:1x2@202.5/7.5,1x2@192.5/7|Peak Sunday: top doubles at RPE 7.5, then RPE 7.
2027-03-29|L||Or rest if you feel tired.
2027-03-31|L|SQ:1x1@165/8.5,2x2@155/7.5;BP:1x1@117.5/8.5,2x2@110/7.5
2027-04-01|L|SD:1x1@215/8.5,1x2@202.5/7.5
2027-04-03|L|BP:1x3@110/8,2x3@107.5/7.5
2027-04-04|N|SQ:1x2@155/7.5;BP:1x2@110/7.5;SD:1x2@202.5/7.5|Kept fresh for Wednesday's heavy singles: last Sunday's weights, one set each, RPE 7.5.
2027-04-05|L||Or rest if you feel tired.
2027-04-07|L|SQ:1x1@167.5/9,1x2@155/7.5;BP:1x1@120/9,1x2@110/7.5
2027-04-08|L|SD:1x1@220/9
2027-04-10|L|BP:1x2@112.5/8.5,1x2@107.5/7
2027-04-11|N|SQ:2x2@140/7;BP:2x2@100/7|Taper: easy sets.
2027-04-12|L||Or rest if you feel tired.
2027-04-14|N|SQ:1x1@157.5/7.5,2x2@140/7;BP:1x1@112.5/7.5,2x2@100/7|No accessories from here to the meet.
2027-04-15|N|SD:1x1@205/7.5
2027-04-17|N|BP:3x2@100/7
2027-04-18|N|SQ:2x2@140/7;SD:1x1@210/7;BP:2x3@87.5/5|Easy squat sets, the deadlift opener single, then easy bench.
2027-04-21|N|SQ:1x1@160/7;BP:1x1@115/7|Squat and bench openers. Nothing else.
`;

export const PLAN = RAW.trim().split('\n').map(line => {
  const [date, flags, lifts, note] = line.split('|');
  const f = flags.split(',');
  const opt = f.find(x => x.startsWith('O'));
  const acc = (f.find(x => /^[AHLN]$/.test(x)) || 'A');
  const items = (lifts || '').split(';').filter(Boolean).map(chunk => {
    const [key, groups] = chunk.split(':');
    return {
      key, name: EX[key], family: FAMILY[key],
      // Groups ending in /w are fixed warm-up sets; the rest are working sets.
      warm: groups.split(',').filter(g => g.endsWith('/w')).map(g => { const m = /(\d+)x(\d+)@([\d.]+)\/w/.exec(g); return { sets: +m[1], reps: +m[2], kg: +m[3] }; }),
      groups: groups.split(',').filter(g => !g.endsWith('/w')).map(g => { const m = /(\d+)x(\d+)@([\d.]+)\/([\d.]+)/.exec(g); return { sets: +m[1], reps: +m[2], kg: +m[3], rpe: +m[4] }; }),
    };
  });
  return { date, max: f.includes('M'), test: f.includes('T'), optional: !!opt, alt: opt && opt.includes('~') ? opt.split('~')[1] : null, acc, items, note: note || '' };
});
export const MEET_PLAN_DATE = '2027-04-25';

export const ACC_TEXT = { A: 'Your accessories', H: 'Half your accessory sets', L: '1 or 2 accessories, half the sets', N: 'No accessories' };

// Accessory focus by weekday (0 Sun ... 6 Sat). Mon legs, Wed chest, Thu back, Sat a full upper day, so upper body gets 3 days.
export const ACC_FOCUS = { 1: ['legs', 'abs'], 3: ['chest', 'arms', 'shoulders'], 4: ['back', 'arms', 'shoulders'], 6: ['back', 'shoulders', 'arms'] };
export function accFocus(p) {
  if (!p || p.acc === 'N') return [];
  const day = parseDay(p.date).getDay();
  return ACC_FOCUS[day] || ACC_FOCUS[p.items.some(i => i.family === 'dead') ? 4 : p.items.some(i => i.family === 'bench') ? 3 : 1];
}
// Monday leg day, as Itay set it on 15 Dec 2026 (no RDLs). Each slot uses your most-done exercise that matches, else the default name.
// Monday order Itay chose on 16 Dec 2026: hip thrusts and back extensions first.
export const MON_LEGS = [
  { find: /hip thrust/, name: 'Hip Thrust (Barbell)', sets: 2 },
  { find: /back extension/, name: 'Back Extension', sets: 2, kg: 95, reps: 8, repsText: '7-8', rpe: '8', note: 'Go to 100 kg once both sets feel RPE 8' },
  { find: /leg curl/, name: 'Seated Leg Curl (Machine)', sets: 2 },
  { find: /leg extension/, name: 'Leg Extension (Machine)', sets: 2 },
  { find: /adductor/, name: 'Hip Adductor (Machine)', sets: 1 },
  { find: /crunch|\bab\b|abs|plank|leg raise|sit.?up|knee raise/, name: 'Cable Crunch', sets: null, fixReps: 7, repNote: 'under 8 reps' },
];
const MON_TEXT = 'hip thrust 1-2 sets, back extension 2×7-8 at 95 kg (RPE 8), leg curl and leg extension 1-2 sets each, adductors 1, abs';
// blank: sets come with reps filled in (your last reps, else this number) and the weight left empty for you to type.
// One-off accessory days (Itay, 16 Dec 2026, upper/lower this week): just a line like 'upper' or 'legs, with hip thrust', no exercises listed.
const LEG_DAYS = {
  '2026-12-16': { text: 'upper', slots: [] },
  '2026-12-17': { text: 'legs, with hip thrust', slots: [] },
  '2026-12-23': { text: 'pull: machines, cables and pull-ups, nothing that loads your lower back', slots: [] },
  '2026-12-24': { text: 'hip thrust', slots: [] },
  '2026-12-26': { text: 'upper body, plus 1-2 sets chest fly (cable or machine) at RPE 8, not to failure', slots: [] },
  '2026-12-29': { text: 'push: chest, shoulders, triceps', slots: [] },
  '2026-12-30': { text: 'pull: machines, cables and pull-ups, nothing that loads your lower back', slots: [] },
  '2026-12-31': { text: 'abs and forearms', slots: [] },
};
export const isLegMonday = p => !!p && p.acc !== 'N' && !p.items.length && parseDay(p.date).getDay() === 1;
// The leg accessory slots for a day: a one-off leg day, Monday leg day, or null.
export const legSlots = p => !p || p.acc === 'N' ? null : LEG_DAYS[p.date] ? LEG_DAYS[p.date].slots : isLegMonday(p) ? MON_LEGS : null;
// One line for a planned day, e.g. "Accessories: legs, abs" or "Accessories, half the sets: back, arms, shoulders".
export function accLine(p) {
  if (!p || p.acc === 'N') return 'No accessories';
  const f = LEG_DAYS[p.date] ? LEG_DAYS[p.date].text : isLegMonday(p) ? MON_TEXT : accFocus(p).join(', ');
  if (!LEG_DAYS[p.date] && parseDay(p.date).getDay() === 6) return p.acc === 'H' ? 'Accessories, half the sets: upper body without chest' : p.acc === 'L' ? '1 or 2 accessories, half the sets: upper body without chest' : 'Accessories: upper body without chest';
  if (!p.items.length) return p.acc === 'H' ? `Accessories only, half the sets: ${f}` : p.acc === 'L' ? `Accessories only, 1 or 2, half the sets: ${f}` : `Accessories only: ${f}`;
  return p.acc === 'H' ? `Accessories, half the sets: ${f}` : p.acc === 'L' ? `1 or 2 accessories, half the sets: ${f}` : `Accessories: ${f}`;
}
// Which muscle group an accessory exercise trains, from its name.
export function groupOf(name) {
  const n = name.toLowerCase();
  if (/squat|bench press \(barbell\)|deadlift|rack pull/.test(n) && !/split|leg press/.test(n)) return null;
  if (/leg (extension|curl|press)|abductor|adductor|hip thrust|lunge|split squat|calf|glute|step.?up/.test(n)) return 'legs';
  if (/crunch|\bab\b|abs|plank|leg raise|sit.?up|knee raise/.test(n)) return 'abs';
  if (/pulldown|pull.?up|chin.?up|\brow\b|row \(|pullover|shrug|back extension/.test(n)) return 'back';
  if (/chest|fly|pec deck|incline|bench press \(smith|push.?up/.test(n) && !/reverse fly/.test(n)) return 'chest';
  if (/lateral raise|reverse fly|rear delt|face pull|shoulder press|overhead press|front raise|upright row/.test(n)) return 'shoulders';
  if (/curl|tricep|dip|pushdown|extention|skull|forearm|kickback/.test(n)) return 'arms';
  return null;
}


export function weekIndex(date) { return Math.floor((parseDay(ymd(date)) - parseDay(PLAN_START)) / (7 * 864e5)); }
export function phaseOf(w) {
  if (w < 0) return 'Before the plan';
  if (w === 0) return 'Re-entry';
  if (w === 5 || w === 10) return 'Lighter week';
  if (w === 12) return 'Mock meet, then a lighter week';
  if (w >= 13 && w <= 16) return 'Peak';
  if (w === 17) return 'Taper';
  if (w === 18) return 'Meet week';
  if (w > 18) return 'After the meet';
  return 'Build';
}
export function weekDays(date) { const s = addDays(parseDay(PLAN_START), weekIndex(date) * 7); return [...Array(7)].map((_, i) => addDays(s, i)); }

// Plan entry for a day: the day itself, or an optional day whose alternative date is this one.
export function planFor(day) {
  const d = ymd(day);
  return PLAN.find(p => p.date === d) || PLAN.find(p => p.alt === d) || null;
}
export function nextPlanned(day) { const d = ymd(day); return PLAN.find(p => p.date >= d || (p.alt && p.alt >= d)) || null; }

// Offsets the athlete accepted: { name: kg }, applied to working weights from a given date on.
export function adjusted(group, name, date, offsets) {
  let kg = group.kg;
  for (const o of offsets || []) if (o.name === name && date >= o.from) kg += o.kg;
  return r25(kg);
}
// A group with 0 kg has no fixed weight: you work up to it by feel (Thursday paused sumo deadlifts).
// Fixed warm-ups as text, e.g. 'Warm-ups 170×2, 190×1 · ', or '' when the app works them out.
export const warmText = it => it.warm && it.warm.length ? 'Warm-ups ' + it.warm.map(g => `${g.kg}×${g.reps}`).join(', ') + ' · ' : '';
export function topSetOf(item) { const g = item.groups[0]; return g.sets === 1 && g.rpe >= 7.5 && g.kg > 0 ? g : null; }
