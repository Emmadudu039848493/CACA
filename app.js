// caca — lot 1 : socle (installation, hors ligne, matières, sauvegarde).
import { openDB, getAll, put, putMany, remove, getMeta, setMeta } from './db.js';
import { buildBackup, backupToFile, verifyBackup, restoreBackup, saveFile } from './backup.js';

export const APP_VERSION = '1.0.0';

const PALETTE = [
  { c: '#3F6FB5', n: 'Bleu' },
  { c: '#C2527A', n: 'Rose' },
  { c: '#C77A2E', n: 'Orange' },
  { c: '#8A5BB0', n: 'Mauve' },
  { c: '#2F9A6A', n: 'Vert' },
  { c: '#A85A74', n: 'Rose poudré' },
  { c: '#5E7F99', n: 'Bleu gris' },
  { c: '#8C6A4F', n: 'Brun' },
];

const ROUTES = {
  accueil: 'Accueil',
  matieres: 'Matières',
  sauvegarde: 'Sauvegarde',
  apropos: 'À propos',
};

const state = {
  route: 'accueil',
  subjects: [],
  lastBackupAt: null,
  lastRestoreAt: null,
  persisted: null,
  estimate: null,
  standalone: false,
  reg: null,
  updateReady: false,
  fatal: null,
  formError: '',
};

const $ = (sel) => document.querySelector(sel);
const appEl = $('#app');

/* ---------- Outils ---------- */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function uid() {
  if (self.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
const dateLongue = (d = new Date()) => d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const heure = (d) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
function quand(iso) {
  if (!iso) return 'jamais';
  const d = new Date(iso);
  return `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })} à ${heure(d)}`;
}
function memeJour(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
function sauvegardeDuJour() { return !!state.lastBackupAt && memeJour(new Date(state.lastBackupAt), new Date()); }
function joursDepuis(iso) {
  if (!iso) return null;
  const a = new Date(iso); a.setHours(0, 0, 0, 0);
  const b = new Date(); b.setHours(0, 0, 0, 0);
  return Math.round((b - a) / 86400000);
}
function texteDerniere() {
  const j = joursDepuis(state.lastBackupAt);
  if (j === null) return 'Aucune sauvegarde pour l’instant.';
  if (j === 0) return `Dernière sauvegarde aujourd’hui à ${heure(new Date(state.lastBackupAt))}.`;
  if (j === 1) return 'Dernière sauvegarde hier.';
  return `Dernière sauvegarde il y a ${j} jours.`;
}
function mo(bytes) { return `${(bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0).replace('.', ',')} Mo`; }

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('visible'), 3800);
}

/* ---------- Fenêtre de dialogue ---------- */
// handlers : actions lancées directement au toucher (utile pour le menu Partager).
function openDialog(html, handlers = {}) {
  const d = $('#dialog');
  d.innerHTML = `<div class="dialog-corps">${html}</div>`;
  return new Promise((resolve) => {
    let fini = false;
    const fermer = (v) => { if (fini) return; fini = true; if (d.open) d.close(); resolve(v); };
    d.onclick = (e) => {
      const b = e.target.closest('[data-choix]');
      if (!b) return;
      const v = b.dataset.choix;
      if (handlers[v]) {
        const r = handlers[v](d);
        Promise.resolve(r)
          .then((res) => { if (res !== false) fermer(v); })
          .catch((err) => { console.error(err); toast(`Problème : ${err && err.message ? err.message : 'action impossible'}.`); });
      } else {
        fermer(v);
      }
    };
    d.oncancel = (e) => { e.preventDefault(); fermer('annuler'); };
    d.showModal();
    const premier = d.querySelector('input, [data-focus]');
    if (premier) premier.focus();
  });
}

/* ---------- Icônes ---------- */
const ICON = {
  accueil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/></svg>',
  matieres: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h11a3 3 0 013 3v11H7a3 3 0 01-3-3z"/><path d="M4 16a3 3 0 013-3h11"/></svg>',
  sauvegarde: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4"/><path d="M8 20v-6h8v6"/></svg>',
  apropos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5v.01"/></svg>',
  haut: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
  bas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  crayon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  poubelle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/></svg>',
};

/* ---------- Données ---------- */
async function chargerDonnees() {
  const subjects = await getAll('subjects');
  state.subjects = subjects.sort((a, b) => a.order - b.order);
  state.lastBackupAt = await getMeta('lastBackupAt');
  state.lastRestoreAt = await getMeta('lastRestoreAt');
}

async function verifierStockage() {
  if (!navigator.storage) return;
  try { state.persisted = navigator.storage.persisted ? await navigator.storage.persisted() : null; } catch { state.persisted = null; }
  try { state.estimate = navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch { state.estimate = null; }
}

function validerNom(nom, sauf = null) {
  const n = nom.trim();
  if (!n) return 'Donne un nom à la matière.';
  if (n.length > 40) return '40 caractères maximum.';
  const doublon = state.subjects.some((s) => s.id !== sauf && s.name.toLocaleLowerCase('fr') === n.toLocaleLowerCase('fr'));
  if (doublon) return 'Cette matière existe déjà.';
  return '';
}

async function ajouterMatiere(nom, couleur) {
  const err = validerNom(nom);
  if (err) { state.formError = err; render(); return; }
  const now = new Date().toISOString();
  const order = state.subjects.length ? Math.max(...state.subjects.map((s) => s.order)) + 1 : 0;
  await put('subjects', { id: uid(), name: nom.trim(), color: couleur, order, createdAt: now, updatedAt: now });
  state.formError = '';
  await chargerDonnees();
  render();
  toast(`Matière « ${nom.trim()} » ajoutée.`);
  const champ = $('#nom-matiere');
  if (champ) champ.focus();
}

async function deplacer(id, sens) {
  const i = state.subjects.findIndex((s) => s.id === id);
  const j = i + sens;
  if (i < 0 || j < 0 || j >= state.subjects.length) return;
  const liste = state.subjects.slice();
  [liste[i], liste[j]] = [liste[j], liste[i]];
  const now = new Date().toISOString();
  liste.forEach((s, k) => { s.order = k; s.updatedAt = now; });
  await putMany('subjects', liste);
  await chargerDonnees();
  render();
  const bouton = document.querySelector(`[data-action="${sens < 0 ? 'monter' : 'descendre'}"][data-id="${id}"]`);
  if (bouton && !bouton.disabled) bouton.focus();
}

function nuancier(nomGroupe, selection) {
  const estPerso = selection && !PALETTE.some((p) => p.c.toLowerCase() === selection.toLowerCase());
  return `<div class="nuancier" role="radiogroup" aria-label="Couleur">
    ${PALETTE.map((p) => `<label><input type="radio" name="${nomGroupe}" value="${p.c}" ${p.c === selection ? 'checked' : ''}><span class="rond" style="background:${p.c}"></span><span class="visually-hidden">${p.n}</span></label>`).join('')}
    <label class="perso"><input type="radio" name="${nomGroupe}" value="perso" ${estPerso ? 'checked' : ''} class="visually-hidden">
      <input type="color" data-perso="${nomGroupe}" value="${estPerso ? selection : '#A85A74'}" aria-label="Choisir ma couleur"> Ma couleur</label>
  </div>`;
}

function couleurChoisie(racine, nomGroupe) {
  const coche = racine.querySelector(`input[name="${nomGroupe}"]:checked`);
  if (!coche) return PALETTE[0].c;
  if (coche.value === 'perso') return racine.querySelector(`[data-perso="${nomGroupe}"]`).value.toUpperCase();
  return coche.value;
}

async function modifierMatiere(id) {
  const s = state.subjects.find((x) => x.id === id);
  if (!s) return;
  await openDialog(`
    <h2>Modifier la matière</h2>
    <div class="champ"><label for="edit-nom">Nom</label><input type="text" id="edit-nom" maxlength="40" value="${esc(s.name)}" autocomplete="off"></div>
    <div class="champ"><span class="label">Couleur</span>${nuancier('edit-couleur', s.color)}</div>
    <p class="erreur" id="edit-erreur" role="alert"></p>
    <div class="actions"><button class="btn" data-choix="annuler">Annuler</button><button class="btn primaire" data-choix="ok">Enregistrer</button></div>
  `, {
    ok: async (d) => {
      const nom = d.querySelector('#edit-nom').value;
      const err = validerNom(nom, id);
      if (err) { d.querySelector('#edit-erreur').textContent = err; return false; }
      await put('subjects', { ...s, name: nom.trim(), color: couleurChoisie(d, 'edit-couleur'), updatedAt: new Date().toISOString() });
      await chargerDonnees();
      render();
      toast('Matière modifiée.');
      return true;
    },
  });
}

async function supprimerMatiere(id) {
  const s = state.subjects.find((x) => x.id === id);
  if (!s) return;
  const choix = await openDialog(`
    <h2>Supprimer « ${esc(s.name)} » ?</h2>
    <p class="texte">La matière disparaîtra de l’app. Tu pourras la retrouver seulement en restaurant une sauvegarde faite avant.</p>
    <div class="actions"><button class="btn" data-choix="annuler" data-focus>Annuler</button><button class="btn danger" data-choix="ok">Supprimer</button></div>
  `);
  if (choix !== 'ok') return;
  await remove('subjects', id);
  await chargerDonnees();
  render();
  toast('Matière supprimée.');
}

/* ---------- Sauvegarde ---------- */
async function sauvegarder() {
  const backup = await buildBackup(APP_VERSION);
  const file = backupToFile(backup);
  let res = await saveFile(file);
  if (res === 'needs-tap') {
    // L'iPad demande un toucher direct pour ouvrir le menu Partager.
    let resultat = 'cancelled';
    await openDialog(`
      <h2>Ta sauvegarde est prête</h2>
      <p class="texte">Touche « Enregistrer », puis choisis <b>Enregistrer dans Fichiers</b>.</p>
      <div class="actions"><button class="btn" data-choix="annuler">Annuler</button><button class="btn primaire" data-choix="ok" data-focus>Enregistrer</button></div>
    `, { ok: () => saveFile(file).then((r) => { resultat = r; }) });
    res = resultat;
  }
  if (res === 'shared' || res === 'downloaded') {
    const now = new Date().toISOString();
    await setMeta('lastBackupAt', now);
    state.lastBackupAt = now;
    render();
    toast(res === 'shared' ? 'Sauvegarde enregistrée.' : 'Sauvegarde téléchargée (dossier Téléchargements).');
    return true;
  }
  toast('Sauvegarde annulée : rien n’a été enregistré.');
  return false;
}

async function lireFichierRestauration(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  if (file.size > 50 * 1048576) { toast('Fichier trop lourd pour être une sauvegarde.'); return; }
  const texte = await file.text();
  const v = await verifyBackup(texte);
  if (!v.ok) {
    await openDialog(`
      <h2>Ce fichier ne peut pas être restauré</h2>
      <ul class="texte">${v.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
      <p class="aide">Tes données actuelles n’ont pas été modifiées.</p>
      <div class="actions"><button class="btn primaire" data-choix="ok" data-focus>Compris</button></div>
    `);
    return;
  }
  const choix = await openDialog(`
    <h2>Restaurer cette sauvegarde ?</h2>
    <div class="carte vert"><p class="texte" style="color:inherit"><b>Fichier vérifié</b> · sauvegarde du ${esc(quand(v.summary.exportedAt))} · ${v.summary.subjects} matière${v.summary.subjects > 1 ? 's' : ''}</p></div>
    <p class="texte">La restauration <b>remplace toutes les données actuelles</b> de l’app par celles de ce fichier.</p>
    <p class="aide">Conseil : sauvegarde d’abord l’état actuel, pour pouvoir revenir en arrière.</p>
    <div class="actions">
      <button class="btn" data-choix="annuler" data-focus>Annuler</button>
      <button class="btn" data-choix="sauver">Sauvegarder d’abord</button>
      <button class="btn danger" data-choix="ok">Restaurer</button>
    </div>
  `);
  if (choix === 'sauver') {
    const ok = await sauvegarder();
    if (!ok) return;
    const confirme = await openDialog(`
      <h2>État actuel sauvegardé</h2>
      <p class="texte">Restaurer maintenant la sauvegarde du ${esc(quand(v.summary.exportedAt))} ?</p>
      <div class="actions"><button class="btn" data-choix="annuler" data-focus>Annuler</button><button class="btn danger" data-choix="ok">Restaurer</button></div>
    `);
    if (confirme !== 'ok') return;
  } else if (choix !== 'ok') {
    return;
  }
  await restoreBackup(v.backup);
  await chargerDonnees();
  render();
  toast('Sauvegarde restaurée.');
}

async function proteger() {
  if (!navigator.storage || !navigator.storage.persist) { toast('Cet appareil ne propose pas cette protection.'); return; }
  const ok = await navigator.storage.persist();
  await verifierStockage();
  render();
  toast(ok ? 'Stockage protégé.' : 'L’iPad n’a pas accordé la protection pour l’instant. Tes sauvegardes restent indispensables.');
}

/* ---------- Mises à jour de l'app ---------- */
const avaitUnServiceWorker = 'serviceWorker' in navigator && !!navigator.serviceWorker.controller;

async function installerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    state.reg = reg;
    if (reg.waiting && navigator.serviceWorker.controller) { state.updateReady = true; render(); }
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) { state.updateReady = true; render(); }
      });
    });
    let rechargement = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!avaitUnServiceWorker || rechargement) return;
      rechargement = true;
      location.reload();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  } catch (err) {
    console.warn('Service worker non installé', err);
  }
}

function appliquerMiseAJour() {
  const w = state.reg && state.reg.waiting;
  if (w) w.postMessage({ type: 'SKIP_WAITING' });
  else location.reload();
}

async function chercherMiseAJour() {
  if (!state.reg) { toast('Les mises à jour se vérifient quand l’app est installée.'); return; }
  try {
    await state.reg.update();
    if (state.reg.waiting || state.reg.installing) { toast('Nouvelle version trouvée.'); }
    else toast('L’app est à jour.');
  } catch {
    toast('Pas de connexion : réessaie quand l’iPad est en ligne.');
  }
}

/* ---------- Affichage ---------- */
function nav() {
  const rappel = !sauvegardeDuJour();
  return `<nav class="nav" aria-label="Menu principal">
    <div class="nav-titre"><img src="icons/icon-192.png" alt=""> caca</div>
    ${Object.entries(ROUTES).map(([id, nom]) => `
      <a href="#/${id}" ${state.route === id ? 'aria-current="page"' : ''}>${ICON[id]}<span>${nom}</span>${id === 'sauvegarde' && rappel ? '<span class="pastille" aria-label="Sauvegarde à faire"></span>' : ''}</a>`).join('')}
  </nav>`;
}

function bandeaux() {
  let html = '';
  if (state.updateReady) {
    html += `<div class="bandeau info" role="status"><p><b>Nouvelle version de l’app disponible.</b> Tes données seront conservées.</p>
      <div class="actions"><button class="btn primaire" data-action="sauver-puis-maj">Sauvegarder puis mettre à jour</button><button class="btn" data-action="maj">Mettre à jour</button></div></div>`;
  }
  if (!state.standalone) {
    html += `<div class="bandeau alerte" role="note"><p><b>Tu utilises l’app dans le navigateur.</b> Sur l’iPad, ajoute-la à l’écran d’accueil (Partager › Sur l’écran d’accueil) et ouvre-la toujours depuis l’icône : les données saisies ici restent séparées de celles de l’app installée.</p></div>`;
  }
  return html;
}

function carteSauvegarde() {
  const ok = sauvegardeDuJour();
  return `<section class="carte ${ok ? 'vert' : 'rose'}" aria-labelledby="titre-sauv">
    <span class="etiquette" style="color:inherit">Sauvegarde du jour</span>
    <h2 id="titre-sauv">${ok ? 'C’est fait pour aujourd’hui' : 'Pas encore faite aujourd’hui'}</h2>
    <p class="texte" style="color:inherit">${esc(texteDerniere())}</p>
    ${ok ? '' : '<div class="actions"><button class="btn primaire" data-action="sauvegarder">Sauvegarder maintenant</button></div>'}
  </section>`;
}

function pageAccueil() {
  const m = state.subjects;
  return `
    <div class="entete"><div><h1 tabindex="-1">Bonjour</h1><p class="sous-titre">${esc(dateLongue())}</p></div></div>
    <div class="grille">
      ${carteSauvegarde()}
      <section class="carte" aria-labelledby="titre-mat">
        <span class="etiquette">Mes matières</span>
        <h2 id="titre-mat">${m.length ? `${m.length} matière${m.length > 1 ? 's' : ''}` : 'Aucune matière'}</h2>
        ${m.length ? `<div class="puces">${m.map((s) => `<span class="puce"><span class="point" style="background:${esc(s.color)}"></span>${esc(s.name)}</span>`).join('')}</div>` : '<p class="texte">Commence par créer tes matières : elles serviront partout dans l’app.</p>'}
        <div class="actions"><a class="btn" href="#/matieres">${m.length ? 'Gérer les matières' : 'Créer mes matières'}</a></div>
      </section>
    </div>
    <section class="carte beige" aria-labelledby="titre-bientot">
      <h2 id="titre-bientot">Bientôt dans l’app</h2>
      <p class="texte">Les prochaines livraisons ajouteront les tâches et le calendrier, les chronomètres et les heures par matière, les flashcards avec la méthode des J, la bulle pense-bête et la calculatrice.</p>
    </section>`;
}

function pageMatieres() {
  const libre = PALETTE.find((p) => !state.subjects.some((s) => s.color.toLowerCase() === p.c.toLowerCase())) || PALETTE[0];
  const n = state.subjects.length;
  return `
    <div class="entete"><div><h1 tabindex="-1">Matières</h1><p class="sous-titre">Chaque matière a sa couleur, utilisée partout dans l’app.</p></div></div>
    <form class="carte" id="form-matiere" novalidate>
      <h2>Ajouter une matière</h2>
      <div class="champ"><label for="nom-matiere">Nom</label><input type="text" id="nom-matiere" maxlength="40" placeholder="Ex. : Français" autocomplete="off" aria-describedby="erreur-matiere"></div>
      <div class="champ"><span class="label">Couleur</span>${nuancier('couleur', libre.c)}</div>
      <p class="erreur" id="erreur-matiere" role="alert">${esc(state.formError)}</p>
      <div class="actions"><button class="btn primaire" type="submit">Ajouter</button></div>
    </form>
    <section aria-labelledby="titre-liste">
      <h2 id="titre-liste" class="visually-hidden">Mes matières</h2>
      ${n ? `<ul class="liste">${state.subjects.map((s, i) => `
        <li class="ligne">
          <span class="point" style="background:${esc(s.color)}" aria-hidden="true"></span>
          <span class="nom">${esc(s.name)}</span>
          <button class="btn icone discret" data-action="monter" data-id="${s.id}" aria-label="Monter ${esc(s.name)}" ${i === 0 ? 'disabled' : ''}>${ICON.haut}</button>
          <button class="btn icone discret" data-action="descendre" data-id="${s.id}" aria-label="Descendre ${esc(s.name)}" ${i === n - 1 ? 'disabled' : ''}>${ICON.bas}</button>
          <button class="btn icone discret" data-action="modifier" data-id="${s.id}" aria-label="Modifier ${esc(s.name)}">${ICON.crayon}</button>
          <button class="btn icone discret" data-action="supprimer" data-id="${s.id}" aria-label="Supprimer ${esc(s.name)}">${ICON.poubelle}</button>
        </li>`).join('')}</ul>` : '<p class="vide">Aucune matière pour l’instant.</p>'}
    </section>`;
}

function pageSauvegarde() {
  const est = state.estimate;
  const pct = est && est.quota ? Math.min(100, Math.max(1, Math.round((est.usage / est.quota) * 100))) : null;
  return `
    <div class="entete"><div><h1 tabindex="-1">Sauvegarde</h1><p class="sous-titre">Tes données ne quittent jamais l’iPad : la sauvegarde est un fichier que tu ranges toi-même.</p></div></div>
    <div class="grille">
      ${carteSauvegarde()}
      <section class="carte" aria-labelledby="titre-hist">
        <span class="etiquette">Historique</span>
        <h2 id="titre-hist" class="visually-hidden">Historique</h2>
        <div class="stat"><span>Dernière sauvegarde</span><b>${esc(quand(state.lastBackupAt))}</b></div>
        <div class="stat"><span>Dernière restauration</span><b>${esc(quand(state.lastRestoreAt))}</b></div>
        <div class="actions"><button class="btn primaire" data-action="sauvegarder">Sauvegarder maintenant</button></div>
      </section>
    </div>
    <section class="carte" aria-labelledby="titre-rest">
      <h2 id="titre-rest">Restaurer une sauvegarde</h2>
      <p class="texte">Choisis un fichier <b>caca-sauvegarde-….json</b>. L’app vérifie d’abord qu’il est complet et intact, et te montre ce qu’il contient avant de remplacer quoi que ce soit.</p>
      <div class="actions">
        <label class="btn" for="fichier-restauration">Choisir un fichier de sauvegarde</label>
        <input type="file" id="fichier-restauration" accept=".json,application/json" class="visually-hidden">
      </div>
    </section>
    <div class="grille">
      <section class="carte" aria-labelledby="titre-stock">
        <h2 id="titre-stock">Stockage de l’iPad</h2>
        <div class="stat"><span>Protection contre l’effacement</span><b>${state.persisted === true ? 'activée' : state.persisted === false ? 'non accordée' : 'inconnue'}</b></div>
        ${est ? `<div class="stat"><span>Espace utilisé par l’app</span><b>${mo(est.usage || 0)}</b></div>${pct !== null ? `<div class="jauge" aria-hidden="true"><div style="width:${pct}%"></div></div>` : ''}` : ''}
        ${state.persisted === true ? '' : '<div class="actions"><button class="btn" data-action="proteger">Demander la protection</button></div>'}
      </section>
      <section class="carte mauve" aria-labelledby="titre-conseils">
        <h2 id="titre-conseils">Bien ranger tes sauvegardes</h2>
        <p class="texte">Après « Sauvegarder », choisis <b>Enregistrer dans Fichiers</b>, puis un dossier « Sauvegardes caca » sur l’iPad ou dans iCloud Drive. Garde au moins les sauvegardes des 7 derniers jours.</p>
        <p class="texte">Avant de supprimer l’icône de l’app, fais toujours une sauvegarde : supprimer l’icône efface ses données.</p>
      </section>
    </div>`;
}

function pageApropos() {
  return `
    <div class="entete"><div><h1 tabindex="-1">À propos</h1><p class="sous-titre">Ton app, sans compte, sans abonnement, sans envoi de données.</p></div></div>
    <div class="grille">
      <section class="carte" aria-labelledby="titre-version">
        <h2 id="titre-version">Version</h2>
        <div class="stat"><span>Version de l’app</span><b>${APP_VERSION} · lot 1</b></div>
        <div class="stat"><span>Ouverte depuis</span><b>${state.standalone ? 'l’icône de l’écran d’accueil' : 'le navigateur'}</b></div>
        <div class="stat"><span>Hors ligne</span><b>${state.reg ? 'prêt' : 'pas encore prêt'}</b></div>
        <div class="actions"><button class="btn" data-action="chercher-maj">Rechercher une mise à jour</button></div>
      </section>
      <section class="carte mauve" aria-labelledby="titre-donnees">
        <h2 id="titre-donnees">Tes données</h2>
        <p class="texte">Tout est enregistré uniquement sur cet appareil. Rien n’est envoyé sur internet. Seules les mises à jour de l’app sont téléchargées, jamais tes données.</p>
      </section>
    </div>`;
}

function pageErreur() {
  return `<section class="carte rose" role="alert"><h1 tabindex="-1">L’app n’a pas pu ouvrir tes données</h1>
    <p class="texte">${esc(state.fatal)}</p>
    <p class="aide">Ferme complètement l’app puis rouvre-la. Si le problème continue, garde ta dernière sauvegarde en lieu sûr.</p>
    <div class="actions"><button class="btn primaire" data-action="recharger">Réessayer</button></div></section>`;
}

let routePrecedente = null;
function render() {
  const pages = { accueil: pageAccueil, matieres: pageMatieres, sauvegarde: pageSauvegarde, apropos: pageApropos };
  const contenu = state.fatal ? pageErreur() : pages[state.route]();
  appEl.innerHTML = `${nav()}<main class="main" id="principal">${bandeaux()}${contenu}</main>`;
  appEl.removeAttribute('aria-busy');
  document.title = `${ROUTES[state.route]} · caca`;
  if (routePrecedente !== null && routePrecedente !== state.route) {
    const h1 = appEl.querySelector('h1');
    if (h1) h1.focus();
    window.scrollTo(0, 0);
  }
  routePrecedente = state.route;
}

function lireRoute() {
  const r = location.hash.replace(/^#\/?/, '');
  state.route = ROUTES[r] ? r : 'accueil';
}

/* ---------- Événements ---------- */
async function securise(fn) {
  try { await fn(); } catch (err) {
    console.error(err);
    const quota = err && (err.name === 'QuotaExceededError');
    toast(quota ? 'Stockage plein : libère de la place sur l’iPad puis réessaie.' : `Problème : ${err && err.message ? err.message : 'action impossible'}.`);
  }
}

appEl.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const { action, id } = el.dataset;
  securise(async () => {
    switch (action) {
      case 'sauvegarder': await sauvegarder(); break;
      case 'monter': await deplacer(id, -1); break;
      case 'descendre': await deplacer(id, 1); break;
      case 'modifier': await modifierMatiere(id); break;
      case 'supprimer': await supprimerMatiere(id); break;
      case 'proteger': await proteger(); break;
      case 'chercher-maj': await chercherMiseAJour(); break;
      case 'maj': appliquerMiseAJour(); break;
      case 'sauver-puis-maj': if (await sauvegarder()) appliquerMiseAJour(); break;
      case 'recharger': location.reload(); break;
      default: break;
    }
  });
});

appEl.addEventListener('submit', (e) => {
  if (e.target.id !== 'form-matiere') return;
  e.preventDefault();
  const f = e.target;
  securise(() => ajouterMatiere(f.querySelector('#nom-matiere').value, couleurChoisie(f, 'couleur')));
});

document.addEventListener('input', (e) => {
  const groupe = e.target.dataset && e.target.dataset.perso;
  if (!groupe) return;
  const radio = e.target.closest('.nuancier').querySelector(`input[name="${groupe}"][value="perso"]`);
  if (radio) radio.checked = true;
});

appEl.addEventListener('change', (e) => {
  if (e.target.id === 'fichier-restauration') securise(() => lireFichierRestauration(e.target));
});

window.addEventListener('hashchange', () => { lireRoute(); state.formError = ''; render(); });

// Au retour sur l'app (le lendemain par exemple), on remet à jour le rappel de sauvegarde.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !state.fatal) securise(async () => { await chargerDonnees(); render(); });
});

/* ---------- Démarrage ---------- */
async function demarrer() {
  lireRoute();
  state.standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  try {
    await openDB();
    if (!(await getMeta('installedAt'))) {
      await setMeta('installedAt', new Date().toISOString());
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    }
    await chargerDonnees();
  } catch (err) {
    console.error(err);
    state.fatal = err && err.message ? err.message : 'Erreur inconnue.';
  }
  await verifierStockage();
  render();
  installerServiceWorker();
}

demarrer();
