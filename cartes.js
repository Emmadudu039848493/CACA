// Lot 4 : flashcards (numériques et papier), méthode des J, import et plan de révision.
import { batch, setMeta } from './db.js';
import {
  state, $, esc, uid, aujourdhui, ajouterJours, ecartJours, dateMoyenne, toast, openDialog, confirmer,
  ICON, matiere, rafraichir, pluriel, PALETTE, hooks,
} from './commun.js';

export const TYPES = ['Définition', 'Repère', 'Cas de classe', 'Oral', 'Autre'];
const NOTES = {
  revoir: { n: 'À revoir', classe: 'note-revoir' },
  difficile: { n: 'Difficile', classe: 'note-difficile' },
  savais: { n: 'Je savais', classe: 'note-savais' },
};

/* ---------- Méthode des J (répétition espacée) ---------- */
export const estNouvelle = (c) => !c.srs || !c.srs.reps;
export const aReviser = (c, k = aujourdhui()) => !estNouvelle(c) && c.srs.due <= k;

function intervalles(c, g) {
  const r = state.settings.srs;
  const s = c.srs || {};
  if (!s.reps) return { iv: g === 'revoir' ? r.again : g === 'difficile' ? r.hard : r.good, ease: r.ease };
  const ease = s.ease || r.ease;
  if (g === 'revoir') return { iv: r.again, ease: Math.max(1.3, ease - 0.2), lapse: true };
  if (g === 'difficile') return { iv: Math.max(r.hard, Math.round((s.interval || 1) * 1.2)), ease: Math.max(1.3, ease - 0.15) };
  return { iv: Math.max(r.good, Math.round((s.interval || 1) * ease)), ease };
}

// Texte affiché sur les boutons : « demain », « J+3 », « J+16 »…
export function libelleIntervalle(c, g) {
  const { iv } = intervalles(c, g);
  return iv <= 1 ? 'demain' : `J+${iv}`;
}

export function noter(c, g, k = aujourdhui()) {
  const { iv, ease, lapse } = intervalles(c, g);
  let due = ajouterJours(k, iv);
  // Dernière révision au plus tard 2 jours avant les écrits.
  const limite = ajouterJours(state.settings.objectif, -2);
  if (k < limite && due > limite) due = limite;
  const s = c.srs || {};
  return {
    ...c,
    srs: {
      reps: (s.reps || 0) + 1, interval: iv, ease, due, last: k, lastGrade: g,
      lapses: (s.lapses || 0) + (lapse ? 1 : 0), firstReview: s.firstReview || k,
    },
    updatedAt: new Date().toISOString(),
  };
}

async function enregistrerNotes(notes) {
  const k = aujourdhui();
  const now = new Date().toISOString();
  const ops = [];
  notes.forEach(({ carte, g }) => {
    const nc = noter(carte, g, k);
    ops.push({ store: 'cards', value: nc });
    ops.push({ store: 'reviews', value: { id: uid(), cardId: carte.id, deckId: carte.deckId, date: k, grade: g, at: now } });
  });
  if (ops.length) await batch(ops);
}

/* ---------- Plan : combien de nouvelles cartes par jour ---------- */
const ordrePaquet = (id) => state.decks.findIndex((d) => d.id === id);
export function plan() {
  const k = aujourdhui();
  const nouvelles = state.cards.filter(estNouvelle).sort((a, b) => (ordrePaquet(a.deckId) - ordrePaquet(b.deckId)) || ((a.paperNumber || 0) - (b.paperNumber || 0)) || a.createdAt.localeCompare(b.createdAt));
  const joursRestants = ecartJours(k, state.settings.finApprentissage) + 1;
  const quota = nouvelles.length === 0 ? 0 : joursRestants > 0 ? Math.ceil(nouvelles.length / joursRestants) : nouvelles.length;
  const dejaIntroduites = state.cards.filter((c) => c.srs && c.srs.firstReview === k).length;
  const reste = Math.max(0, quota - dejaIntroduites);
  const nouvellesDuJour = nouvelles.slice(0, reste);
  const dues = state.cards.filter((c) => aReviser(c, k));
  const revuesAujourdhui = state.reviews.filter((r) => r.date === k).length;
  return { k, nouvelles, joursRestants, quota, dejaIntroduites, nouvellesDuJour, dues, revuesAujourdhui };
}

const paquet = (id) => state.decks.find((d) => d.id === id) || null;
const estPapier = (c) => { const d = paquet(c.deckId); return !!d && d.kind === 'papier'; };

export function aFaireAujourdhui() {
  const p = plan();
  const ids = new Set(p.nouvellesDuJour.map((c) => c.id));
  const tout = [...p.dues, ...p.nouvellesDuJour.filter((c) => !p.dues.includes(c))];
  return {
    plan: p,
    numeriques: tout.filter((c) => !estPapier(c)),
    papier: tout.filter(estPapier),
    nouvelles: ids,
  };
}

/* ---------- Pages ---------- */
function statsPaquet(d) {
  const cartes = state.cards.filter((c) => c.deckId === d.id);
  const k = aujourdhui();
  return {
    total: cartes.length,
    apprises: cartes.filter((c) => !estNouvelle(c)).length,
    dues: cartes.filter((c) => aReviser(c, k)).length,
    prochaine: cartes.filter((c) => !estNouvelle(c)).map((c) => c.srs.due).sort()[0] || null,
  };
}

function quandProchaine(due) {
  if (!due) return '';
  const j = ecartJours(aujourdhui(), due);
  if (j <= 0) return 'aujourd’hui';
  if (j === 1) return 'demain';
  return `dans ${j} jours`;
}

function numerosPapier(liste) {
  return liste.map((c) => c.paperNumber).sort((a, b) => a - b);
}

function badgeMatiere(subjectId) {
  const m = matiere(subjectId);
  return m ? `<span class="puce-mini"><span class="point" style="background:${esc(m.color)}"></span>${esc(m.name)}</span>` : '';
}

export function pageCartes() {
  const jour = aFaireAujourdhui();
  const nbJour = jour.numeriques.length;
  const ouvertes = state.cartesOuvertes;
  const filtre = state.filtreCartes;
  let liste = state.cards.filter((c) => !estPapier(c));
  if (state.paquetFiltre) liste = liste.filter((c) => c.deckId === state.paquetFiltre);
  if (filtre === 'jour') { const ids = new Set(jour.numeriques.map((c) => c.id)); liste = liste.filter((c) => ids.has(c.id)); }
  if (filtre === 'ratees') liste = liste.filter((c) => c.srs && (c.srs.lastGrade === 'revoir' || c.srs.lapses > 0));
  const total = liste.length;
  liste = liste.slice(0, state.limiteCartes);
  const k = aujourdhui();
  const paquetsHtml = state.decks.map((d) => {
    const s = statsPaquet(d);
    const papierJour = d.kind === 'papier' ? numerosPapier(jour.papier.filter((c) => c.deckId === d.id)) : [];
    return `<li class="paquet">
      <div class="paquet-tete"><b>${esc(d.name)}</b><span class="badge ${d.kind === 'papier' ? 'papier' : ''}">${d.kind === 'papier' ? 'Papier' : 'Numérique'}</span></div>
      <div class="tache-infos">${badgeMatiere(d.subjectId)}<span>${pluriel(s.total, 'carte')}</span><span>${s.apprises} apprise${s.apprises > 1 ? 's' : ''}</span>${s.dues ? `<span class="fort">${s.dues} à revoir</span>` : ''}</div>
      ${d.kind === 'papier' ? `<p class="texte">${papierJour.length ? `Sortir aujourd’hui : <b>n° ${papierJour.join(', ')}</b>` : `Rien à sortir aujourd’hui${s.prochaine ? ` · prochaine révision ${quandProchaine(s.prochaine)}` : ''}.`}</p>` : ''}
      <div class="actions">
        ${d.kind === 'papier'
          ? `<button class="btn ${papierJour.length ? 'primaire' : ''}" data-action="papier-noter" data-id="${d.id}" ${papierJour.length ? '' : 'disabled'}>Noter mes réponses</button>`
          : `<button class="btn" data-action="carte-nouvelle" data-deck="${d.id}">${ICON.plus} Carte</button>`}
        <button class="btn icone discret" data-action="paquet-modifier" data-id="${d.id}" aria-label="Modifier le paquet ${esc(d.name)}">${ICON.crayon}</button>
      </div>
    </li>`;
  }).join('');
  const options = [['', 'Tous les paquets'], ...state.decks.filter((d) => d.kind !== 'papier').map((d) => [d.id, d.name])];
  return `
    <div class="entete"><div><h1 tabindex="-1">Flashcards</h1>
      <p class="sous-titre">${nbJour ? `${pluriel(nbJour, 'carte numérique', 'cartes numériques')} à réviser aujourd’hui` : 'Rien à réviser en numérique aujourd’hui'}${jour.papier.length ? ` · ${pluriel(jour.papier.length, 'carte papier', 'cartes papier')}` : ''}</p></div>
      <div class="actions">
        <a class="btn primaire ${nbJour ? '' : 'inactif'}" href="#/revision" ${nbJour ? '' : 'aria-disabled="true"'}>Réviser celles du jour${nbJour ? ` (${nbJour})` : ''}</a>
        <label class="btn" for="import-cartes">${ICON.import} Importer</label>
        <input type="file" id="import-cartes" class="visually-hidden" accept=".csv,.tsv,.txt,text/csv,text/plain">
        <button class="btn" data-action="paquet-nouveau">${ICON.plus} Paquet</button>
      </div>
    </div>
    <section aria-labelledby="titre-paquets">
      <h2 id="titre-paquets" class="titre-section">Mes paquets</h2>
      ${state.decks.length ? `<ul class="paquets">${paquetsHtml}</ul>` : `<div class="carte beige"><p class="texte">Crée un premier paquet : <b>numérique</b> pour réviser les questions dans l’app, ou <b>papier</b> pour suivre tes cartes papier par leur numéro. Tu peux aussi importer un fichier de cartes préparé avec Claude.</p></div>`}
    </section>
    <section class="carte" aria-labelledby="titre-questions">
      <div class="carte-tete"><h2 id="titre-questions">Questions</h2><span class="compteur">${total}</span></div>
      <div class="filtres">
        <div class="puces-filtre" role="group" aria-label="Filtre">
          ${[['jour', 'À réviser aujourd’hui'], ['toutes', 'Toutes'], ['ratees', 'Cartes ratées']].map(([v, n]) => `<button data-action="filtre-cartes" data-filtre="${v}" aria-pressed="${filtre === v}">${n}</button>`).join('')}
        </div>
        <label class="visually-hidden" for="filtre-paquet">Paquet</label>
        <select id="filtre-paquet" class="select-compact">${options.map(([v, n]) => `<option value="${esc(v)}" ${state.paquetFiltre === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      </div>
      ${liste.length ? `<ul class="questions">${liste.map((c) => {
        const ouverte = ouvertes.has(c.id);
        const d = paquet(c.deckId);
        const info = estNouvelle(c) ? 'Nouvelle' : (c.srs.due <= k ? 'À revoir' : `Prochaine : ${quandProchaine(c.srs.due)}`);
        return `<li class="question ${ouverte ? 'ouverte' : ''}">
          <button class="question-bouton" data-action="carte-basculer" data-id="${c.id}" aria-expanded="${ouverte}">
            <span class="tag">${esc(c.type || 'Carte')}${d ? ` · ${esc(d.name)}` : ''}</span>
            <span class="question-texte">${esc(c.question)}</span>
            <span class="question-info">${ouverte ? 'Masquer' : esc(info)}</span>
          </button>
          ${ouverte ? `<div class="reponse">
            <div class="reponse-texte">${esc(c.answer)}</div>
            ${c.chapter || c.sourcePage ? `<p class="aide">${esc([c.chapter, c.sourcePage ? `page ${c.sourcePage}` : ''].filter(Boolean).join(' · '))}</p>` : ''}
            <div class="notes-boutons">${Object.entries(NOTES).map(([g, n]) => `<button class="btn ${n.classe}" data-action="carte-noter" data-id="${c.id}" data-g="${g}">${n.n}<small>${libelleIntervalle(c, g)}</small></button>`).join('')}</div>
            <button class="btn discret petit" data-action="carte-modifier" data-id="${c.id}">${ICON.crayon} Modifier la carte</button>
          </div>` : ''}
        </li>`;
      }).join('')}</ul>${total > liste.length ? `<div class="actions"><button class="btn" data-action="cartes-plus">Afficher plus (${total - liste.length} restantes)</button></div>` : ''}`
      : `<p class="vide">${filtre === 'jour' ? 'Aucune carte numérique à réviser aujourd’hui.' : filtre === 'ratees' ? 'Aucune carte ratée pour l’instant.' : 'Aucune carte numérique.'}</p>`}
    </section>`;
}

/* ---------- Séance de révision, une carte à la fois ---------- */
let seance = null;
export function preparerSeance() {
  const jour = aFaireAujourdhui();
  seance = { ids: jour.numeriques.map((c) => c.id), i: 0, visible: false, bilan: { revoir: 0, difficile: 0, savais: 0 } };
}

export function pageRevision() {
  if (!seance) preparerSeance();
  const n = seance.ids.length;
  if (!n || seance.i >= n) {
    const b = seance.bilan;
    const fait = b.revoir + b.difficile + b.savais;
    return `<div class="entete"><h1 tabindex="-1">Révision du jour</h1></div>
      <section class="carte ${fait ? 'vert' : ''}">
        <h2>${fait ? 'Séance terminée' : 'Rien à réviser maintenant'}</h2>
        ${fait ? `<p class="texte" style="color:inherit">${pluriel(fait, 'carte')} révisée${fait > 1 ? 's' : ''} : ${b.savais} je savais · ${b.difficile} difficile${b.difficile > 1 ? 's' : ''} · ${b.revoir} à revoir.</p>` : '<p class="texte">Toutes tes cartes numériques du jour sont faites. Pense aux cartes papier si l’app t’en indique.</p>'}
        <div class="actions"><a class="btn primaire" href="#/cartes">Retour aux flashcards</a><a class="btn" href="#/accueil">Accueil</a></div>
      </section>`;
  }
  const c = state.cards.find((x) => x.id === seance.ids[seance.i]);
  if (!c) { seance.i += 1; return pageRevision(); }
  const d = paquet(c.deckId);
  return `<div class="entete"><div><p class="etiquette">${esc(d ? d.name : '')}${c.type ? ` · ${esc(c.type)}` : ''}${estNouvelle(c) ? ' · nouvelle' : ''}</p>
      <h1 tabindex="-1">Carte ${seance.i + 1} sur ${n}</h1></div><a class="btn" href="#/cartes">Arrêter</a></div>
    <div class="jauge" aria-hidden="true"><div style="width:${Math.round((seance.i / n) * 100)}%"></div></div>
    <section class="carte carte-revision">
      <span class="etiquette" style="color:var(--rose)">Question</span>
      <p class="question-grande">${esc(c.question)}</p>
      <hr>
      ${seance.visible
        ? `<span class="etiquette" style="color:var(--mauve)">Réponse</span><p class="reponse-grande">${esc(c.answer)}</p>
           ${c.chapter || c.sourcePage ? `<p class="aide">${esc([c.chapter, c.sourcePage ? `page ${c.sourcePage}` : ''].filter(Boolean).join(' · '))}</p>` : ''}`
        : '<button class="btn voir-reponse" data-action="revision-voir">Touche pour voir la réponse</button>'}
    </section>
    ${seance.visible ? `<div class="notes-boutons grands">${Object.entries(NOTES).map(([g, x]) => `<button class="btn ${x.classe}" data-action="revision-noter" data-g="${g}">${x.n}<small>${libelleIntervalle(c, g)}</small></button>`).join('')}</div>` : ''}`;
}

/* ---------- Dialogues : paquets et cartes ---------- */
async function editerPaquet(id = null) {
  const d = id ? paquet(id) : null;
  const optionsMat = [['', 'Aucune'], ...state.subjects.map((s) => [s.id, s.name])];
  const nb = d ? state.cards.filter((c) => c.deckId === d.id).length : 0;
  await openDialog(`
    <h2>${d ? 'Modifier le paquet' : 'Nouveau paquet'}</h2>
    <div class="champ"><label for="p-nom">Nom du paquet</label><input type="text" id="p-nom" maxlength="60" value="${esc(d ? d.name : '')}" placeholder="Ex. : Français – Conjugaison" autocomplete="off"></div>
    <div class="champ"><label for="p-matiere">Matière</label><select id="p-matiere">${optionsMat.map(([v, n]) => `<option value="${esc(v)}" ${(d ? d.subjectId || '' : '') === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
    ${d ? `<p class="aide">Paquet ${d.kind === 'papier' ? 'papier' : 'numérique'} · ${pluriel(nb, 'carte')}</p>` : `
    <div class="champ"><span class="label" id="p-type-label">Type de paquet</span>
      <div class="segments" role="radiogroup" aria-labelledby="p-type-label">
        <label><input type="radio" name="p-type" value="numerique" checked><span>Numérique</span></label>
        <label><input type="radio" name="p-type" value="papier"><span>Papier</span></label>
      </div></div>`}
    ${!d || d.kind === 'papier' ? `<div class="champ" id="p-papier" ${d ? '' : 'hidden'}><label for="p-nombre">${d ? 'Nombre total de cartes papier' : 'Nombre de cartes papier'}</label>
      <input type="number" id="p-nombre" min="1" max="2000" inputmode="numeric" value="${d ? nb : 30}">
      <p class="aide">Numérote tes cartes de 1 à ce nombre (au crayon, au dos). L’app te dira chaque jour quels numéros sortir.</p></div>` : ''}
    <p class="erreur" id="p-erreur" role="alert"></p>
    <div class="actions actions-bas">
      ${d ? `<button class="btn discret" data-choix="supprimer">${ICON.poubelle} Supprimer</button><span class="espace"></span>` : ''}
      <button class="btn" data-choix="annuler">Annuler</button><button class="btn primaire" data-choix="ok">${d ? 'Enregistrer' : 'Créer'}</button>
    </div>`, {
    supprimer: async () => {
      const ok = await confirmer(`Supprimer « ${d.name} » ?`, `Le paquet et ses ${pluriel(nb, 'carte')} seront supprimés, ainsi que leur historique de révision.`, 'Supprimer');
      if (ok !== 'ok') return true;
      const ops = [{ store: 'decks', del: d.id },
        ...state.cards.filter((c) => c.deckId === d.id).map((c) => ({ store: 'cards', del: c.id })),
        ...state.reviews.filter((r) => r.deckId === d.id).map((r) => ({ store: 'reviews', del: r.id }))];
      await batch(ops);
      if (state.paquetFiltre === d.id) state.paquetFiltre = '';
      await rafraichir(); toast('Paquet supprimé.');
      return true;
    },
    ok: async (dlg) => {
      const nom = dlg.querySelector('#p-nom').value.trim();
      const err = (m) => { dlg.querySelector('#p-erreur').textContent = m; return false; };
      if (!nom) return err('Donne un nom au paquet.');
      if (state.decks.some((x) => x.id !== id && x.name.toLocaleLowerCase('fr') === nom.toLocaleLowerCase('fr'))) return err('Un paquet porte déjà ce nom.');
      const kind = d ? d.kind : ((dlg.querySelector('input[name="p-type"]:checked') || {}).value || 'numerique');
      const now = new Date().toISOString();
      const deck = d ? { ...d, name: nom, subjectId: dlg.querySelector('#p-matiere').value || null, updatedAt: now }
        : { id: uid(), name: nom, subjectId: dlg.querySelector('#p-matiere').value || null, kind, createdAt: now, updatedAt: now };
      const ops = [{ store: 'decks', value: deck }];
      if (kind === 'papier') {
        const voulu = Math.round(Number(dlg.querySelector('#p-nombre').value));
        if (!voulu || voulu < 1 || voulu > 2000) return err('Indique un nombre de cartes entre 1 et 2000.');
        const existantes = state.cards.filter((c) => c.deckId === deck.id);
        if (voulu < existantes.length) return err(`Ce paquet a déjà ${existantes.length} cartes : on ne peut pas en retirer ici.`);
        for (let n = existantes.length + 1; n <= voulu; n++) {
          ops.push({ store: 'cards', value: { id: uid(), deckId: deck.id, paperNumber: n, question: `Carte papier n° ${n}`, answer: '', type: '', chapter: '', sourcePage: '', srs: null, createdAt: now, updatedAt: now } });
        }
      }
      await batch(ops);
      await rafraichir();
      toast(d ? 'Paquet enregistré.' : 'Paquet créé.');
      return true;
    },
  });
  const dlg = $('#dialog');
  dlg.onchange = (e) => {
    if (e.target.name === 'p-type') { const b = dlg.querySelector('#p-papier'); if (b) b.hidden = e.target.value !== 'papier'; }
  };
}

async function editerCarte(id = null, deckId = null) {
  const c = id ? state.cards.find((x) => x.id === id) : null;
  const numeriques = state.decks.filter((d) => d.kind !== 'papier');
  if (!numeriques.length) { toast('Crée d’abord un paquet numérique.'); return; }
  const deckChoisi = c ? c.deckId : (deckId || state.paquetFiltre || numeriques[0].id);
  await openDialog(`
    <h2>${c ? 'Modifier la carte' : 'Nouvelle carte'}</h2>
    <div class="grille-champs">
      <div class="champ"><label for="c-paquet">Paquet</label><select id="c-paquet">${numeriques.map((d) => `<option value="${d.id}" ${d.id === deckChoisi ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>
      <div class="champ"><label for="c-type">Type</label><select id="c-type">${TYPES.map((t) => `<option ${c && c.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    </div>
    <div class="champ"><label for="c-question">Question</label><textarea id="c-question" rows="2" maxlength="1000">${esc(c ? c.question : '')}</textarea></div>
    <div class="champ"><label for="c-reponse">Réponse</label><textarea id="c-reponse" rows="3" maxlength="3000">${esc(c ? c.answer : '')}</textarea></div>
    <div class="grille-champs">
      <div class="champ"><label for="c-chapitre">Chapitre (facultatif)</label><input type="text" id="c-chapitre" maxlength="80" value="${esc(c ? c.chapter : '')}"></div>
      <div class="champ"><label for="c-page">Page du cours (facultatif)</label><input type="text" id="c-page" maxlength="20" value="${esc(c ? c.sourcePage : '')}"></div>
    </div>
    <p class="erreur" id="c-erreur" role="alert"></p>
    <div class="actions actions-bas">
      ${c ? `<button class="btn discret" data-choix="supprimer">${ICON.poubelle} Supprimer</button><span class="espace"></span>` : ''}
      <button class="btn" data-choix="annuler">Annuler</button>
      ${c ? '' : '<button class="btn" data-choix="encore">Créer et en ajouter une autre</button>'}
      <button class="btn primaire" data-choix="ok">${c ? 'Enregistrer' : 'Créer'}</button>
    </div>`, (() => {
    const sauver = async (dlg) => {
      const q = dlg.querySelector('#c-question').value.trim();
      const r = dlg.querySelector('#c-reponse').value.trim();
      if (!q || !r) { dlg.querySelector('#c-erreur').textContent = 'Écris la question et la réponse.'; return false; }
      const now = new Date().toISOString();
      const carte = {
        ...(c || { id: uid(), srs: null, createdAt: now }),
        deckId: dlg.querySelector('#c-paquet').value, type: dlg.querySelector('#c-type').value, question: q, answer: r,
        chapter: dlg.querySelector('#c-chapitre').value.trim(), sourcePage: dlg.querySelector('#c-page').value.trim(), updatedAt: now,
      };
      await batch([{ store: 'cards', value: carte }]);
      await rafraichir();
      return carte;
    };
    return {
      supprimer: async () => {
        const ok = await confirmer('Supprimer cette carte ?', c.question, 'Supprimer');
        if (ok === 'ok') {
          await batch([{ store: 'cards', del: c.id }, ...state.reviews.filter((x) => x.cardId === c.id).map((x) => ({ store: 'reviews', del: x.id }))]);
          await rafraichir(); toast('Carte supprimée.');
        }
        return true;
      },
      ok: async (dlg) => { const r = await sauver(dlg); if (r) toast(c ? 'Carte enregistrée.' : 'Carte créée.'); return r !== false; },
      encore: async (dlg) => {
        const r = await sauver(dlg);
        if (r) {
          ['#c-question', '#c-reponse'].forEach((s) => { dlg.querySelector(s).value = ''; });
          dlg.querySelector('#c-erreur').textContent = '';
          dlg.querySelector('#c-question').focus();
          toast('Carte créée. Écris la suivante.');
        }
        return false;
      },
    };
  })());
}

async function noterPapier(deckId) {
  const d = paquet(deckId);
  const jour = aFaireAujourdhui();
  const cartes = jour.papier.filter((c) => c.deckId === deckId).sort((a, b) => a.paperNumber - b.paperNumber);
  if (!cartes.length) return;
  await openDialog(`
    <h2>${esc(d.name)} : mes réponses</h2>
    <p class="texte">Pour chaque carte papier sortie aujourd’hui, indique comment ça s’est passé.</p>
    <ul class="papier-liste">${cartes.map((c) => `<li><span class="papier-num">n° ${c.paperNumber}${jour.nouvelles.has(c.id) ? ' <small>nouvelle</small>' : ''}</span>
      <div class="segments petit" role="radiogroup" aria-label="Carte n° ${c.paperNumber}">
        ${Object.entries(NOTES).map(([g, n]) => `<label><input type="radio" name="pap-${c.id}" value="${g}"><span>${n.n}</span></label>`).join('')}
      </div></li>`).join('')}</ul>
    <div class="actions actions-bas"><button class="btn" data-choix="tout-savais">Tout « Je savais »</button><span class="espace"></span>
      <button class="btn" data-choix="annuler">Annuler</button><button class="btn primaire" data-choix="ok">Enregistrer</button></div>`, {
    'tout-savais': (dlg) => { dlg.querySelectorAll('input[value="savais"]').forEach((i) => { i.checked = true; }); return false; },
    ok: async (dlg) => {
      const notes = cartes.map((c) => ({ carte: c, g: (dlg.querySelector(`input[name="pap-${c.id}"]:checked`) || {}).value })).filter((x) => x.g);
      if (!notes.length) { toast('Aucune réponse cochée.'); return false; }
      await enregistrerNotes(notes);
      await rafraichir();
      toast(`${pluriel(notes.length, 'carte papier', 'cartes papier')} notée${notes.length > 1 ? 's' : ''}.`);
      return true;
    },
  }, 'dialog-large');
}

/* ---------- Import d'un fichier de cartes (préparé avec Claude, ou depuis l'ordinateur) ---------- */
export function lireCSV(texte) {
  const t = texte.replace(/^﻿/, '');
  const premiere = t.split(/\r?\n/)[0] || '';
  const sep = [';', '\t', ','].map((s) => [s, premiere.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const lignes = [];
  let ligne = []; let champ = ''; let guillemets = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (guillemets) {
      if (ch === '"') { if (t[i + 1] === '"') { champ += '"'; i++; } else guillemets = false; }
      else champ += ch;
    } else if (ch === '"' && champ === '') guillemets = true;
    else if (ch === sep) { ligne.push(champ); champ = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      ligne.push(champ); champ = '';
      if (ligne.some((x) => x.trim() !== '')) lignes.push(ligne);
      ligne = [];
    } else champ += ch;
  }
  ligne.push(champ);
  if (ligne.some((x) => x.trim() !== '')) lignes.push(ligne);
  return lignes.map((l) => l.map((x) => x.trim()));
}

const sansAccent = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function analyserImport(texte) {
  const lignes = lireCSV(texte);
  if (!lignes.length) return { cartes: [], ignorees: 0, erreur: 'Le fichier est vide.' };
  const entete = lignes[0].map(sansAccent);
  let idx;
  let corps = lignes;
  if (entete.includes('question')) {
    const pos = (noms) => entete.findIndex((h) => noms.includes(h));
    idx = { paquet: pos(['paquet', 'deck']), matiere: pos(['matiere', 'discipline']), chapitre: pos(['chapitre']), type: pos(['type']),
      question: pos(['question', 'recto']), reponse: pos(['reponse', 'verso']), page: pos(['page', 'page source', 'source']) };
    corps = lignes.slice(1);
  } else {
    const n = lignes[0].length;
    if (n >= 7) idx = { paquet: 0, matiere: 1, chapitre: 2, type: 3, question: 4, reponse: 5, page: 6 };
    else if (n === 6) idx = { paquet: 0, matiere: 1, chapitre: 2, type: 3, question: 4, reponse: 5, page: -1 };
    else if (n === 5) idx = { paquet: 0, matiere: 1, chapitre: -1, type: 2, question: 3, reponse: 4, page: -1 };
    else if (n === 2) idx = { paquet: -1, matiere: -1, chapitre: -1, type: -1, question: 0, reponse: 1, page: -1 };
    else return { cartes: [], ignorees: 0, erreur: 'Colonnes non reconnues. Utilise : paquet;matière;chapitre;type;question;réponse;page.' };
  }
  const v = (l, i) => (i >= 0 && l[i] !== undefined ? l[i] : '');
  let ignorees = 0;
  const cartes = [];
  corps.forEach((l) => {
    const q = v(l, idx.question); const r = v(l, idx.reponse);
    if (!q || !r) { ignorees++; return; }
    const type = TYPES.find((t) => sansAccent(t) === sansAccent(v(l, idx.type))) || (v(l, idx.type) ? 'Autre' : 'Définition');
    cartes.push({ paquet: v(l, idx.paquet) || 'Import', matiere: v(l, idx.matiere), chapitre: v(l, idx.chapitre), type, question: q, reponse: r, page: v(l, idx.page) });
  });
  return { cartes, ignorees, erreur: cartes.length ? '' : 'Aucune carte complète (question et réponse) dans ce fichier.' };
}

async function importerFichier(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  if (file.size > 20 * 1048576) { toast('Fichier trop lourd.'); return; }
  const a = analyserImport(await file.text());
  if (a.erreur) {
    await openDialog(`<h2>Import impossible</h2><p class="texte">${esc(a.erreur)}</p>${aideFormat()}
      <div class="actions"><button class="btn primaire" data-choix="ok" data-focus>Compris</button></div>`);
    return;
  }
  const trouverPaquet = (nom) => state.decks.find((d) => d.kind !== 'papier' && sansAccent(d.name) === sansAccent(nom));
  const trouverMatiere = (nom) => state.subjects.find((s) => sansAccent(s.name) === sansAccent(nom));
  const parPaquet = new Map();
  let doublons = 0;
  a.cartes.forEach((c) => {
    const d = trouverPaquet(c.paquet);
    if (d && state.cards.some((x) => x.deckId === d.id && sansAccent(x.question) === sansAccent(c.question))) { doublons++; return; }
    if (!parPaquet.has(c.paquet)) parPaquet.set(c.paquet, []);
    parPaquet.get(c.paquet).push(c);
  });
  const total = [...parPaquet.values()].reduce((s, l) => s + l.length, 0);
  const nouvellesMatieres = [...new Set(a.cartes.map((c) => c.matiere).filter((m) => m && !trouverMatiere(m)))];
  const choix = await openDialog(`
    <h2>Importer ${pluriel(total, 'carte')}</h2>
    <ul class="texte">${[...parPaquet].map(([nom, l]) => `<li><b>${esc(nom)}</b> : ${pluriel(l.length, 'carte')}${trouverPaquet(nom) ? ' (paquet existant)' : ' (nouveau paquet)'}</li>`).join('')}</ul>
    ${nouvellesMatieres.length ? `<p class="texte">Matière${nouvellesMatieres.length > 1 ? 's' : ''} créée${nouvellesMatieres.length > 1 ? 's' : ''} : ${esc(nouvellesMatieres.join(', '))}.</p>` : ''}
    ${doublons ? `<p class="aide">${pluriel(doublons, 'carte')} déjà présente${doublons > 1 ? 's' : ''} ignorée${doublons > 1 ? 's' : ''}.</p>` : ''}
    ${a.ignorees ? `<p class="aide">${pluriel(a.ignorees, 'ligne')} incomplète${a.ignorees > 1 ? 's' : ''} ignorée${a.ignorees > 1 ? 's' : ''}.</p>` : ''}
    <p class="aide">Les nouvelles cartes entrent dans ton plan de révision : l’app les répartit jusqu’au ${esc(dateMoyenne(state.settings.finApprentissage))}.</p>
    <div class="actions"><button class="btn" data-choix="annuler">Annuler</button><button class="btn primaire" data-choix="ok" data-focus ${total ? '' : 'disabled'}>Importer</button></div>`);
  if (choix !== 'ok' || !total) return;
  const now = new Date().toISOString();
  const ops = [];
  const matieresCrees = new Map();
  let ordre = state.subjects.length ? Math.max(...state.subjects.map((s) => s.order)) + 1 : 0;
  const idMatiere = (nom) => {
    if (!nom) return null;
    const m = trouverMatiere(nom);
    if (m) return m.id;
    if (!matieresCrees.has(sansAccent(nom))) {
      const libre = PALETTE.find((p) => !state.subjects.some((s) => s.color === p.c) && ![...matieresCrees.values()].some((x) => x.color === p.c)) || PALETTE[matieresCrees.size % PALETTE.length];
      const s = { id: uid(), name: nom, color: libre.c, order: ordre++, createdAt: now, updatedAt: now };
      matieresCrees.set(sansAccent(nom), s);
      ops.push({ store: 'subjects', value: s });
    }
    return matieresCrees.get(sansAccent(nom)).id;
  };
  [...parPaquet].forEach(([nom, liste]) => {
    let d = trouverPaquet(nom);
    if (!d) {
      d = { id: uid(), name: nom, subjectId: idMatiere(liste[0].matiere), kind: 'numerique', createdAt: now, updatedAt: now };
      ops.push({ store: 'decks', value: d });
    }
    liste.forEach((c, i) => ops.push({ store: 'cards', value: {
      id: uid(), deckId: d.id, question: c.question, answer: c.reponse, type: c.type, chapter: c.chapitre, sourcePage: c.page,
      srs: null, createdAt: new Date(Date.now() + i).toISOString(), updatedAt: now,
    } }));
  });
  await batch(ops);
  await rafraichir();
  toast(`${pluriel(total, 'carte importée', 'cartes importées')}.`);
}

export function aideFormat() {
  return `<p class="aide">Format attendu : un fichier .csv, une ligne par carte, colonnes séparées par des points-virgules :<br>
    <code>paquet;matière;chapitre;type;question;réponse;page</code><br>Types : ${TYPES.join(', ')}.</p>`;
}

export function consigneClaude(sujet = '') {
  return `Crée des flashcards de révision pour le CRPE${sujet ? ` sur : ${sujet}` : ' à partir du cours joint'}.
Règles : une seule idée par carte, question précise, réponse courte (2-3 phrases maximum), pas de paragraphe recopié.
Donne-moi le résultat dans un fichier .csv à télécharger, encodé en UTF-8, avec exactement cette première ligne :
paquet;matière;chapitre;type;question;réponse;page
Puis une ligne par carte, colonnes séparées par des points-virgules. Mets entre guillemets un texte qui contient un point-virgule.
Le type est l'un de : ${TYPES.join(', ')}. La page est la page du cours d'où vient la réponse (vide si inconnue).`;
}

/* ---------- Page Plan de révision ---------- */
export function pagePlan() {
  const p = plan();
  const s = state.settings;
  const k = aujourdhui();
  const joursObjectif = ecartJours(k, s.objectif);
  const lignes = state.decks.map((d) => {
    const st = statsPaquet(d);
    return `<tr><th scope="row">${esc(d.name)} <span class="aide">${d.kind === 'papier' ? 'papier' : ''}</span></th><td>${st.total}</td><td>${st.apprises}</td><td>${st.dues}</td><td>${st.prochaine ? esc(quandProchaine(st.prochaine)) : '—'}</td></tr>`;
  }).join('');
  const revueNouvelles = state.cards.filter((c) => c.srs && c.srs.firstReview === k).length;
  return `
    <div class="entete"><div><h1 tabindex="-1">Plan de révision</h1>
      <p class="sous-titre">${joursObjectif >= 0 ? `J-${joursObjectif} avant le ${esc(dateMoyenne(s.objectif))}` : `Objectif du ${esc(dateMoyenne(s.objectif))} passé`}</p></div></div>
    <div class="grille">
      <section class="carte mauve" aria-labelledby="titre-rythme">
        <h2 id="titre-rythme">Rythme pour finir à temps</h2>
        ${p.nouvelles.length
          ? `<p class="texte">Il reste <b>${pluriel(p.nouvelles.length, 'carte')} jamais vue${p.nouvelles.length > 1 ? 's' : ''}</b>. Pour toutes les avoir apprises le ${esc(dateMoyenne(s.finApprentissage))}, il faut environ <b>${pluriel(p.quota, 'nouvelle carte', 'nouvelles cartes')} par jour</b>, en plus des révisions du jour.</p>`
          : '<p class="texte">Toutes tes cartes ont déjà été vues au moins une fois : il ne reste que les révisions de la méthode des J.</p>'}
        ${p.joursRestants <= 0 && p.nouvelles.length ? '<p class="texte"><b>La date de fin d’apprentissage est passée :</b> toutes les nouvelles cartes sont proposées dès aujourd’hui.</p>' : ''}
        <p class="texte">Du ${esc(dateMoyenne(s.finApprentissage))} au ${esc(dateMoyenne(s.objectif))} : <b>révision seule</b>, plus de nouvelles cartes.</p>
      </section>
      <section class="carte" aria-labelledby="titre-auj">
        <h2 id="titre-auj">Aujourd’hui</h2>
        <div class="stat"><span>Cartes à revoir</span><b>${p.dues.length}</b></div>
        <div class="stat"><span>Nouvelles cartes prévues</span><b>${p.quota}</b></div>
        <div class="stat"><span>Déjà révisées aujourd’hui</span><b>${p.revuesAujourdhui} (dont ${revueNouvelles} nouvelle${revueNouvelles > 1 ? 's' : ''})</b></div>
        <div class="actions"><a class="btn primaire" href="#/revision">Réviser maintenant</a><a class="btn" href="#/cartes">Mes flashcards</a></div>
      </section>
    </div>
    <section class="carte" aria-labelledby="titre-paquets-plan">
      <h2 id="titre-paquets-plan">Mes paquets</h2>
      ${state.decks.length ? `<div class="tableau-defile"><table class="tableau"><thead><tr><th scope="col">Paquet</th><th scope="col">Cartes</th><th scope="col">Apprises</th><th scope="col">À revoir</th><th scope="col">Prochaine révision</th></tr></thead><tbody>${lignes}</tbody></table></div>`
        : '<p class="vide">Aucun paquet. Crée-en un dans Flashcards, ou importe un fichier de cartes.</p>'}
    </section>
    <form class="carte" id="form-plan" novalidate aria-labelledby="titre-reglages-plan">
      <h2 id="titre-reglages-plan">Mes dates et mes intervalles</h2>
      <div class="grille-champs">
        <div class="champ"><label for="plan-objectif">Date des écrits</label><input type="date" id="plan-objectif" value="${esc(s.objectif)}"></div>
        <div class="champ"><label for="plan-fin">Tout apprendre avant le</label><input type="date" id="plan-fin" value="${esc(s.finApprentissage)}"></div>
      </div>
      <p class="aide">Intervalles après la première révision d’une carte (ensuite, ils s’allongent selon tes réponses) :</p>
      <div class="grille-champs">
        <div class="champ"><label for="srs-again">À revoir (jours)</label><input type="number" id="srs-again" min="1" max="30" value="${s.srs.again}"></div>
        <div class="champ"><label for="srs-hard">Difficile (jours)</label><input type="number" id="srs-hard" min="1" max="60" value="${s.srs.hard}"></div>
        <div class="champ"><label for="srs-good">Je savais (jours)</label><input type="number" id="srs-good" min="1" max="120" value="${s.srs.good}"></div>
        <div class="champ"><label for="srs-ease">Allongement (× à chaque « Je savais »)</label><input type="number" id="srs-ease" min="1.3" max="4" step="0.1" value="${s.srs.ease}"></div>
      </div>
      <p class="erreur" id="erreur-plan" role="alert"></p>
      <div class="actions"><button class="btn primaire" type="submit">Enregistrer</button><button class="btn" type="button" data-action="plan-defaut">Valeurs conseillées</button></div>
    </form>`;
}

async function enregistrerPlan(f) {
  const val = (id) => f.querySelector(id).value;
  const objectif = val('#plan-objectif'); const fin = val('#plan-fin');
  const err = (m) => { f.querySelector('#erreur-plan').textContent = m; };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(objectif) || !/^\d{4}-\d{2}-\d{2}$/.test(fin)) { err('Choisis les deux dates.'); return; }
  if (fin > objectif) { err('La fin de l’apprentissage doit être avant la date des écrits.'); return; }
  const n = (id, min, max) => Math.min(max, Math.max(min, Number(val(id)) || min));
  const srs = { again: Math.round(n('#srs-again', 1, 30)), hard: Math.round(n('#srs-hard', 1, 60)), good: Math.round(n('#srs-good', 1, 120)), ease: Math.round(n('#srs-ease', 1.3, 4) * 10) / 10 };
  if (!(srs.again <= srs.hard && srs.hard <= srs.good)) { err('Les intervalles doivent aller dans l’ordre : À revoir ≤ Difficile ≤ Je savais.'); return; }
  state.settings = { ...state.settings, objectif, finApprentissage: fin, srs };
  await setMeta('reglages', state.settings);
  await rafraichir();
  toast('Plan enregistré.');
}

/* ---------- Actions ---------- */
export const actionsCartes = {
  'paquet-nouveau': () => editerPaquet(),
  'paquet-modifier': (el) => editerPaquet(el.dataset.id),
  'carte-nouvelle': (el) => editerCarte(null, el.dataset.deck),
  'carte-modifier': (el) => editerCarte(el.dataset.id),
  'papier-noter': (el) => noterPapier(el.dataset.id),
  'carte-basculer': (el) => {
    const id = el.dataset.id;
    if (state.cartesOuvertes.has(id)) state.cartesOuvertes.delete(id); else state.cartesOuvertes.add(id);
    hooks.render();
  },
  'carte-noter': async (el) => {
    const c = state.cards.find((x) => x.id === el.dataset.id);
    if (!c) return;
    await enregistrerNotes([{ carte: c, g: el.dataset.g }]);
    state.cartesOuvertes.delete(c.id);
    await rafraichir();
    const n = state.cards.find((x) => x.id === c.id);
    toast(`${NOTES[el.dataset.g].n} : prochaine révision ${quandProchaine(n.srs.due)}.`);
  },
  'filtre-cartes': (el) => { state.filtreCartes = el.dataset.filtre; state.limiteCartes = 60; hooks.render(); },
  'cartes-plus': () => { state.limiteCartes += 60; hooks.render(); },
  'revision-voir': () => { seance.visible = true; hooks.render(); const b = document.querySelector('.notes-boutons button'); if (b) b.focus(); },
  'revision-noter': async (el) => {
    const c = state.cards.find((x) => x.id === seance.ids[seance.i]);
    if (!c) return;
    await enregistrerNotes([{ carte: c, g: el.dataset.g }]);
    seance.bilan[el.dataset.g] += 1;
    seance.i += 1; seance.visible = false;
    await rafraichir();
    const h = document.querySelector('h1'); if (h) h.focus();
  },
  'plan-defaut': async () => {
    state.settings = { ...state.settings, srs: { again: 1, hard: 3, good: 7, ease: 2.3 } };
    await setMeta('reglages', state.settings);
    await rafraichir();
    toast('Intervalles conseillés rétablis : 1, 3 et 7 jours.');
  },
};

export function brancherEvenementsCartes(appEl) {
  appEl.addEventListener('change', (e) => {
    if (e.target.id === 'import-cartes') importerFichier(e.target).catch((err) => { console.error(err); toast(`Problème : ${err.message}.`); });
    if (e.target.id === 'filtre-paquet') { state.paquetFiltre = e.target.value; state.limiteCartes = 60; hooks.render(); }
  });
  appEl.addEventListener('submit', (e) => {
    if (e.target.id !== 'form-plan') return;
    e.preventDefault();
    enregistrerPlan(e.target).catch((err) => { console.error(err); toast(`Problème : ${err.message}.`); });
  });
}

export function nouvelleSeance() { preparerSeance(); }
