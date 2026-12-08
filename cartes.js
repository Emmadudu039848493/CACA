// Lot 4 : flashcards (numériques et papier), méthode des J, import et plan de révision.
import { batch, setMeta } from './db.js';
import {
  state, $, esc, uid, aujourdhui, ajouterJours, ecartJours, dateMoyenne, toast, openDialog, confirmer,
  ICON, matiere, rafraichir, pluriel, PALETTE, hooks, sansAccent,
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



/* ---------- Matières, dossiers et paquets ---------- */
const sid = (x) => (x && x.subjectId && matiere(x.subjectId) ? x.subjectId : null);
export const dossier = (id) => state.folders.find((f) => f.id === id) || null;
const fid = (d) => (d.folderId && dossier(d.folderId) ? d.folderId : null);
const cartesNum = () => state.cards.filter((c) => !estPapier(c));
const nomMatiere = (id) => (matiere(id) ? matiere(id).name : 'Sans matière');

function groupesMatieres() {
  return [...state.subjects.map((m) => m.id), null].map((id) => ({
    id,
    m: id ? matiere(id) : null,
    dossiers: state.folders.filter((f) => sid(f) === id),
    paquets: state.decks.filter((d) => sid(d) === id),
  }));
}

function optionsPaquetsParMatiere() {
  return groupesMatieres()
    .map((g) => [g.m ? g.m.name : 'Sans matière', g.paquets.filter((d) => d.kind !== 'papier')])
    .filter(([, l]) => l.length);
}

function htmlPaquet(d, jour) {
  const s = statsPaquet(d);
  const papierJour = d.kind === 'papier' ? numerosPapier(jour.papier.filter((c) => c.deckId === d.id)) : [];
  return `<li class="paquet">
      <div class="paquet-tete"><b>${esc(d.name)}</b><span class="badge ${d.kind === 'papier' ? 'papier' : ''}">${d.kind === 'papier' ? 'Papier' : 'Numérique'}</span></div>
      <div class="tache-infos"><span>${pluriel(s.total, 'carte')}</span><span>${s.apprises} apprise${s.apprises > 1 ? 's' : ''}</span>${s.dues ? `<span class="fort">${s.dues} à revoir</span>` : ''}</div>
      ${d.kind === 'papier' ? `<p class="texte">${papierJour.length ? `Sortir aujourd’hui : <b>n° ${papierJour.join(', ')}</b>` : `Rien à sortir aujourd’hui${s.prochaine ? ` · prochaine révision ${quandProchaine(s.prochaine)}` : ''}.`}</p>` : ''}
      <div class="actions">
        ${d.kind === 'papier'
          ? `<button class="btn ${papierJour.length ? 'primaire' : ''}" data-action="papier-noter" data-id="${d.id}" ${papierJour.length ? '' : 'disabled'}>Noter mes réponses</button>`
          : `<button class="btn mauve" data-action="reviser-paquet" data-id="${d.id}" ${s.total ? '' : 'disabled'}>Réviser</button><button class="btn" data-action="carte-nouvelle" data-deck="${d.id}">${ICON.plus} Carte</button>`}
        <button class="btn icone discret" data-action="paquet-modifier" data-id="${d.id}" aria-label="Modifier ou ranger le paquet ${esc(d.name)}">${ICON.crayon}</button>
      </div>
    </li>`;
}

function sectionsMatieres(jour) {
  const k = aujourdhui();
  const groupes = groupesMatieres().filter((g) => g.paquets.length || g.dossiers.length);
  const vides = state.subjects.filter((m) => !groupes.some((g) => g.id === m.id));
  return groupes.map((g) => {
    const cle = g.id || 'sans';
    const ids = new Set(g.paquets.map((d) => d.id));
    const cartes = state.cards.filter((c) => ids.has(c.deckId));
    const dues = cartes.filter((c) => aReviser(c, k)).length;
    const num = cartes.filter((c) => !estPapier(c)).length;
    const libres = g.paquets.filter((d) => !fid(d));
    const couleur = g.m ? g.m.color : '#B9AEB4';
    return `<details class="section-matiere" data-section="${cle}" ${state.sectionsFermees.has(cle) ? '' : 'open'} style="--couleur:${esc(couleur)}">
      <summary>
        <span class="point" style="background:${esc(couleur)}" aria-hidden="true"></span>
        <span class="section-nom">${esc(g.m ? g.m.name : 'Sans matière')}</span>
        <span class="section-infos">${pluriel(g.paquets.length, 'paquet')} · ${pluriel(cartes.length, 'carte')}${dues ? ` · <b>${dues} à revoir</b>` : ''}</span>
        <span class="chevron" aria-hidden="true">${ICON.bas}</span>
      </summary>
      <div class="section-corps">
        <div class="actions">
          <button class="btn mauve petit" data-action="reviser-matiere" data-id="${g.id || ''}" ${num ? '' : 'disabled'}>${ICON.melange} Réviser la matière</button>
          <button class="btn petit" data-action="dossier-nouveau" data-matiere="${g.id || ''}">${ICON.dossier} Dossier</button>
          <button class="btn petit" data-action="paquet-nouveau" data-matiere="${g.id || ''}">${ICON.plus} Paquet</button>
        </div>
        ${g.dossiers.map((f) => {
          const pq = g.paquets.filter((d) => fid(d) === f.id);
          const n = state.cards.filter((c) => pq.some((d) => d.id === c.deckId) && !estPapier(c)).length;
          return `<div class="dossier">
            <div class="dossier-tete">
              <span class="dossier-nom">${ICON.dossier}<b>${esc(f.name)}</b><span class="aide">${pluriel(pq.length, 'paquet')}</span></span>
              <span class="actions">
                <button class="btn petit mauve" data-action="reviser-dossier" data-id="${f.id}" ${n ? '' : 'disabled'}>Réviser</button>
                <button class="btn icone discret" data-action="dossier-modifier" data-id="${f.id}" aria-label="Modifier le dossier ${esc(f.name)}">${ICON.crayon}</button>
              </span>
            </div>
            ${pq.length ? `<ul class="paquets">${pq.map((d) => htmlPaquet(d, jour)).join('')}</ul>` : '<p class="aide">Dossier vide : touche le crayon d’un paquet pour le ranger ici.</p>'}
          </div>`;
        }).join('')}
        ${libres.length ? `${g.dossiers.length ? '<p class="etiquette">Hors dossier</p>' : ''}<ul class="paquets">${libres.map((d) => htmlPaquet(d, jour)).join('')}</ul>` : ''}
      </div>
    </details>`;
  }).join('') + (vides.length ? `<p class="aide">Matières encore sans paquet : ${esc(vides.map((m) => m.name).join(', '))}.</p>` : '');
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
  const nbNum = state.cards.filter((c) => !estPapier(c)).length;
  const groupesOptions = optionsPaquetsParMatiere();
  return `
    <div class="entete"><div><h1 tabindex="-1">Flashcards</h1>
      <p class="sous-titre">${nbJour ? `${pluriel(nbJour, 'carte numérique', 'cartes numériques')} prévue${nbJour > 1 ? 's' : ''} aujourd’hui par la méthode des J` : 'Rien de prévu aujourd’hui par la méthode des J : tu peux réviser librement'}${jour.papier.length ? ` · ${pluriel(jour.papier.length, 'carte papier', 'cartes papier')}` : ''}</p></div>
      <div class="actions">
        <label class="btn" for="import-cartes">${ICON.import} Importer</label>
        <input type="file" id="import-cartes" class="visually-hidden" accept=".csv,.tsv,.txt,text/csv,text/plain">
        <button class="btn" data-action="dossier-nouveau">${ICON.dossier} Dossier</button>
        <button class="btn" data-action="paquet-nouveau">${ICON.plus} Paquet</button>
      </div>
    </div>
    <section class="carte mauve bloc-reviser" aria-labelledby="titre-reviser">
      <h2 id="titre-reviser">Réviser</h2>
      <div class="actions">
        <a class="btn primaire ${nbJour ? '' : 'inactif'}" href="#/revision" ${nbJour ? '' : 'aria-disabled="true"'}>${ICON.revision} Celles du jour${nbJour ? ` (${nbJour})` : ''}</a>
        <button class="btn" data-action="reviser-hasard" ${nbNum ? '' : 'disabled'}>${ICON.melange} Au hasard, tous paquets</button>
        <button class="btn" data-action="reviser-choix" ${nbNum ? '' : 'disabled'}>${ICON.cartes} Je choisis quoi réviser</button>
      </div>
      <p class="aide">« Au hasard » mélange ${nbNum ? pluriel(Math.min(20, nbNum), 'carte') : 'des cartes'} de tous tes paquets. « Je choisis » : une matière, un dossier ou un paquet, dans l’ordre ou mélangé.</p>
    </section>
    <section aria-labelledby="titre-paquets">
      <h2 id="titre-paquets" class="titre-section">Mes paquets par matière</h2>
      ${state.decks.length || state.folders.length ? sectionsMatieres(jour) : `<div class="carte beige"><p class="texte">Crée un premier paquet : <b>numérique</b> pour réviser les questions dans l’app, ou <b>papier</b> pour suivre tes cartes papier par leur numéro. Tu peux aussi importer un fichier de cartes préparé avec Claude. Range tes paquets dans des <b>dossiers</b> à l’intérieur de chaque matière.</p></div>`}
    </section>
    <section class="carte" aria-labelledby="titre-questions">
      <div class="carte-tete"><h2 id="titre-questions">Questions</h2><span class="compteur">${total}</span></div>
      <div class="filtres">
        <div class="puces-filtre" role="group" aria-label="Filtre">
          ${[['jour', 'À réviser aujourd’hui'], ['toutes', 'Toutes'], ['ratees', 'Cartes ratées']].map(([v, n]) => `<button data-action="filtre-cartes" data-filtre="${v}" aria-pressed="${filtre === v}">${n}</button>`).join('')}
        </div>
        <label class="visually-hidden" for="filtre-paquet">Paquet</label>
        <select id="filtre-paquet" class="select-compact"><option value="">Tous les paquets</option>${groupesOptions.map(([titre, liste]) => `<optgroup label="${esc(titre)}">${liste.map((d) => `<option value="${d.id}" ${state.paquetFiltre === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</optgroup>`).join('')}</select>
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
// Deux sortes de séances : celle du jour (méthode des J) et les séances libres (choix ou hasard).
let seance = null;
let seanceEnAttente = false;
const nouvelleSeanceVide = (ids, titre, libre) => ({ ids, i: 0, visible: false, titre, libre, ratees: [], bilan: { revoir: 0, difficile: 0, savais: 0 } });

export function preparerSeance() {
  const jour = aFaireAujourdhui();
  seance = nouvelleSeanceVide(jour.numeriques.map((c) => c.id), 'Révision du jour', false);
}

function melanger(liste) {
  const t = liste.slice();
  for (let i = t.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [t[i], t[j]] = [t[j], t[i]]; }
  return t;
}

function ordreNaturel(a, b) {
  return (ordrePaquet(a.deckId) - ordrePaquet(b.deckId)) || a.createdAt.localeCompare(b.createdAt);
}

export function lancerSeance(cartes, titre) {
  if (!cartes.length) { toast('Aucune carte à réviser ici.'); return; }
  seance = nouvelleSeanceVide(cartes.map((c) => c.id), titre, true);
  if (location.hash === '#/revision') { hooks.render(); return; }
  seanceEnAttente = true;
  location.hash = '#/revision';
}

// En séance libre, une carte qui n'était pas prévue ne change de planning que si on la rate.
const compteDansJ = (c, g) => !seance || !seance.libre || estNouvelle(c) || aReviser(c) || g === 'revoir';
const libelleBouton = (c, g) => (compteDansJ(c, g) ? libelleIntervalle(c, g) : 'planning inchangé');

export function pageRevision() {
  if (!seance) preparerSeance();
  const n = seance.ids.length;
  if (!n || seance.i >= n) {
    const b = seance.bilan;
    const fait = b.revoir + b.difficile + b.savais;
    const ratees = seance.ratees.filter((id) => state.cards.some((c) => c.id === id));
    return `<div class="entete"><h1 tabindex="-1">${esc(seance.titre)}</h1></div>
      <section class="carte ${fait ? 'vert' : ''}">
        <h2>${fait ? 'Séance terminée' : seance.libre ? 'Aucune carte dans cette sélection' : 'Rien de prévu aujourd’hui'}</h2>
        ${fait ? `<p class="texte" style="color:inherit">${pluriel(fait, 'carte')} révisée${fait > 1 ? 's' : ''} : ${b.savais} je savais · ${b.difficile} difficile${b.difficile > 1 ? 's' : ''} · ${b.revoir} à revoir.</p>`
          : '<p class="texte">La méthode des J n’a rien prévu pour l’instant (elle répartit tes nouvelles cartes jusqu’à ta date de fin d’apprentissage). Tu peux réviser librement : au hasard ou en choisissant tes paquets.</p>'}
        <div class="actions">
          ${ratees.length ? `<button class="btn primaire" data-action="reviser-ratees">Revoir les ${pluriel(ratees.length, 'carte ratée', 'cartes ratées')}</button>` : ''}
          <button class="btn ${ratees.length ? '' : 'primaire'}" data-action="reviser-hasard">${ICON.melange} Au hasard</button>
          <button class="btn" data-action="reviser-choix">Je choisis quoi réviser</button>
          <a class="btn" href="#/cartes">Retour aux flashcards</a>
        </div>
      </section>`;
  }
  const c = state.cards.find((x) => x.id === seance.ids[seance.i]);
  if (!c) { seance.i += 1; return pageRevision(); }
  const d = paquet(c.deckId);
  const m = d ? matiere(d.subjectId) : null;
  return `<div class="entete"><div><p class="etiquette">${esc(seance.titre)}${m ? ` · ${esc(m.name)}` : ''}${d ? ` · ${esc(d.name)}` : ''}${c.type ? ` · ${esc(c.type)}` : ''}${estNouvelle(c) ? ' · nouvelle' : ''}</p>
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
    ${seance.visible ? `<div class="notes-boutons grands">${Object.entries(NOTES).map(([g, x]) => `<button class="btn ${x.classe}" data-action="revision-noter" data-g="${g}">${x.n}<small>${libelleBouton(c, g)}</small></button>`).join('')}</div>` : ''}`;
}

/* ---------- Choisir quoi réviser ---------- */
function cartesDePortee(portee) {
  const [t, id] = portee.split(':');
  let decks = state.decks.filter((d) => d.kind !== 'papier');
  if (t === 'm') decks = decks.filter((d) => sid(d) === (id || null));
  if (t === 'f') decks = decks.filter((d) => fid(d) === id);
  if (t === 'd') decks = decks.filter((d) => d.id === id);
  const ids = new Set(decks.map((d) => d.id));
  return state.cards.filter((c) => ids.has(c.deckId));
}

function libellePortee(portee) {
  const [t, id] = portee.split(':');
  if (t === 'm') return nomMatiere(id || null);
  if (t === 'f') return dossier(id) ? dossier(id).name : 'Dossier';
  if (t === 'd') return paquet(id) ? paquet(id).name : 'Paquet';
  return 'Tous les paquets';
}

function filtrerCartes(cartes, quoi) {
  const k = aujourdhui();
  if (quoi === 'nouvelles') return cartes.filter(estNouvelle);
  if (quoi === 'dues') return cartes.filter((c) => aReviser(c, k));
  if (quoi === 'ratees') return cartes.filter((c) => c.srs && (c.srs.lastGrade === 'revoir' || c.srs.lapses > 0));
  return cartes;
}

function preparerListe(portee, quoi, ordre, combien) {
  let l = filtrerCartes(cartesDePortee(portee), quoi);
  l = ordre === 'ordre' ? l.slice().sort(ordreNaturel) : melanger(l);
  return combien === 'toutes' ? l : l.slice(0, Number(combien));
}

async function choisirRevision(portee = 'tout') {
  const groupes = groupesMatieres();
  const opt = (v, n, nb) => `<option value="${esc(v)}" ${v === portee ? 'selected' : ''}>${esc(n)} (${nb})</option>`;
  const nbP = (p) => cartesDePortee(p).length;
  let options = opt('tout', 'Tous les paquets', cartesNum().length);
  groupes.forEach((g) => {
    const num = g.paquets.filter((d) => d.kind !== 'papier');
    if (!num.length) return;
    const nomM = g.m ? g.m.name : 'Sans matière';
    options += `<optgroup label="${esc(nomM)}">${opt(`m:${g.id || ''}`, `Toute la matière ${nomM}`, nbP(`m:${g.id || ''}`))}`;
    g.dossiers.forEach((f) => { const n = nbP(`f:${f.id}`); if (n) options += opt(`f:${f.id}`, `Dossier ${f.name}`, n); });
    num.forEach((d) => { options += opt(`d:${d.id}`, `Paquet ${d.name}`, nbP(`d:${d.id}`)); });
    options += '</optgroup>';
  });
  const seg = (nom, liste, def) => `<div class="segments" role="radiogroup">${liste.map(([v, n]) => `<label><input type="radio" name="${nom}" value="${v}" ${v === def ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>`;
  const lire = (dlg) => ({
    portee: dlg.querySelector('#r-portee').value,
    quoi: dlg.querySelector('input[name="r-quoi"]:checked').value,
    ordre: dlg.querySelector('input[name="r-ordre"]:checked').value,
    combien: dlg.querySelector('input[name="r-combien"]:checked').value,
  });
  const majCompte = (dlg) => {
    const o = lire(dlg);
    const total = filtrerCartes(cartesDePortee(o.portee), o.quoi).length;
    const n = o.combien === 'toutes' ? total : Math.min(total, Number(o.combien));
    dlg.querySelector('#r-compte').textContent = total ? `${pluriel(n, 'carte')} dans la séance (sur ${total} possible${total > 1 ? 's' : ''}).` : 'Aucune carte ne correspond : change la sélection.';
    dlg.querySelector('[data-choix="ok"]').disabled = !total;
  };
  const p = openDialog(`
    <h2>Je choisis quoi réviser</h2>
    <div class="champ"><label for="r-portee">Quelles cartes ?</label><select id="r-portee">${options}</select></div>
    <div class="champ"><span class="label">Lesquelles ?</span>${seg('r-quoi', [['toutes', 'Toutes'], ['nouvelles', 'Jamais vues'], ['dues', 'À revoir'], ['ratees', 'Ratées']], 'toutes')}</div>
    <div class="champ"><span class="label">Dans quel ordre ?</span>${seg('r-ordre', [['hasard', 'Au hasard'], ['ordre', 'Dans l’ordre']], 'hasard')}</div>
    <div class="champ"><span class="label">Combien ?</span>${seg('r-combien', [['10', '10'], ['20', '20'], ['40', '40'], ['toutes', 'Toutes']], '20')}</div>
    <p class="texte" id="r-compte" aria-live="polite"></p>
    <p class="aide">Tes réponses comptent dans la méthode des J pour les cartes nouvelles ou à revoir. Une carte révisée en avance ne change de date que si tu la rates.</p>
    <div class="actions"><button class="btn" data-choix="annuler">Annuler</button><button class="btn primaire" data-choix="ok" data-focus>C’est parti</button></div>`, {
    ok: (dlg) => {
      const o = lire(dlg);
      const liste = preparerListe(o.portee, o.quoi, o.ordre, o.combien);
      if (!liste.length) return false;
      setTimeout(() => lancerSeance(liste, libellePortee(o.portee)), 0);
      return true;
    },
  });
  const dlg = $('#dialog');
  dlg.onchange = () => majCompte(dlg);
  majCompte(dlg);
  await p;
}

/* ---------- Dialogues : paquets et cartes ---------- */
function optionsDossiers(subjectId, choisi) {
  const liste = state.folders.filter((f) => sid(f) === (subjectId || null));
  return `<option value="">Aucun dossier</option>${liste.map((f) => `<option value="${f.id}" ${f.id === choisi ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}<option value="__nouveau">+ Nouveau dossier…</option>`;
}

// Crée le dossier si l'option « Nouveau dossier » est choisie. Renvoie l'id du dossier (ou null) ; '' si erreur.
async function dossierDepuisChamps(dlg, selSel, nomSel, subjectId) {
  const v = dlg.querySelector(selSel).value;
  if (v !== '__nouveau') return v || null;
  const nom = dlg.querySelector(nomSel).value.trim();
  if (!nom) return '';
  const existe = state.folders.find((f) => sid(f) === (subjectId || null) && sansAccent(f.name) === sansAccent(nom));
  if (existe) return existe.id;
  const f = { id: uid(), name: nom.slice(0, 50), subjectId: subjectId || null, order: state.folders.length, createdAt: new Date().toISOString() };
  state.folders = [...state.folders, f];
  await setMeta('dossiers', state.folders);
  return f.id;
}

function brancherChoixDossier(dlg, matSel, dosSel, nomBloc) {
  const maj = () => { const b = dlg.querySelector(nomBloc); if (b) b.hidden = dlg.querySelector(dosSel).value !== '__nouveau'; };
  const ancien = dlg.onchange;
  dlg.onchange = (e) => {
    if (ancien) ancien(e);
    if (e.target.matches(matSel)) { dlg.querySelector(dosSel).innerHTML = optionsDossiers(e.target.value, ''); maj(); }
    if (e.target.matches(dosSel)) { maj(); if (e.target.value === '__nouveau') { const i = dlg.querySelector(`${nomBloc} input`); if (i) i.focus(); } }
  };
}

async function editerPaquet(id = null, matiereDefaut = null) {
  const d = id ? paquet(id) : null;
  const optionsMat = [['', 'Aucune'], ...state.subjects.map((s) => [s.id, s.name])];
  const matChoisie = d ? sid(d) || '' : (matiereDefaut || '');
  const nb = d ? state.cards.filter((c) => c.deckId === d.id).length : 0;
  const promesse = openDialog(`
    <h2>${d ? 'Modifier le paquet' : 'Nouveau paquet'}</h2>
    <div class="champ"><label for="p-nom">Nom du paquet</label><input type="text" id="p-nom" maxlength="60" value="${esc(d ? d.name : '')}" placeholder="Ex. : Français – Conjugaison" autocomplete="off"></div>
    <div class="grille-champs">
      <div class="champ"><label for="p-matiere">Matière</label><select id="p-matiere">${optionsMat.map(([v, n]) => `<option value="${esc(v)}" ${matChoisie === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      <div class="champ"><label for="p-dossier">Dossier</label><select id="p-dossier">${optionsDossiers(matChoisie, d ? fid(d) : '')}</select></div>
    </div>
    <div class="champ" id="p-nouveau-dossier" hidden><label for="p-nom-dossier">Nom du nouveau dossier</label><input type="text" id="p-nom-dossier" maxlength="50" placeholder="Ex. : Partiel de janvier" autocomplete="off"></div>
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
      const subjectId = dlg.querySelector('#p-matiere').value || null;
      const folderId = await dossierDepuisChamps(dlg, '#p-dossier', '#p-nom-dossier', subjectId);
      if (folderId === '') return err('Donne un nom au nouveau dossier.');
      const deck = d ? { ...d, name: nom, subjectId, folderId, updatedAt: now }
        : { id: uid(), name: nom, subjectId, folderId, kind, createdAt: now, updatedAt: now };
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
  brancherChoixDossier(dlg, '#p-matiere', '#p-dossier', '#p-nouveau-dossier');
  await promesse;
}

/* ---------- Dossiers ---------- */
async function editerDossier(id = null, matiereDefaut = null) {
  const f = id ? dossier(id) : null;
  const matChoisie = f ? sid(f) || '' : (matiereDefaut || '');
  const pq = f ? state.decks.filter((d) => fid(d) === f.id) : [];
  await openDialog(`
    <h2>${f ? 'Modifier le dossier' : 'Nouveau dossier'}</h2>
    <p class="aide">Un dossier range plusieurs paquets d’une même matière (ex. : « Partiel de janvier », « Oral », « Chapitre 3 »).</p>
    <div class="champ"><label for="f-nom">Nom du dossier</label><input type="text" id="f-nom" maxlength="50" value="${esc(f ? f.name : '')}" placeholder="Ex. : Didactique – CRPE 2027" autocomplete="off"></div>
    <div class="champ"><label for="f-matiere">Matière</label><select id="f-matiere"><option value="">Aucune</option>${state.subjects.map((m) => `<option value="${m.id}" ${m.id === matChoisie ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
    ${f ? `<p class="aide">${pluriel(pq.length, 'paquet')} dedans${pq.length ? ' : ils suivront le dossier si tu changes de matière' : ''}.</p>` : ''}
    <p class="erreur" id="f-erreur" role="alert"></p>
    <div class="actions actions-bas">
      ${f ? `<button class="btn discret" data-choix="supprimer">${ICON.poubelle} Supprimer</button><span class="espace"></span>` : ''}
      <button class="btn" data-choix="annuler">Annuler</button><button class="btn primaire" data-choix="ok">${f ? 'Enregistrer' : 'Créer'}</button>
    </div>`, {
    supprimer: async () => {
      const ok = await confirmer(`Supprimer le dossier « ${f.name} » ?`, pq.length ? `Les ${pluriel(pq.length, 'paquet')} qu’il contient sont gardés : ils sortent simplement du dossier.` : 'Le dossier est vide.', 'Supprimer');
      if (ok !== 'ok') return true;
      const now = new Date().toISOString();
      if (pq.length) await batch(pq.map((d) => ({ store: 'decks', value: { ...d, folderId: null, updatedAt: now } })));
      await setMeta('dossiers', state.folders.filter((x) => x.id !== f.id));
      await rafraichir(); toast('Dossier supprimé.');
      return true;
    },
    ok: async (dlg) => {
      const nom = dlg.querySelector('#f-nom').value.trim();
      const subjectId = dlg.querySelector('#f-matiere').value || null;
      const err = (m) => { dlg.querySelector('#f-erreur').textContent = m; return false; };
      if (!nom) return err('Donne un nom au dossier.');
      if (state.folders.some((x) => x.id !== id && sid(x) === subjectId && sansAccent(x.name) === sansAccent(nom))) return err('Cette matière a déjà un dossier de ce nom.');
      const now = new Date().toISOString();
      const nf = f ? { ...f, name: nom, subjectId } : { id: uid(), name: nom, subjectId, order: state.folders.length, createdAt: now };
      await setMeta('dossiers', f ? state.folders.map((x) => (x.id === f.id ? nf : x)) : [...state.folders, nf]);
      if (f && pq.length && sid(f) !== subjectId) await batch(pq.map((d) => ({ store: 'decks', value: { ...d, subjectId, updatedAt: now } })));
      if (subjectId) state.sectionsFermees.delete(subjectId);
      await rafraichir(); toast(f ? 'Dossier enregistré.' : 'Dossier créé.');
      return true;
    },
  });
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


export function analyserImport(texte) {
  const lignes = lireCSV(texte);
  if (!lignes.length) return { cartes: [], ignorees: 0, erreur: 'Le fichier est vide.' };
  const entete = lignes[0].map(sansAccent);
  let idx;
  let corps = lignes;
  if (entete.includes('question')) {
    const pos = (noms) => entete.findIndex((h) => noms.includes(h));
    idx = { paquet: pos(['paquet', 'deck']), matiere: pos(['matiere', 'discipline']), chapitre: pos(['chapitre']), type: pos(['type']), dossier: pos(['dossier']),
      question: pos(['question', 'recto']), reponse: pos(['reponse', 'verso']), page: pos(['page', 'page source', 'source']) };
    corps = lignes.slice(1);
  } else {
    const n = lignes[0].length;
    if (n >= 8) idx = { paquet: 0, matiere: 1, chapitre: 2, type: 3, question: 4, reponse: 5, page: 6, dossier: 7 };
    else if (n >= 7) idx = { paquet: 0, matiere: 1, chapitre: 2, type: 3, question: 4, reponse: 5, page: 6 };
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
    cartes.push({ paquet: v(l, idx.paquet) || 'Import', dossier: v(l, idx.dossier === undefined ? -1 : idx.dossier), matiere: v(l, idx.matiere), chapitre: v(l, idx.chapitre), type, question: q, reponse: r, page: v(l, idx.page) });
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
  const trouverMatiere = (nom) => state.subjects.find((x) => sansAccent(x.name) === sansAccent(nom));
  const parPaquet = new Map();
  let doublons = 0;
  a.cartes.forEach((c) => {
    const d = trouverPaquet(c.paquet);
    if (d && state.cards.some((x) => x.deckId === d.id && sansAccent(x.question) === sansAccent(c.question))) { doublons++; return; }
    if (!parPaquet.has(c.paquet)) parPaquet.set(c.paquet, []);
    parPaquet.get(c.paquet).push(c);
  });
  const lots = [...parPaquet].map(([nom, liste], i) => {
    const existant = trouverPaquet(nom);
    const m = liste[0].matiere ? trouverMatiere(liste[0].matiere) : null;
    const matId = existant ? sid(existant) || '' : (m ? m.id : (liste[0].matiere ? `__nouvelle:${liste[0].matiere}` : ''));
    const dosNom = liste[0].dossier || '';
    const dosExistant = dosNom && !matId.startsWith('__') ? state.folders.find((f) => sid(f) === (matId || null) && sansAccent(f.name) === sansAccent(dosNom)) : null;
    return { i, nom, liste, existant, matId, dosNom, dosId: existant ? fid(existant) || '' : (dosExistant ? dosExistant.id : (dosNom ? '__nouveau' : '')) };
  });
  const total = lots.reduce((n, l) => n + l.liste.length, 0);
  if (!total) { toast(doublons ? 'Toutes ces cartes sont déjà dans l’app.' : 'Rien à importer.'); return; }
  const optsMat = (l) => {
    const nouvelle = l.matId.startsWith('__nouvelle:') ? `<option value="${esc(l.matId)}" selected>Nouvelle matière : ${esc(l.matId.slice(11))}</option>` : '';
    return `<option value="">Aucune</option>${nouvelle}${state.subjects.map((m) => `<option value="${m.id}" ${m.id === l.matId ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}`;
  };
  const lotHtml = (l) => `<li class="import-lot">
      <label class="case"><input type="checkbox" data-lot="${l.i}" checked><span><b>${esc(l.nom)}</b> · ${pluriel(l.liste.length, 'carte')}${l.existant ? ' <span class="aide">(ajoutées au paquet existant)</span>' : ''}</span></label>
      ${l.existant ? '' : `<div class="grille-champs">
        <div class="champ"><label for="im-mat-${l.i}">Matière</label><select id="im-mat-${l.i}" class="im-mat" data-i="${l.i}">${optsMat(l)}</select></div>
        <div class="champ"><label for="im-dos-${l.i}">Dossier</label><select id="im-dos-${l.i}" class="im-dos" data-i="${l.i}">${optionsDossiers(l.matId.startsWith('__') ? '__aucun' : l.matId, l.dosId)}</select></div>
      </div>
      <div class="champ" id="im-bloc-${l.i}" ${l.dosId === '__nouveau' ? '' : 'hidden'}><label for="im-nom-${l.i}">Nom du nouveau dossier</label><input type="text" id="im-nom-${l.i}" maxlength="50" value="${esc(l.dosNom)}" autocomplete="off"></div>`}
    </li>`;
  let importees = [];
  const promesse = openDialog(`
    <h2>Importer des flashcards</h2>
    <p class="texte">Coche les paquets à importer et choisis où les ranger.</p>
    <ul class="import-lots">${lots.map(lotHtml).join('')}</ul>
    ${doublons ? `<p class="aide">${pluriel(doublons, 'carte')} déjà présente${doublons > 1 ? 's' : ''} ignorée${doublons > 1 ? 's' : ''}.</p>` : ''}
    ${a.ignorees ? `<p class="aide">${pluriel(a.ignorees, 'ligne')} incomplète${a.ignorees > 1 ? 's' : ''} ignorée${a.ignorees > 1 ? 's' : ''}.</p>` : ''}
    <p class="erreur" id="im-erreur" role="alert"></p>
    <div class="actions"><button class="btn" data-choix="annuler">Annuler</button><button class="btn primaire" data-choix="ok" data-focus>Importer</button></div>`, {
    ok: async (dlg) => {
      const choisis = lots.filter((l) => dlg.querySelector(`input[data-lot="${l.i}"]`).checked);
      const err = (m) => { dlg.querySelector('#im-erreur').textContent = m; return false; };
      if (!choisis.length) return err('Coche au moins un paquet.');
      const now = new Date().toISOString();
      const ops = [];
      let ordre = state.subjects.length ? Math.max(...state.subjects.map((x) => x.order)) + 1 : 0;
      const matieresCrees = new Map();
      for (const l of choisis) {
        if (l.existant) continue;
        const v = dlg.querySelector(`#im-mat-${l.i}`).value;
        if (v.startsWith('__nouvelle:')) {
          const nom = v.slice(11);
          if (!matieresCrees.has(sansAccent(nom))) {
            const libre = PALETTE.find((p) => !state.subjects.some((x) => x.color === p.c) && ![...matieresCrees.values()].some((x) => x.color === p.c)) || PALETTE[matieresCrees.size % PALETTE.length];
            const m = { id: uid(), name: nom, color: libre.c, order: ordre++, createdAt: now, updatedAt: now };
            matieresCrees.set(sansAccent(nom), m);
            ops.push({ store: 'subjects', value: m });
          }
          l.subjectId = matieresCrees.get(sansAccent(nom)).id;
        } else l.subjectId = v || null;
        const dv = dlg.querySelector(`#im-dos-${l.i}`).value;
        if (dv === '__nouveau' && !dlg.querySelector(`#im-nom-${l.i}`).value.trim()) return err(`Donne un nom au nouveau dossier de « ${l.nom} ».`);
      }
      for (const l of choisis) {
        if (l.existant) continue;
        l.folderId = await dossierDepuisChamps(dlg, `#im-dos-${l.i}`, `#im-nom-${l.i}`, l.subjectId) || null;
      }
      choisis.forEach((l, n) => {
        let d = l.existant;
        if (!d) {
          d = { id: uid(), name: l.nom, subjectId: l.subjectId, folderId: l.folderId, kind: 'numerique', createdAt: new Date(Date.now() + n).toISOString(), updatedAt: now };
          ops.push({ store: 'decks', value: d });
        }
        l.liste.forEach((c, i) => {
          const carte = { id: uid(), deckId: d.id, question: c.question, answer: c.reponse, type: c.type, chapter: c.chapitre, sourcePage: c.page,
            srs: null, createdAt: new Date(Date.now() + importees.length + i).toISOString(), updatedAt: now };
          ops.push({ store: 'cards', value: carte });
        });
        importees = importees.concat(ops.filter((o) => o.store === 'cards' && o.value.deckId === d.id).map((o) => o.value.id));
      });
      importees = [...new Set(importees)];
      await batch(ops);
      choisis.forEach((l) => { if (l.subjectId) state.sectionsFermees.delete(l.subjectId); });
      return true;
    },
  }, 'dialog-large');
  const dlgEl = $('#dialog');
  dlgEl.onchange = (e) => {
    const i = e.target.dataset.i;
    if (e.target.classList.contains('im-mat')) {
      const v = e.target.value;
      dlgEl.querySelector(`#im-dos-${i}`).innerHTML = optionsDossiers(v.startsWith('__') ? '__aucun' : v, '');
      dlgEl.querySelector(`#im-bloc-${i}`).hidden = true;
    }
    if (e.target.classList.contains('im-dos')) {
      const b = dlgEl.querySelector(`#im-bloc-${i}`);
      b.hidden = e.target.value !== '__nouveau';
      if (!b.hidden) b.querySelector('input').focus();
    }
  };
  const choix = await promesse;
  if (choix !== 'ok') return;
  await rafraichir();
  const n = importees.length;
  const suite = await openDialog(`<h2>${pluriel(n, 'carte importée', 'cartes importées')}</h2>
    <p class="texte">Tu les retrouves dans leur matière. Tu veux les réviser tout de suite ?</p>
    <div class="actions"><button class="btn" data-choix="annuler">Plus tard</button><button class="btn" data-choix="ordre">Dans l’ordre</button><button class="btn primaire" data-choix="hasard" data-focus>${ICON.melange} Au hasard</button></div>`);
  if (suite === 'hasard' || suite === 'ordre') {
    const ids = new Set(importees);
    const cartes = state.cards.filter((c) => ids.has(c.id));
    lancerSeance(suite === 'hasard' ? melanger(cartes) : cartes.sort(ordreNaturel), 'Cartes importées');
  }
}

export function aideFormat() {
  return `<p class="aide">Format attendu : un fichier .csv, une ligne par carte, colonnes séparées par des points-virgules :<br>
    <code>paquet;matière;chapitre;type;question;réponse;page;dossier</code><br>La colonne dossier est facultative. Types : ${TYPES.join(', ')}.</p>`;
}

export function consigneClaude(sujet = '') {
  return `Crée des flashcards de révision pour le CRPE${sujet ? ` sur : ${sujet}` : ' à partir du cours joint'}.
Règles : une seule idée par carte, question précise, réponse courte (2-3 phrases maximum), pas de paragraphe recopié.
Donne-moi le résultat dans un fichier .csv à télécharger, encodé en UTF-8, avec exactement cette première ligne :
paquet;matière;chapitre;type;question;réponse;page;dossier
Puis une ligne par carte, colonnes séparées par des points-virgules. Mets entre guillemets un texte qui contient un point-virgule.
Le type est l'un de : ${TYPES.join(', ')}. La page est la page du cours d'où vient la réponse (vide si inconnue). Le dossier peut rester vide.
Matières possibles : ${state.subjects.map((m) => m.name).join(', ')}.`;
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
  'paquet-nouveau': (el) => editerPaquet(null, el.dataset.matiere || null),
  'paquet-modifier': (el) => editerPaquet(el.dataset.id),
  'dossier-nouveau': (el) => editerDossier(null, el.dataset.matiere || null),
  'dossier-modifier': (el) => editerDossier(el.dataset.id),
  'reviser-choix': () => choisirRevision(),
  'reviser-hasard': () => lancerSeance(melanger(cartesNum()).slice(0, 20), 'Au hasard'),
  'reviser-matiere': (el) => lancerSeance(melanger(cartesDePortee(`m:${el.dataset.id || ''}`)), nomMatiere(el.dataset.id || null)),
  'reviser-dossier': (el) => lancerSeance(melanger(cartesDePortee(`f:${el.dataset.id}`)), libellePortee(`f:${el.dataset.id}`)),
  'reviser-paquet': (el) => lancerSeance(cartesDePortee(`d:${el.dataset.id}`).sort(ordreNaturel), libellePortee(`d:${el.dataset.id}`)),
  'reviser-ratees': () => {
    const ids = new Set(seance ? seance.ratees : []);
    lancerSeance(melanger(state.cards.filter((c) => ids.has(c.id))), 'Cartes ratées');
  },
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
    if (compteDansJ(c, el.dataset.g)) await enregistrerNotes([{ carte: c, g: el.dataset.g }]);
    seance.bilan[el.dataset.g] += 1;
    if (el.dataset.g === 'revoir' && !seance.ratees.includes(c.id)) seance.ratees.push(c.id);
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
  // Mémorise les matières repliées (l'événement toggle ne remonte pas : écoute en capture).
  appEl.addEventListener('toggle', (e) => {
    const cle = e.target.dataset && e.target.dataset.section;
    if (!cle) return;
    if (e.target.open) state.sectionsFermees.delete(cle); else state.sectionsFermees.add(cle);
  }, true);
  appEl.addEventListener('submit', (e) => {
    if (e.target.id !== 'form-plan') return;
    e.preventDefault();
    enregistrerPlan(e.target).catch((err) => { console.error(err); toast(`Problème : ${err.message}.`); });
  });
}

export function nouvelleSeance() {
  if (seanceEnAttente) { seanceEnAttente = false; return; }
  preparerSeance();
}
