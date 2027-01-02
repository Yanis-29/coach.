const test = require('node:test');
const assert = require('node:assert');
const C = require('../logic.js');

test('nombres anglais et français', () => {
  assert.equal(C.parseNumber('1,234'), 1234);
  assert.equal(C.parseNumber('12,34'), 12.34);
  assert.equal(C.parseNumber('12.34'), 12.34);
  assert.equal(C.parseNumber('1 234'), 1234);
  assert.equal(C.parseNumber('--'), null);
});
test('durées en minutes', () => {
  assert.equal(C.parseDuration('01:30:00'), 90);
  assert.equal(C.parseDuration('45:30'), 45.5);
  assert.equal(C.parseDuration('--'), null);
});
const EN = 'Activity Type,Date,Favorite,Title,Distance,Calories,Time,Avg HR,Max HR,Total Ascent\n' +
  'Trail Running,2026-12-28 10:00:00,false,"Sortie, boue",12.50,"1,100",01:30:00,145,172,"1,050"\n' +
  'Road Cycling,2026-12-27 09:00:00,false,Col,60.00,900,02:30:00,--,--,800';
test('CSV Garmin anglais', () => {
  const a = C.parseGarminCsv(EN);
  assert.equal(a.length, 2);
  assert.deepEqual(a.find(x => x.sport === 'course'), { date: '2026-12-28', time: '10:00', sport: 'course', title: 'Sortie, boue', min: 90, km: 12.5, ascent: 1050, hr: 145, hrMax: 172 });
  assert.equal(a.find(x => x.sport === 'velo').hr, null);
});
test('CSV Garmin français avec BOM et points-virgules', () => {
  const fr = '\ufeffType d\'activité;Date;Titre;Distance;Durée;Fréquence cardiaque moyenne;Ascension totale\n' +
    'Course à pied;28/12/2026 10:00;Footing;8,20;00:45:00;140;90\n' +
    'Cyclisme;27/12/2026 09:00;Sortie;40,00;01:40:00;130;300';
  const a = C.parseGarminCsv(fr);
  assert.deepEqual(a.map(x => [x.date, x.sport, x.km, x.min]), [['2026-12-27', 'velo', 40, 100], ['2026-12-28', 'course', 8.2, 45]]);
});
test('CSV inconnu : erreur qui cite les colonnes', () => {
  assert.throws(() => C.parseGarminCsv('a,b\n1,2'), /a, b/);
});
test('réimport sans doublons', () => {
  const a = C.parseGarminCsv(EN);
  assert.equal(C.merge(a, a).length, 2);
});
const act = (date, min, extra = {}) => ({ date, time: '10:00', sport: 'course', title: '', min, km: 8, ascent: 100, hr: null, hrMax: null, ...extra });
test('totaux par semaine du lundi au dimanche', () => {
  const w = C.weekly([act('2026-12-27', 60), act('2026-12-28', 30), act('2026-12-30', 30, { sport: 'velo' })], '2026-12-30', 2);
  assert.deepEqual(w.map(x => [x.start, x.course.min, x.velo.min]), [['2026-12-21', 60, 0], ['2026-12-28', 30, 30]]);
});
const days = (from, n, min) => Array.from({ length: n }, (_, i) => act(C.addDays(from, i), min));
test('forme : historique insuffisant', () => {
  assert.equal(C.readiness([act('2026-12-29', 60)], '2026-12-30').state, 'inconnu');
});
test('forme : équilibre, puis surcharge', () => {
  const steady = days('2026-12-03', 28, 45);
  assert.equal(C.readiness(steady, '2026-12-30').state, 'equilibre');
  const spike = [...days('2026-12-03', 21, 30), ...days('2026-12-24', 7, 120)];
  assert.equal(C.readiness(spike, '2026-12-30').state, 'charge');
});
test('forme : données trop anciennes', () => {
  assert.equal(C.readiness(days('2026-10-01', 28, 45), '2026-12-30').state, 'perime');
});
const goal = { sport: 'trail', name: 'Trail test', date: '2027-04-11', km: 30, ascent: 1500, days: 4 };
const plan = (g = goal, profile = { vo2max: 48 }, acts = days('2026-12-03', 28, 40)) => C.buildPlan(g, profile, acts, '2026-12-30');
test('plan : date passée refusée', () => {
  assert.throws(() => plan({ ...goal, date: '2026-01-01' }), /passée/);
});
test('plan : se termine sur la course, rien après', () => {
  const p = plan();
  const last = p.weeks.at(-1);
  assert.equal(p.weeks.length, 15);
  assert.equal(last.sessions.at(-1).date, goal.date);
  assert.equal(last.sessions.at(-1).kind, 'course-objectif');
  assert.equal(last.phase, 'Semaine de course');
});
test('plan : rien avant aujourd’hui, repos le lundi, nombre de jours respecté', () => {
  const p = plan();
  for (const w of p.weeks) {
    assert.ok(w.sessions.filter(s => s.kind !== 'course-objectif').length <= goal.days);
    for (const s of w.sessions) {
      assert.ok(s.date >= '2026-12-30');
      if (s.kind !== 'course-objectif') assert.notEqual(new Date(s.date + 'T00:00Z').getUTCDay(), 1);
    }
  }
});
test('plan : progression limitée à 10 % et affûtage', () => {
  const p = plan();
  let best = p.startHours;
  for (const w of p.weeks.slice(1)) {
    assert.ok(w.hours <= best * 1.1 + 0.06, `${w.start} ${w.hours} > ${best}`);
    best = Math.max(best, w.hours);
  }
  assert.ok(p.weeks.at(-2).hours < best * 0.75);
  assert.ok(p.weeks.some(w => w.phase === 'Récupération'));
});
test('plan : la VO2max change les allures et le temps estimé', () => {
  const slow = plan(goal, { vo2max: 40 }), fast = plan(goal, { vo2max: 60 });
  assert.ok(fast.raceHours < slow.raceHours);
  const txt = p => p.weeks.flatMap(w => w.sessions).map(s => s.detail).join(' ');
  assert.notEqual(txt(slow), txt(fast));
  assert.match(txt(fast), /\/km/);
});
test('plan : sans VO2max ni historique, reste prudent', () => {
  const p = plan(goal, {}, []);
  assert.ok(p.startHours <= 3.5);
  assert.ok(p.warnings.some(w => /VO2max/.test(w)));
});
test('plan vélo : la sortie longue est à vélo', () => {
  const p = plan({ ...goal, sport: 'velo', km: 120 });
  assert.ok(p.weeks[0].sessions.concat(p.weeks[1].sessions).filter(s => s.kind === 'longue').every(s => s.sport === 'velo'));
});
test('GPX : distance, dénivelé, tracé sans coordonnées réelles', () => {
  const pt = (lat, lon, ele) => `<trkpt lat="${lat}" lon="${lon}"><ele>${ele}</ele></trkpt>`;
  const g = C.parseGpx(`<gpx><trk><trkseg>${pt(45, 6, 100)}${pt(45.01, 6, 150)}${pt(45.01, 6.01, 130)}</trkseg></trk></gpx>`);
  assert.ok(g.km > 1.8 && g.km < 2.0);
  assert.equal(g.ascent, 50);
  assert.ok(g.trace.flat().every(v => v >= 0 && v <= 1));
});
test('plan : reste le même quand les semaines passent', () => {
  const g = { ...goal, start: '2026-12-30' }, acts = days('2026-12-03', 28, 40);
  const a = C.buildPlan(g, { vo2max: 48 }, acts, '2026-12-30');
  const b = C.buildPlan(g, { vo2max: 48 }, [...acts, ...days('2027-01-05', 40, 90)], '2027-02-17');
  assert.deepEqual(a.weeks, b.weeks);
  assert.equal(a.current, 0);
  assert.equal(b.current, 7);
});
test('plan : reste consultable le jour J', () => {
  const g = { ...goal, start: '2026-12-30' };
  assert.equal(C.buildPlan(g, { vo2max: 48 }, [], goal.date).current, 14);
});
// Fichiers FIT fabriqués pour les tests : aucune donnée réelle dans le dépôt.
const le = (v, n) => Array.from({ length: n }, (_, i) => Math.floor((v < 0 ? v + 2 ** (8 * n) : v) / 256 ** i) % 256);
const message = (local, global, fields) => [
  0x40 | local, 0, 0, ...le(global, 2), fields.length, ...fields.flatMap(f => [f[0], f[1], f[2]]),
  local, ...fields.flatMap(f => le(f[3], f[1])),
];
function fitFile({ start = '2027-01-05T17:30:00Z', sport = 1, seconds = 3600, meters = 10000, vo2 } = {}) {
  const t = Date.parse(start) / 1000 - 631065600;
  const semi = deg => Math.round(deg * 2 ** 31 / 180);
  const body = [
    ...(vo2 ? message(3, 140, [[7, 4, 0x86, Math.round(vo2 * 65536 / 3.5)]]) : []),
    ...message(1, 34, [[253, 4, 0x86, t], [5, 4, 0x86, t + 3600]]), // heure locale : UTC + 1 h
    ...Array.from({ length: 30 }, (_, i) => message(2, 20, [[0, 4, 0x85, semi(45 + i / 1000)], [1, 4, 0x85, semi(6 + i / 2000)], [2, 2, 0x84, (200 + i * 5 + 500) * 5]])).flat(),
    ...message(0, 18, [[2, 4, 0x86, t], [5, 1, 0x00, sport], [8, 4, 0x86, seconds * 1000], [9, 4, 0x86, meters * 100], [16, 1, 0x02, 150], [17, 1, 0x02, 180], [22, 2, 0x84, 145]]),
  ];
  return Uint8Array.from([14, 0x10, ...le(2000, 2), ...le(body.length, 4), ...Buffer.from('.FIT'), 0, 0, ...body, 0, 0]);
}
test('FIT : résumé de la séance', () => {
  const { activity } = C.parseFit(fitFile());
  assert.deepEqual(activity, { date: '2027-01-05', time: '18:30', sport: 'course', title: '', min: 60, km: 10, ascent: 145, hr: 150, hrMax: 180 });
  assert.equal(C.parseFit(fitFile({ sport: 2 })).activity.sport, 'velo');
});
test('FIT : profil et tracé sans coordonnées réelles', () => {
  const { track } = C.parseFit(fitFile());
  assert.equal(track.km, 10);
  assert.ok(track.profile.length > 10 && track.profile.length <= 90);
  assert.ok(track.trace.length > 10 && track.trace.flat().every(v => v >= 0 && v <= 1));
});
test('FIT : refuse un autre fichier', () => {
  assert.throws(() => C.parseFit(Buffer.from('Activity Type,Date\nRun,2026-01-01')), /FIT/);
});
test('même sortie venue du CSV et du FIT : un seul exemplaire', () => {
  const a = act('2026-12-28', 71.4), b = act('2026-12-28', 72.1);
  assert.equal(C.merge([a], [b]).length, 1);
});
test('sauvegarde : ce qui est écrit se relit à l’identique', () => {
  const d = { goal: null, profile: { vo2max: 45 }, vo2: [['2026-12-30', 45]], acts: C.parseGarminCsv(EN), tracks: [{ key: 1, act: 'x', km: 1, ascent: 0, profile: [], trace: [] }] };
  assert.deepEqual(C.fromDocs(Object.values(C.toDocs(d))), d);
});
const JSZip = require('jszip');
test('ZIP : ouvre les archives imbriquées et garde les fichiers utiles', async () => {
  const inner = new JSZip(); inner.file('b.fit', fitFile({ start: '2027-01-06T17:30:00Z' }));
  const outer = new JSZip();
  outer.file('a/a.fit', fitFile());
  outer.file('a/parts.zip', await inner.generateAsync({ type: 'uint8array' }));
  outer.file('a/notes.json', '{}');
  const files = [];
  for await (const f of C.expand('export.zip', await outer.generateAsync({ type: 'uint8array' }), JSZip)) files.push(f);
  assert.deepEqual(files.map(f => f.name).sort(), ['a.fit', 'b.fit']);
  assert.ok(files.every(f => C.isFit(f.bytes)));
});
const mixed = [...days('2026-12-03', 8, 0).map((a, i) => ({ ...a, date: C.addDays('2026-12-03', i * 3), sport: 'velo', min: 100 })), act('2026-12-13', 50), act('2026-12-27', 50)];
test('plan trail : la course à pied monte doucement depuis ce que l’on court déjà', () => {
  const p = plan({ ...goal, start: '2026-12-30' }, { vo2max: 45 }, mixed);
  const longs = p.weeks.map(w => w.sessions.find(s => s.kind === 'longue')?.min || 0);
  assert.ok(longs[1] <= 65, 'première semaine complète : ' + longs[1]);
  let best = longs[1];
  for (const l of longs.slice(2)) { assert.ok(l <= best * 1.12 + 5, `${l} après ${best}`); best = Math.max(best, l); }
  const run = p.weeks[1].sessions.filter(s => s.sport === 'course').reduce((t, s) => t + s.min, 0);
  assert.ok(run <= 130, 'minutes de course : ' + run);
});
test('sauvegarde en fichier : aller-retour, et refus d’un autre JSON', () => {
  const d = { goal: { km: 30 }, profile: { vo2max: 45 }, vo2: [], acts: C.parseGarminCsv(EN), tracks: [] };
  assert.deepEqual(C.restore(C.backup(d)), d);
  assert.equal(C.restore('{"autre":1}'), null);
  assert.equal(C.restore(EN), null);
});
const wd = d => (new Date(d + 'T00:00Z').getUTCDay() + 6) % 7;
test('jours choisis : séances ces jours-là, intensité en premier, longue en dernier', () => {
  for (const w of plan({ ...goal, weekdays: [2, 5, 6] }).weeks.slice(1, -2)) {
    assert.deepEqual(w.sessions.map(s => wd(s.date)), [2, 5, 6]);
    assert.equal(w.sessions.at(-1).kind, 'longue');
    if (w.phase !== 'Récupération') assert.equal(w.sessions[0].kind, 'intense');
  }
});
test('plan : s’allège après des semaines peu faites, sans toucher au passé ni aux données anciennes', () => {
  const g = { ...goal, start: '2026-12-30' }, base = days('2026-12-03', 28, 40);
  const ref = C.buildPlan(g, { vo2max: 48 }, base, '2026-12-30');
  assert.deepEqual(C.buildPlan(g, { vo2max: 48 }, base, '2027-02-10').weeks, ref.weeks);
  const lazy = C.buildPlan(g, { vo2max: 48 }, [...base, act('2027-02-01', 30)], '2027-02-10');
  assert.deepEqual(lazy.weeks.slice(0, 2), ref.weeks.slice(0, 2));
  assert.ok(lazy.weeks[6].hours < ref.weeks[6].hours * 0.8, `${lazy.weeks[6].hours} / ${ref.weeks[6].hours}`);
  assert.ok(lazy.warnings.some(w => /ajusté/.test(w)));
});
test('effort ressenti : remplace la fréquence cardiaque dans la charge', () => {
  const a = act('2026-12-30', 60, { hr: 150 });
  assert.ok(C.load({ ...a, rpe: 9 }, 190) > C.load({ ...a, rpe: 3 }, 190) * 1.8);
});
test('effort ressenti : gardé au réimport et à la sauvegarde', () => {
  const a = act('2026-12-30', 60), d = { goal: null, profile: {}, vo2: [], acts: C.merge([{ ...a, rpe: 6 }], [a]), tracks: [] };
  assert.equal(d.acts[0].rpe, 6);
  assert.equal(C.fromDocs(Object.values(C.toDocs(d))).acts[0].rpe, 6);
});
test('supprimer une sortie retire aussi son tracé', () => {
  const a = act('2026-12-30', 60), d = { acts: [a], tracks: [{ act: C.actKey(a), key: 1 }, { key: 2 }] };
  C.remove(d, C.actKey(a));
  assert.deepEqual(d, { acts: [], tracks: [{ key: 2 }] });
});
test('objectif modifié : le plan ne repart à zéro que si la date ou la discipline change', () => {
  const prev = { ...goal, start: '2026-11-01' };
  assert.equal(C.goalStart(prev, { ...goal, name: 'x' }, '2026-12-30'), '2026-11-01');
  assert.equal(C.goalStart(prev, { ...goal, date: '2027-05-01' }, '2026-12-30'), '2026-12-30');
});
test('VO2max lue dans les fichiers FIT', () => {
  const d = { goal: null, profile: {}, vo2: [], acts: [], tracks: [] };
  C.addFit(d, C.parseFit(fitFile({ vo2: 50 })));
  assert.equal(d.vo2Hint.value, 50);
  assert.ok(!('vo2' in d.acts[0]));
});
test('sauvegarde importée : pas de balises cachées dans les champs', () => {
  const d = C.restore(JSON.stringify({ coach: 1, data: { acts: [{ title: 'a', hr: '<img>', sport: '"><i>' }], tracks: [{ trace: [['"><x', 0]] }] } }));
  assert.ok(!/<|>|\\"/.test(JSON.stringify(d)));
});
test('plan : le message « ajusté » disparaît quand la semaine manquée est ancienne', () => {
  const g = { ...goal, start: '2026-12-30' }, base = days('2026-12-03', 28, 40);
  const later = C.buildPlan(g, { vo2max: 48 }, [...base, act('2027-02-01', 30), ...days('2027-02-02', 57, 90)], '2027-03-31');
  assert.ok(!later.warnings.some(w => /ajusté/.test(w)), later.warnings.join(' | '));
});
test('avancement de la semaine : seules les sorties depuis le début du plan comptent', () => {
  const acts = [act('2026-12-28', 60), act('2026-12-31', 30)];
  assert.equal(C.weekHours(acts, '2026-12-28'), 1.5);
  assert.equal(C.weekHours(acts, '2026-12-28', '2026-12-31'), 0.5);
});
test('messages du plan : virgule décimale', () => {
  const p = plan({ ...goal, km: 12.5, days: 3 });
  const text = [...p.warnings, p.weeks.at(-1).sessions.at(-1).detail].join(' ');
  assert.ok(/12,5 km/.test(text) && !/\d\.\d/.test(text), text);
});
test('marques : annuler sort la séance du volume prévu sans la faire disparaître', () => {
  const p = plan(), s = p.weeks[1].sessions[0], key = C.sessionKey(s);
  const q = C.applyMarks(p, { [key]: { status: 'annulee' } });
  assert.equal(q.weeks[1].sessions.find(v => v.key === key).status, 'annulee');
  assert.ok(Math.abs(q.weeks[1].hours - (p.weeks[1].hours - s.min / 60)) < 0.06);
  assert.equal(p.weeks[1].sessions[0].status, undefined);
});
test('marques : déplacer change le jour, la semaine et le volume', () => {
  const p = plan(), s = p.weeks[1].sessions.at(-1), to = C.addDays(s.date, 2), key = C.sessionKey(s);
  const q = C.applyMarks(p, { [key]: { to } });
  assert.ok(!q.weeks[1].sessions.some(v => v.key === key));
  const x = q.weeks[2].sessions.find(v => v.key === key);
  assert.deepEqual([x.date, x.from], [to, s.date]);
  assert.ok(q.weeks[2].hours > p.weeks[2].hours);
  assert.deepEqual(q.weeks[2].sessions.map(v => v.date), q.weeks[2].sessions.map(v => v.date).sort());
});
test('marques : le jour J ne bouge pas, un report après la course est ignoré', () => {
  const p = plan(), race = p.weeks.at(-1).sessions.at(-1), s = p.weeks[1].sessions[0];
  const q = C.applyMarks(p, { [C.sessionKey(race)]: { status: 'annulee' }, [C.sessionKey(s)]: { to: '2027-05-01' } });
  assert.equal(q.weeks.at(-1).sessions.at(-1).status, undefined);
  assert.equal(q.weeks[1].sessions[0].date, s.date);
});
test('jours proposés pour déplacer : pas dans le passé, pas le jour même, avant la course', () => {
  const d = C.moveDates('2027-01-09', '2027-01-06', '2027-01-16');
  assert.deepEqual([d[0], d.at(-1), d.includes('2027-01-09')], ['2027-01-06', '2027-01-15', false]);
  assert.equal(C.moveDates('2026-12-28', '2027-01-06', '2027-04-11')[0], '2027-01-06');
  assert.equal(C.moveDates('2027-02-10', '2027-01-06', '2027-04-11')[0], '2027-02-08');
});
test('semaine : une séance marquée faite compte, sans doublon avec la sortie importée', () => {
  const s = [{ date: '2026-12-30', min: 60, status: 'faite' }, { date: '2026-12-31', min: 30, status: 'faite' }];
  assert.equal(C.weekDone(s, [act('2026-12-31', 45)], '2026-12-28'), (45 + 60) / 60);
});
const marked = (weeks, status) => Object.fromEntries(weeks.flatMap(w => w.sessions).map(s => [C.sessionKey(s), { status }]));
test('plan : des séances marquées « pas faite » allègent la suite, même sans import', () => {
  const g = { ...goal, start: '2026-12-30' }, base = days('2026-12-03', 28, 40);
  const ref = C.buildPlan(g, { vo2max: 48 }, base, '2027-02-10');
  const q = C.buildPlan(g, { vo2max: 48 }, base, '2027-02-10', marked(ref.weeks.slice(1, 6), 'pasfaite'));
  assert.ok(q.weeks[7].hours < ref.weeks[7].hours * 0.85, `${q.weeks[7].hours} / ${ref.weeks[7].hours}`);
  assert.ok(q.warnings.some(w => /ajusté/.test(w)));
});
test('plan : des séances marquées « faite » ne l’allègent pas', () => {
  const g = { ...goal, start: '2026-12-30' }, base = days('2026-12-03', 28, 40);
  const ref = C.buildPlan(g, { vo2max: 48 }, base, '2027-02-10');
  const q = C.buildPlan(g, { vo2max: 48 }, [...base, act('2027-02-01', 30)], '2027-02-10', marked(ref.weeks.slice(1, 6), 'faite'));
  assert.equal(q.weeks[7].hours, ref.weeks[7].hours);
});
test('marques gardées à la sauvegarde', () => {
  const d = { goal: null, profile: {}, vo2: [], acts: [], tracks: [], marks: { '2027-01-06|intense': { status: 'faite', to: '2027-01-07' } } };
  assert.deepEqual(C.fromDocs(Object.values(C.toDocs(d))).marks, d.marks);
  assert.deepEqual(C.restore(C.backup(d)).marks, d.marks);
});

/* ---------- Backyard, niveau sans import, Strava ---------- */
const by = { sport: 'backyard', name: 'Backyard test', date: '2027-02-26', loops: 6, km: 40.2, ascent: 0, weekdays: [1, 3, 5, 6] };
const byPlan = (profile, loops = 6, today = '2026-12-31') => C.buildPlan({ ...by, loops, km: loops * 6.706 }, profile, [], today);
const titles = w => w.sessions.map(s => s.title).join(' | ');
test('backyard : mini-backyards progressives, jamais en récupération ni à l’affûtage', () => {
  const p = byPlan({ longest: 90, weekly: 3 }), counts = p.weeks.map(w => +(/Mini-backyard : (\d)/.exec(titles(w))?.[1] || 0));
  const done = counts.filter(Boolean);
  assert.ok(done.length >= 2 && done.every(n => n >= 2 && n <= 6), counts.join());
  assert.ok(done.at(-1) > done[0], counts.join());
  p.weeks.forEach((w, i) => { if (counts[i]) assert.ok(w.phase === 'Développement' || w.phase === 'Spécifique', `${i} ${w.phase}`); });
  assert.ok(p.weeks.flatMap(w => w.sessions).every(s => s.sport === 'course'));
  const race = p.weeks.at(-1).sessions.at(-1);
  assert.deepEqual([race.min, /6 boucles/.test(race.detail)], [360, true]);
});
test('backyard débutant : démarre doucement et le dit franchement', () => {
  const p = byPlan({ longest: 0, weekly: 0 });
  assert.equal(p.startHours, 1.5);
  assert.ok(p.weeks.slice(0, 4).every(w => w.sessions.every(s => s.min <= 75)), p.weeks.map(titles).join(' / '));
  const text = p.warnings.join(' ');
  for (const re of [/2 ou 3 boucles/, /au moins 10 semaines/, /médecin/]) assert.match(text, re);
  assert.ok(!/VO2max/.test(text), text);
});
test('backyard : chaque semaine de travail a sa sortie longue le dernier jour choisi', () => {
  for (const loops of [3, 6, 12, 24]) for (const longest of [0, 40, 120, 180]) {
    const p = byPlan({ longest, weekly: 3 }, loops);
    for (const w of p.weeks.slice(1, -2)) {
      const long = w.sessions.at(-1);
      assert.equal(long.kind, 'longue', `${loops} ${longest} ${titles(w)}`);
      assert.ok(w.sessions.every(s => s.min <= long.min), `${loops} ${longest} ${w.sessions.map(s => s.min)}`);
    }
  }
});
test('niveau déclaré : utilisé quand il n’y a aucune sortie importée', () => {
  assert.equal(C.buildPlan(goal, { longest: 0, weekly: 0 }, [], '2026-12-30').startHours, 1.5);
  assert.equal(C.buildPlan(goal, { longest: 120, weekly: 6 }, [], '2026-12-30').startHours, 6);
});
const inParis = fn => { const tz = process.env.TZ; process.env.TZ = 'Europe/Paris'; try { fn(); } finally { if (tz) process.env.TZ = tz; else delete process.env.TZ; } };
const STRAVA_EN = 'Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Max Heart Rate,Filename,Elapsed Time,Moving Time,Distance,Elevation Gain,Max Heart Rate,Average Heart Rate\n' +
  '1,"Jan 5, 2027, 5:30:00 PM","Footing, soir",Run,3700,10.01,180,activities/1.fit.gz,3700,3600,10012.5,123.456,180,150\n' +
  '2,"Jan 6, 2027, 11:30:00 PM",Col,Ride,7200,1,,x,7200,7000,40500,600,,';
test('CSV Strava anglais : heure locale, distance en mètres, virgules dans le titre', () => inParis(() => {
  const [a, b] = C.parseStravaCsv(STRAVA_EN);
  assert.deepEqual(a, { date: '2027-01-05', time: '18:30', sport: 'course', title: 'Footing, soir', min: 60, km: 10, ascent: 123, hr: 150, hrMax: 180 });
  assert.deepEqual([b.date, b.time, b.sport, b.km, b.hr], ['2027-01-07', '00:30', 'velo', 40.5, null]);
}));
test('CSV Strava français', () => inParis(() => {
  const [a] = C.parseStravaCsv('ID de l\'activité,Date de l\'activité,Nom de l\'activité,Type d\'activité,Temps écoulé,Distance,Durée de déplacement,Dénivelé positif\n1,"5 janv. 2027 à 17:30:00",Sortie,Course à pied,1900,"5,2",1800,40');
  assert.deepEqual([a.date, a.time, a.sport, a.min, a.km, a.ascent], ['2027-01-05', '18:30', 'course', 30, 5.2, 40]);
}));
test('un CSV Garmin n’est pas pris pour du Strava', () => assert.equal(C.parseStravaCsv(EN), null));
const tp = (lat, time) => `<trkpt lat="${lat}" lon="6"><ele>100</ele><time>${time}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>140</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`;
test('GPX enregistré : devient une sortie ; GPX sans heure : reste un tracé', () => inParis(() => {
  const g = C.parseGpx(`<gpx><trk><name>Soir &amp; boue</name><type>running</type><trkseg>${tp(45, '2027-01-05T17:30:00Z')}${tp(45.05, '2027-01-05T18:00:00Z')}</trkseg></trk></gpx>`);
  const { km, ...rest } = g.activity;
  assert.deepEqual(rest, { date: '2027-01-05', time: '18:30', sport: 'course', title: 'Soir & boue', min: 30, ascent: 0, hr: 140, hrMax: 140 });
  assert.ok(km > 5 && km < 6);
  assert.equal(C.parseGpx('<gpx><trk><trkseg><trkpt lat="45" lon="6"/><trkpt lat="45.01" lon="6"/></trkseg></trk></gpx>').activity, undefined);
}));
const unzip = async files => {
  const zip = new JSZip(); for (const [n, v] of Object.entries(files)) zip.file(n, v);
  const out = []; for await (const f of C.expand('e.zip', await zip.generateAsync({ type: 'uint8array' }), JSZip)) out.push(f); return out;
};
const gz = s => require('node:zlib').gzipSync(s);
test('archive Strava : seul le tableau des activités est lu, pas de doublons ni de parcours', async () => {
  const out = await unzip({ 'activities.csv': STRAVA_EN, 'activities/1.gpx.gz': gz('<gpx/>'), 'routes/r.gpx': '<gpx/>' });
  assert.deepEqual(out.map(f => f.name), ['activities.csv']);
});
test('fichiers compressés .gz décompressés', async () => {
  const [f] = await unzip({ 'activities/9.gpx.gz': gz('<gpx>ok</gpx>') });
  assert.deepEqual([f.name, new TextDecoder().decode(f.bytes)], ['9.gpx', '<gpx>ok</gpx>']);
});
test('backyard débutant : course-marche très douce, pas d’alerte de délai pour 4 boucles', () => {
  const g = { sport: 'backyard', name: 'Y', date: '2027-02-26', loops: 4, km: 4 * 6.706, ascent: 0, days: 4, weekdays: [1, 3, 5, 6], start: '2026-12-31' };
  const p = C.buildPlan(g, { longest: 0, weekly: 0 }, [], '2026-12-31');
  assert.match(p.weeks[0].sessions.find(s => s.kind === 'longue').detail, /1 min de course, 2 min de marche/);
  assert.ok(!p.warnings.some(w => /au moins/.test(w)), p.warnings.join());
});
test('longueur d’une boucle backyard disponible pour l’écran', () => assert.equal(C.LOOP, 6.706));
test('compte à rebours : avant le départ, puis boucle en cours, puis terminé', () => {
  const start = '2027-02-27T16:00:00+01:00', end = '2027-03-01T00:00:00+01:00', at = iso => C.countdown(start, end, Date.parse(iso));
  assert.deepEqual(at('2027-02-26T14:58:57+01:00'), { state: 'before', days: 1, hours: 1, minutes: 1, seconds: 3 });
  assert.deepEqual(at('2027-02-27T15:59:59.400+01:00'), { state: 'before', days: 0, hours: 0, minutes: 0, seconds: 1 });
  assert.deepEqual(at('2027-02-27T16:00:00+01:00'), { state: 'running', loop: 1, minutes: 60, seconds: 0 });
  assert.deepEqual(at('2027-02-27T18:59:30+01:00'), { state: 'running', loop: 3, minutes: 0, seconds: 30 });
  assert.deepEqual(at('2027-03-01T00:00:00+01:00'), { state: 'over' });
});
test('boucle de 5 km : distances, allure et volume suivent', () => {
  const goal = loop => ({ sport: 'backyard', name: 'Backyard', date: '2027-02-27', loops: 8, km: 8 * loop, ascent: 0, days: 4, weekdays: [1, 3, 5, 6], start: '2027-01-01' });
  const five = C.buildPlan(goal(5), { longest: 90, weekly: 5 }, [], '2027-01-01');
  const text = five.weeks.flatMap(w => w.sessions.map(s => s.title + ' ' + s.detail)).concat(five.warnings).join('\n');
  assert.ok(!/6,7/.test(text), 'reste du 6,7 km');
  assert.match(text, /boucle de 5 km/);
  assert.match(text, /40 à 45 min par boucle/);
  assert.match(text, /8:00 à 9:00\/km/);
  assert.match(five.weeks.at(-1).sessions.at(-1).detail, /8 boucles \(40 km\)/);
  const std = C.buildPlan(goal(6.706), { longest: 90, weekly: 5 }, [], '2027-01-01');
  const total = p => p.weeks.reduce((h, w) => h + w.hours, 0);
  assert.ok(total(five) < total(std), `${total(five)} >= ${total(std)}`);
  assert.match(std.weeks.at(-1).sessions.at(-1).detail, /6,7 km.*50 à 55 min.*7:30 à 8:10\/km/s);
});
test('boucles : chaque nombre de 1 à 10 donne un plan cohérent', () => {
  for (let n = 1; n <= 10; n++) assert.ok(C.LOOP_CHOICES.includes(n), `choix ${n} absent`);
  assert.deepEqual(C.LOOP_CHOICES.slice(10), [12, 18, 24]);
  for (const n of C.LOOP_CHOICES) {
    const goal = { sport: 'backyard', name: 'Backyard', date: '2027-02-27', loops: n, km: n * 5, ascent: 0, days: 4, weekdays: [1, 3, 5, 6], start: '2027-01-02' };
    const plan = C.buildPlan(goal, { longest: 120, weekly: 7 }, [], '2027-01-02');
    const all = plan.weeks.flatMap(w => w.sessions);
    assert.match(all.at(-1).detail, new RegExp(`${n} boucle${n > 1 ? 's' : ''} \\(${n * 5} km\\)`));
    for (const s of all) {
      assert.ok(s.min > 0, `${n} boucles : durée ${s.min}`);
      const mini = s.title.match(/Mini-backyard : (\d+)/);
      if (mini) assert.ok(+mini[1] <= n, `${n} boucles : mini-backyard de ${mini[1]}`);
    }
  }
});
