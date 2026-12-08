// Lot 5 : bulle pense-bête, calculatrice et rappels vers l'app Calendrier.
import { batch } from './db.js';
import {
  state, $, esc, uid, aujourdhui, ajouterJours, ecartJours, deCle, dateCourte, dateMoyenne, dateLongue, toast, openDialog,
  ICON, rafraichir, pluriel, duree, PRIORITES, joursDepuis, memeJour,
} from './commun.js';
import { aFaireAujourdhui, consigneClaude } from './cartes.js';
import { saveFile } from './backup.js';

/* ---------- Ce qu'il ne faut pas oublier ---------- */
export function sauvegardeDuJour() { return !!state.lastBackupAt && memeJour(new Date(state.lastBackupAt), new Date()); }
export function completeConseillee() {
  if (!state.tasks.some((t) => (t.attachments || []).some((a) => a.type === 'file'))) return false;
  const j = joursDepuis(state.lastFullBackupAt);
  return j === null || j >= 7;
}

export function rappels() {
  const k = aujourdhui();
  const liste = [];
  if (state.chrono) {
    const t = state.tasks.find((x) => x.id === state.chrono.taskId);
    liste.push({ texte: `Chronomètre ${state.chrono.startedAt ? 'en cours' : 'en pause'} : « ${t ? t.title : 'tâche'} »`, href: `#/jour/${k}` });
  }
  const retard = state.tasks.filter((t) => !t.done && t.date && t.date < k);
  if (retard.length) liste.push({ texte: `${pluriel(retard.length, 'tâche')} en retard à reprogrammer`, href: '#/taches', fort: true });
  const duJour = state.tasks.filter((t) => !t.done && t.date === k);
  if (duJour.length) liste.push({ texte: `${pluriel(duJour.length, 'tâche')} prévue${duJour.length > 1 ? 's' : ''} aujourd\u2019hui`, href: `#/jour/${k}` });
  const j = aFaireAujourdhui();
  if (j.numeriques.length) liste.push({ texte: `${pluriel(j.numeriques.length, 'flashcard')} à réviser`, href: '#/revision' });
  const papier = new Map();
  j.papier.forEach((c) => { papier.set(c.deckId, [...(papier.get(c.deckId) || []), c.paperNumber]); });
  papier.forEach((nums, deckId) => {
    const d = state.decks.find((x) => x.id === deckId);
    liste.push({ texte: `Cartes papier « ${d ? d.name : ''} » : n° ${nums.sort((a, b) => a - b).join(', ')}`, href: '#/cartes' });
  });
  if (!sauvegardeDuJour()) liste.push({ texte: 'Faire la sauvegarde du jour', href: '#/sauvegarde', fort: true });
  else if (completeConseillee()) liste.push({ texte: 'Sauvegarde complète (avec les PDF) conseillée cette semaine', href: '#/sauvegarde' });
  return liste;
}

export function nombreBulle() {
  return rappels().length + state.notes.filter((n) => !n.done).length;
}

/* ---------- Questions toutes prêtes ---------- */
function chargeSemaine() {
  const k = aujourdhui();
  return Array.from({ length: 7 }, (_, i) => {
    const jour = ajouterJours(k, i);
    const taches = state.tasks.filter((t) => !t.done && t.date === jour);
    return { jour, taches, minutes: taches.reduce((s, t) => s + (t.durationMin || 30), 0) };
  });
}
const tropCharge = (j) => j.minutes > 360 || j.taches.length >= 6;

function propositions() {
  const semaine = chargeSemaine();
  const lourds = semaine.filter(tropCharge).sort((a, b) => b.minutes - a.minutes);
  const props = [];
  lourds.forEach((src) => {
    const candidates = src.taches.filter((t) => t.priority !== 'urgente').sort((a, b) => PRIORITES[b.priority].ordre - PRIORITES[a.priority].ordre);
    const cibles = semaine.filter((j) => !tropCharge(j) && j.jour !== src.jour).sort((a, b) => a.minutes - b.minutes);
    candidates.forEach((t) => cibles.slice(0, 2).forEach((c) => props.push({ tache: t, de: src, vers: c })));
  });
  return { semaine, lourds, props };
}

let indexProposition = 0;
function reponseSemaine() {
  const { semaine, lourds, props } = propositions();
  if (!lourds.length) {
    const total = semaine.reduce((s, j) => s + j.minutes, 0);
    return `<p>Ta semaine est équilibrée : ${duree(total) || 'rien'} de travail prévu sur 7 jours, aucune journée au-dessus de 6 h ou de 6 tâches.</p>`;
  }
  const resume = lourds.map((j) => `<b>${esc(dateCourte(j.jour))}</b> (${duree(j.minutes)}, ${pluriel(j.taches.length, 'tâche')})`).join(', ');
  if (!props.length) return `<p>Journée${lourds.length > 1 ? 's' : ''} chargée${lourds.length > 1 ? 's' : ''} : ${resume}. Toutes les tâches y sont urgentes ou les autres jours sont pleins : garde des pauses et décale ce qui peut l\u2019être après la semaine.</p>`;
  const p = props[indexProposition % props.length];
  return `<p>Journée${lourds.length > 1 ? 's' : ''} chargée${lourds.length > 1 ? 's' : ''} : ${resume}.</p>
    <p>Je te propose de déplacer <b>« ${esc(p.tache.title)} »</b> (${PRIORITES[p.tache.priority].n.toLowerCase()}${p.tache.durationMin ? `, ${duree(p.tache.durationMin)}` : ''}) du ${esc(dateCourte(p.de.jour))} au <b>${esc(dateCourte(p.vers.jour))}</b>, qui n\u2019a que ${duree(p.vers.minutes) || 'rien'} de prévu.</p>
    <div class="actions"><button class="btn primaire" data-choix="deplacer-valider" data-tache="${p.tache.id}" data-vers="${p.vers.jour}">Valider</button><button class="btn" data-choix="deplacer-autre">Autre idée</button></div>`;
}

function reponseOubli() {
  const r = rappels();
  if (!r.length) return '<p>Rien d\u2019urgent : tout est à jour pour aujourd\u2019hui.</p>';
  return `<ul>${r.map((x) => `<li>${esc(x.texte)}</li>`).join('')}</ul>`;
}

function reponseReviser() {
  const k = aujourdhui();
  const urgentes = state.tasks.filter((t) => !t.done && t.date && t.date <= k && t.priority === 'urgente');
  const j = aFaireAujourdhui();
  const parPaquet = new Map();
  j.numeriques.forEach((c) => parPaquet.set(c.deckId, (parPaquet.get(c.deckId) || 0) + 1));
  const top = [...parPaquet].sort((a, b) => b[1] - a[1])[0];
  const d = top ? state.decks.find((x) => x.id === top[0]) : null;
  const morceaux = [];
  if (urgentes.length) morceaux.push(`<p>Priorité : <b>« ${esc(urgentes[0].title)} »</b>${urgentes.length > 1 ? ` et ${pluriel(urgentes.length - 1, 'autre tâche urgente', 'autres tâches urgentes')}` : ''}.</p>`);
  if (j.numeriques.length) morceaux.push(`<p>${pluriel(j.numeriques.length, 'flashcard')} t\u2019attend${j.numeriques.length > 1 ? 'ent' : ''}${d ? `, surtout dans <b>${esc(d.name)}</b> (${top[1]})` : ''}. Une séance de 20 minutes suffit souvent.</p><div class="actions"><button class="btn primaire" data-choix="aller" data-href="#/revision">Lancer la révision</button></div>`);
  if (j.papier.length) morceaux.push(`<p>Et ${pluriel(j.papier.length, 'carte papier', 'cartes papier')} à sortir (voir Flashcards).</p>`);
  return morceaux.join('') || '<p>Rien d\u2019urgent ni de flashcard prévue : c\u2019est le moment d\u2019avancer une tâche non planifiée, de créer des cartes avec Claude, ou de faire une pause.</p>';
}

/* ---------- Texte à coller dans Claude ---------- */
function resumePourClaude(demande) {
  const k = aujourdhui();
  const ligne = (t) => `- ${t.title}${t.time ? ` (${t.time})` : ''}${t.durationMin ? `, ${duree(t.durationMin)}` : ''}, ${PRIORITES[t.priority].n.toLowerCase()}`;
  const duJour = state.tasks.filter((t) => !t.done && t.date === k);
  const retard = state.tasks.filter((t) => !t.done && t.date && t.date < k);
  const nonPlanif = state.tasks.filter((t) => !t.done && !t.date);
  const avenir = state.tasks.filter((t) => !t.done && t.date && t.date > k && t.date <= ajouterJours(k, 7));
  const j = aFaireAujourdhui();
  const parties = [
    `Voici ma situation (${dateLongue()}), tirée de mon app d\u2019organisation :`,
    `Écrits du CRPE le ${dateMoyenne(state.settings.objectif)} (J-${Math.max(0, ecartJours(k, state.settings.objectif))}).`,
    duJour.length ? `Tâches d\u2019aujourd\u2019hui :\n${duJour.map(ligne).join('\n')}` : 'Aucune tâche aujourd\u2019hui.',
    retard.length ? `En retard :\n${retard.map((t) => `${ligne(t)} (prévue le ${dateCourte(t.date)})`).join('\n')}` : '',
    avenir.length ? `7 prochains jours :\n${avenir.map((t) => `${ligne(t)} le ${dateCourte(t.date)}`).join('\n')}` : '',
    nonPlanif.length ? `Non planifiées :\n${nonPlanif.map(ligne).join('\n')}` : '',
    `Flashcards : ${j.numeriques.length} à réviser aujourd\u2019hui, ${j.plan.nouvelles.length} jamais vues, objectif ${j.plan.quota} nouvelles par jour.`,
    `Mes matières : ${state.subjects.map((s) => s.name).join(', ') || 'aucune'}.`,
    `Ma demande : ${demande || '…'}`,
  ];
  return parties.filter(Boolean).join('\n\n');
}

function copier(texte, d) {
  const repli = () => {
    const zone = d.querySelector('#copie-manuelle');
    zone.hidden = false; zone.value = texte; zone.focus(); zone.select();
    toast('Copie automatique impossible : sélectionne le texte et copie-le.');
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(texte).then(() => toast('Copié ! Colle-le dans l\u2019app Claude.')).catch(repli);
  } else repli();
}

/* ---------- La bulle ---------- */
function contenuBulle() {
  const r = rappels();
  const notes = state.notes.slice().sort((a, b) => (a.done - b.done) || b.createdAt.localeCompare(a.createdAt));
  return `
    <div class="bulle-tete"><h2>Pense-bête</h2><button class="btn icone discret" data-choix="annuler" aria-label="Fermer">×</button></div>
    <section class="bloc-bulle rose">
      <span class="etiquette">À ne pas oublier aujourd\u2019hui</span>
      ${r.length ? `<ul class="rappels">${r.map((x) => `<li><button class="lien-rappel ${x.fort ? 'fort' : ''}" data-choix="aller" data-href="${x.href}">${esc(x.texte)}</button></li>`).join('')}</ul>` : '<p class="texte">Tout est à jour. Bravo !</p>'}
    </section>
    <section class="bloc-bulle">
      <span class="etiquette">Mes notes rapides</span>
      ${notes.length ? `<ul class="notes">${notes.map((n) => `<li class="${n.done ? 'faite' : ''}">
        <button class="case-note" data-choix="note-cocher" data-note="${n.id}" aria-pressed="${n.done}" aria-label="${n.done ? 'Remettre' : 'Cocher'} : ${esc(n.text)}">${n.done ? '✓' : ''}</button>
        <span class="note-texte">${esc(n.text)}</span>
        <button class="btn icone discret" data-choix="note-suppr" data-note="${n.id}" aria-label="Supprimer la note">${ICON.poubelle}</button></li>`).join('')}</ul>` : ''}
      <div class="ligne-champ"><label class="visually-hidden" for="note-texte">Nouvelle note</label>
        <input type="text" id="note-texte" maxlength="200" placeholder="Écrire une note…" autocomplete="off">
        <button class="btn icone primaire" data-choix="note-ajouter" aria-label="Ajouter la note">${ICON.plus}</button></div>
    </section>
    <section class="bloc-bulle">
      <span class="etiquette">Demander à l\u2019assistant</span>
      <div class="puces-filtre">
        <button data-choix="q-oublie">Qu\u2019est-ce que j\u2019oublie ?</button>
        <button data-choix="q-semaine">Ma semaine est trop chargée ?</button>
        <button data-choix="q-reviser">Que réviser maintenant ?</button>
      </div>
      <div class="reponse-assistant" id="reponse-assistant" aria-live="polite" hidden></div>
    </section>
    <section class="bloc-bulle beige">
      <span class="etiquette">Avec Claude</span>
      <label for="demande-claude" class="texte">Ta demande (elle sera copiée avec le résumé de ta journée) :</label>
      <textarea id="demande-claude" rows="2" maxlength="2000" placeholder="Ex. : aide-moi à organiser ma semaine de révisions"></textarea>
      <div class="actions">
        <button class="btn primaire" data-choix="copier-claude">Copier pour Claude</button>
        <button class="btn" data-choix="copier-consigne">Copier la consigne flashcards</button>
        <a class="btn" href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">Ouvrir Claude</a>
      </div>
      <textarea id="copie-manuelle" rows="4" hidden aria-label="Texte à copier"></textarea>
      <p class="aide">Rien n\u2019est envoyé automatiquement : c\u2019est toi qui colles le texte dans Claude.</p>
    </section>`;
}

export async function ouvrirBulle() {
  const majCorps = (d) => { const c = d.querySelector('.dialog-corps'); const sc = c.scrollTop; c.innerHTML = contenuBulle(); c.scrollTop = sc; };
  const montrer = (d, html) => { const z = d.querySelector('#reponse-assistant'); z.hidden = false; z.innerHTML = html; };
  const ajouterNote = async (d) => {
    const champ = d.querySelector('#note-texte');
    const texte = champ.value.trim();
    if (!texte) { champ.focus(); return false; }
    const n = { id: uid(), text: texte, done: false, createdAt: new Date().toISOString() };
    await batch([{ store: 'notes', value: n }]);
    await rafraichir();
    majCorps(d);
    d.querySelector('#note-texte').focus();
    return false;
  };
  const promesse = openDialog(contenuBulle(), {
    aller: (d, b) => { location.hash = b.dataset.href; return true; },
    'note-ajouter': ajouterNote,
    'note-cocher': async (d, b) => {
      const n = state.notes.find((x) => x.id === b.dataset.note);
      if (n) { await batch([{ store: 'notes', value: { ...n, done: !n.done } }]); await rafraichir(); majCorps(d); }
      return false;
    },
    'note-suppr': async (d, b) => {
      await batch([{ store: 'notes', del: b.dataset.note }]); await rafraichir(); majCorps(d);
      return false;
    },
    'q-oublie': (d) => { montrer(d, reponseOubli()); return false; },
    'q-semaine': (d) => { indexProposition = 0; montrer(d, reponseSemaine()); return false; },
    'deplacer-autre': (d) => { indexProposition += 1; montrer(d, reponseSemaine()); return false; },
    'deplacer-valider': async (d, b) => {
      const t = state.tasks.find((x) => x.id === b.dataset.tache);
      if (!t) return false;
      await batch([{ store: 'tasks', value: { ...t, date: b.dataset.vers, updatedAt: new Date().toISOString() } }]);
      await rafraichir();
      toast(`« ${t.title} » déplacée au ${dateCourte(b.dataset.vers)}`);
      indexProposition = 0;
      majCorps(d);
      montrer(d, reponseSemaine());
      return false;
    },
    'q-reviser': (d) => { montrer(d, reponseReviser()); return false; },
    'copier-claude': (d) => { copier(resumePourClaude(d.querySelector('#demande-claude').value.trim()), d); return false; },
    'copier-consigne': (d) => { copier(consigneClaude(d.querySelector('#demande-claude').value.trim()), d); return false; },
  }, 'dialog-cote');
  const d = $('#dialog');
  d.onkeydown = (e) => {
    if (e.key === 'Enter' && e.target.id === 'note-texte') { e.preventDefault(); ajouterNote(d).catch(() => {}); }
  };
  await promesse;
}

/* ---------- Calculatrice ---------- */
function evaluer(expr) {
  const toks = expr.replace(/,/g, '.').match(/\d+(\.\d*)?%?|[+\u2212×÷]/g);
  if (!toks) return null;
  const vals = []; const ops = [];
  let attenteNombre = true; let signe = 1;
  for (const t of toks) {
    if (/\d/.test(t)) {
      let v = parseFloat(t);
      if (t.endsWith('%')) v /= 100;
      vals.push(signe * v); signe = 1; attenteNombre = false;
    } else if (attenteNombre && t === '\u2212') { signe = -signe; }
    else if (!attenteNombre) { ops.push(t); attenteNombre = true; }
  }
  if (vals.length === 0) return null;
  if (ops.length >= vals.length) ops.pop();
  const v2 = [vals[0]]; const o2 = [];
  ops.forEach((op, i) => {
    const b = vals[i + 1];
    if (op === '×') v2.push(v2.pop() * b);
    else if (op === '÷') v2.push(b === 0 ? NaN : v2.pop() / b);
    else { o2.push(op); v2.push(b); }
  });
  let r = v2[0];
  o2.forEach((op, i) => { r = op === '+' ? r + v2[i + 1] : r - v2[i + 1]; });
  return r;
}
const formater = (n) => (n === null ? '' : !Number.isFinite(n) ? 'Erreur' : String(Math.round(n * 1e10) / 1e10).replace('.', ','));

export async function ouvrirCalculatrice() {
  let expr = '';
  const touches = ['C', '(−)', '%', '÷', '7', '8', '9', '×', '4', '5', '6', '\u2212', '1', '2', '3', '+', '0', ',', '⌫', '='];
  const noms = { C: 'Effacer', '(−)': 'Nombre négatif', '⌫': 'Effacer le dernier caractère', '\u2212': 'Moins', '×': 'Multiplier', '÷': 'Diviser', '=': 'Égal' };
  const maj = (d) => {
    d.querySelector('#calc-expr').textContent = expr || '0';
    const r = evaluer(expr);
    d.querySelector('#calc-res').textContent = r === null ? '' : `= ${formater(r)}`;
  };
  const appuyer = (d, t) => {
    if (t === 'C') expr = '';
    else if (t === '⌫') expr = expr.slice(0, -1);
    else if (t === '=') { const r = evaluer(expr); if (r !== null && Number.isFinite(r)) expr = formater(r).replace('-', '\u2212'); }
    else if (t === '(−)') expr += '\u2212';
    else if (/[+\u2212×÷]/.test(t) && /[+\u2212×÷]$/.test(expr)) expr = expr.slice(0, -1) + t;
    else if (t === ',' && /(\d+,\d*)$/.test(expr)) { /* une seule virgule */ }
    else expr += t;
    maj(d);
  };
  const promesse = openDialog(`
    <div class="bulle-tete"><h2>Calculatrice</h2><button class="btn icone discret" data-choix="annuler" aria-label="Fermer">×</button></div>
    <div class="calc-ecran" aria-live="polite"><div id="calc-expr" class="calc-expr">0</div><div id="calc-res" class="calc-res"></div></div>
    <div class="calc-touches">${touches.map((t) => `<button class="calc-touche ${/^(C|%|⌫|\(−\))$/.test(t) ? 'fn' : /^[÷×\u2212+=]$/.test(t) ? 'op' : ''}" data-choix="touche" data-t="${t}" ${noms[t] ? `aria-label="${noms[t]}"` : ''}>${t}</button>`).join('')}</div>
  `, { touche: (d, b) => { appuyer(d, b.dataset.t); return false; } }, 'dialog-calc');
  const d = $('#dialog');
  d.onkeydown = (e) => {
    const m = { '*': '×', x: '×', '/': '÷', '-': '\u2212', '+': '+', Enter: '=', '=': '=', Backspace: '⌫', Escape: null, '.': ',', ',': ',', '%': '%' };
    if (/^\d$/.test(e.key)) { e.preventDefault(); appuyer(d, e.key); }
    else if (m[e.key]) { e.preventDefault(); appuyer(d, m[e.key]); }
  };
  await promesse;
}
export { evaluer };

/* ---------- Rappels dans l'app Calendrier (.ics) ---------- */
const echap = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const dt = (k, h) => `${k.replace(/-/g, '')}T${h.replace(':', '')}00`;
function plier(ligne) {
  const out = []; let l = ligne;
  while (l.length > 70) { out.push(l.slice(0, 70)); l = ` ${l.slice(70)}`; }
  out.push(l);
  return out.join('\r\n');
}
function evenement({ id, titre, debut, fin, journee, rrule, alarme, description }) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  return ['BEGIN:VEVENT', `UID:${id}@caca`, `DTSTAMP:${stamp}`,
    journee ? `DTSTART;VALUE=DATE:${debut}` : `DTSTART:${debut}`,
    journee ? `DTEND;VALUE=DATE:${fin}` : `DTEND:${fin}`,
    `SUMMARY:${echap(titre)}`, description ? `DESCRIPTION:${echap(description)}` : '', rrule ? `RRULE:${rrule}` : '',
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${echap(titre)}`, `TRIGGER:${alarme}`, 'END:VALARM', 'END:VEVENT']
    .filter(Boolean).map(plier).join('\r\n');
}
function plusMinutes(k, h, min) {
  const d = deCle(k); const [hh, mm] = h.split(':').map(Number);
  d.setHours(hh, mm + min, 0, 0);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
}

export function construireICS({ taches, revision, heureRevision, sauvegarde, heureSauvegarde }) {
  const k = aujourdhui();
  const evts = [];
  if (taches) {
    state.tasks.filter((t) => !t.done && t.date && t.date >= k && t.date <= ajouterJours(k, 30)).forEach((t) => {
      if (t.time) {
        evts.push(evenement({ id: t.id, titre: t.title, debut: dt(t.date, t.time), fin: plusMinutes(t.date, t.time, t.durationMin || 30), alarme: '-PT15M', description: 'Tâche de l\u2019app caca' }));
      } else {
        evts.push(evenement({ id: t.id, titre: t.title, debut: t.date.replace(/-/g, ''), fin: ajouterJours(t.date, 1).replace(/-/g, ''), journee: true, alarme: 'PT9H', description: 'Tâche de l\u2019app caca' }));
      }
    });
  }
  const jusqua = `${state.settings.objectif.replace(/-/g, '')}T235959`;
  if (revision) evts.push(evenement({ id: 'rappel-revision', titre: 'Réviser mes flashcards (caca)', debut: dt(k, heureRevision), fin: plusMinutes(k, heureRevision, 20), rrule: `FREQ=DAILY;UNTIL=${jusqua}`, alarme: 'PT0M' }));
  if (sauvegarde) evts.push(evenement({ id: 'rappel-sauvegarde', titre: 'Sauvegarde du jour (caca)', debut: dt(k, heureSauvegarde), fin: plusMinutes(k, heureSauvegarde, 5), rrule: `FREQ=DAILY;UNTIL=${ajouterJours(state.settings.objectif, 120).replace(/-/g, '')}T235959`, alarme: 'PT0M' }));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//caca//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:caca', ...evts, 'END:VCALENDAR'].join('\r\n') + '\r\n';
}

export async function exporterCalendrier() {
  await openDialog(`
    <h2>Rappels dans l\u2019app Calendrier</h2>
    <p class="texte">L\u2019app crée un fichier que l\u2019iPad ouvre dans Calendrier. Ce sont alors les vraies notifications de l\u2019iPad qui te préviennent, même app fermée.</p>
    <label class="case"><input type="checkbox" id="ics-taches" checked> Mes tâches des 30 prochains jours (alerte 15 min avant, ou à 9 h si pas d\u2019heure)</label>
    <div class="ligne-champ"><label class="case"><input type="checkbox" id="ics-revision" checked> Rappel quotidien de révision à</label><input type="time" id="ics-h-revision" value="18:00" aria-label="Heure du rappel de révision"></div>
    <div class="ligne-champ"><label class="case"><input type="checkbox" id="ics-sauvegarde" checked> Rappel quotidien de sauvegarde à</label><input type="time" id="ics-h-sauvegarde" value="21:00" aria-label="Heure du rappel de sauvegarde"></div>
    <p class="aide">Conseil : dans Calendrier, crée un calendrier nommé « caca » et choisis-le à l\u2019import. Pour mettre à jour, supprime ce calendrier puis importe un nouveau fichier : tu éviteras les doublons.</p>
    <div class="actions"><button class="btn" data-choix="annuler">Annuler</button><button class="btn primaire" data-choix="ok" data-focus>Créer le fichier</button></div>`, {
    ok: (d) => {
      const opts = {
        taches: d.querySelector('#ics-taches').checked,
        revision: d.querySelector('#ics-revision').checked, heureRevision: d.querySelector('#ics-h-revision').value || '18:00',
        sauvegarde: d.querySelector('#ics-sauvegarde').checked, heureSauvegarde: d.querySelector('#ics-h-sauvegarde').value || '21:00',
      };
      if (!opts.taches && !opts.revision && !opts.sauvegarde) { toast('Coche au moins un type de rappel.'); return false; }
      const file = new File([construireICS(opts)], `caca-rappels-${aujourdhui()}.ics`, { type: 'text/calendar' });
      return saveFile(file).then((r) => {
        if (r === 'shared' || r === 'downloaded') toast('Fichier créé : ouvre-le avec Calendrier, puis « Tout ajouter ».');
        else if (r === 'needs-tap') toast('Touche à nouveau « Créer le fichier ».');
        return r !== 'needs-tap';
      });
    },
  });
}

export const actionsOutils = {
  'bulle-ouvrir': () => ouvrirBulle(),
  'calculatrice': () => ouvrirCalculatrice(),
  'ics-exporter': () => exporterCalendrier(),
};
