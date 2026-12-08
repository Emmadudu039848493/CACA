// Lot 3 : un chronomètre par tâche (un seul tourne à la fois) et les heures par matière.
import { remove, setMeta, batch } from './db.js';
import {
  state, $, esc, uid, cle, deCle, aujourdhui, toast, openDialog, confirmer, ICON, matiere, rafraichir,
  chronoTexte, dureeSec, duree, pluriel,
} from './commun.js';

let audio = null;

export function ecoule() {
  const c = state.chrono;
  if (!c) return 0;
  return c.accumSec + (c.startedAt ? (Date.now() - new Date(c.startedAt).getTime()) / 1000 : 0);
}

export const tempsTache = (taskId) => state.sessions.filter((s) => s.taskId === taskId).reduce((t, s) => t + s.seconds, 0);

function debloquerSon() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!audio) audio = new AC();
    if (audio.state === 'suspended') audio.resume();
  } catch { audio = null; }
}

function bip() {
  if (!audio) return;
  try {
    [0, 0.35].forEach((t) => {
      const o = audio.createOscillator(); const g = audio.createGain();
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, audio.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + t + 0.3);
      o.connect(g).connect(audio.destination);
      o.start(audio.currentTime + t); o.stop(audio.currentTime + t + 0.32);
    });
  } catch { /* le son est un bonus */ }
}

async function enregistrerChrono(c) {
  state.chrono = c;
  await setMeta('chrono', c);
}

export async function lancerChrono(taskId) {
  debloquerSon();
  const t = state.tasks.find((x) => x.id === taskId);
  if (!t) return;
  if (state.chrono && state.chrono.taskId !== taskId) {
    const autre = state.tasks.find((x) => x.id === state.chrono.taskId);
    const choix = await confirmer('Un chronomètre tourne déjà', `Il compte le temps de « ${autre ? autre.title : 'une tâche'} ». Le terminer d’abord ?`, 'Terminer celui-ci', 'primaire');
    if (choix !== 'ok') return;
    const fini = await terminerChrono();
    if (!fini) return;
  } else if (state.chrono) {
    if (!state.chrono.startedAt) await reprendreChrono();
    return;
  }
  const presets = state.settings.presets;
  const defaut = t.durationMin && presets.includes(t.durationMin) ? t.durationMin : (t.durationMin || 0);
  let choisi = null;
  const res = await openDialog(`
    <h2>Chronomètre : ${esc(t.title)}</h2>
    <p class="texte">Choisis une durée. Le temps compte même si tu fermes l’app.</p>
    <div class="presets" role="radiogroup" aria-label="Durée">
      ${[...new Set([...presets, ...(t.durationMin && !presets.includes(t.durationMin) ? [t.durationMin] : [])])].sort((a, b) => a - b)
        .map((m) => `<label><input type="radio" name="preset" value="${m}" ${m === defaut ? 'checked' : ''}><span>${duree(m)}</span></label>`).join('')}
      <label><input type="radio" name="preset" value="0" ${defaut ? '' : 'checked'}><span>Libre</span></label>
    </div>
    <details class="perso-preset"><summary>+ Mon préréglage</summary>
      <div class="ligne-champ"><label for="preset-min">Minutes</label><input type="number" id="preset-min" min="5" max="480" step="5" inputmode="numeric" placeholder="Ex. : 50">
      <button class="btn" data-choix="preset-ajout">Ajouter</button></div>
    </details>
    <div class="actions"><button class="btn" data-choix="annuler">Annuler</button><button class="btn mauve" data-choix="ok" data-focus>${ICON.play} Lancer</button></div>
  `, {
    'preset-ajout': async (d) => {
      const m = Math.round(Number(d.querySelector('#preset-min').value));
      if (!m || m < 5 || m > 480) { toast('Choisis entre 5 et 480 minutes.'); return false; }
      if (!state.settings.presets.includes(m)) {
        state.settings.presets = [...state.settings.presets, m].sort((a, b) => a - b);
        await setMeta('reglages', state.settings);
      }
      const box = d.querySelector('.presets');
      if (!box.querySelector(`input[value="${m}"]`)) {
        box.insertAdjacentHTML('afterbegin', `<label><input type="radio" name="preset" value="${m}"><span>${duree(m)}</span></label>`);
      }
      box.querySelector(`input[value="${m}"]`).checked = true;
      toast(`Préréglage ${duree(m)} ajouté.`);
      return false;
    },
    ok: (d) => { choisi = Number((d.querySelector('input[name="preset"]:checked') || {}).value || 0); return true; },
  });
  if (res !== 'ok') return;
  debloquerSon();
  const now = new Date().toISOString();
  await enregistrerChrono({ taskId, presetMin: choisi, startedAt: now, firstStartedAt: now, accumSec: 0, alerte: false });
  hooksRender();
  toast('Chronomètre lancé.');
}

export async function pauseChrono() {
  if (!state.chrono || !state.chrono.startedAt) return;
  await enregistrerChrono({ ...state.chrono, accumSec: ecoule(), startedAt: null });
  hooksRender();
}

export async function reprendreChrono() {
  debloquerSon();
  if (!state.chrono || state.chrono.startedAt) return;
  await enregistrerChrono({ ...state.chrono, startedAt: new Date().toISOString() });
  hooksRender();
}

// Renvoie true si le chrono a été terminé (enregistré ou abandonné).
export async function terminerChrono() {
  const c = state.chrono;
  if (!c) return true;
  const sec = ecoule();
  const t = state.tasks.find((x) => x.id === c.taskId);
  let resultat = false;
  await openDialog(`
    <h2>Bilan de la séance</h2>
    <p class="texte">${esc(t ? t.title : 'Tâche supprimée')}</p>
    <div class="grille-champs">
      <div class="champ"><label for="bilan-min">Temps réellement travaillé (minutes)</label>
        <input type="number" id="bilan-min" min="0" max="1440" inputmode="numeric" value="${Math.max(1, Math.round(sec / 60))}"></div>
    </div>
    ${t && !t.done ? '<label class="case"><input type="checkbox" id="bilan-fait"> La tâche est terminée</label>' : ''}
    <div class="champ"><label for="bilan-note">Ce que j’ai fait (facultatif)</label><textarea id="bilan-note" rows="2" maxlength="1000" placeholder="Chapitres étudiés, exercices, ressenti…"></textarea></div>
    <div class="actions actions-bas">
      <button class="btn discret" data-choix="abandon">Abandonner</button><span class="espace"></span>
      <button class="btn" data-choix="annuler">Continuer</button>
      <button class="btn primaire" data-choix="ok" data-focus>Enregistrer</button>
    </div>
  `, {
    abandon: async () => {
      const ok = await confirmer('Abandonner ce chronomètre ?', 'Le temps de cette séance ne sera pas enregistré.', 'Abandonner');
      if (ok !== 'ok') { resultat = await terminerChrono(); return true; }
      await enregistrerChrono(null);
      await rafraichir();
      toast('Chronomètre abandonné.');
      resultat = true;
      return true;
    },
    ok: async (d) => {
      const min = Math.max(0, Math.min(1440, Math.round(Number(d.querySelector('#bilan-min').value) || 0)));
      const fait = d.querySelector('#bilan-fait') && d.querySelector('#bilan-fait').checked;
      const now = new Date().toISOString();
      const ops = [];
      if (min > 0) {
        ops.push({ store: 'sessions', value: {
          id: uid(), taskId: c.taskId, subjectId: t ? t.subjectId : null, date: cle(new Date(c.firstStartedAt)),
          startedAt: c.firstStartedAt, endedAt: now, seconds: min * 60, note: d.querySelector('#bilan-note').value.trim(), createdAt: now,
        } });
      }
      if (fait && t) ops.push({ store: 'tasks', value: { ...t, done: true, doneAt: now, updatedAt: now } });
      ops.push({ store: 'meta', value: { key: 'chrono', value: null } });
      await batch(ops);
      state.chrono = null;
      await rafraichir();
      toast(min > 0 ? `${duree(min)} enregistrées.` : 'Séance terminée (0 minute enregistrée).');
      resultat = true;
      return true;
    },
  });
  return resultat;
}

let hooksRender = () => {};
export function brancherRendu(fn) { hooksRender = fn; }

export function barreChrono() {
  const c = state.chrono;
  if (!c) return '';
  const t = state.tasks.find((x) => x.id === c.taskId);
  const sec = ecoule();
  const objectif = c.presetMin ? ` / ${duree(c.presetMin)}` : '';
  const depasse = c.presetMin && sec >= c.presetMin * 60;
  return `<div class="barre-chrono ${c.startedAt ? '' : 'en-pause'} ${depasse ? 'depasse' : ''}" role="region" aria-label="Chronomètre en cours">
    <span class="chrono-temps" id="chrono-temps">${chronoTexte(sec)}</span>
    <span class="chrono-tache"><b>${esc(t ? t.title : 'Tâche supprimée')}</b><span class="aide" id="chrono-objectif">${c.startedAt ? 'en cours' : 'en pause'}${objectif}${depasse ? ' · temps écoulé' : ''}</span></span>
    ${c.startedAt
      ? `<button class="btn" data-action="chrono-pause">${ICON.pause} Pause</button>`
      : `<button class="btn mauve" data-action="chrono-reprendre">${ICON.play} Reprendre</button>`}
    <button class="btn primaire" data-action="chrono-terminer">${ICON.stop} Terminer</button>
  </div>`;
}

let tic = null;
export function demarrerTic() {
  if (tic) return;
  tic = setInterval(() => {
    const c = state.chrono;
    if (!c || !c.startedAt) return;
    const sec = ecoule();
    const el = $('#chrono-temps');
    if (el) el.textContent = chronoTexte(sec);
    if (c.presetMin && !c.alerte && sec >= c.presetMin * 60) {
      enregistrerChrono({ ...c, alerte: true }).then(() => {
        bip();
        toast(`Temps écoulé : ${duree(c.presetMin)}. Tu peux terminer ou continuer.`);
        hooksRender();
      });
    }
  }, 1000);
}

/* ---------- Heures par matière ---------- */
export function bornesSemaine(k = aujourdhui()) {
  const d = deCle(k);
  const lundi = new Date(d); lundi.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const dimanche = new Date(lundi); dimanche.setDate(lundi.getDate() + 6);
  return [cle(lundi), cle(dimanche)];
}

export function carteHeures(moisBase, { accueil = false } = {}) {
  const semaine = state.vueHeures !== 'mois';
  let debut; let fin; let libelle;
  if (semaine) { [debut, fin] = bornesSemaine(); libelle = 'Cette semaine'; }
  else {
    debut = cle(new Date(moisBase.getFullYear(), moisBase.getMonth(), 1));
    fin = cle(new Date(moisBase.getFullYear(), moisBase.getMonth() + 1, 0));
    libelle = moisBase.toLocaleDateString('fr-FR', { month: 'long' });
    libelle = libelle.charAt(0).toUpperCase() + libelle.slice(1);
  }
  const parMatiere = new Map();
  state.sessions.filter((s) => s.date >= debut && s.date <= fin).forEach((s) => {
    const k = matiere(s.subjectId) ? s.subjectId : '';
    parMatiere.set(k, (parMatiere.get(k) || 0) + s.seconds);
  });
  const lignes = [
    ...state.subjects.filter((m) => parMatiere.has(m.id)).map((m) => ({ nom: m.name, couleur: m.color, sec: parMatiere.get(m.id) })),
    ...(parMatiere.has('') ? [{ nom: 'Sans matière', couleur: '#A79EA6', sec: parMatiere.get('') }] : []),
  ];
  const total = lignes.reduce((s, l) => s + l.sec, 0);
  const max = Math.max(1, ...lignes.map((l) => l.sec));
  const k = aujourdhui();
  const duJour = state.sessions.filter((x) => x.date === k).reduce((t, x) => t + x.seconds, 0);
  return `<section class="carte carte-heures ${accueil ? 'pleine-largeur' : ''}" aria-labelledby="titre-heures">
    <div class="carte-tete">
      <div class="titre-heures"><h2 id="titre-heures">Heures travaillées</h2>${accueil ? '' : `<span class="aide">${esc(libelle)} : ${dureeSec(total)}</span>`}</div>
      <div class="segments petit" role="group" aria-label="Période">
        <button data-action="heures-semaine" aria-pressed="${semaine}">Semaine</button>
        <button data-action="heures-mois" aria-pressed="${!semaine}">Mois</button>
      </div>
    </div>
    ${accueil ? `<div class="heures-resume"><div><span class="etiquette">Aujourd’hui</span><b>${dureeSec(duJour)}</b></div><div><span class="etiquette">${esc(libelle)}</span><b>${dureeSec(total)}</b></div></div>` : ''}
    ${lignes.length ? `<div class="barres">${lignes.map((l) => `
      <div class="barre-ligne" title="${esc(l.nom)} : ${dureeSec(l.sec)}">
        <span class="barre-nom">${esc(l.nom)}</span>
        <span class="barre-piste"><span class="barre" style="width:${Math.max(2, Math.round((l.sec / max) * 100))}%;background:${esc(l.couleur)}"></span></span>
        <span class="barre-val">${dureeSec(l.sec)}</span>
      </div>`).join('')}</div>`
      : '<p class="vide">Pas encore de temps enregistré sur cette période. Lance le chronomètre d’une tâche avec le bouton ▶.</p>'}
  </section>`;
}

// Accueil : toutes les matières l'une sous l'autre avec leur compteur, et une bande qui montre la répartition.
export function carteHeuresAccueil() {
  const vue = ['jour', 'semaine', 'mois'].includes(state.vueHeuresAccueil) ? state.vueHeuresAccueil : 'semaine';
  const k = aujourdhui();
  const d = deCle(k);
  let debut = k; let fin = k; let libelle = 'Aujourd’hui';
  if (vue === 'semaine') { [debut, fin] = bornesSemaine(); libelle = 'Cette semaine'; }
  if (vue === 'mois') {
    debut = cle(new Date(d.getFullYear(), d.getMonth(), 1)); fin = cle(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    libelle = d.toLocaleDateString('fr-FR', { month: 'long' }); libelle = libelle.charAt(0).toUpperCase() + libelle.slice(1);
  }
  const parMatiere = new Map();
  state.sessions.filter((x) => x.date >= debut && x.date <= fin).forEach((x) => {
    const id = matiere(x.subjectId) ? x.subjectId : '';
    parMatiere.set(id, (parMatiere.get(id) || 0) + x.seconds);
  });
  const lignes = state.subjects.map((m) => ({ nom: m.name, couleur: m.color, sec: parMatiere.get(m.id) || 0 }));
  if (parMatiere.has('')) lignes.push({ nom: 'Sans matière', couleur: '#A79EA6', sec: parMatiere.get('') });
  const total = lignes.reduce((t, l) => t + l.sec, 0);
  const max = Math.max(1, ...lignes.map((l) => l.sec));
  const travaillees = lignes.filter((l) => l.sec > 0);
  const duJour = state.sessions.filter((x) => x.date === k).reduce((t, x) => t + x.seconds, 0);
  return `<section class="carte carte-heures pleine-largeur" aria-labelledby="titre-heures">
    <div class="carte-tete">
      <div class="titre-heures"><h2 id="titre-heures">Heures travaillées</h2><span class="aide">${esc(libelle)} : <b>${dureeSec(total)}</b>${vue !== 'jour' ? ` · aujourd’hui : <b>${dureeSec(duJour)}</b>` : ''}</span></div>
      <div class="segments petit" role="group" aria-label="Période">
        ${[['jour', 'Jour'], ['semaine', 'Semaine'], ['mois', 'Mois']].map(([v, n]) => `<button data-action="heures-accueil" data-vue="${v}" aria-pressed="${vue === v}">${n}</button>`).join('')}
      </div>
    </div>
    <div class="bande-generale" role="img" aria-label="${esc(travaillees.length ? `Répartition : ${travaillees.map((l) => `${l.nom} ${Math.round((l.sec / total) * 100)} %`).join(', ')}` : 'Aucune heure sur cette période')}">
      ${travaillees.length ? travaillees.map((l) => `<span class="bande-part" style="flex:${l.sec} 1 0;background:${esc(l.couleur)}" title="${esc(l.nom)} : ${dureeSec(l.sec)} (${Math.round((l.sec / total) * 100)} %)"></span>`).join('') : '<span class="bande-vide">Pas encore de temps enregistré</span>'}
    </div>
    ${travaillees.length ? `<div class="bande-legende" aria-hidden="true">${travaillees.map((l) => `<span><span class="point" style="background:${esc(l.couleur)}"></span>${esc(l.nom)} ${Math.round((l.sec / total) * 100)} %</span>`).join('')}</div>` : ''}
    <ul class="heures-matieres">${lignes.map((l) => `
      <li class="${l.sec ? '' : 'zero'}">
        <span class="point" style="background:${esc(l.couleur)}" aria-hidden="true"></span>
        <span class="barre-nom">${esc(l.nom)}</span>
        <span class="barre-piste"><span class="barre" style="width:${l.sec ? Math.max(2, Math.round((l.sec / max) * 100)) : 0}%;background:${esc(l.couleur)}"></span></span>
        <span class="barre-val">${l.sec ? dureeSec(l.sec) : '0 min'}</span>
      </li>`).join('')}</ul>
    <div class="actions"><a class="btn petit" href="#/matieres">Gérer les matières</a></div>
  </section>`;
}

export function htmlSeances(taskId) {
  const liste = state.sessions.filter((s) => s.taskId === taskId).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  if (!liste.length) return '<p class="aide">Aucune séance chronométrée.</p>';
  return `<p class="texte"><b>${dureeSec(liste.reduce((t, s) => t + s.seconds, 0))}</b> en ${pluriel(liste.length, 'séance')}</p>
    <ul class="pj-liste">${liste.map((s) => `<li class="pj"><span class="pj-nom">${esc(new Date(s.startedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }))} · ${dureeSec(s.seconds)}${s.note ? `<span class="aide"> · ${esc(s.note)}</span>` : ''}</span>
      <button class="btn icone discret" data-choix="seance-suppr" data-seance="${s.id}" aria-label="Supprimer cette séance">${ICON.poubelle}</button></li>`).join('')}</ul>`;
}

export async function supprimerSeance(id) {
  await remove('sessions', id);
  state.sessions = state.sessions.filter((s) => s.id !== id);
}

export const actionsChrono = {
  'chrono-lancer': (el) => lancerChrono(el.dataset.id),
  'chrono-pause': () => pauseChrono(),
  'chrono-reprendre': () => reprendreChrono(),
  'chrono-terminer': () => terminerChrono(),
  'heures-semaine': () => { state.vueHeures = 'semaine'; hooksRender(); },
  'heures-mois': () => { state.vueHeures = 'mois'; hooksRender(); },
  'heures-accueil': (el) => { state.vueHeuresAccueil = el.dataset.vue; hooksRender(); },
};

