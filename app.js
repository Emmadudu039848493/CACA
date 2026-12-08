// caca — version 1 complète : socle, tâches, calendrier, chronomètres, flashcards, pense-bête.
import { openDB, getAll, get, put, putMany, remove, getMeta, setMeta, saveTaskWithFiles, deleteTaskWithFiles } from './db.js';
import { buildBackupFile, verifyBackupFile, restoreVerified, saveFile } from './backup.js';
import {
  APP_VERSION, LOT, PALETTE, MATIERES_DEFAUT, sansAccent, COULEURS_TACHE, PRIORITES, REGLAGES_DEFAUT, state, hooks, $, esc, uid, pad, cle, deCle,
  aujourdhui, cleValide, dateLongue, dateCourte, moisLong, heure, quand, joursDepuis, mo, duree, dureeSec, encreSur, pluriel,
  toast, securise, openDialog, confirmer, ICON, nuancier, couleurChoisie, matiere, ecartJours, dateMoyenne,
} from './commun.js';
import {
  barreChrono, demarrerTic, actionsChrono, carteHeures, tempsTache, htmlSeances, supprimerSeance, brancherRendu,
} from './chrono.js';
import { pageCartes, pageRevision, pagePlan, actionsCartes, brancherEvenementsCartes, nouvelleSeance, aFaireAujourdhui } from './cartes.js';
import { actionsOutils, nombreBulle, sauvegardeDuJour, completeConseillee } from './outils.js';

const MAX_FICHIER = 25 * 1048576;
const DUREES = [0, 15, 25, 30, 45, 60, 90, 120, 150, 180, 240];

// Menu principal (Matières est rangé dans Réglages ; Révision et Journée dépendent d'autres pages).
const ROUTES = {
  accueil: 'Accueil', calendrier: 'Calendrier', taches: 'Tâches', cartes: 'Flashcards', plan: 'Plan', sauvegarde: 'Sauvegarde', reglages: 'Réglages',
};
const ROUTES_CACHEES = { jour: 'calendrier', revision: 'cartes', matieres: 'reglages' };
const TITRES = { jour: 'Journée', revision: 'Révision', matieres: 'Matières' };

const appEl = $('#app');

/* ---------- Données ---------- */
async function chargerDonnees() {
  const [subjects, tasks, sessions, decks, cards, reviews, notes] = await Promise.all(
    ['subjects', 'tasks', 'sessions', 'decks', 'cards', 'reviews', 'notes'].map((s) => getAll(s)),
  );
  state.subjects = subjects.sort((a, b) => a.order - b.order);
  state.folders = ((await getMeta('dossiers')) || []).slice().sort((a, b) => (a.order - b.order) || a.name.localeCompare(b.name, 'fr'));
  state.tasks = tasks;
  state.sessions = sessions;
  state.decks = decks.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  state.cards = cards;
  state.reviews = reviews;
  state.notes = notes;
  state.chrono = await getMeta('chrono');
  const reglages = await getMeta('reglages');
  state.settings = { ...REGLAGES_DEFAUT, ...(reglages || {}), srs: { ...REGLAGES_DEFAUT.srs, ...((reglages && reglages.srs) || {}) } };
  state.lastBackupAt = await getMeta('lastBackupAt');
  state.lastFullBackupAt = await getMeta('lastFullBackupAt');
  state.lastRestoreAt = await getMeta('lastRestoreAt');
}

// Ajoute une seule fois les matières de départ qui manquent (aucune n'est remplacée ni dupliquée).
async function semerMatieres() {
  if (await getMeta('matieresDefaut13')) return;
  const existantes = await getAll('subjects');
  const now = new Date().toISOString();
  let order = existantes.length ? Math.max(...existantes.map((x) => x.order)) + 1 : 0;
  const nouvelles = MATIERES_DEFAUT
    .filter(([nom]) => !existantes.some((x) => sansAccent(x.name) === sansAccent(nom)))
    .map(([nom, couleur]) => ({ id: uid(), name: nom, color: couleur, order: order++, createdAt: now, updatedAt: now }));
  if (nouvelles.length) await putMany('subjects', nouvelles);
  await setMeta('matieresDefaut13', now);
}

async function verifierStockage() {
  if (!navigator.storage) return;
  try { state.persisted = navigator.storage.persisted ? await navigator.storage.persisted() : null; } catch { state.persisted = null; }
  try { state.estimate = navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch { state.estimate = null; }
}

function trierTaches(liste, faitesEnBas = true) {
  return liste.slice().sort((a, b) => {
    if (faitesEnBas && a.done !== b.done) return a.done ? 1 : -1;
    const ha = a.time || '99:99'; const hb = b.time || '99:99';
    if (ha !== hb) return ha < hb ? -1 : 1;
    return PRIORITES[a.priority].ordre - PRIORITES[b.priority].ordre;
  });
}
const tachesDu = (k, faitesEnBas = true) => trierTaches(state.tasks.filter((t) => t.date === k), faitesEnBas);
const enRetard = () => trierTaches(state.tasks.filter((t) => !t.done && t.date && t.date < aujourdhui()));

/* ---------- Matières ---------- */
function validerNom(nom, sauf = null) {
  const n = nom.trim();
  if (!n) return 'Donne un nom à la matière.';
  if (n.length > 40) return '40 caractères maximum.';
  if (state.subjects.some((s) => s.id !== sauf && s.name.toLocaleLowerCase('fr') === n.toLocaleLowerCase('fr'))) return 'Cette matière existe déjà.';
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

async function modifierMatiere(id) {
  const s = matiere(id);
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
      await chargerDonnees(); render(); toast('Matière modifiée.');
      return true;
    },
  });
}

async function supprimerMatiere(id) {
  const s = matiere(id);
  if (!s) return;
  const liees = state.tasks.filter((t) => t.subjectId === id);
  const choix = await openDialog(`
    <h2>Supprimer « ${esc(s.name)} » ?</h2>
    <p class="texte">La matière disparaîtra de l’app. Les tâches, paquets et heures liés sont conservés, sans matière.</p>
    <p class="aide">Tu pourras la retrouver seulement en restaurant une sauvegarde faite avant.</p>
    <div class="actions"><button class="btn" data-choix="annuler" data-focus>Annuler</button><button class="btn danger" data-choix="ok">Supprimer</button></div>
  `);
  if (choix !== 'ok') return;
  const now = new Date().toISOString();
  if (liees.length) await putMany('tasks', liees.map((t) => ({ ...t, subjectId: null, updatedAt: now })));
  const paquets = state.decks.filter((d) => d.subjectId === id);
  if (paquets.length) await putMany('decks', paquets.map((d) => ({ ...d, subjectId: null, updatedAt: now })));
  if (state.folders.some((f) => f.subjectId === id)) await setMeta('dossiers', state.folders.map((f) => (f.subjectId === id ? { ...f, subjectId: null } : f)));
  await remove('subjects', id);
  await chargerDonnees(); render(); toast('Matière supprimée.');
}

/* ---------- Tâches ---------- */
async function cocher(id, fait) {
  const t = state.tasks.find((x) => x.id === id);
  if (!t) return;
  const now = new Date().toISOString();
  await put('tasks', { ...t, done: fait, doneAt: fait ? now : null, updatedAt: now });
  await chargerDonnees();
  render();
  const box = document.querySelector(`input[data-action="cocher"][data-id="${id}"]`);
  if (box) box.focus();
  toast(fait ? 'Tâche terminée.' : 'Tâche remise à faire.');
}

function htmlPJ(pj, fichiers) {
  if (!pj.length) return '<p class="aide">Aucun fichier ni lien.</p>';
  return `<ul class="pj-liste">${pj.map((a) => {
    const f = a.type === 'file' ? fichiers.get(a.id) : null;
    const taille = f && f.size ? ` · ${mo(f.size)}` : '';
    const ouvrir = a.type === 'link'
      ? `<a class="btn discret" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Ouvrir</a>`
      : `<button class="btn discret" data-choix="ouvrir-pj" data-pj="${a.id}">Ouvrir</button>`;
    return `<li class="pj">
      <span class="pj-icone">${a.type === 'link' ? ICON.lien : ICON.trombone}</span>
      <span class="pj-nom">${esc(a.name)}<span class="aide">${a.type === 'link' ? ' · lien' : taille}</span></span>
      ${ouvrir}
      <button class="btn icone discret" data-choix="retirer-pj" data-pj="${a.id}" aria-label="Retirer ${esc(a.name)}">${ICON.poubelle}</button>
    </li>`;
  }).join('')}</ul>`;
}

async function editerTache(id = null, defauts = {}) {
  const existante = id ? state.tasks.find((t) => t.id === id) : null;
  if (id && !existante) return;
  const t = existante || {
    id: uid(), title: '', color: COULEURS_TACHE[0].c, date: 'date' in defauts ? defauts.date : aujourdhui(), time: '', durationMin: 0,
    priority: 'normale', subjectId: null, notes: '', attachments: [], done: false, doneAt: null,
  };
  const pj = (t.attachments || []).map((a) => ({ ...a }));
  const fichiers = new Map();
  for (const a of pj) {
    if (a.type === 'file') { const f = await get('files', a.id); if (f) fichiers.set(a.id, f); }
  }
  const nouveaux = new Map();
  const opts = (liste, val) => liste.map(([v, n]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const html = `
    <h2>${existante ? 'Modifier la tâche' : 'Nouvelle tâche'}</h2>
    <div class="champ"><label for="t-titre">Texte de la tâche</label><input type="text" id="t-titre" maxlength="120" value="${esc(t.title)}" placeholder="Ex. : Révision chapitre 3" autocomplete="off"></div>
    <div class="champ"><span class="label">Couleur autour du texte</span>${nuancier('t-couleur', t.color, COULEURS_TACHE)}
      <p class="apercu">Aperçu <span id="t-apercu" class="puce-tache" style="background:${esc(t.color)};color:${encreSur(t.color)}">${esc(t.title || 'Ma tâche')}</span></p></div>
    <div class="grille-champs">
      <div class="champ"><label for="t-date">Jour</label><input type="date" id="t-date" value="${esc(t.date || '')}"></div>
      <div class="champ"><label for="t-heure">Heure</label><input type="time" id="t-heure" value="${esc(t.time || '')}"></div>
      <div class="champ"><label for="t-duree">Durée estimée</label><select id="t-duree">${opts(DUREES.map((m) => [m, m ? duree(m) : 'Non précisée']), t.durationMin || 0)}</select></div>
      <div class="champ"><label for="t-matiere">Matière</label><select id="t-matiere">${opts([['', 'Aucune'], ...state.subjects.map((s) => [s.id, s.name])], t.subjectId || '')}</select></div>
    </div>
    <label class="case"><input type="checkbox" id="t-sans-date" ${t.date ? '' : 'checked'}> Pas encore de jour (tâche non planifiée)</label>
    <div class="champ"><span class="label" id="t-prio-label">Priorité</span>
      <div class="segments" role="radiogroup" aria-labelledby="t-prio-label">
        ${Object.entries(PRIORITES).map(([v, p]) => `<label><input type="radio" name="t-prio" value="${v}" ${t.priority === v ? 'checked' : ''}><span>${p.n}</span></label>`).join('')}
      </div></div>
    <div class="champ"><label for="t-notes">Notes</label><textarea id="t-notes" rows="3" maxlength="4000">${esc(t.notes || '')}</textarea></div>
    <div class="champ"><span class="label">Fichiers et liens</span>
      <div id="t-pj">${htmlPJ(pj, fichiers)}</div>
      <div class="actions">
        <label class="btn" for="t-fichier">${ICON.trombone} Fichier (PDF, Word, image)</label>
        <input type="file" id="t-fichier" class="visually-hidden" multiple accept=".pdf,.doc,.docx,.odt,.txt,.ppt,.pptx,.xls,.xlsx,image/*,application/pdf">
        <button class="btn" data-choix="lien-form">${ICON.lien} Lien (Canva, Sheets, Gmail…)</button>
      </div>
      <div id="t-lien-form" class="lien-form" hidden>
        <div class="champ"><label for="t-lien-url">Adresse du lien</label><input type="url" id="t-lien-url" placeholder="https://…" inputmode="url" autocomplete="off"></div>
        <div class="champ"><label for="t-lien-nom">Nom affiché</label><input type="text" id="t-lien-nom" maxlength="80" placeholder="Ex. : Carte mentale Canva" autocomplete="off"></div>
        <div class="actions"><button class="btn primaire" data-choix="lien-ajouter">Ajouter le lien</button></div>
      </div>
    </div>
    ${existante ? `<div class="champ"><span class="label">Temps chronométré</span><div id="t-seances">${htmlSeances(t.id)}</div></div>` : ''}
    <p class="erreur" id="t-erreur" role="alert"></p>
    <div class="actions actions-bas">
      ${existante ? `<button class="btn discret" data-choix="supprimer">${ICON.poubelle} Supprimer</button><span class="espace"></span>` : ''}
      <button class="btn" data-choix="annuler">Annuler</button>
      <button class="btn primaire" data-choix="ok">${existante ? 'Enregistrer' : 'Créer la tâche'}</button>
    </div>`;

  const rafraichirPJ = (d) => { d.querySelector('#t-pj').innerHTML = htmlPJ(pj, new Map([...fichiers, ...[...nouveaux].map(([k, f]) => [k, { size: f.size }])])); };
  const erreur = (d, m) => { d.querySelector('#t-erreur').textContent = m; };

  const promesse = openDialog(html, {
    'lien-form': (d) => { const f = d.querySelector('#t-lien-form'); f.hidden = !f.hidden; if (!f.hidden) d.querySelector('#t-lien-url').focus(); return false; },
    'lien-ajouter': (d) => {
      let url = d.querySelector('#t-lien-url').value.trim();
      if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
      let ok = false;
      try { const u = new URL(url); ok = u.protocol === 'https:' || u.protocol === 'http:'; } catch { ok = false; }
      if (!ok) { erreur(d, 'Colle une adresse de lien complète (elle commence par https://).'); return false; }
      const nom = d.querySelector('#t-lien-nom').value.trim() || new URL(url).hostname.replace(/^www\./, '');
      pj.push({ id: uid(), type: 'link', name: nom, url });
      d.querySelector('#t-lien-url').value = ''; d.querySelector('#t-lien-nom').value = '';
      d.querySelector('#t-lien-form').hidden = true;
      erreur(d, ''); rafraichirPJ(d);
      return false;
    },
    'retirer-pj': (d, b) => {
      const i = pj.findIndex((a) => a.id === b.dataset.pj);
      if (i >= 0) { nouveaux.delete(pj[i].id); pj.splice(i, 1); }
      rafraichirPJ(d);
      return false;
    },
    'ouvrir-pj': (d, b) => {
      const pid = b.dataset.pj;
      const a = pj.find((x) => x.id === pid);
      const blob = nouveaux.get(pid) || (fichiers.get(pid) && fichiers.get(pid).blob);
      if (!a || !blob) return false;
      const file = blob instanceof File ? blob : new File([blob], a.name, { type: blob.type });
      const url = URL.createObjectURL(file);
      const w = window.open(url, '_blank');
      if (!w) saveFile(file).catch(() => {});
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return false;
    },
    'seance-suppr': async (d, b) => {
      await supprimerSeance(b.dataset.seance);
      d.querySelector('#t-seances').innerHTML = htmlSeances(t.id);
      toast('Séance supprimée.');
      return false;
    },
    supprimer: async () => {
      const choix = await confirmer(`Supprimer « ${t.title} » ?`, 'La tâche et ses fichiers joints seront supprimés. Le temps déjà chronométré reste compté dans les heures.', 'Supprimer');
      if (choix !== 'ok') { editerTache(t.id); return true; }
      if (state.chrono && state.chrono.taskId === t.id) { await setMeta('chrono', null); state.chrono = null; }
      await deleteTaskWithFiles(t.id, (t.attachments || []).filter((a) => a.type === 'file').map((a) => a.id));
      await chargerDonnees(); render(); toast('Tâche supprimée.');
      return true;
    },
    ok: async (d) => {
      const titre = d.querySelector('#t-titre').value.trim();
      if (!titre) { erreur(d, 'Écris le texte de la tâche.'); d.querySelector('#t-titre').focus(); return false; }
      const sansDate = d.querySelector('#t-sans-date').checked;
      const date = d.querySelector('#t-date').value;
      if (!sansDate && !cleValide(date)) { erreur(d, 'Choisis un jour, ou coche « Pas encore de jour ».'); return false; }
      const now = new Date().toISOString();
      const tache = {
        ...t,
        title: titre,
        color: couleurChoisie(d, 't-couleur', COULEURS_TACHE),
        date: sansDate ? null : date,
        time: sansDate ? '' : d.querySelector('#t-heure').value,
        durationMin: Number(d.querySelector('#t-duree').value) || 0,
        priority: (d.querySelector('input[name="t-prio"]:checked') || {}).value || 'normale',
        subjectId: d.querySelector('#t-matiere').value || null,
        notes: d.querySelector('#t-notes').value.trim(),
        attachments: pj.map(({ id: pid, type, name, url }) => (type === 'link' ? { id: pid, type, name, url } : { id: pid, type, name })),
        createdAt: t.createdAt || now,
        updatedAt: now,
      };
      const nouveauxFichiers = [...nouveaux].filter(([k]) => pj.some((a) => a.id === k))
        .map(([k, f]) => ({ id: k, name: f.name, type: f.type || 'application/octet-stream', size: f.size, blob: f, createdAt: now }));
      const avant = (t.attachments || []).filter((a) => a.type === 'file').map((a) => a.id);
      const retires = avant.filter((k) => !pj.some((a) => a.id === k));
      await saveTaskWithFiles(tache, nouveauxFichiers, retires);
      await chargerDonnees(); render();
      toast(existante ? 'Tâche enregistrée.' : 'Tâche créée.');
      return true;
    },
  }, 'dialog-large');

  const d = $('#dialog');
  const apercu = () => {
    const c = couleurChoisie(d, 't-couleur', COULEURS_TACHE);
    const el = d.querySelector('#t-apercu');
    if (!el) return;
    el.style.background = c; el.style.color = encreSur(c);
    el.textContent = d.querySelector('#t-titre').value.trim() || 'Ma tâche';
  };
  const majSansDate = () => {
    const off = d.querySelector('#t-sans-date').checked;
    d.querySelector('#t-date').disabled = off; d.querySelector('#t-heure').disabled = off;
  };
  majSansDate();
  d.oninput = apercu;
  d.onchange = (e) => {
    if (e.target.id === 't-sans-date') { majSansDate(); return; }
    if (e.target.id === 't-fichier') {
      const liste = [...(e.target.files || [])];
      e.target.value = '';
      liste.forEach((f) => {
        if (f.size > MAX_FICHIER) { erreur(d, `« ${f.name} » dépasse 25 Mo : garde-le dans Fichiers et ajoute plutôt un lien.`); return; }
        const pid = uid();
        nouveaux.set(pid, f);
        pj.push({ id: pid, type: 'file', name: f.name });
      });
      rafraichirPJ(d);
      return;
    }
    apercu();
  };
  await promesse;
}

/* ---------- Sauvegarde ---------- */
async function sauvegarder(complete = false) {
  const file = await buildBackupFile(APP_VERSION, complete);
  let res = await saveFile(file);
  if (res === 'needs-tap') {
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
    if (complete) { await setMeta('lastFullBackupAt', now); state.lastFullBackupAt = now; }
    render();
    toast(`${complete ? 'Sauvegarde complète' : 'Sauvegarde rapide'} ${res === 'shared' ? 'enregistrée' : 'téléchargée'} (${mo(file.size)}).`);
    return true;
  }
  toast('Sauvegarde annulée : rien n’a été enregistré.');
  return false;
}

async function lireFichierRestauration(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  if (file.size > 1024 * 1048576) { toast('Fichier trop lourd pour être une sauvegarde.'); return; }
  const v = await verifyBackupFile(file);
  if (!v.ok) {
    await openDialog(`
      <h2>Ce fichier ne peut pas être restauré</h2>
      <ul class="texte">${v.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
      <p class="aide">Tes données actuelles n’ont pas été modifiées.</p>
      <div class="actions"><button class="btn primaire" data-choix="ok" data-focus>Compris</button></div>
    `);
    return;
  }
  const s = v.summary;
  const contenu = [pluriel(s.subjects, 'matière'), pluriel(s.tasks, 'tâche'), pluriel(s.cards, 'flashcard'), pluriel(s.sessions, 'séance'),
    v.kind === 'complete' ? pluriel(s.files, 'fichier joint', 'fichiers joints') : 'sans fichiers joints'].join(' · ');
  const choix = await openDialog(`
    <h2>Restaurer cette sauvegarde ?</h2>
    <div class="carte vert"><p class="texte" style="color:inherit"><b>Fichier vérifié</b> · sauvegarde ${v.kind === 'complete' ? 'complète' : 'rapide'} du ${esc(quand(s.exportedAt))}<br>${esc(contenu)}</p></div>
    <p class="texte">La restauration <b>remplace les données actuelles</b> de l’app par celles de ce fichier.${v.kind === 'complete' ? '' : ' Les fichiers joints déjà présents dans l’app sont conservés.'}</p>
    <p class="aide">Conseil : sauvegarde d’abord l’état actuel, pour pouvoir revenir en arrière.</p>
    <div class="actions">
      <button class="btn" data-choix="annuler" data-focus>Annuler</button>
      <button class="btn" data-choix="sauver">Sauvegarder d’abord</button>
      <button class="btn danger" data-choix="ok">Restaurer</button>
    </div>
  `);
  if (choix === 'sauver') {
    const ok = await sauvegarder(v.kind === 'complete');
    if (!ok) return;
    const confirme = await confirmer('État actuel sauvegardé', `Restaurer maintenant la sauvegarde du ${quand(s.exportedAt)} ?`, 'Restaurer');
    if (confirme !== 'ok') return;
  } else if (choix !== 'ok') {
    return;
  }
  await restoreVerified(v);
  await chargerDonnees();
  nouvelleSeance();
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
    if (state.reg.waiting || state.reg.installing) toast('Nouvelle version trouvée.');
    else toast('L’app est à jour.');
  } catch {
    toast('Pas de connexion : réessaie quand l’iPad est en ligne.');
  }
}

/* ---------- Affichage : éléments communs ---------- */
function nav() {
  const rappel = !sauvegardeDuJour();
  const actif = ROUTES_CACHEES[state.route] || state.route;
  const dues = aFaireAujourdhui();
  const nbCartes = dues.numeriques.length + dues.papier.length;
  return `<nav class="nav" aria-label="Menu principal">
    <div class="nav-titre"><img src="icon-192.png" alt=""> caca</div>
    ${Object.entries(ROUTES).map(([id, nom]) => `
      <a href="#/${id}" ${actif === id ? 'aria-current="page"' : ''}>${ICON[id]}<span>${nom}</span>${(id === 'sauvegarde' && rappel) || (id === 'cartes' && nbCartes) ? `<span class="pastille" aria-label="${id === 'cartes' ? `${nbCartes} à réviser` : 'Sauvegarde à faire'}"></span>` : ''}</a>`).join('')}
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

function ligneTache(t, { avecDate = false } = {}) {
  const m = matiere(t.subjectId);
  const p = PRIORITES[t.priority] || PRIORITES.normale;
  const nbPJ = (t.attachments || []).length;
  const temps = tempsTache(t.id);
  const actif = state.chrono && state.chrono.taskId === t.id;
  const infos = [
    avecDate && t.date ? `<span>${esc(dateCourte(t.date))}</span>` : '',
    t.durationMin ? `<span>${duree(t.durationMin)}</span>` : '',
    `<span style="color:${p.c};font-weight:800">${p.n}</span>`,
    m ? `<span class="puce-mini"><span class="point" style="background:${esc(m.color)}"></span>${esc(m.name)}</span>` : '',
    nbPJ ? `<span class="puce-mini">${ICON.trombone}${nbPJ}</span>` : '',
    temps ? `<span class="puce-mini">⏱ ${dureeSec(temps)}</span>` : '',
  ].filter(Boolean).join('<span aria-hidden="true">·</span>');
  return `<li class="tache ${t.done ? 'faite' : ''}">
    <input type="checkbox" data-action="cocher" data-id="${t.id}" ${t.done ? 'checked' : ''} aria-label="${t.done ? 'Remettre à faire' : 'Terminer'} : ${esc(t.title)}">
    <button class="tache-corps" data-action="editer-tache" data-id="${t.id}">
      <span class="puce-tache" style="background:${esc(t.color)};color:${encreSur(t.color)}">${t.time ? `<b>${esc(t.time)}</b> · ` : ''}${esc(t.title)}</span>
      <span class="tache-infos">${infos}</span>
    </button>
    ${t.done ? '' : `<button class="btn icone chrono-btn ${actif ? 'actif' : ''}" data-action="${actif ? (state.chrono.startedAt ? 'chrono-pause' : 'chrono-reprendre') : 'chrono-lancer'}" data-id="${t.id}" aria-label="${actif ? (state.chrono.startedAt ? 'Mettre en pause' : 'Reprendre') : 'Lancer le chronomètre'} : ${esc(t.title)}">${actif && state.chrono.startedAt ? ICON.pause : ICON.play}</button>`}
  </li>`;
}

function listeTaches(liste, opts) {
  return liste.length ? `<ul class="taches">${liste.map((t) => ligneTache(t, opts)).join('')}</ul>` : '';
}

function texteDerniere() {
  const j = joursDepuis(state.lastBackupAt);
  if (j === null) return 'Aucune sauvegarde pour l’instant.';
  if (j === 0) return `Dernière sauvegarde aujourd’hui à ${heure(new Date(state.lastBackupAt))}.`;
  if (j === 1) return 'Dernière sauvegarde hier.';
  return `Dernière sauvegarde il y a ${j} jours.`;
}

function carteSauvegarde() {
  const ok = sauvegardeDuJour();
  const complete = completeConseillee();
  return `<section class="carte ${ok ? 'vert' : 'rose'}" aria-labelledby="titre-sauv">
    <span class="etiquette" style="color:inherit">Sauvegarde du jour</span>
    <h2 id="titre-sauv">${ok ? 'C’est fait pour aujourd’hui' : 'Pas encore faite aujourd’hui'}</h2>
    <p class="texte" style="color:inherit">${esc(texteDerniere())}</p>
    ${complete ? `<p class="texte" style="color:inherit"><b>Sauvegarde complète conseillée</b> (avec tes PDF) : ${state.lastFullBackupAt ? `la dernière date d’il y a ${joursDepuis(state.lastFullBackupAt)} jours` : 'tu n’en as pas encore fait'}.</p>` : ''}
    <div class="actions">
      ${ok ? '' : '<button class="btn primaire" data-action="sauvegarder">Sauvegarde rapide</button>'}
      ${complete ? '<button class="btn" data-action="sauvegarder-complete">Sauvegarde complète</button>' : ''}
    </div>
  </section>`;
}

/* ---------- Pages ---------- */
function pageAccueil() {
  const m = state.subjects;
  const duJour = tachesDu(aujourdhui());
  const faites = duJour.filter((t) => t.done).length;
  const retard = enRetard();
  const cartes = aFaireAujourdhui();
  const j = ecartJours(aujourdhui(), state.settings.objectif);
  return `
    <div class="entete"><div><h1 tabindex="-1">Bonjour</h1><p class="sous-titre">${esc(dateLongue())}${j >= 0 ? ` · <b>J-${j}</b> avant les écrits` : ''}</p></div>
      <button class="btn primaire" data-action="nouvelle-tache">${ICON.plus} Tâche</button></div>
    <div class="grille">
      ${carteHeures(new Date(), { accueil: true })}
      <section class="carte" aria-labelledby="titre-jour">
        <span class="etiquette">Aujourd’hui</span>
        <h2 id="titre-jour">${duJour.length ? `${faites} tâche${faites > 1 ? 's' : ''} sur ${duJour.length} terminée${faites > 1 ? 's' : ''}` : 'Rien de prévu'}</h2>
        ${duJour.length ? `<div class="jauge" aria-hidden="true"><div style="width:${Math.round((faites / duJour.length) * 100)}%"></div></div>` : ''}
        ${listeTaches(duJour.slice(0, 4))}
        ${retard.length ? `<p class="texte"><a href="#/taches"><b>${pluriel(retard.length, 'tâche')} en retard</b></a> : à reprogrammer.</p>` : ''}
        <div class="actions"><a class="btn" href="#/jour/${aujourdhui()}">Voir ma journée</a></div>
      </section>
      <section class="carte mauve" aria-labelledby="titre-fc">
        <span class="etiquette" style="color:#4E3A5C">Flashcards</span>
        <h2 id="titre-fc">${cartes.numeriques.length ? `${pluriel(cartes.numeriques.length, 'carte')} à réviser` : 'Rien à réviser en numérique'}</h2>
        ${cartes.papier.length ? `<p class="texte">Et ${pluriel(cartes.papier.length, 'carte papier', 'cartes papier')} à sortir.</p>` : ''}
        ${cartes.plan.nouvelles.length ? `<p class="texte">${pluriel(cartes.plan.nouvelles.length, 'carte')} jamais vue${cartes.plan.nouvelles.length > 1 ? 's' : ''} · rythme : ${cartes.plan.quota} nouvelle${cartes.plan.quota > 1 ? 's' : ''} par jour.</p>` : ''}
        <div class="actions">${cartes.numeriques.length ? '<a class="btn mauve" href="#/revision">Réviser</a>' : ''}<a class="btn" href="#/cartes">Mes flashcards</a></div>
      </section>
      ${carteSauvegarde()}
      <section class="carte" aria-labelledby="titre-mat">
        <span class="etiquette">Mes matières</span>
        <h2 id="titre-mat">${m.length ? pluriel(m.length, 'matière') : 'Aucune matière'}</h2>
        ${m.length ? `<div class="puces">${m.map((s) => `<span class="puce"><span class="point" style="background:${esc(s.color)}"></span>${esc(s.name)}</span>`).join('')}</div>` : '<p class="texte">Crée tes matières : elles serviront partout dans l’app.</p>'}
        <div class="actions"><a class="btn" href="#/matieres">${m.length ? 'Gérer les matières' : 'Créer mes matières'}</a></div>
      </section>
    </div>`;
}

function pageCalendrier() {
  const base = state.param && /^\d{4}-\d{2}$/.test(state.param) ? deCle(`${state.param}-01`) : new Date();
  const debut = new Date(base.getFullYear(), base.getMonth(), 1);
  const decalage = (debut.getDay() + 6) % 7;
  const premier = new Date(debut); premier.setDate(1 - decalage);
  const finMois = new Date(base.getFullYear(), base.getMonth() + 1, 0);
  const nbCases = Math.ceil((decalage + finMois.getDate()) / 7) * 7;
  const auj = aujourdhui();
  const prec = new Date(base.getFullYear(), base.getMonth() - 1, 1);
  const suiv = new Date(base.getFullYear(), base.getMonth() + 1, 1);
  const cm = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const cases = [];
  for (let i = 0; i < nbCases; i++) {
    const d = new Date(premier); d.setDate(premier.getDate() + i);
    const k = cle(d);
    const liste = tachesDu(k, false);
    const horsMois = d.getMonth() !== base.getMonth();
    const charge = liste.filter((t) => !t.done).length;
    const visibles = liste.slice(0, 2);
    cases.push(`<div class="jour ${horsMois ? 'hors-mois' : ''} ${k === auj ? 'aujourdhui' : ''}" data-action="ouvrir-jour" data-jour="${k}">
      <div class="jour-tete">
        <button class="jour-num" data-action="ouvrir-jour" data-jour="${k}" aria-label="${esc(dateLongue(d))}${liste.length ? `, ${pluriel(liste.length, 'tâche')}` : ''}">${d.getDate()}</button>
        <span class="charge" aria-hidden="true">${'●'.repeat(Math.min(charge, 3))}</span>
      </div>
      ${visibles.map((t) => `<div class="mini-tache ${t.done ? 'faite' : ''}" style="background:${esc(t.color)};color:${encreSur(t.color)}">
        <input type="checkbox" data-action="cocher" data-id="${t.id}" ${t.done ? 'checked' : ''} aria-label="${t.done ? 'Remettre à faire' : 'Terminer'} : ${esc(t.title)}">
        <span>${esc(t.title)}</span></div>`).join('')}
      ${liste.length > 2 ? `<span class="autres">+${liste.length - 2} autre${liste.length - 2 > 1 ? 's' : ''}</span>` : ''}
    </div>`);
  }
  return `
    <div class="entete">
      <h1 tabindex="-1">${esc(moisLong(base))}</h1>
      <div class="actions">
        <a class="btn icone" href="#/calendrier/${cm(prec)}" aria-label="Mois précédent">${ICON.gauche}</a>
        <a class="btn" href="#/calendrier">Aujourd’hui</a>
        <a class="btn icone" href="#/calendrier/${cm(suiv)}" aria-label="Mois suivant">${ICON.droite}</a>
        <button class="btn icone" data-action="calculatrice" aria-label="Calculatrice">${ICON.calculatrice}</button>
        <button class="btn primaire" data-action="nouvelle-tache">${ICON.plus} Tâche</button>
      </div>
    </div>
    ${carteHeures(base)}
    <div class="semaine" aria-hidden="true">${['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((j) => `<span>${j}</span>`).join('')}</div>
    <div class="mois">${cases.join('')}</div>
    <p class="aide">Touche un jour pour voir sa journée. Les points indiquent le nombre de tâches restantes.</p>`;
}

function pageJour() {
  const k = cleValide(state.param) ? state.param : aujourdhui();
  const d = deCle(k);
  const liste = tachesDu(k);
  const faites = liste.filter((t) => t.done).length;
  const total = liste.reduce((s, t) => s + (t.durationMin || 0), 0);
  const travaille = state.sessions.filter((s) => s.date === k).reduce((s, x) => s + x.seconds, 0);
  const prec = new Date(d); prec.setDate(d.getDate() - 1);
  const suiv = new Date(d); suiv.setDate(d.getDate() + 1);
  const titre = dateLongue(d);
  const infos = [liste.length ? `${faites} sur ${liste.length} terminée${faites > 1 ? 's' : ''}` : 'Aucune tâche ce jour-là', total ? `${duree(total)} prévues` : '', travaille ? `${dureeSec(travaille)} chronométrées` : ''].filter(Boolean).join(' · ');
  return `
    <div class="entete">
      <div><h1 tabindex="-1">${esc(titre.charAt(0).toUpperCase() + titre.slice(1))}</h1><p class="sous-titre">${infos}</p></div>
      <div class="actions">
        <a class="btn icone" href="#/jour/${cle(prec)}" aria-label="Jour précédent">${ICON.gauche}</a>
        <a class="btn" href="#/calendrier/${k.slice(0, 7)}">Mois</a>
        <a class="btn icone" href="#/jour/${cle(suiv)}" aria-label="Jour suivant">${ICON.droite}</a>
        <button class="btn primaire" data-action="nouvelle-tache" data-jour="${k}">${ICON.plus} Tâche</button>
      </div>
    </div>
    ${liste.length ? `<div class="jauge" aria-hidden="true"><div style="width:${Math.round((faites / liste.length) * 100)}%"></div></div>` : ''}
    <section class="carte">${liste.length ? listeTaches(liste) : '<p class="vide">Rien de prévu. Ajoute une tâche avec le bouton « Tâche ».</p>'}</section>
    <p class="aide">Le bouton ▶ lance le chronomètre d’une tâche : le temps est ajouté à sa matière.</p>`;
}

function pageTaches() {
  const auj = aujourdhui();
  const nonPlanifiees = trierTaches(state.tasks.filter((t) => !t.date && !t.done));
  const retard = enRetard();
  const duJour = tachesDu(auj).filter((t) => !t.done);
  const avenir = state.tasks.filter((t) => !t.done && t.date && t.date > auj).sort((a, b) => (a.date + (a.time || '99')).localeCompare(b.date + (b.time || '99')));
  const il14 = new Date(); il14.setDate(il14.getDate() - 14);
  const faites = state.tasks.filter((t) => t.done && t.doneAt && new Date(t.doneAt) >= il14).sort((a, b) => b.doneAt.localeCompare(a.doneAt));
  const bloc = (titre, liste, aide, opts) => `<section class="carte" aria-label="${esc(titre)}">
    <div class="carte-tete"><h2>${esc(titre)}</h2><span class="compteur">${liste.length}</span></div>
    ${liste.length ? listeTaches(liste, opts) : `<p class="vide">${esc(aide)}</p>`}</section>`;
  return `
    <div class="entete"><div><h1 tabindex="-1">Tâches</h1><p class="sous-titre">Touche une tâche pour la modifier, lui donner un jour ou y joindre des fichiers.</p></div>
      <button class="btn primaire" data-action="nouvelle-tache" data-jour="">${ICON.plus} Tâche</button></div>
    ${retard.length ? bloc('En retard', retard, '', { avecDate: true }) : ''}
    ${bloc('Aujourd’hui', duJour, 'Rien à faire aujourd’hui.', {})}
    ${bloc('Non planifiées', nonPlanifiees, 'Aucune tâche en attente d’un jour.', {})}
    ${bloc('À venir', avenir, 'Rien de prévu pour les prochains jours.', { avecDate: true })}
    ${faites.length ? bloc('Terminées ces 14 derniers jours', faites, '', { avecDate: true }) : ''}`;
}

function pageMatieres() {
  const libre = PALETTE.find((p) => !state.subjects.some((s) => s.color.toLowerCase() === p.c.toLowerCase())) || PALETTE[0];
  const n = state.subjects.length;
  return `
    <div class="entete"><div><h1 tabindex="-1">Matières</h1><p class="sous-titre">Chaque matière a sa couleur, utilisée partout : tâches, heures, flashcards.</p></div><a class="btn" href="#/reglages">Réglages</a></div>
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
        <span class="etiquette">Deux sortes de sauvegarde</span>
        <h2 id="titre-hist" class="visually-hidden">Sauvegarder</h2>
        <p class="texte"><b>Rapide</b> (chaque jour) : toutes tes données sans les fichiers joints. Quelques Ko.</p>
        <p class="texte"><b>Complète</b> (chaque semaine) : tout, PDF et fichiers joints compris.</p>
        <div class="stat"><span>Dernière sauvegarde</span><b>${esc(quand(state.lastBackupAt))}</b></div>
        <div class="stat"><span>Dernière complète</span><b>${esc(quand(state.lastFullBackupAt))}</b></div>
        <div class="stat"><span>Dernière restauration</span><b>${esc(quand(state.lastRestoreAt))}</b></div>
        <div class="actions"><button class="btn primaire" data-action="sauvegarder">Sauvegarde rapide</button><button class="btn" data-action="sauvegarder-complete">Sauvegarde complète</button></div>
      </section>
    </div>
    <section class="carte" aria-labelledby="titre-rest">
      <h2 id="titre-rest">Restaurer une sauvegarde</h2>
      <p class="texte">Choisis un fichier <b>caca-sauvegarde-….json</b> ou <b>….zip</b>. L’app vérifie d’abord qu’il est complet et intact, et te montre ce qu’il contient avant de remplacer quoi que ce soit.</p>
      <div class="actions">
        <label class="btn" for="fichier-restauration">Choisir un fichier de sauvegarde</label>
        <input type="file" id="fichier-restauration" accept=".json,.zip,application/json,application/zip" class="visually-hidden">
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
        <p class="texte">Enregistre-les dans un dossier « Sauvegardes caca » de l’app Fichiers. Garde les 7 dernières rapides et 1 ou 2 complètes sur l’iPad ; copie la complète de la semaine sur ton PC.</p>
        <p class="texte">Avant de supprimer l’icône de l’app, fais toujours une sauvegarde complète : supprimer l’icône efface ses données.</p>
      </section>
    </div>`;
}

function pageReglages() {
  return `
    <div class="entete"><div><h1 tabindex="-1">Réglages</h1><p class="sous-titre">Ton app, sans compte, sans abonnement, sans envoi de données.</p></div></div>
    <div class="grille">
      <section class="carte" aria-labelledby="titre-mat-r">
        <h2 id="titre-mat-r">Matières</h2>
        <p class="texte">${state.subjects.length ? esc(state.subjects.map((s) => s.name).join(', ')) : 'Aucune matière.'}</p>
        <div class="actions"><a class="btn" href="#/matieres">Gérer les matières</a></div>
      </section>
      <section class="carte" aria-labelledby="titre-presets">
        <h2 id="titre-presets">Préréglages du chronomètre</h2>
        <div class="puces">${state.settings.presets.map((m) => `<span class="puce">${duree(m)} <button class="btn-puce" data-action="preset-suppr" data-min="${m}" aria-label="Retirer ${duree(m)}">×</button></span>`).join('')}</div>
        <p class="aide">Ajoute un préréglage au moment de lancer un chronomètre (« + Mon préréglage »).</p>
      </section>
      <section class="carte mauve" aria-labelledby="titre-ics">
        <h2 id="titre-ics">Rappels dans l’app Calendrier</h2>
        <p class="texte">L’app ne peut pas envoyer de notification quand elle est fermée. Elle peut en revanche ajouter tes tâches et des rappels quotidiens dans Calendrier, qui te prévient sur l’iPad (et sur l’iPhone si Calendrier est synchronisé).</p>
        <div class="actions"><button class="btn mauve" data-action="ics-exporter">Créer les rappels</button></div>
      </section>
      <section class="carte" aria-labelledby="titre-version">
        <h2 id="titre-version">Version</h2>
        <div class="stat"><span>Version de l’app</span><b>${APP_VERSION} · ${LOT}</b></div>
        <div class="stat"><span>Ouverte depuis</span><b>${state.standalone ? 'l’icône de l’écran d’accueil' : 'le navigateur'}</b></div>
        <div class="stat"><span>Hors ligne</span><b>${state.reg ? 'prêt' : 'pas encore prêt'}</b></div>
        <div class="actions"><button class="btn" data-action="chercher-maj">Rechercher une mise à jour</button></div>
      </section>
      <section class="carte beige" aria-labelledby="titre-donnees">
        <h2 id="titre-donnees">Tes données</h2>
        <p class="texte">Tout est enregistré uniquement sur cet appareil. Rien n’est envoyé sur internet : seules les mises à jour de l’app sont téléchargées. Les liens que tu ajoutes s’ouvrent dans leur propre app (Canva, Google, Gmail…).</p>
      </section>
    </div>`;
}

function pageErreur() {
  return `<section class="carte rose" role="alert"><h1 tabindex="-1">L’app n’a pas pu ouvrir tes données</h1>
    <p class="texte">${esc(state.fatal)}</p>
    <p class="aide">Ferme complètement l’app puis rouvre-la. Si le problème continue, garde ta dernière sauvegarde en lieu sûr.</p>
    <div class="actions"><button class="btn primaire" data-action="recharger">Réessayer</button></div></section>`;
}

function boutonBulle() {
  if (state.fatal) return '';
  const n = nombreBulle();
  return `<button class="bulle-btn" data-action="bulle-ouvrir" aria-label="Ouvrir le pense-bête${n ? `, ${n} élément${n > 1 ? 's' : ''}` : ''}">${ICON.bulle}${n ? `<span class="bulle-nb" aria-hidden="true">${n > 9 ? '9+' : n}</span>` : ''}</button>`;
}

let routePrecedente = null;
function render() {
  const pages = {
    accueil: pageAccueil, calendrier: pageCalendrier, jour: pageJour, taches: pageTaches, cartes: pageCartes, revision: pageRevision,
    plan: pagePlan, matieres: pageMatieres, sauvegarde: pageSauvegarde, reglages: pageReglages,
  };
  const contenu = state.fatal ? pageErreur() : pages[state.route]();
  const scroll = window.scrollY;
  appEl.innerHTML = `${nav()}<main class="main" id="principal">${bandeaux()}${state.fatal ? '' : barreChrono()}${contenu}</main>${boutonBulle()}`;
  appEl.removeAttribute('aria-busy');
  document.title = `${TITRES[state.route] || ROUTES[state.route]} · caca`;
  const cleRoute = `${state.route}/${state.param || ''}`;
  if (routePrecedente !== null && routePrecedente !== cleRoute) {
    const h1 = appEl.querySelector('h1');
    if (h1) h1.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  } else {
    window.scrollTo(0, scroll);
  }
  routePrecedente = cleRoute;
}

function lireRoute() {
  const [r, p] = location.hash.replace(/^#\/?/, '').split('/');
  if (r === 'jour') { state.route = 'jour'; state.param = p || aujourdhui(); return; }
  if (r === 'apropos') { state.route = 'reglages'; state.param = null; return; }
  state.route = ROUTES[r] || TITRES[r] ? r : 'accueil';
  state.param = p || null;
}

hooks.render = render;
hooks.charger = chargerDonnees;
brancherRendu(render);

/* ---------- Événements ---------- */
const actions = {
  ...actionsChrono, ...actionsCartes, ...actionsOutils,
  sauvegarder: () => sauvegarder(false),
  'sauvegarder-complete': () => sauvegarder(true),
  monter: (el) => deplacer(el.dataset.id, -1),
  descendre: (el) => deplacer(el.dataset.id, 1),
  modifier: (el) => modifierMatiere(el.dataset.id),
  supprimer: (el) => supprimerMatiere(el.dataset.id),
  proteger: () => proteger(),
  'chercher-maj': () => chercherMiseAJour(),
  maj: () => appliquerMiseAJour(),
  'sauver-puis-maj': async () => { if (await sauvegarder(false)) appliquerMiseAJour(); },
  recharger: () => location.reload(),
  'nouvelle-tache': (el) => editerTache(null, { date: el.dataset.jour === undefined ? (state.route === 'jour' ? state.param : aujourdhui()) : (el.dataset.jour || null) }),
  'editer-tache': (el) => editerTache(el.dataset.id),
  'ouvrir-jour': (el) => { location.hash = `#/jour/${el.dataset.jour}`; },
  'preset-suppr': async (el) => {
    const m = Number(el.dataset.min);
    if (state.settings.presets.length <= 1) { toast('Garde au moins un préréglage.'); return; }
    state.settings = { ...state.settings, presets: state.settings.presets.filter((x) => x !== m) };
    await setMeta('reglages', state.settings);
    render();
    toast(`Préréglage ${duree(m)} retiré.`);
  },
};

appEl.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  if (el.getAttribute('aria-disabled') === 'true') { e.preventDefault(); return; }
  const { action, id } = el.dataset;
  if (action === 'cocher') { securise(() => cocher(id, el.checked)); return; }
  const fn = actions[action];
  if (fn) securise(() => fn(el));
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
brancherEvenementsCartes(appEl);

window.addEventListener('hashchange', () => {
  lireRoute();
  state.formError = '';
  if (state.route === 'revision') nouvelleSeance();
  render();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !state.fatal && !$('#dialog').open) securise(async () => { await chargerDonnees(); render(); });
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
    await semerMatieres();
    await chargerDonnees();
  } catch (err) {
    console.error(err);
    state.fatal = err && err.message ? err.message : 'Erreur inconnue.';
  }
  await verifierStockage();
  if (state.route === 'revision') nouvelleSeance();
  render();
  demarrerTic();
  installerServiceWorker();
}

demarrer();
