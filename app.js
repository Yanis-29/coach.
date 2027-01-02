// Affichage et sauvegarde. Les calculs sont dans logic.js.
(() => {
const C = window.Coach;
const EVENT = window.COACH_EVENT || null; // objectif commun proposé (version à partager)
const LOOP = EVENT?.loop || C.LOOP, GUIDE = C.loopGuide(LOOP); // longueur d'une boucle backyard
const main = document.getElementById('main');
const sync = document.getElementById('sync');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const date = (d, o = { day: 'numeric', month: 'short' }) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', o);
const dur = m => { const r = Math.round(m); return r < 60 ? `${r} min` : `${Math.floor(r / 60)} h ${String(r % 60).padStart(2, '0')}`; };
const num = v => Number(v).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
const kindName = { facile: 'Facile', allure: 'Allure', intense: 'Intense', longue: 'Longue', 'course-objectif': 'Jour J' };
const phaseColor = { Base: 'var(--easy)', 'Développement': 'var(--velo)', 'Spécifique': 'var(--long)', 'Récupération': 'var(--autre)', 'Affûtage': 'var(--race)', 'Semaine de course': 'var(--hard)' };
const sportName = { velo: 'Vélo', course: 'Course et trail', autre: 'Autre' };
const empty = () => ({ goal: null, profile: {}, vo2: [], acts: [], tracks: [], marks: {} });

let data = empty(), store = null, canSave = false, notice = '';
let later = false, openKey = null, confirmRm = null, tab = 'jour', weekSel = null, filter = 'tous', shown = 30, confirmErase = false, draft = {};

/* ---------- Sauvegarde ---------- */
const within = (p, ms = 10000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('délai')), ms))]);
const localStore = {
  where: 'Sur cet appareil seulement',
  async load() { try { return { ...empty(), ...JSON.parse(localStorage.getItem('coach-v1') || '{}') }; } catch { return empty(); } },
  async save(d) { localStorage.setItem('coach-v1', JSON.stringify(d)); },
};
function cloudStore(db, id) {
  const base = 'data/users/' + id;
  let cache = {};
  return {
    where: 'Données privées',
    async load() {
      const snap = await within(db.collection(base).get());
      if (!snap.docs.length && snap.metadata?.fromCache) throw new Error('hors ligne');
      const d = C.fromDocs(snap.docs.map(s => s.data()));
      cache = Object.fromEntries(Object.entries(C.toDocs(d)).map(([k, v]) => [k, v.json]));
      return d;
    },
    async save(d) {
      const docs = C.toDocs(d);
      for (const [k, v] of Object.entries(docs)) if (cache[k] !== v.json) { await db.doc(`${base}/${k}`).set(v); cache[k] = v.json; }
      for (const k of Object.keys(cache)) if (!docs[k]) { await db.doc(`${base}/${k}`).delete(); delete cache[k]; }
    },
  };
}
async function openStore() {
  if (window.COACH_LOCAL || !window.claude?.use) return localStore; // version à partager : rien ne quitte l'appareil
  try {
    const [db, user] = await within(Promise.all([window.claude.use('db'), window.claude.use('user')]));
    const id = db && user ? await within(user.id()) : null;
    return id ? cloudStore(db, id) : localStore;
  } catch { return localStore; }
}
let queue = Promise.resolve(), pending = 0, busy = false;
function save() {
  if (!canSave) return;
  pending++; sync.textContent = 'Sauvegarde…';
  queue = queue.then(() => store.save(data)).then(() => { sync.textContent = store.where; })
    .catch(() => { sync.textContent = 'Échec de la sauvegarde'; notice = 'La dernière modification n’a pas été sauvegardée. Vérifiez le réseau, puis refaites-la.'; render(); })
    .finally(() => pending--);
}

/* ---------- Données d'exemple ---------- */
const isNew = () => !data.goal && !data.acts.length && !data.tracks.length;
let example = false;
const isDemo = () => example && isNew();
let demoCache;
function demo() {
  if (demoCache) return demoCache;
  const t = today(), acts = [];
  for (let i = 83; i >= 1; i--) {
    const d = C.addDays(t, -i), wd = (new Date(d + 'T00:00Z').getUTCDay() + 6) % 7, k = 0.8 + ((83 - i) / 83) * 0.3 - (Math.floor(i / 7) % 4 === 1 ? 0.3 : 0);
    const s = { 1: ['course', 'Fractionné', 55, 9, 120], 3: ['course', 'Footing', 45, 8, 90], 5: ['velo', 'Sortie vélo', 100, 42, 450], 6: ['course', 'Sortie longue', 105, 14, 500] }[wd];
    if (s) acts.push({ date: d, time: '09:00', sport: s[0], title: s[1], min: Math.round(s[2] * k), km: Math.round(s[3] * k * 10) / 10, ascent: Math.round(s[4] * k), hr: wd === 1 ? 155 : 138, hrMax: 186 });
  }
  let race = C.addDays(C.monday(t), 7 * 15 + 6);
  return demoCache = { goal: { sport: 'trail', name: 'Trail d’exemple', date: race, km: 30, ascent: 1500, days: 4, start: t }, profile: { vo2max: 48, hrMax: 186 }, vo2: [[C.addDays(t, -70), 45], [C.addDays(t, -45), 46], [C.addDays(t, -20), 47], [t, 48]], acts, tracks: [] };
}
const view = () => isDemo() ? demo() : data;
const planOf = v => { try { return v.goal ? C.applyMarks(C.buildPlan(v.goal, v.profile, v.acts, today(), v.marks || {}), v.marks) : null; } catch (e) { return { error: e.message }; } };
const readinessOf = v => C.readiness(v.acts, today(), C.hrMaxOf(v.profile, v.acts));

/* ---------- Graphiques ---------- */
const nice = v => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 4, 6, 8, 10].find(m => m * p >= v) * p; };
function chart(el, { labels, series, type = 'bar', fmt = num, sel, onPick }) {
  const W = el.clientWidth || 320, H = 150, L = 34, T = 8, B = 20, n = labels.length, iw = W - L - 4, ih = H - T - B, step = iw / n;
  const totals = labels.map((_, i) => type === 'bar' ? series.reduce((t, s) => t + s.values[i], 0) : Math.max(...series.map(s => s.values[i])));
  const max = nice(Math.max(...totals)), y = v => T + ih - v / max * ih, x = i => L + step * (i + 0.5);
  let g = [0, 0.5, 1].map(f => `<line x1="${L}" x2="${W - 4}" y1="${y(max * f)}" y2="${y(max * f)}" style="stroke:var(--line)"/><text x="${L - 6}" y="${y(max * f) + 4}" text-anchor="end">${num(max * f)}</text>`).join('');
  if (type === 'bar') {
    const bw = Math.max(2, Math.min(24, step - 2));
    for (let i = 0; i < n; i++) {
      let base = 0;
      const parts = series.filter(s => s.values[i] > 0);
      parts.forEach((s, k) => {
        const y1 = y(base += s.values[i]), h = Math.max(1, y(base - s.values[i]) - y1 - (k ? 2 : 0)), x0 = x(i) - bw / 2, r = k === parts.length - 1 ? Math.min(4, bw / 2, h) : 0;
        g += `<path d="M${x0} ${y1 + h}V${y1 + r}q0 ${-r} ${r} ${-r}H${x0 + bw - r}q${r} 0 ${r} ${r}V${y1 + h}Z" style="fill:${s.colors?.[i] || s.color};opacity:${sel == null || sel === i ? 1 : 0.5}"/>`;
      });
    }
  } else for (const s of series) g += `<polyline points="${s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}" style="fill:none;stroke:${s.color};stroke-width:2;stroke-linejoin:round"/><circle cx="${x(n - 1)}" cy="${y(s.values[n - 1])}" r="4" style="fill:${s.color}"/>`;
  const every = Math.ceil(n / Math.max(2, Math.floor(iw / 62)));
  labels.forEach((l, i) => { if ((n - 1 - i) % every === 0) g += `<text x="${Math.min(x(i), W - 20)}" y="${H - 5}" text-anchor="middle">${esc(l)}</text>`; });
  g += `<line class="cross" y1="${T}" y2="${T + ih}" x1="-9" x2="-9" style="stroke:var(--muted)"/>`;
  el.innerHTML = `<p class="readout" aria-live="polite"></p><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map(s => s.name).join(', '))}">${g}</svg>`;
  const out = el.firstChild, svg = el.lastChild, cross = svg.querySelector('.cross');
  const show = i => { out.textContent = `${labels[i]} : ` + series.map(s => `${s.name} ${fmt(s.values[i])}`).join(' · '); };
  const index = e => { const r = svg.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) * W / r.width - L) / step))); };
  const hover = e => { const i = index(e); show(i); cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); if (type === 'bar') cross.style.opacity = 0.35; };
  svg.addEventListener('pointermove', hover);
  svg.addEventListener('pointerdown', hover);
  if (onPick) svg.addEventListener('click', e => onPick(index(e)));
  show(sel ?? n - 1);
}
const legend = items => `<div class="legend">${items.map(([cls, t]) => `<span><i class="dot ${cls}"></i>${t}</span>`).join('')}</div>`;

/* ---------- Écrans ---------- */
const day = d => date(d, { weekday: 'short', day: 'numeric', month: 'short' });
const statusName = { faite: '✓ Faite', pasfaite: '✗ Pas faite', annulee: 'Annulée', manquee: 'Manquée' };
// Ce que la personne a dit passe avant ce que disent les imports.
function statusOf(s, v) {
  if (s.status) return s.status;
  const t = today();
  if (s.date <= t && v.acts.some(a => a.date === s.date && a.sport !== 'autre')) return 'faite';
  return s.date < t && s.date <= v.acts.reduce((m, a) => a.date > m ? a.date : m, '') ? 'manquee' : '';
}
function tags(s, st) {
  const h = (st ? `<span class="tag ${st}">${statusName[st]}</span>` : '') + (s.from ? `<span class="tag">Déplacée, prévue ${day(s.from)}</span>` : '');
  return h ? `<span class="tags">${h}</span>` : '';
}
function actions(s, v, race, fold) {
  if (!s.key || isDemo() || !canSave) return '';
  const t = today(), k = esc(s.key), said = s.status, done = statusOf(s, v) === 'faite';
  const button = (mark, label) => `<button data-mark="${mark}" data-s="${k}">${label}</button>`;
  const answer = said ? button('', 'Revenir en arrière') : s.date <= t ? (done ? '' : button('faite', '✓ Faite')) + button('pasfaite', '✗ Pas faite') : '';
  let change = '';
  if (!said || said === 'pasfaite') {
    const options = [...(s.from ? [[s.from, `Jour prévu, ${day(s.from)}`]] : []), ...C.moveDates(s.date, t, race).filter(d => d !== s.from).map(d => [d, day(d)])];
    change = `<label>Déplacer la séance<select data-move="${k}"><option value="">Choisir un autre jour</option>${options.map(([d, l]) => `<option value="${d}">${l}</option>`).join('')}</select></label>${said || done ? '' : button('annulee', 'Annuler la séance')}`;
  }
  const top = answer ? `<div class="acts">${answer}</div>` : '';
  if (!change) return top;
  return top + (fold ? `<details class="fold" data-key="m:${k}" ${openKey === 'm:' + s.key ? 'open' : ''}><summary>Déplacer ou annuler</summary><div class="detail">${change}</div></details>` : `<div class="detail">${change}</div>`);
}
function sessionCard(s, title, v, race) {
  const st = statusOf(s, v);
  return `<div class="card session k-${s.kind} ${s.sport} ${st}"><div class="row"><span class="muted">${title} · <i class="dot"></i>${sportName[s.sport]}</span><span class="badge">${kindName[s.kind]}</span></div>
    <div class="row"><h2>${esc(s.title)}</h2><span class="big">${dur(s.min)}</span></div>${tags(s, st)}<p>${esc(s.detail)}</p>${actions(s, v, race, true)}</div>`;
}
const two = n => String(n).padStart(2, '0');
const eventState = () => C.countdown(EVENT.start, EVENT.end, Date.now());
function countdownBody() {
  const c = eventState();
  if (c.state === 'over') return '<p>L’événement est terminé. Bravo à tous.</p>';
  if (c.state === 'running') return `<div class="big">Boucle ${c.loop}</div><p>C’est parti. Prochain départ dans <b>${two(c.minutes)}:${two(c.seconds)}</b></p>`;
  return `<div class="count" role="timer" aria-label="Temps avant le départ">${[[c.days, 'jours'], [c.hours, 'heures'], [c.minutes, 'min'], [c.seconds, 's']].map(([n, l]) => `<div><b>${two(n)}</b><span>${l}</span></div>`).join('')}</div>`;
}
const eventCard = line => `<div class="card hero"><span class="muted">${esc(EVENT.label)}</span><h2>${esc(EVENT.name)}</h2><div id="countdown">${countdownBody()}</div><p>${line}</p></div>`;
const LOOP_LINE = `Une ${GUIDE.name} à chaque heure pile.`;
if (EVENT) setInterval(() => { const el = document.getElementById('countdown'); if (el) el.innerHTML = countdownBody(); }, 1000);
// À la première ouverture : le compte à rebours et un seul geste à faire.
const eventStart = () => `${eventCard(LOOP_LINE)}
  <button class="primary" data-go="objectif">Créer ma Backyard</button>
  <button data-act="later">Créer mon entraînement plus tard</button>`;
const eventWelcome = () => {
  return `${eventCard(LOOP_LINE + ' Préparez-la à votre niveau.')}
  <div class="card"><h2>En 3 étapes</h2><ol class="steps"><li><b>Vos boucles</b><span class="muted">Combien vous en visez, et vos jours libres.</span></li><li><b>Votre niveau</b><span class="muted">Deux questions, ou vos sorties Strava ou Garmin.</span></li><li><b>Vos séances</b><span class="muted">Dites si vous les avez faites, ou déplacez-les.</span></li></ol>
  <button class="primary" data-go="objectif">Créer ma Backyard</button><button data-go="sorties">J’ai des sorties Strava ou Garmin</button></div>`;
};
const welcome = () => EVENT ? (later ? eventWelcome() : eventStart()) : `<div class="card hero"><h2>Bienvenue</h2><p>Un plan d’entraînement vélo ou trail, jusqu’au jour de votre course.</p></div>
  <div class="card"><h2>En 3 étapes</h2><ol class="steps"><li><b>Votre objectif</b><span class="muted">Date, distance, dénivelé et jours libres.</span></li><li><b>Vos sorties Strava ou Garmin</b><span class="muted">Facultatif : le plan part alors de votre niveau.</span></li><li><b>Vos séances</b><span class="muted">Dites si vous les avez faites, ou déplacez-les.</span></li></ol>
  <button class="primary" data-go="objectif">Commencer</button><button data-act="example">Voir un exemple</button></div>`;

function formCard(v) {
  const r = readinessOf(v), pct = r.ratio ? Math.round(r.ratio * 100) : 0;
  const [word, text] = {
    charge: ['Chargé', `Cette semaine représente ${pct} % de votre charge habituelle. Récupérez.`],
    frais: ['Frais', `Cette semaine représente ${pct} % de votre charge habituelle. Vous avez de la marge.`],
    equilibre: ['Équilibré', `Cette semaine représente ${pct} % de votre charge habituelle.`],
    perime: ['À actualiser', `Votre dernière sortie importée date du ${r.last ? date(r.last) : ''}. Ajoutez des sorties récentes.`],
    inconnu: ['Pas encore connue', 'Il faut environ trois semaines de sorties importées.'],
  }[r.state];
  return `<div class="card state s-${r.state}"><span class="muted">Forme</span><h2>${word}</h2><p class="muted">${text} C’est un repère, pas un avis médical.</p></div>`;
}

const TIPS = [
  ['Allure', `${GUIDE.lo} à ${GUIDE.hi} min par boucle, marche comprise. Partez bien plus lentement que ce que vous pensez.`],
  ['Pause', 'Toujours la même routine : boire, manger, soigner les pieds, s’asseoir. Revenez au départ 2 min avant l’heure.'],
  ['Manger et boire', '150 à 250 kcal et environ 500 ml par heure, dès la première boucle. Rien de nouveau le jour J.'],
  ['Affaires', 'Chaise, couverture, chaussettes et vêtements secs, crème anti-frottements, lampe frontale. Fin février, il peut faire très froid.'],
  ['S’arrêter', 'Douleur qui change votre foulée, malaise, vertiges ou frissons : arrêtez-vous et prévenez quelqu’un.'],
];
const tipsCard = () => `<details class="card" data-key="tips" ${openKey === 'tips' ? 'open' : ''}><summary>Conseils backyard</summary><div class="detail">${TIPS.map(([t, x]) => `<p><b>${t}.</b> ${x}</p>`).join('')}</div></details>`;

function jour() {
  const v = view(), t = today(), g = v.goal;
  if (isNew() && !isDemo()) return welcome();
  const mine = Boolean(EVENT && g && g.sport === 'backyard' && g.date === EVENT.date); // l'objectif est l'événement
  let h = EVENT ? eventCard(mine ? `Votre objectif : ${C.loops(g.loops)}, soit ${num(g.km)} km.` : LOOP_LINE) : '';
  if (mine && !window.claude) h += '<button data-act="share">Partager ma Backyard</button>'; // sur claude.ai, le lien ne mènerait pas ici
  if (!g) h += `<div class="card"><h2>Définissez votre objectif</h2><p>Course ou défi, date, distance et dénivelé : le plan se construit ensuite.</p><button class="primary" data-go="objectif">Définir mon objectif</button></div>`;
  else {
    const left = C.diff(t, g.date);
    const plan = left > 0 ? planOf(v) : null;
    if (!mine) h += `<div class="card hero"><span class="muted">${esc(g.name || 'Mon objectif')} · ${date(g.date, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
      <div class="big">${left > 0 ? 'J-' + left : left === 0 ? 'Jour J' : 'Terminé'}</div>
      <span>${g.sport === 'backyard' ? `${C.loops(g.loops)} de ${num(LOOP)} km · ${num(g.km)} km · une boucle par heure` : `${num(g.km)} km · ${num(g.ascent)} m D+${plan?.raceHours ? ` · environ ${dur(plan.raceHours * 60)} (estimation grossière)` : ''}`}</span></div>`;
    if (left === 0) h += `<div class="card"><h2>C’est aujourd’hui</h2><p>Partez prudemment, mangez et buvez tôt. Bonne course.</p></div>`;
    else if (left < 0) h += mine && eventState().state === 'running' ? '' : `<div class="card"><p>Cet objectif est passé.</p><button class="primary" data-go="objectif">Choisir le prochain</button></div>`;
    else if (plan.error) h += `<div class="note">${esc(plan.error)}</div>`;
    else {
      const all = plan.weeks.flatMap(w => w.sessions), tomorrow = C.addDays(t, 1), on = d => all.filter(x => x.date === d);
      const rest = (title, text) => `<div class="card rest"><span class="muted">${title}</span><h2>Repos</h2><p>${text}</p></div>`;
      const done = v.acts.filter(a => a.date === t), now = on(t), next2 = `Demain, ${day(tomorrow)}`;
      if (done.length) h += `<div class="card"><span class="muted">Fait aujourd’hui</span><h2>${done.map(a => `${sportName[a.sport]} ${dur(a.min)}`).join(', ')}</h2></div>`;
      h += now.map(s => sessionCard(s, 'Séance du jour', v, g.date)).join('') || (done.length ? '' : rest('Aujourd’hui', 'La récupération fait partie du plan.'));
      if (!done.length && now.some(s => !s.status && (s.kind === 'intense' || s.kind === 'longue')) && readinessOf(v).state === 'charge') h += `<div class="note">Vous avez beaucoup chargé ces 7 jours. Remplacez la séance par 40 min faciles, ou reposez-vous.</div>`;
      h += on(tomorrow).map(s => sessionCard(s, next2, v, g.date)).join('') || rest(next2, 'Rien de prévu.');
      const wk = plan.weeks[plan.current], doneH = C.weekDone(wk.sessions, v.acts, wk.start, g.start);
      if (wk.hours) h += `<div class="card"><div class="row"><span class="muted">Cette semaine</span><b>${dur(doneH * 60)} sur ${dur(wk.hours * 60)}</b></div><div class="bar" role="img" aria-label="Avancement de la semaine"><i style="width:${Math.min(100, doneH / (wk.hours || 1) * 100)}%"></i></div></div>`;
      if (v.acts.length) h += formCard(v);
      const next = all.filter(x => x.date > tomorrow && x.status !== 'annulee').slice(0, 3);
      h += `<div class="card"><h2>Les jours suivants</h2><ul class="plain">${next.map(x => `<li class="row ${x.sport}"><span><i class="dot"></i>${date(x.date, { weekday: 'short', day: 'numeric' })} · ${esc(x.title)}</span><span class="muted">${dur(x.min)}</span></li>`).join('')}</ul></div>`;
      if (g.sport === 'backyard') h += tipsCard();
      h += plan.warnings.map(w => `<div class="note">${esc(w)}</div>`).join('');
      return h;
    }
  }
  return h + (v.acts.length ? formCard(v) : '');
}

function semaine() {
  const v = view(), plan = planOf(v);
  if (!plan || plan.error) return [`<div class="card"><p>${esc(plan?.error || 'Le plan apparaît dès que votre objectif est défini.')}</p><button class="primary" data-go="objectif">Régler mon objectif</button></div>`];
  const last = plan.weeks.length - 1;
  const i = Math.max(0, Math.min(last, weekSel ?? plan.current)), w = plan.weeks[i], t = today();
  let h = `<div class="card"><div class="row nowrap"><button data-week="${i - 1}" ${i ? '' : 'disabled'} aria-label="Semaine précédente">‹</button><div style="text-align:center"><h2>Semaine ${i + 1} sur ${last + 1}</h2><span class="muted">${w.phase} · ${num(w.hours)} h${i === plan.current ? ' · en cours' : ''}</span></div><button data-week="${i + 1}" ${i < last ? '' : 'disabled'} aria-label="Semaine suivante">›</button></div>`;
  for (let k = 0; k < 7; k++) {
    const d = C.addDays(w.start, k);
    const planned = w.sessions.filter(s => s.date === d).map(s => {
      const st = statusOf(s, v), key = 's:' + (s.key || s.date);
      return `<details class="plan k-${s.kind} ${s.sport} ${st}" data-key="${esc(key)}" ${openKey === key ? 'open' : ''}><summary><b><i class="dot"></i>${esc(s.title)}</b><span class="muted">${dur(s.min)} · ${kindName[s.kind].toLowerCase()}</span>${tags(s, st)}</summary><div class="detail"><p class="muted">${esc(s.detail)}</p>${actions(s, v, v.goal.date, false)}</div></details>`;
    }).join('');
    const done = v.acts.filter(a => a.date === d).map(a => `<p class="muted">✓ Fait : ${sportName[a.sport]}, ${dur(a.min)}${a.km ? `, ${num(a.km)} km` : ''}</p>`).join('');
    h += `<div class="day${d === t ? ' today' : ''}"><div class="d">${date(d, { weekday: 'short' })}<b>${+d.slice(8)}</b></div><div class="stack">${planned || '<span class="muted">Repos</span>'}${done}</div></div>`;
  }
  h += `</div><div class="card"><h2>Vue d’ensemble</h2><div class="chart" id="c-plan"></div><div class="legend">${[...new Set(plan.weeks.map(x => x.phase))].map(p => `<span><i class="dot" style="--c:${phaseColor[p]}"></i>${p}</span>`).join('')}</div><p class="muted">Heures par semaine. Touchez une barre pour ouvrir la semaine.</p></div>`;
  if (!isDemo() && plan.current > 0) h += `<button data-act="restart">Recalculer le plan à partir d’aujourd’hui</button>`;
  return [h, () => chart(document.getElementById('c-plan'), { labels: plan.weeks.map(x => date(x.start)), series: [{ name: 'prévu', color: 'var(--accent)', colors: plan.weeks.map(x => phaseColor[x.phase]), values: plan.weeks.map(x => x.hours) }], fmt: x => num(x) + ' h', sel: i, onPick: j => { weekSel = j; render(); scrollTo(0, 0); } })];
}

function progres() {
  const v = view(), t = today();
  if (!v.acts.length) return [`<div class="card"><h2>Pas encore de sorties</h2><p>Ajoutez vos sorties Strava ou Garmin pour voir vos graphiques.</p><button class="primary" data-go="sorties">Importer mes sorties</button></div>`];
  const sports = filter === 'tous' ? ['velo', 'course', 'autre'] : [filter];
  const weeks = C.weekly(v.acts, t, 12), recent = v.acts.filter(a => sports.includes(a.sport) && C.diff(a.date, t) >= 0 && C.diff(a.date, t) < 28);
  const sum = k => recent.reduce((s, a) => s + a[k], 0);
  const used = sports.filter(s => weeks.some(w => w[s].min));
  const series = (key, div) => (used.length ? used : sports.slice(0, 1)).map(s => ({ name: sportName[s], color: `var(--${s})`, values: weeks.map(w => Math.round(w[s][key] / div * 10) / 10) }));
  const hrMax = C.hrMaxOf(v.profile, v.acts), loads = new Map();
  for (const a of v.acts) loads.set(a.date, (loads.get(a.date) || 0) + C.load(a, hrMax));
  const days = Array.from({ length: 56 }, (_, i) => C.addDays(t, i - 55));
  const avg = (d, n) => { let s = 0; for (let i = 0; i < n; i++) s += loads.get(C.addDays(d, -i)) || 0; return Math.round(s / n); };
  const lg = used.length > 1 ? legend(used.map(s => [s, sportName[s]])) : '';
  let h = `<div class="seg">${[['tous', 'Tous'], ['velo', 'Vélo'], ['course', 'Course et trail']].map(([k, l]) => `<button data-filter="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}</div>
    <p class="muted">Les 4 dernières semaines</p>
    <div class="tiles"><div><b>${num(Math.round(sum('min') / 6) / 10)}</b><span class="muted">heures</span></div><div><b>${num(Math.round(sum('km')))}</b><span class="muted">km</span></div><div><b>${num(Math.round(sum('ascent')))}</b><span class="muted">m D+</span></div></div>
    <div class="card"><h2>Heures par semaine</h2>${lg}<div class="chart" id="c-h"></div></div>
    <div class="card"><h2>Dénivelé par semaine (m)</h2>${lg}<div class="chart" id="c-d"></div></div>
    <div class="card"><h2>Charge, tous sports</h2>${legend([['course', '7 derniers jours'], ['velo', '28 derniers jours']])}<div class="chart" id="c-l"></div><p class="muted">Points par jour, calculés avec la durée et votre effort ressenti (à défaut, la fréquence cardiaque). Quand la courbe des 7 jours dépasse nettement celle des 28 jours, levez le pied.</p></div>`;
  if (v.vo2.length > 1) h += `<div class="card"><h2>VO2max saisie</h2><div class="chart" id="c-v"></div></div>`;
  else h += `<div class="card"><h2>VO2max saisie</h2><p class="muted">La courbe apparaît à partir de deux valeurs saisies à des dates différentes.</p></div>`;
  h += `<details class="card"><summary>Voir les chiffres</summary><table><tr><th>Semaine du</th><th>Heures</th><th>km</th><th>D+</th></tr>${[...weeks].reverse().map(w => { const s = k => sports.reduce((n, x) => n + w[x][k], 0); return `<tr><td>${date(w.start)}</td><td>${num(s('min') / 60)}</td><td>${num(Math.round(s('km')))}</td><td>${num(Math.round(s('ascent')))}</td></tr>`; }).join('')}</table></details>`;
  return [h, () => {
    const labels = weeks.map(w => date(w.start)), el = id => document.getElementById(id);
    chart(el('c-h'), { labels, series: series('min', 60), fmt: x => num(x) + ' h' });
    chart(el('c-d'), { labels, series: series('ascent', 1), fmt: x => num(x) + ' m' });
    chart(el('c-l'), { type: 'line', labels: days.map(d => date(d)), series: [{ name: '7 jours', color: 'var(--course)', values: days.map(d => avg(d, 7)) }, { name: '28 jours', color: 'var(--velo)', values: days.map(d => avg(d, 28)) }] });
    if (v.vo2.length > 1) chart(el('c-v'), { type: 'line', labels: v.vo2.map(x => date(x[0])), series: [{ name: 'VO2max', color: 'var(--accent)', values: v.vo2.map(x => x[1]) }] });
  }];
}

function trackView(tr) {
  const W = 300, H = 90, lo = Math.min(...tr.profile.map(p => p[1])), hi = Math.max(...tr.profile.map(p => p[1])), km = tr.profile.at(-1)?.[0] || 1;
  const line = tr.profile.map(p => `${p[0] / km * W},${H - 4 - (p[1] - lo) / Math.max(50, hi - lo) * (H - 10)}`).join(' ');
  const profile = tr.profile.length > 1 ? `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Profil altimétrique"><polygon points="0,${H} ${line} ${W},${H}" style="fill:var(--accent);opacity:.18"/><polyline points="${line}" style="fill:none;stroke:var(--accent);stroke-width:2"/></svg><div class="row muted"><span>Altitude de ${Math.round(lo)} à ${Math.round(hi)} m</span><span>${num(tr.km)} km</span></div></div>` : '';
  return `${profile}<svg viewBox="-0.05 -0.05 1.1 1.1" style="width:100%;height:160px" role="img" aria-label="Forme du tracé"><polyline points="${tr.trace.map(p => p.join(',')).join(' ')}" style="fill:none;stroke:var(--accent);stroke-width:2;vector-effect:non-scaling-stroke"/></svg>`;
}
const trackCard = tr => `<div class="card"><div class="row"><h2>${esc(tr.name)}</h2><button data-del="${esc(tr.key)}">Retirer</button></div><p class="muted">${num(tr.km)} km · ${num(tr.ascent)} m D+${tr.date ? ' · ' + date(tr.date) : ''}</p>${trackView(tr)}</div>`;

function activityRow(a, details) {
  const head = `<span class="row"><b><i class="dot"></i>${esc(a.title || sportName[a.sport])}</b><span class="muted">${date(a.date, { weekday: 'short', day: 'numeric', month: 'short' })}</span></span><span class="muted">${dur(a.min)}${a.km ? ` · ${num(a.km)} km` : ''}${a.ascent ? ` · ${num(a.ascent)} m D+` : ''}${a.hr ? ` · ${esc(a.hr)} bpm` : ''}</span>`;
  const key = C.actKey(a), tr = details.get(key);
  const edit = isDemo() || !canSave ? '' : `<label>Effort ressenti<select data-rpe="${esc(key)}"><option value="">Non noté</option>${['Très facile', 'Facile', 'Facile', 'Modéré', 'Modéré', 'Soutenu', 'Soutenu', 'Dur', 'Très dur', 'Maximal'].map((w, i) => `<option value="${i + 1}" ${a.rpe === i + 1 ? 'selected' : ''}>${i + 1}, ${w.toLowerCase()}</option>`).join('')}</select></label>
    <button data-rm="${esc(key)}">${confirmRm === key ? 'Toucher encore pour supprimer' : 'Supprimer cette sortie'}</button>`;
  return `<li class="${a.sport}">${tr || edit ? `<details data-key="${esc(key)}" ${openKey === key ? 'open' : ''}><summary>${head}</summary><div class="detail">${tr ? trackView(tr) : ''}${edit}</div></details>` : head}</li>`;
}

const manualForm = () => `<form class="card" id="manual"><h2>Ajouter une sortie à la main</h2>
  <div class="grid2"><label>Date<input id="m-date" type="date" required max="${today()}" value="${esc(draft['m-date'] ?? today())}"></label>
  <label>Sport<select id="m-sport">${[['course', 'Course ou marche'], ['velo', 'Vélo'], ['autre', 'Autre']].map(([k, l]) => `<option value="${k}" ${draft['m-sport'] === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
  <div class="grid2"><label>Durée (min)<input id="m-min" type="number" inputmode="numeric" min="1" max="2880" step="1" required value="${esc(draft['m-min'] ?? '')}"></label>
  <label>Distance (km)<input id="m-km" type="number" inputmode="decimal" step="any" min="0" max="1000" value="${esc(draft['m-km'] ?? '')}"></label></div>
  <button class="primary">Ajouter la sortie</button></form>`;

function sorties() {
  const v = view();
  let h = `<div class="card"><h2>Ajouter mes sorties</h2>
    <label class="btn primary">Importer des fichiers<input id="f-data" type="file" multiple ${canSave ? '' : 'disabled'}></label>
    <p class="muted">Strava ou Garmin, tout d’un coup : un ZIP, ou plusieurs fichiers CSV, GPX et FIT.</p>
    <details><summary>Exporter depuis Strava</summary><p class="muted">Sur le site strava.com (pas l’appli) : Paramètres, Mon compte, puis « Commencer » sous « Télécharger votre compte », et demandez l’archive. Ne touchez pas à la suppression du compte, juste à côté. Strava envoie un ZIP par e-mail : importez-le tel quel.<br>Pour une seule activité : ouvrez-la sur le site, puis « Exporter GPX ».</p></details>
    <details><summary>Exporter depuis Garmin</summary><p class="muted">Sur la page <a href="https://www.garmin.com/en-US/account/datamanagement/">gestion des données Garmin</a>, demandez l’export de vos données. Garmin envoie un ZIP par e-mail sous quelques jours : importez-le tel quel.<br>Pour une seule activité : sur Garmin Connect, roue dentée, puis Exporter l’original.</p></details></div>`;
  if (!isDemo() && canSave) h += manualForm();
  h += v.tracks.filter(t => !t.act).map(trackCard).join('');
  const list = [...v.acts].reverse(), details = new Map(v.tracks.filter(t => t.act).map(t => [t.act, t]));
  h += `<div class="card"><h2>Sorties (${list.length})</h2>${list.length ? '<p class="muted">Touchez une sortie pour son tracé, votre effort ressenti ou la supprimer.</p>' : ''}${list.length ? `<ul class="plain">${list.slice(0, shown).map(a => activityRow(a, details)).join('')}</ul>` : '<p class="muted">Aucune sortie pour le moment.</p>'}${list.length > shown ? '<button data-act="more">Voir plus</button>' : ''}</div>`;
  return h;
}

function objectif() {
  const g = data.goal || {}, p = data.profile || {};
  const val = (id, v) => esc(draft[id] ?? v ?? '');
  const opt = (id, v, list) => list.map(([k, l]) => `<option value="${k}" ${String(draft[id] ?? v) === String(k) ? 'selected' : ''}>${l}</option>`).join('');
  const off = canSave ? '' : 'disabled';
  const chosen = g.weekdays || { 3: [1, 3, 6], 4: [1, 3, 5, 6], 5: [1, 2, 3, 5, 6], 6: [1, 2, 3, 4, 5, 6] }[g.days || 4];
  const names = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
  const sport = draft.sport ?? g.sport ?? EVENT?.sport ?? 'trail', backyard = sport === 'backyard';
  const preset = backyard && EVENT && g.sport !== 'backyard' ? EVENT : g;
  // Sans sortie récente, le plan s’appuie sur ces réponses.
  const unknown = !data.acts.some(a => C.diff(a.date, today()) < 28);
  const pick = (id, label, v, list) => `<label>${label}<select id="${id}" required><option value="">Choisir</option>${opt(id, v ?? '', list)}</select></label>`;
  const level = !unknown ? '' : (sport === 'velo' ? '' : pick('longest', 'Votre plus longue course récente, marche comprise', p.longest, [[0, 'Je ne cours pas encore'], [20, 'Environ 20 min'], [40, 'Environ 40 min'], [60, 'Environ 1 h'], [90, 'Environ 1 h 30'], [120, 'Environ 2 h'], [180, '3 h ou plus']]))
    + pick('weekly', 'Sport par semaine en ce moment', p.weekly, [[0, 'Rien pour le moment'], [1, 'Environ 1 h'], [2, 'Environ 2 h'], [3, 'Environ 3 h'], [5, 'Environ 5 h'], [7, '7 h ou plus']])
    + '<p class="muted">Vous avez Strava ou Garmin ? <button type="button" data-go="sorties">Importer mes sorties</button></p>';
  const size = backyard ? pick('loops', 'Nombre de boucles visé', g.loops, C.LOOP_CHOICES.map(n => [n, `${C.loops(n)}, ${num(Math.round(n * LOOP))} km`]))
    + `<p class="muted">${LOOP_LINE} Pour une première fois, 3 ou 4 boucles sont déjà une belle réussite.</p>`
    : `<div class="grid2"><label>Distance (km)<input id="km" type="number" inputmode="decimal" step="any" min="1" max="1000" required value="${val('km', g.km)}"></label>
    <label>Dénivelé (m D+)<input id="ascent" type="number" inputmode="numeric" step="any" min="0" max="30000" required value="${val('ascent', g.ascent)}"></label></div>`;
  const count = names.map((n, i) => ({ i, n: data.acts.filter(a => (new Date(a.date + 'T00:00Z').getUTCDay() + 6) % 7 === i && C.diff(a.date, today()) < 56).length }));
  const usual = count.filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, 3).sort((a, b) => a.i - b.i).map(x => names[x.i]);
  const hint = data.vo2Hint ? `<p class="muted">Vos fichiers Garmin indiquent environ <b>${num(data.vo2Hint.value)}</b> (champ non officiel : comparez avec votre montre). <button type="button" data-act="usevo2" ${off}>Utiliser cette valeur</button></p>` : '';
  return `<form class="card" id="goal"><h2>1. Mon objectif</h2>
    <label>Discipline<select id="sport">${opt('sport', sport, [['backyard', 'Backyard'], ['trail', 'Trail'], ['velo', 'Vélo']])}</select></label>
    <label>Nom<input id="name" maxlength="60" placeholder="Nom de la course ou du défi" value="${val('name', preset.name)}"></label>
    <label>Date<input id="date" type="date" required min="${C.addDays(today(), 1)}" value="${val('date', preset.date)}"></label>
    ${size}${level}
    <fieldset><legend>Jours d’entraînement (3 à 6)</legend><div class="wd">${names.map((n, i) => `<label><input type="checkbox" id="wd${i}" aria-label="${n}" ${(draft['wd' + i] ?? chosen.includes(i)) ? 'checked' : ''}><span>${n.slice(0, 3)}</span></label>`).join('')}</div></fieldset>
    <p class="muted">La sortie longue tombe sur le dernier jour coché.${usual.length ? ` Vous sortez surtout le ${usual.join(', le ')}.` : ''}</p>
    <button class="primary" ${off}>${g.date ? 'Mettre à jour mon plan' : backyard ? 'Créer ma Backyard' : 'Créer mon plan'}</button></form>
    <form class="card" id="profile"><h2>2. Mon profil (facultatif)</h2>
    <div class="grid2"><label>VO2max<input id="vo2max" type="number" inputmode="decimal" step="any" min="20" max="95" value="${val('vo2max', p.vo2max)}"></label>
    <label>FC max (facultatif)<input id="hrMax" type="number" inputmode="numeric" min="120" max="230" value="${val('hrMax', p.hrMax)}"></label></div>
    <p class="muted">Votre montre ou Garmin Connect affichent la VO2max. Elle sert à calculer les allures et le temps estimé.</p>
    ${hint}<button class="primary" ${off}>Enregistrer</button></form>
    <div class="card"><h2>3. Mes données</h2><p class="muted">Aucune synchronisation automatique avec Strava ou Garmin : importez un nouvel export pour mettre à jour.</p>
    ${window.COACH_LOCAL ? '<p class="muted">Vos données restent dans ce navigateur, sur cet appareil. Effacer les données du navigateur les supprime.</p>' : ''}
    ${window.claude ? '' : `<button data-act="backup">Télécharger une sauvegarde</button><p class="muted">Vos données restent sur ce téléphone. Pour les restaurer, importez ce fichier depuis l’onglet Sorties.</p>`}
    <button data-act="erase" ${off}>${confirmErase ? 'Toucher encore pour tout effacer' : 'Effacer toutes mes données'}</button></div>`;
}

const screens = { jour, semaine, progres, sorties, objectif };
const titles = { jour: ['Aujourd’hui'], semaine: ['Planning', 'Vos séances, semaine par semaine'], progres: ['Progrès', 'Ce que vous avez fait'], sorties: ['Sorties', 'Vos activités et vos imports'], objectif: ['Objectif', 'Votre course, vos jours, vos réglages'] };
function render() {
  if (!store) return;
  document.body.dataset.tab = tab;
  let out = screens[tab]();
  if (typeof out === 'string') out = [out];
  const banner = (isDemo() && tab !== 'objectif' ? `<div class="note"><b>Exemple inventé.</b> Rien ici n’est à vous. <button data-act="noexample">Quitter l’exemple</button></div>` : '') + (notice ? `<div class="note" role="alert">${esc(notice)}</div>` : '');
  const [title, sub] = titles[tab];
  const long = date(today(), { weekday: 'long', day: 'numeric', month: 'long' });
  document.getElementById('title').textContent = title;
  document.getElementById('subtitle').textContent = sub || long[0].toUpperCase() + long.slice(1);
  main.innerHTML = banner + out[0];
  out[1]?.();
  document.querySelectorAll('nav button').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
}
const go = t => { tab = t; notice = canSave ? '' : notice; confirmErase = false; draft = {}; render(); scrollTo(0, 0); };

/* ---------- Actions ---------- */
let toastTimer;
function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}
function setMark(key, change, message) {
  const marks = { ...data.marks }, m = { ...marks[key], ...change };
  for (const p of ['to', 'status']) if (!m[p]) delete m[p];
  if (Object.keys(m).length) marks[key] = m; else delete marks[key];
  data.marks = marks; save(); render(); toast(message);
}
// Le lien mène à une page de présentation (partage/N), créée par scripts/build.mjs.
async function share() {
  const g = data.goal, url = new URL(`partage/${g.loops}?j=${g.days}`, location.href).href;
  try {
    if (navigator.share) await navigator.share({ title: 'Ma Backyard', text: `Ma Backyard : ${C.loops(g.loops)}, ${num(g.km)} km`, url });
    else { await navigator.clipboard.writeText(url); toast('Lien copié.'); }
  } catch (e) { if (e.name !== 'AbortError') toast(url); }
}
document.querySelector('nav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { weekSel = null; go(b.dataset.tab); } });
main.addEventListener('click', e => {
  const sum = e.target.closest('summary');
  if (sum?.parentElement.dataset.key) { const el = sum.parentElement; openKey = el.open ? null : el.dataset.key; confirmRm = null; }
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.go) go(d.go);
  else if (d.act === 'later') { later = true; render(); scrollTo(0, 0); }
  else if (d.act === 'share') share();
  else if (d.week) { weekSel = +d.week; render(); }
  else if (d.mark !== undefined) setMark(d.s, { status: d.mark }, { faite: 'Séance notée faite.', pasfaite: 'Séance notée pas faite.', annulee: 'Séance annulée.', '': 'C’est revenu comme avant.' }[d.mark]);
  else if (d.act === 'example') { example = true; render(); scrollTo(0, 0); }
  else if (d.act === 'noexample') { example = false; tab = 'jour'; render(); scrollTo(0, 0); }
  else if (d.filter) { filter = d.filter; render(); }
  else if (d.act === 'more') { shown += 50; render(); }
  else if (d.act === 'restart') { data.goal = { ...data.goal, start: today() }; weekSel = null; save(); render(); }
  else if (d.del) { data.tracks = data.tracks.filter(t => String(t.key) !== d.del); save(); render(); }
  else if (d.rm) {
    if (confirmRm !== d.rm) confirmRm = d.rm;
    else { C.remove(data, d.rm); confirmRm = openKey = null; save(); }
    render();
  }
  else if (d.act === 'usevo2') {
    const value = data.vo2Hint.value;
    data.profile = { ...data.profile, vo2max: value };
    data.vo2 = [...data.vo2.filter(x => x[0] !== today()), [today(), value]];
    delete draft.vo2max; save(); notice = 'VO2max enregistrée.'; render(); scrollTo(0, 0);
  }
  else if (d.act === 'backup') {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([C.backup(data)], { type: 'application/json' }));
    link.download = `coach-sauvegarde-${today()}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  else if (d.act === 'erase') {
    if (!confirmErase) confirmErase = true;
    else { data = empty(); confirmErase = false; notice = 'Vos données sont effacées.'; save(); }
    render();
  }
});
main.addEventListener('input', e => { if (e.target.form) draft[e.target.id] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; });
main.addEventListener('submit', e => {
  e.preventDefault();
  if (!canSave) return;
  const f = e.target, v = id => f.querySelector('#' + id).value.trim();
  if (f.id === 'manual') {
    const sport = v('m-sport'), min = Math.round(+v('m-min'));
    const before = data.acts.length;
    data.acts = C.merge(data.acts, [{ date: v('m-date'), time: '', sport, title: { course: 'Course', velo: 'Vélo', autre: 'Autre' }[sport], min, km: sport === 'autre' ? 0 : +v('m-km') || 0, ascent: 0, hr: null, hrMax: null }]);
    for (const k of Object.keys(draft)) if (k.startsWith('m-')) delete draft[k];
    save(); render(); toast(data.acts.length > before ? 'Sortie ajoutée.' : 'Cette sortie est déjà enregistrée.');
  } else if (f.id === 'goal') {
    const weekdays = [0, 1, 2, 3, 4, 5, 6].filter(i => f.querySelector('#wd' + i).checked);
    if (weekdays.length < 3 || weekdays.length > 6) { notice = 'Cochez entre 3 et 6 jours d’entraînement.'; render(); scrollTo(0, 0); return; }
    const sport = v('sport'), loops = sport === 'backyard' ? +v('loops') : 0;
    const size = loops ? { loops, km: loops * LOOP, ascent: 0 } : { km: +v('km'), ascent: +v('ascent') };
    const goal = { sport, name: v('name'), date: v('date'), ...size, days: weekdays.length, weekdays };
    const profile = { ...data.profile };
    for (const id of ['longest', 'weekly']) if (f.querySelector('#' + id)) profile[id] = +v(id);
    goal.start = C.goalStart(data.goal, goal, today());
    try { C.buildPlan(goal, profile, data.acts, today()); } catch (err) { notice = err.message; render(); scrollTo(0, 0); return; }
    if (data.goal && goal.start !== data.goal.start) data.marks = {}; // nouvel objectif : les anciens reports ne valent plus
    data.goal = goal; data.profile = profile; save(); weekSel = null; go('jour');
  } else {
    const vo2max = v('vo2max') ? +v('vo2max') : null;
    data.profile = { ...data.profile, vo2max, hrMax: v('hrMax') ? +v('hrMax') : null };
    if (vo2max) data.vo2 = [...data.vo2.filter(x => x[0] !== today()), [today(), vo2max]];
    save(); draft = {}; notice = 'Profil enregistré.'; render(); scrollTo(0, 0);
  }
});
main.addEventListener('change', async e => {
  const input = e.target;
  if (input.id === 'sport') { draft.sport = input.value; render(); return; }
  if (input.dataset.move) {
    const key = input.dataset.move, to = input.value;
    if (to) setMark(key, { to: to === key.split('|')[0] ? '' : to, status: '' }, `Séance déplacée au ${day(to)}`);
    return;
  }
  if (input.dataset.rpe) {
    const a = data.acts.find(x => C.actKey(x) === input.dataset.rpe);
    if (a) { if (input.value) a.rpe = +input.value; else delete a.rpe; save(); render(); }
    return;
  }
  if (input.type !== 'file' || !canSave || busy) return;
  const files = [...input.files], messages = [];
  let added = 0, read = 0, skipped = 0;
  const importBudget = { entries: 0, expandedBytes: 0 };
  busy = true; input.disabled = true;
  for (const file of files) {
    const archive = /\.(zip|gz)$/i.test(file.name);
    const maxSize = (archive ? 100 : 50) * 1024 * 1024;
    if (file.size > maxSize) {
      messages.push(file.name + ' : fichier trop volumineux (' + (archive ? '100' : '50') + ' Mo maximum).');
      continue;
    }
    try {
      for await (const { name, bytes } of C.expand(file.name, new Uint8Array(await file.arrayBuffer()), window.JSZip, importBudget)) {
        if (++read % 10 === 0) { sync.textContent = `Lecture : ${read} fichiers…`; await new Promise(r => setTimeout(r)); }
        const before = data.acts.length;
        try {
      if (C.isFit(bytes)) {
        C.addFit(data, C.parseFit(bytes));
        added += data.acts.length - before;
        continue;
      }
      const text = new TextDecoder().decode(bytes), saved = C.restore(text);
      if (saved) { data = { ...empty(), ...saved }; messages.push('Sauvegarde restaurée.'); }
      else if (/<gpx[\s>]/.test(text)) {
        const { activity, ...track } = C.parseGpx(text), label = name.replace(/\.gpx$/i, '');
        if (activity) { // sortie enregistrée
          C.addFit(data, { activity: { ...activity, title: activity.title || label }, track });
          added += data.acts.length - before;
        } else { // parcours sans horaires
          if (data.tracks.filter(t => !t.act).length >= 20) throw new Error('Limite de 20 tracés : retirez-en un.');
          data.tracks.push({ ...track, key: Date.now() + data.tracks.length, name: label });
          messages.push(`Tracé ajouté : ${name}`);
        }
      } else {
        data.acts = C.merge(data.acts, C.parseStravaCsv(text) || C.parseGarminCsv(text));
        added += data.acts.length - before;
      }
        } catch (err) {
          if (name === file.name) throw err;
          skipped++; // dans un ZIP : sommeil, pas quotidiens et autres fichiers sans activité
        }
      }
    } catch (err) { messages.push(`${file.name} : ${err.message}`); }
  }
  busy = false; sync.textContent = store.where;
  notice = [`${added} sortie(s) ajoutée(s), ${data.acts.length} au total.${skipped ? ` ${skipped} fichier(s) sans activité ignoré(s).` : ''}`, ...messages.slice(0, 5)].join(' ');
  if (added && !data.goal) notice += ' Créez maintenant votre plan dans l’onglet Objectif.';
  save(); render(); scrollTo(0, 0);
});

let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; render(); } });
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !canSave || pending || busy || tab === 'objectif') return;
  try { data = await store.load(); render(); } catch {}
});

const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ tab, draft }));
async function start(saved) {
  if (saved?.tab) { tab = saved.tab; draft = saved.draft || {}; }
  if (EVENT) document.querySelector('.brand').textContent = EVENT.name;
  store = await openStore();
  if (!window.claude) navigator.storage?.persist?.().catch(() => {});
  try {
    data = await store.load(); canSave = true; sync.textContent = store.where;
    // L'événement a changé de date : un objectif enregistré avec l'ancienne suit.
    if (EVENT && data.goal?.sport === 'backyard' && data.goal.date === EVENT.formerDate) { data.goal = { ...data.goal, name: EVENT.name, date: EVENT.date }; data.marks = {}; save(); }
    // Et sa distance, si la longueur de la boucle a changé.
    if (EVENT && data.goal?.sport === 'backyard' && Math.abs(data.goal.km - data.goal.loops * LOOP) > 0.01) { data.goal = { ...data.goal, km: data.goal.loops * LOOP }; save(); }
  }
  catch { sync.textContent = 'Lecture impossible'; notice = 'Impossible de lire vos données sauvegardées. Rien ne sera modifié. Rouvrez la page quand le réseau revient.'; }
  render();
}
hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
})();
