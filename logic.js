// Calculs du site : lecture des fichiers Garmin, forme, plan d'entraînement.
(function (root) {
const C = {};
const DAY = 864e5;
const at = d => Date.parse(d + 'T00:00Z');
const addDays = C.addDays = (d, n) => new Date(at(d) + n * DAY).toISOString().slice(0, 10);
const diff = C.diff = (a, b) => Math.round((at(b) - at(a)) / DAY);
const weekday = d => (new Date(at(d)).getUTCDay() + 6) % 7; // 0 = lundi
const monday = C.monday = d => addDays(d, -weekday(d));
const byDate = (a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''));
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'").trim();
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r1 = v => Math.round(v * 10) / 10;

C.parseNumber = s => {
  s = String(s ?? '').replace(/\s/g, '');
  if (!s || s === '--') return null;
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (/^-?[1-9]\d{0,2}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  else s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

C.parseDuration = s => {
  const p = String(s ?? '').trim().split(':');
  if (p.length < 2) return null;
  const v = p.map(x => Number(x.replace(',', '.')));
  return v.some(x => !Number.isFinite(x)) ? null : v.reduce((t, x) => t * 60 + x, 0) / 60;
};

function csvRows(text) {
  text = text.replace(/^\ufeff/, '');
  const first = text.split(/\r?\n/)[0];
  const sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const out = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); out.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.filter(r => r.some(x => x.trim()));
}

function parseDate(s) {
  s = String(s).trim();
  let m = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d:\d\d))?/.exec(s);
  if (m) return [`${m[1]}-${m[2]}-${m[3]}`, m[4] || ''];
  m = /^(\d\d?)\/(\d\d?)\/(\d{4})(?:,? (\d\d?:\d\d))?/.exec(s);
  return m ? [`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, m[4] || ''] : null;
}

const sportOf = t => { t = norm(t); return /cycl|velo|bik|vtt|gravel|ride/.test(t) ? 'velo' : /run|course|trail|tapis/.test(t) ? 'course' : 'autre'; };

C.parseGarminCsv = text => {
  const [head, ...rows] = csvRows(text);
  if (!head) throw new Error('Le fichier est vide.');
  const h = head.map(norm);
  const col = (...res) => { for (const re of res) { const i = h.findIndex(x => re.test(x)); if (i >= 0) return i; } return -1; };
  const c = {
    type: col(/type.*activit|activit.*type/), date: col(/^date/), title: col(/^(title|titre)$/),
    km: col(/^distance$/, /^distance/),
    min: col(/^(time|duree|temps)$/, /moving time|(temps|duree) de deplacement/, /elapsed time|temps ecoule|duree totale/),
    ascent: col(/total ascent|ascension totale|montee totale|denivele positif|gain d'altitude/, /^(ascent|ascension|montee|d\+)/),
    hr: col(/^avg hr$/, /^(fc|frequence cardiaque) moy/), hrMax: col(/^max hr$/, /^(fc|frequence cardiaque) max/),
  };
  if (c.type < 0 || c.date < 0 || c.min < 0) throw new Error('Colonnes non reconnues : ' + head.join(', '));
  const get = (r, k) => c[k] < 0 ? '' : (r[c[k]] ?? '');
  return rows.flatMap(r => {
    const d = parseDate(get(r, 'date')), min = C.parseDuration(get(r, 'min'));
    if (!d || !min) return [];
    const sport = sportOf(get(r, 'type'));
    return [{ date: d[0], time: d[1], sport, title: get(r, 'title'), min,
      km: sport === 'autre' ? 0 : C.parseNumber(get(r, 'km')) ?? 0, ascent: C.parseNumber(get(r, 'ascent')) ?? 0,
      hr: C.parseNumber(get(r, 'hr')), hrMax: C.parseNumber(get(r, 'hrMax')) }];
  }).sort(byDate);
};

// Export Strava (activities.csv) : dates en UTC, colonnes « Distance » et « Elapsed Time » en double.
const MONTHS = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
const localTime = ms => { const d = new Date(ms), p = n => String(n).padStart(2, '0'); return [`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, `${p(d.getHours())}:${p(d.getMinutes())}`]; };
function stravaDate(s) {
  s = norm(s);
  let m = /^([a-z]{3}) (\d\d?), (\d{4}),? (\d\d?):(\d\d):\d\d\s*([ap])m/.exec(s);
  if (m) return Date.UTC(+m[3], 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[1]) / 3, +m[2], +m[4] % 12 + (m[6] === 'p' ? 12 : 0), +m[5]);
  m = /^(\d\d?) ([a-z]+)\.? (\d{4}),?(?: a)? (\d\d?):(\d\d)/.exec(s);
  if (m) { const month = MONTHS.findIndex(x => m[2].startsWith(x)); return month < 0 ? NaN : Date.UTC(+m[3], month, +m[1], +m[4], +m[5]); }
  return /^\d{4}-\d\d-\d\d[ t]\d\d:\d\d/.test(s) ? Date.parse(s.slice(0, 16).replace(' ', 't').toUpperCase() + 'Z') : NaN;
}
const csvNumber = s => {
  s = String(s ?? '').replace(/\s/g, '');
  if (!s) return null;
  const v = Number(/^-?\d+,\d+$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, ''));
  return Number.isFinite(v) ? v : null;
};
C.parseStravaCsv = text => {
  const [head, ...rows] = csvRows(text);
  const h = (head || []).map(norm);
  const all = re => h.flatMap((x, i) => re.test(x) ? [i] : []);
  const at = re => all(re)[0] ?? -1;
  const c = {
    date: at(/^(activity date|date de l'activite)$/), type: at(/^(activity type|type d'activite)$/), title: at(/^(activity name|nom de l'activite)$/),
    moving: at(/^(moving time|(duree|temps) de deplacement|temps en mouvement)$/), elapsed: at(/^(elapsed time|temps ecoule|duree ecoulee)$/),
    ascent: at(/^(elevation gain|denivele (positif|cumule)|gain d'altitude)$/),
    hr: at(/^(average heart rate|(frequence cardiaque|fc) moyenne)$/), hrMax: at(/^(max heart rate|(frequence cardiaque|fc) max.*)$/),
  };
  if (c.date < 0 || c.type < 0) return null;
  const distances = all(/^distance$/);
  return rows.flatMap(r => {
    const when = stravaDate(r[c.date] ?? ''), min = (csvNumber(r[c.moving]) || csvNumber(r[c.elapsed]) || 0) / 60;
    if (!Number.isFinite(when) || !min) return [];
    const [date, time] = localTime(when), sport = sportOf(r[c.type] ?? '');
    const km = distances.length > 1 ? (csvNumber(r[distances.at(-1)]) ?? 0) / 1000 : csvNumber(r[distances[0]]) ?? 0;
    return [{ date, time, sport, title: r[c.title] ?? '', min: Math.round(min), km: sport === 'autre' ? 0 : r1(km),
      ascent: Math.round(csvNumber(r[c.ascent]) ?? 0), hr: csvNumber(r[c.hr]), hrMax: csvNumber(r[c.hrMax]) }];
  }).sort(byDate);
};

C.merge = (a, b) => {
  const map = new Map();
  for (const x of [...a, ...b]) {
    const key = C.actKey(x), rpe = map.get(key)?.rpe;
    map.set(key, rpe && !x.rpe ? { ...x, rpe } : x);
  }
  return [...map.values()].sort(byDate);
};
C.remove = (d, key) => { d.acts = d.acts.filter(a => C.actKey(a) !== key); d.tracks = d.tracks.filter(t => t.act !== key); };
C.goalStart = (prev, next, today) => prev?.start && prev.date === next.date && prev.sport === next.sport ? prev.start : today;
C.weekHours = (acts, start, from = start) => acts.filter(a => a.sport !== 'autre' && a.date >= start && a.date >= from && a.date <= addDays(start, 6)).reduce((t, a) => t + a.min, 0) / 60;

C.weekly = (acts, today, n) => {
  const zero = () => ({ min: 0, km: 0, ascent: 0 });
  const weeks = Array.from({ length: n }, (_, i) => ({ start: addDays(monday(today), (i - n + 1) * 7), course: zero(), velo: zero(), autre: zero() }));
  const map = new Map(weeks.map(w => [w.start, w]));
  for (const a of acts) {
    const w = map.get(monday(a.date));
    if (w) for (const k of ['min', 'km', 'ascent']) w[a.sport][k] += a[k];
  }
  return weeks;
};

C.hrMaxOf = (profile, acts) => profile?.hrMax || Math.max(0, ...acts.map(a => a.hrMax).filter(v => v >= 120 && v <= 230)) || null;
C.load = (a, hrMax) => { const f = a.rpe ? 0.4 + 0.07 * a.rpe : a.hr && hrMax ? Math.min(1.1, a.hr / (0.88 * hrMax)) : 0.7; return a.min / 60 * f * f * 100; };

C.readiness = (acts, today, hrMax) => {
  const past = acts.filter(a => a.date <= today).sort(byDate);
  if (!past.length) return { state: 'inconnu' };
  const last = past.at(-1).date;
  if (diff(last, today) > 14) return { state: 'perime', last };
  const recent = past.filter(a => diff(a.date, today) < 28);
  if (diff(past[0].date, today) < 20 || recent.length < 6) return { state: 'inconnu', last };
  const sum = d => recent.filter(a => diff(a.date, today) < d).reduce((t, a) => t + C.load(a, hrMax), 0) / d;
  const acute = sum(7), chronic = sum(28), ratio = acute / chronic;
  return { state: ratio > 1.3 ? 'charge' : ratio < 0.8 ? 'frais' : 'equilibre', ratio, acute, chronic, last };
};

// Estimation grossière à partir de la VO2max (vitesse maximale aérobie ≈ VO2max / 3,5).
C.raceHours = (goal, vo2) => {
  if (goal.sport === 'backyard') return goal.loops; // une boucle par heure
  const v = vo2 || 40, effort = goal.km + goal.ascent / 100;
  if (goal.sport === 'velo') return effort / (14 + 0.28 * v);
  const f = effort < 25 ? 0.78 : effort < 55 ? 0.70 : effort < 90 ? 0.62 : 0.52;
  return effort / (v / 3.5 * f);
};

C.LOOP_CHOICES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 18, 24];
C.loops = n => `${n} boucle${n > 1 ? 's' : ''}`;
C.LOOP = 6.706; // km, boucle standard ; un événement peut en choisir une autre (goal.km / goal.loops)
// Compte à rebours de l'événement ; après le départ, la boucle en cours (une par heure).
C.countdown = (start, end, now) => {
  const before = Date.parse(start) - now;
  if (before > 0) {
    const t = Math.ceil(before / 1000);
    return { state: 'before', days: Math.floor(t / 86400), hours: Math.floor(t / 3600) % 24, minutes: Math.floor(t / 60) % 60, seconds: t % 60 };
  }
  if (now >= Date.parse(end)) return { state: 'over' };
  const t = Math.ceil((3600000 - (-before % 3600000)) / 1000);
  return { state: 'running', loop: Math.floor(-before / 3600000) + 1, minutes: Math.floor(t / 60), seconds: t % 60 };
};
const fr = n => String(Math.round(n * 10) / 10).replace('.', ',');
// Une boucle par heure : durée et allure conseillées selon sa longueur.
C.loopGuide = km => {
  const [lo, hi] = km > 6 ? [50, 55] : [Math.round(km * 8), Math.round(km * 9)];
  const pace = min => { const s = Math.round(min * 60 / km / 10) * 10; return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const range = `${pace(lo)} à ${pace(hi)}/km`;
  return { lo, hi, range, name: `boucle de ${fr(km)} km`, text: `Visez ${lo} à ${hi} min par boucle de ${fr(km)} km (${range}, marche comprise) : il reste ${60 - hi} à ${60 - lo} min pour manger, boire et souffler.` };
};
const FUEL = 'À chaque pause, mangez (150 à 250 kcal par heure) et buvez (environ 500 ml par heure).';
const pace = kmh => { const s = Math.round(3600 / kmh); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function describer(goal, profile) {
  const mas = profile.vo2max ? profile.vo2max / 3.5 : null, hm = profile.hrMax || null;
  const run = (lo, hi, feel) => mas ? `${pace(mas * hi)} à ${pace(mas * lo)}/km sur le plat` : feel;
  const bpm = (lo, hi, feel) => hm ? `${Math.round(hm * lo)}–${Math.round(hm * hi)} bpm` : feel;
  return {
    easy: s => s === 'velo'
      ? `Facile, vous pouvez discuter (${bpm(0.65, 0.75, 'effort 3/10')}).`
      : `Facile, vous pouvez discuter (${run(0.62, 0.70, 'effort 3/10')}).`,
    hard(phase, n) {
      if (goal.sport === 'backyard') return ['Rappel allure de boucle', '10 min faciles, puis 20 min à l’allure de la course, marche comprise. Rien de plus.'];
      if (goal.sport === 'velo') return {
        Base: ['Tempo', `20 min facile, 3 × 10 min soutenu mais contrôlé (${bpm(0.76, 0.83, 'effort 5/10')}), 5 min de récupération.`],
        'Développement': ['Fractionné VO2max', `20 min facile, ${n} × 3 min très fort (${bpm(0.90, 0.95, 'effort 8/10')}), 3 min de récupération.`],
        'Spécifique': ['Seuil en montée', `20 min facile, 3 × 12 min au seuil (${bpm(0.83, 0.89, 'effort 7/10')}), 6 min de récupération.`],
      }[phase] || ['Rappel', `20 min facile, 3 × 4 min au seuil (${bpm(0.83, 0.89, 'effort 7/10')}).`];
      return {
        Base: ['Côtes courtes', `15 min facile, ${n + 4} × 45 s en côte à bon rythme, retour en trottinant, 10 min facile.`],
        'Développement': ['Fractionné VO2max', `15 min facile, ${n} × 3 min ${mas ? `à ${pace(mas * 0.95)}/km` : 'à effort 8/10'}, 2 min de trot, 10 min facile.`],
        'Spécifique': ['Seuil en côte', `15 min facile, 3 × 10 min en montée à effort 7/10 (${run(0.80, 0.86, 'vous ne dites que quelques mots')}), descente tranquille.`],
      }[phase] || ['Rappel', `20 min facile, 4 × 2 min ${mas ? `à ${pace(mas * 0.85)}/km` : 'à effort 7/10'}.`];
    },
  };
}

/* ---------- Ce que l'utilisateur dit de ses séances : faite, pas faite, annulée, déplacée ---------- */
C.sessionKey = s => `${s.date}|${s.kind}`;
C.applyMarks = (plan, marks = {}) => {
  const race = plan.weeks.at(-1).sessions.at(-1).date;
  const weeks = plan.weeks.map(w => ({ ...w, sessions: [] }));
  const weekOf = d => weeks.findIndex(w => d >= w.start && d <= addDays(w.start, 6));
  plan.weeks.forEach((w, i) => {
    for (const s of w.sessions) {
      if (s.kind === 'course-objectif') { weeks[i].sessions.push(s); continue; }
      const key = C.sessionKey(s), m = marks[key] || {};
      const j = m.to && m.to !== s.date && m.to < race ? weekOf(m.to) : -1;
      const k = j >= 0 ? j : i;
      weeks[k].sessions.push({ ...s, key, ...(m.status ? { status: m.status } : {}), ...(j >= 0 ? { date: m.to, from: s.date } : {}) });
      if (k !== i || m.status === 'annulee') weeks[i].hours -= s.min / 60;
      if (k !== i && m.status !== 'annulee') weeks[k].hours += s.min / 60;
    }
  });
  for (const w of weeks) { w.hours = r1(Math.max(0, w.hours)); w.sessions.sort(byDate); }
  return { ...plan, weeks };
};
// Jours proposés pour déplacer une séance : de sa semaine à la suivante, jamais dans le passé, avant la course.
C.moveDates = (date, today, goalDate) => {
  const mon = monday(date), a = addDays(mon, 13), b = addDays(today, 6), out = [];
  for (let d = today > mon ? today : mon; d <= (a > b ? a : b) && d < goalDate; d = addDays(d, 1)) if (d !== date) out.push(d);
  return out;
};
C.weekDone = (sessions, acts, start, from = start) => {
  const days = new Set(acts.filter(a => a.sport !== 'autre').map(a => a.date));
  return C.weekHours(acts, start, from) + sessions.filter(s => s.status === 'faite' && !days.has(s.date)).reduce((t, s) => t + s.min, 0) / 60;
};

C.buildPlan = (goal, profile, acts, today, marks = {}) => {
  if (!(diff(today, goal.date) >= 0)) throw new Error('La date de l’objectif est passée : choisissez une date future.');
  const from = goal.start && goal.start <= today ? goal.start : today; // le plan part du jour où l'objectif a été fixé
  if (diff(from, goal.date) > 430) throw new Error('Choisissez une date dans les 14 prochains mois.');
  const picked = goal.weekdays?.length >= 3 ? [...goal.weekdays].sort((a, b) => a - b).slice(0, 6) : null;
  const days = picked ? picked.length : clamp(Math.round(goal.days || 4), 3, 6);
  const first = monday(from), n = diff(first, monday(goal.date)) / 7 + 1;
  const recent = acts.filter(a => a.sport !== 'autre' && a.date <= from && diff(a.date, from) < 28).reduce((t, a) => t + a.min, 0) / 60 / 4;
  const backyard = goal.sport === 'backyard';
  const level = Number.isFinite(profile.longest); // niveau déclaré par la personne
  // Sans sorties importées, on part de ses réponses plutôt que d'un minimum supposé.
  const startHours = !recent && Number.isFinite(profile.weekly) ? r1(clamp(profile.weekly, 1.5, days * 2.5))
    : r1(Math.max(Math.min(3.5, days * 0.8), Math.min(recent, days * 2.5)));
  const raceHours = C.raceHours(goal, profile.vo2max);
  const guide = backyard ? C.loopGuide(goal.km / goal.loops) : null;
  const eq = backyard ? Math.round(goal.km / C.LOOP * 10) / 10 : 0; // en boucles standard : repères des coachs
  const ideal = backyard ? clamp(3.5 + eq * 0.42, 4, 12) : goal.sport === 'velo' ? Math.min(5 + raceHours * 1.1, 16) : Math.min(4 + raceHours * 0.8, 14);
  const peakHours = Math.max(startHours, Math.min(ideal, days * 2.5));
  const say = describer(goal, profile);
  const offsets = picked || { 3: [1, 3, 6], 4: [1, 3, 5, 6], 5: [1, 2, 3, 5, 6], 6: [1, 2, 3, 4, 5, 6] }[days];
  const longAt = offsets.length - 1;
  // Intensité : premier jour qui n'est ni le lundi (lendemain de sortie longue) ni la veille de la longue.
  const hardAt = Math.max(0, offsets.findIndex((o, k) => k < longAt && o !== 0 && o < offsets[longAt] - 1));
  const crossAt = days >= 4 ? offsets.findIndex((_, k) => k !== hardAt && k !== longAt) : -1;
  const current = diff(first, monday(today)) / 7;
  const covered = acts.reduce((d, a) => a.date <= today && a.date > d ? a.date : d, '');
  let missed = null;
  const m = n >= 3 ? n - 2 : n - 1; // semaines avant l'affûtage
  const longCap = backyard ? clamp(eq * 36, 60, 270) : goal.sport === 'velo' ? clamp(raceHours * 60 * 0.85, 120, 360) : clamp(raceHours * 60 * 0.8, 75, 270);
  const other = goal.sport === 'velo' ? 'course' : 'velo';
  const main = goal.sport === 'velo' ? 'velo' : 'course';
  const name = s => s === 'velo' ? 'Vélo' : 'Footing';
  const round5 = v => Math.round(v / 5) * 5;
  // La course à pied monte depuis ce qui est déjà couru ; le reste du volume passe à vélo.
  const runs = acts.filter(a => a.sport === 'course' && a.date <= from);
  const longestRun = Math.max(level ? (backyard ? 30 : 20) : 40, level ? profile.longest : 0, ...runs.filter(a => diff(a.date, from) < 42).map(a => a.min));
  const runWeek = runs.filter(a => diff(a.date, from) < 28).reduce((t, a) => t + a.min, 0) / 4;
  let best = startHours, built = 0, limited = false;
  const weeks = [];

  for (let i = 0; i < n; i++) {
    const start = addDays(first, i * 7);
    let phase, target;
    if (i === n - 1) { phase = 'Semaine de course'; target = best * 0.35; }
    else if (i >= m) { phase = 'Affûtage'; target = best * 0.6; }
    else if (i % 4 === 3 && i < m - 1) { phase = 'Récupération'; target = best * 0.7; }
    else {
      phase = m < 4 || i / m >= 0.7 ? 'Spécifique' : i / m >= 0.35 ? 'Développement' : 'Base';
      target = i === 0 ? startHours : Math.min(peakHours, best * 1.08);
      best = target;
    }
    let sessions = [];
    const add = (off, kind, sport, title, min, detail) => sessions.push({ date: addDays(start, off), kind, sport, title, min: round5(min), detail });
    const reps = 4 + Math.floor(i / 2) % 3;

    if (phase === 'Semaine de course') {
      const [title, detail] = say.hard('Affûtage', reps);
      add(offsets[hardAt], 'intense', main, title, 35, detail);
      const second = offsets.find((_, k) => k !== hardAt && k !== longAt);
      add(second, 'facile', main, name(main) + ' facile', 30, say.easy(main));
      const eve = addDays(goal.date, -1);
      if (weekday(eve) !== 0 && eve >= start && !sessions.some(s => s.date === eve)) add(weekday(eve), 'facile', main, 'Déblocage', 20, 'Très facile avec 3 accélérations courtes. Préparez le matériel.');
      sessions = sessions.filter(s => s.date < goal.date);
    } else if (backyard) {
      const total = target * 60;
      const ease = phase === 'Récupération' ? 0.75 : phase === 'Affûtage' ? 0.6 : 1;
      const reach = longestRun * 1.15 ** (built + 1) * ease; // ce que les jambes encaissent d'une traite, marche comprise
      const specific = phase === 'Développement' || phase === 'Spécifique';
      // Mini-backyard une semaine sur deux, la plus grosse juste avant l'affûtage.
      const practice = specific && (m - 1 - i) % 2 === 0
        ? Math.min(Math.floor(Math.min(reach, total * 0.7) / guide.lo), clamp(Math.ceil(goal.loops / 2), 2, 6), goal.loops) - (i < m - 1 ? 1 : 0) : 0;
      const long = practice >= 2 ? practice * 60 : Math.max(40, Math.min(total * 0.5, reach, longCap));
      const hard = Math.min(long, clamp(total * 0.2, 30, 60)), easy = Math.min(long, clamp((total - long - hard) / (days - 2), 25, 90));
      const walk = level && profile.longest < 40 && longestRun <= 30 ? '1 min de course, 2 min de marche (puis davantage de course quand c’est facile)' : longestRun < 45 ? '4 min de course, 1 min de marche' : longestRun < 90 ? '8 min de course, 2 min de marche' : 'courez, et marchez les côtes';
      offsets.forEach((off, k) => {
        const run = (kind, title, min, detail) => add(off, kind, 'course', title, min, detail);
        if (k === longAt && practice >= 2) run('longue', `Mini-backyard : ${practice} boucles`, long,
          `Une ${guide.name} à chaque heure pile, ${practice} fois. ${guide.text} ${FUEL} Mêmes affaires et même routine que le jour J.${goal.loops >= 12 && phase === 'Spécifique' ? ' Faites-la en soirée, à la frontale.' : ''}`);
        else if (k === longAt) run('longue', 'Sortie longue course-marche', long, `Très tranquille : ${walk}. Mangez et buvez toutes les 30 à 40 min.`);
        else if (k === hardAt && phase !== 'Récupération') run('allure', 'Allure de boucle', hard, `10 min faciles, puis l’allure de la course : ${guide.range}, marche comprise. Elle doit paraître très facile.`);
        else if (k === crossAt) run('facile', 'Marche active et renforcement', easy, 'Marchez vite, puis 10 à 15 min de squats, fentes, mollets et gainage.');
        else if (specific && off === offsets[longAt] - 1) run('facile', 'Footing la veille de la longue', easy, `Facile (${walk}). Demain, vous apprenez à repartir avec des jambes déjà entamées.`);
        else run('facile', 'Footing facile', easy, `Vous pouvez discuter du début à la fin : ${walk}.`);
      });
    } else {
      const total = target * 60;
      const wanted = Math.min(total * (days === 3 ? 0.48 : 0.42), longCap);
      const ease = phase === 'Récupération' ? 0.75 : phase === 'Affûtage' ? 0.6 : 1;
      const long = main === 'course' ? Math.min(wanted, longestRun * 1.1 ** (built + 1) * ease) : wanted;
      const hard = clamp(total * 0.2, 40, 75);
      const easy = clamp((total - wanted - hard) / (days - 2), 30, 150);
      // Quels créneaux faciles restent dans le sport principal ?
      let runLeft = main === 'course' ? Math.max(100, runWeek) * 1.1 ** built * ease - long - (phase === 'Récupération' ? 0 : hard) : Infinity;
      const sports = offsets.map((_, k) => {
        if (k === longAt || (k === hardAt && phase !== 'Récupération')) return main;
        if (k === crossAt) return other;
        const need = k === hardAt ? hard : easy;
        if (need > runLeft) return other;
        runLeft -= need;
        return main;
      });
      const bikes = main === 'course' ? sports.filter(s => s === 'velo').length : 0;
      const extra = bikes ? (wanted - long) / bikes : 0;
      if (main === 'course' && (long < wanted - 5 || sports.some((s, k) => s !== main && k !== crossAt))) limited = true;
      offsets.forEach((off, k) => {
        if (k === offsets.length - 1) {
          const progress = phase === 'Récupération' || phase === 'Affûtage' ? 0.25 : 0.3 + 0.45 * (m > 1 ? i / (m - 1) : 1);
          const up = Math.round(Math.min(goal.ascent * progress, long / 60 * 500) / 50) * 50;
          const fuel = long > 90 ? ' Mangez et buvez toutes les 30 à 40 min.' : '';
          add(off, 'longue', main, goal.sport === 'velo' ? 'Sortie longue vélo' : 'Sortie longue trail', long,
            `Endurance, environ ${up} m de D+.${goal.sport === 'velo' ? '' : ' Marchez les montées raides.'}${fuel}`);
        } else if (k === hardAt && phase !== 'Récupération') {
          const [title, detail] = say.hard(phase, reps);
          add(off, 'intense', main, title, hard, detail);
        } else {
          const sport = sports[k];
          add(off, 'facile', sport, name(sport) + ' facile', Math.min(150, (k === hardAt ? hard : easy) + (sport === 'velo' && main === 'course' ? extra : 0)), say.easy(sport));
        }
      });
    }
    const all = sessions.length;
    sessions = sessions.filter(s => s.date >= from);
    const sum = sessions.reduce((t, s) => t + s.min, 0) / 60;
    // Semaine passée et connue (imports, ou toutes ses séances notées) faite à moins de 70 % : on repart de ce qui a été fait.
    const said = sessions.map(s => marks[C.sessionKey(s)]);
    const known = addDays(start, 6) <= covered || (said.length > 0 && said.every(x => x?.status));
    let skipped = false;
    if (i > 0 && i < current && i < m && phase !== 'Récupération' && known) {
      const done = C.weekDone(sessions.map((s, k) => ({ date: said[k]?.to || s.date, min: s.min, status: said[k]?.status })), acts, start);
      if (done < Math.min(target, sum) * 0.7) { best = Math.max(startHours * 0.7, Math.min(target, done * 1.15)); skipped = true; missed = start; }
    }
    if (!['Récupération', 'Affûtage', 'Semaine de course'].includes(phase) && !skipped) built++;
    const hours = r1(phase === 'Semaine de course' || sessions.length < all ? sum : target);
    if (i === n - 1) sessions.push({ date: goal.date, kind: 'course-objectif', sport: main, title: goal.name || 'Objectif', min: Math.round(raceHours * 60), detail: backyard ? `Objectif : ${C.loops(goal.loops)} (${fr(goal.km)} km). Une ${guide.name} à chaque heure pile. ${guide.text} ${FUEL}`
      : `${String(goal.km).replace('.', ',')} km, ${goal.ascent} m de D+. Partez prudemment.` });
    sessions.sort(byDate);
    weeks.push({ start, phase, hours, sessions });
  }

  const warnings = [];
  if (missed && diff(missed, today) <= 28) warnings.push(`Plan ajusté : vous avez fait moins que prévu la semaine du ${missed.slice(8)}/${missed.slice(5, 7)}, la montée repart plus doucement.`);
  if (limited) warnings.push('Vous courez encore peu : la course augmente petit à petit et une partie du volume se fait à vélo, pour ménager tendons et articulations.');
  if (backyard) {
    const left = Math.floor(diff(from, goal.date) / 7), needed = eq <= 6 ? 10 : eq <= 12 ? 14 : 20;
    if (eq >= 6 && left < needed) warnings.push(`Il reste ${left} semaines. Pour ${goal.loops} boucles (${fr(goal.km)} km), les coachs conseillent au moins ${needed} semaines : prenez ce nombre comme un maximum, sans vous forcer.`);
    if (level && profile.longest < 60 && goal.loops > 3) warnings.push('Avec votre niveau actuel, visez d’abord 2 ou 3 boucles : vous pourrez toujours continuer si tout va bien.');
    if (level && profile.longest < 45) warnings.push('Si vous faites peu de sport, ou avez un doute (cœur, articulations), voyez un médecin avant de commencer.');
  }
  if (!profile.vo2max && !backyard) warnings.push('Ajoutez votre VO2max pour obtenir des allures et une meilleure estimation du temps.');
  if (!recent && !level) warnings.push('Aucune sortie sur les 4 dernières semaines : le plan démarre prudemment.');
  if (n < 6) warnings.push('Objectif très proche : le plan sert surtout à arriver frais.');
  else if (!backyard && best < ideal * 0.8) warnings.push(`Le temps ou le nombre de jours limite le volume (${String(r1(best)).replace('.', ',')} h au lieu d’environ ${String(r1(ideal)).replace('.', ',')} h par semaine). Visez d’abord à terminer.`);
  return { weeks, current, startHours, peakHours: r1(best), raceHours, warnings };
};

// Profil et forme du tracé, sans garder les coordonnées réelles.
function trackFrom(pts, maxProfile, maxTrace) {
  const rad = Math.PI / 180;
  let km = 0, ascent = 0, ref = null;
  const profile = pts.map((p, i) => {
    if (i) {
      const q = pts[i - 1];
      const h = Math.sin((p.lat - q.lat) * rad / 2) ** 2 + Math.cos(p.lat * rad) * Math.cos(q.lat * rad) * Math.sin((p.lon - q.lon) * rad / 2) ** 2;
      km += 12742 * Math.asin(Math.sqrt(h));
    }
    if (Number.isFinite(p.ele)) {
      if (ref === null) ref = p.ele;
      else if (p.ele > ref + 3) { ascent += p.ele - ref; ref = p.ele; }
      else if (p.ele < ref - 3) ref = p.ele;
    }
    return [Math.round(km * 1000) / 1000, Math.round(p.ele * 10) / 10];
  }).filter(p => Number.isFinite(p[1]));
  const xy = pts.map(p => [p.lon * Math.cos(pts[0].lat * rad), p.lat]);
  const xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
  const x0 = xs.reduce((a, b) => Math.min(a, b)), y1 = ys.reduce((a, b) => Math.max(a, b));
  const scale = Math.max(xs.reduce((a, b) => Math.max(a, b)) - x0, y1 - ys.reduce((a, b) => Math.min(a, b))) || 1;
  const thin = (a, max) => a.filter((_, i) => i % Math.ceil(a.length / max) === 0 || i === a.length - 1);
  const unit = v => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
  return { km: r1(km), ascent: Math.round(ascent), profile: thin(profile, maxProfile), trace: thin(xy, maxTrace).map(p => [unit((p[0] - x0) / scale), unit((y1 - p[1]) / scale)]) };
}

C.parseGpx = text => {
  const pts = [...text.matchAll(/<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/g)].map(m => ({
    lat: +/lat="([^"]+)"/.exec(m[1])?.[1], lon: +/lon="([^"]+)"/.exec(m[1])?.[1],
    ele: +(/<ele>([^<]+)</.exec(m[2] || '')?.[1] ?? NaN), time: /<time>([^<]+)</.exec(m[2] || '')?.[1],
  })).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  if (pts.length < 2) throw new Error('Aucun tracé trouvé dans ce fichier GPX.');
  const track = { ...trackFrom(pts, 150, 200), date: pts[0].time?.slice(0, 10) || null };
  const start = Date.parse(pts[0].time), min = (Date.parse(pts.at(-1).time) - start) / 60000;
  if (!(min >= 1)) return track; // un parcours dessiné, pas une sortie enregistrée
  const [date, time] = localTime(start);
  const tag = re => (re.exec(text)?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e]).trim();
  const type = tag(/<trk>[\s\S]*?<type>([\s\S]*?)<\/type>/);
  const hr = [...text.matchAll(/<(?:\w+:)?hr>(\d+)<\//g)].map(m => +m[1]);
  return { ...track, date, activity: {
    date, time, sport: type === '9' ? 'course' : type === '1' ? 'velo' : sportOf(type), title: tag(/<trk>\s*<name>([\s\S]*?)<\/name>/),
    min: Math.round(min), km: track.km, ascent: track.ascent,
    hr: hr.length ? Math.round(hr.reduce((a, b) => a + b, 0) / hr.length) : null, hrMax: hr.length ? hr.reduce((a, b) => Math.max(a, b), 0) : null } };
};

// Fichier FIT (format binaire Garmin) : messages session (18), record (20) et activity (34).
const FIT_EPOCH = 631065600;
const TYPES = { 0: [1, 'getUint8', 0xFF], 1: [1, 'getInt8', 0x7F], 2: [1, 'getUint8', 0xFF], 3: [2, 'getInt16', 0x7FFF], 4: [2, 'getUint16', 0xFFFF], 5: [4, 'getInt32', 0x7FFFFFFF], 6: [4, 'getUint32', 0xFFFFFFFF] };
C.isFit = b => b.length >= 14 && String.fromCharCode(b[8], b[9], b[10], b[11]) === '.FIT';
C.parseFit = buffer => {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (!C.isFit(b)) throw new Error('Ce n’est pas un fichier FIT.');
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const pts = [];
  let session = null, offset = null, vo2 = null;
  for (let pos = 0; C.isFit(b.subarray(pos));) {
    let p = pos + b[pos];
    const end = p + view.getUint32(pos + 4, true), defs = {};
    if (end > b.length) throw new Error('Fichier FIT incomplet.');
    while (p < end) {
      const head = b[p++];
      if ((head & 0xC0) === 0x40) {
        const little = b[p + 1] === 0, global = view.getUint16(p + 2, little), count = b[p + 4], fields = [];
        let size = 0;
        p += 5;
        for (let i = 0; i < count; i++, p += 3) { fields.push([b[p], b[p + 1], b[p + 2] & 0x1F, size]); size += b[p + 1]; }
        if (head & 0x20) for (let i = 0, extra = b[p++]; i < extra; i++, p += 3) size += b[p + 1];
        defs[head & 15] = { global, little, fields, size };
        continue;
      }
      const def = defs[head & 0x80 ? (head >> 5) & 3 : head & 15];
      if (!def) throw new Error('Fichier FIT illisible.');
      if (def.global === 18 || def.global === 20 || def.global === 34 || def.global === 140) {
        const m = {};
        for (const [field, size, type, at] of def.fields) {
          const t = TYPES[type];
          if (!t || t[0] !== size) continue;
          const v = view[t[1]](p + at, def.little);
          if (v !== t[2]) m[field] = v;
        }
        if (def.global === 18) session ??= m;
        else if (def.global === 140) { const v = m[7] * 3.5 / 65536; if (v > 20 && v < 95) vo2 = r1(v); } // champ Garmin non officiel
        else if (def.global === 34) { if (m[5] && m[253]) offset = Math.round((m[5] - m[253]) / 900) * 900; }
        else if (m[0] !== undefined && m[1] !== undefined) {
          const alt = m[78] ?? m[2];
          pts.push({ lat: m[0] * 180 / 2 ** 31, lon: m[1] * 180 / 2 ** 31, ele: alt === undefined ? NaN : alt / 5 - 500 });
        }
      }
      p += def.size;
    }
    pos = end + 2;
  }
  if (!session?.[2] || !session[8]) throw new Error('Ce fichier FIT ne contient pas d’activité.');
  const start = session[2] + FIT_EPOCH;
  offset ??= -new Date(start * 1000).getTimezoneOffset() * 60;
  const local = new Date((start + offset) * 1000).toISOString();
  const sport = session[5] === 2 || session[5] === 21 ? 'velo' : session[5] === 1 ? 'course' : 'autre';
  const activity = { date: local.slice(0, 10), time: local.slice(11, 16), sport, title: '', min: Math.round(session[8] / 600) / 100,
    km: sport === 'autre' ? 0 : Math.round((session[9] || 0) / 100) / 1000, ascent: session[22] ?? 0, hr: session[16] ?? null, hrMax: session[17] ?? null };
  const track = pts.length > 1 ? { ...trackFrom(pts, 80, 100), km: r1(activity.km), ascent: activity.ascent, date: activity.date } : null;
  if (vo2) activity.vo2 = vo2;
  return { activity, track };
};

// Déplie les exports Strava/Garmin avec des limites contre les archives démesurées.
const MAX_IMPORT_FILE_BYTES = 50 * 1024 * 1024;
const MAX_IMPORT_ARCHIVE_BYTES = 100 * 1024 * 1024;
const MAX_IMPORT_TOTAL_BYTES = 250 * 1024 * 1024;
const MAX_IMPORT_ENTRIES = 5000;
const MAX_IMPORT_DEPTH = 4;
const gunzip = async bytes => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
C.expand = async function* (name, bytes, JSZip, budget = { entries: 0, expandedBytes: 0 }, depth = 0) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes || 0);
  const isArchive = /\.(zip|gz)$/i.test(name);
  if (bytes.byteLength > (isArchive ? MAX_IMPORT_ARCHIVE_BYTES : MAX_IMPORT_FILE_BYTES)) {
    throw new Error('Fichier trop volumineux : limite de ' + Math.round((isArchive ? MAX_IMPORT_ARCHIVE_BYTES : MAX_IMPORT_FILE_BYTES) / 1024 / 1024) + ' Mo.');
  }
  if (depth > MAX_IMPORT_DEPTH) throw new Error('Trop d’archives imbriquées (4 niveaux maximum).');
  budget.entries++;
  budget.expandedBytes += bytes.byteLength;
  if (budget.entries > MAX_IMPORT_ENTRIES) throw new Error('Archive trop complexe : 5 000 fichiers maximum.');
  if (budget.expandedBytes > MAX_IMPORT_TOTAL_BYTES) throw new Error('Import trop volumineux : limite cumulée de 250 Mo.');

  if (bytes[0] === 0x1F && bytes[1] === 0x8B) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Ce téléphone n’ouvre pas les fichiers .gz : mettez-le à jour, ou importez des GPX.');
    const expanded = await gunzip(bytes);
    if (expanded.byteLength > MAX_IMPORT_FILE_BYTES) throw new Error('Fichier décompressé trop volumineux (50 Mo maximum).');
    yield* C.expand(name.replace(/\.gz$/i, ''), expanded, JSZip, budget, depth + 1);
    return;
  }
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4B)) { yield { name, bytes }; return; }
  if (!JSZip) throw new Error('La lecture des ZIP n’a pas pu se charger. Vérifiez le réseau et rouvrez la page.');
  if (depth >= MAX_IMPORT_DEPTH) throw new Error('Trop d’archives imbriquées (4 niveaux maximum).');

  const zip = await JSZip.loadAsync(bytes);
  const entries = Object.values(zip.files).filter(e => !e.dir);
  if (entries.length + budget.entries > MAX_IMPORT_ENTRIES) throw new Error('Archive trop complexe : 5 000 fichiers maximum.');

  const declaredBytes = entries.reduce((sum, entry) => sum + Math.max(0, Number(entry._data?.uncompressedSize) || 0), 0);
  if (declaredBytes > MAX_IMPORT_TOTAL_BYTES || budget.expandedBytes + declaredBytes > MAX_IMPORT_TOTAL_BYTES) {
    throw new Error('Archive trop volumineuse après décompression (250 Mo maximum).');
  }
  for (const entry of entries) {
    const size = Math.max(0, Number(entry._data?.uncompressedSize) || 0);
    if (size > MAX_IMPORT_FILE_BYTES) throw new Error('Un fichier de l’archive dépasse 50 Mo.');
  }

  // Archive Strava : activities.csv résume tout. Lire aussi ses fichiers créerait des doublons et de faux tracés.
  const table = entries.find(e => /(^|\/)activities\.csv$/.test(e.name));
  if (table) {
    const data = await table.async('uint8array');
    if (data.byteLength > MAX_IMPORT_FILE_BYTES) throw new Error('Le fichier activities.csv dépasse 50 Mo.');
    budget.entries++;
    budget.expandedBytes += data.byteLength;
    if (budget.entries > MAX_IMPORT_ENTRIES || budget.expandedBytes > MAX_IMPORT_TOTAL_BYTES) throw new Error('Import trop volumineux.');
    if (C.parseStravaCsv(new TextDecoder().decode(data))) { yield { name: 'activities.csv', bytes: data }; return; }
  }
  for (const entry of entries) {
    if (/\.(fit|gpx|csv|zip)(\.gz)?$/i.test(entry.name)) {
      const fileBytes = await entry.async('uint8array');
      yield* C.expand(entry.name.split('/').pop(), fileBytes, JSZip, budget, depth + 1);
    }
  }
};

C.actKey = a => `${a.date} ${a.time || Math.round(a.min)} ${a.sport}`;

// Format de sauvegarde : un document pour les réglages, les sorties par paquets, un par tracé.
const pack = a => [a.date, a.time, a.sport, a.title, a.min, a.km, a.ascent, a.hr, a.hrMax, ...(a.rpe ? [a.rpe] : [])];
const unpack = ([date, time, sport, title, min, km, ascent, hr, hrMax, rpe]) => ({ date, time, sport, title, min, km, ascent, hr, hrMax, ...(rpe ? { rpe } : {}) });
C.toDocs = d => {
  const docs = { settings: { kind: 'settings', json: JSON.stringify({ goal: d.goal, profile: d.profile, vo2: d.vo2, vo2Hint: d.vo2Hint, marks: d.marks }) } };
  for (let i = 0; i * 250 < d.acts.length; i++) docs['acts-' + i] = { kind: 'acts', n: i, json: JSON.stringify(d.acts.slice(i * 250, (i + 1) * 250).map(pack)) };
  for (const t of d.tracks) docs['track-' + t.key] = { kind: 'track', n: t.key, json: JSON.stringify(t) };
  return docs;
};
C.fromDocs = list => {
  const d = { goal: null, profile: {}, vo2: [], acts: [], tracks: [] };
  const s = list.find(x => x.kind === 'settings');
  if (s) Object.assign(d, JSON.parse(s.json));
  d.acts = list.filter(x => x.kind === 'acts').sort((a, b) => a.n - b.n).flatMap(x => JSON.parse(x.json).map(unpack));
  d.tracks = list.filter(x => x.kind === 'track').sort((a, b) => a.n - b.n).map(x => JSON.parse(x.json));
  return d;
};

// Ajoute un fichier FIT aux données ; le détail est gardé pour les 40 sorties les plus récentes.
C.addFit = (data, { activity, track }) => {
  const { vo2, ...act } = activity, key = C.actKey(act);
  data.acts = C.merge(data.acts, [act]);
  if (vo2 && !(data.vo2Hint?.date > act.date)) data.vo2Hint = { date: act.date, value: vo2 };
  if (!track) return;
  const others = data.tracks.filter(t => t.act !== key);
  const detail = [...others.filter(t => t.act), { ...track, act: key, key: Date.parse(`${activity.date}T${activity.time}Z`) / 1000 }]
    .sort((a, b) => b.act.localeCompare(a.act)).slice(0, 40);
  data.tracks = [...others.filter(t => !t.act), ...detail];
};

// Fichier de sauvegarde que l'on peut télécharger puis réimporter.
C.backup = d => JSON.stringify({ coach: 1, data: d });
C.restore = text => { try { const o = JSON.parse(text, (k, v) => typeof v === 'string' && k !== 'title' && k !== 'name' ? v.replace(/[<>"&]/g, '') : v); return o.coach === 1 ? o.data : null; } catch { return null; } };

if (typeof module !== 'undefined') module.exports = C; else root.Coach = C;
})(this);
