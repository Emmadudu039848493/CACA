// Outils partagés par tous les écrans de l'app.
export const APP_VERSION = '1.3.2';
export const LOT = 'version 1.3 : matières prêtes, dossiers, révision libre';

export const PALETTE = [
  { c: '#3F6FB5', n: 'Bleu' }, { c: '#C2527A', n: 'Rose' }, { c: '#C77A2E', n: 'Orange' }, { c: '#8A5BB0', n: 'Mauve' },
  { c: '#2F9A6A', n: 'Vert' }, { c: '#A85A74', n: 'Rose poudré' }, { c: '#5E7F99', n: 'Bleu gris' }, { c: '#8C6A4F', n: 'Brun' },
  { c: '#B5476B', n: 'Framboise' }, { c: '#4E8F8C', n: 'Sarcelle' }, { c: '#6A6FB8', n: 'Lavande' }, { c: '#9A8A3A', n: 'Olive' },
];

// Matières créées automatiquement au premier lancement de la version 1.3 (seulement celles qui manquent).
export const MATIERES_DEFAUT = [
  ['Mathématiques', '#3F6FB5'], ['Français', '#C2527A'], ['Physique-chimie', '#C77A2E'], ['SVT', '#2F9A6A'],
  ['Technologie', '#5E7F99'], ['Sciences didactiques', '#4E8F8C'], ['Maths didactiques', '#6A6FB8'], ['Français didactique', '#B5476B'],
  ['CSE', '#8C6A4F'], ['EPS', '#9A8A3A'], ['Mémoire', '#8A5BB0'], ['Portfolio', '#A85A74'],
];
export const COULEURS_TACHE = [
  { c: '#F6DDE4', n: 'Rose' }, { c: '#EBDDF1', n: 'Mauve' }, { c: '#F2ECE4', n: 'Beige' },
  { c: '#FBE3D3', n: 'Pêche' }, { c: '#DDEFE8', n: 'Vert d’eau' }, { c: '#DCE8F6', n: 'Bleu ciel' },
];
export const PRIORITES = {
  urgente: { n: 'Urgente', c: '#8E2F45', ordre: 0 },
  importante: { n: 'Importante', c: '#5E3A73', ordre: 1 },
  normale: { n: 'Normale', c: '#6F6670', ordre: 2 },
};

export const REGLAGES_DEFAUT = {
  objectif: '2027-03-30',
  finApprentissage: '2027-03-01',
  srs: { again: 1, hard: 3, good: 7, ease: 2.3 },
  presets: [25, 45, 60, 90, 120],
};

export const state = {
  route: 'accueil', param: null,
  subjects: [], folders: [], tasks: [], sessions: [], decks: [], cards: [], reviews: [], notes: [],
  chrono: null,
  settings: structuredCloneSafe(REGLAGES_DEFAUT),
  lastBackupAt: null, lastFullBackupAt: null, lastRestoreAt: null,
  persisted: null, estimate: null, standalone: false,
  reg: null, updateReady: false, fatal: null, formError: '',
  vueHeures: 'semaine', vueHeuresAccueil: 'semaine', filtreCartes: 'jour', paquetFiltre: '', cartesOuvertes: new Set(), limiteCartes: 60, sectionsFermees: new Set(),
};

function structuredCloneSafe(o) { return JSON.parse(JSON.stringify(o)); }

// Fonctions branchées par app.js (évite les dépendances circulaires).
export const hooks = { render: () => {}, charger: async () => {} };
export async function rafraichir() { await hooks.charger(); hooks.render(); }

export const $ = (sel) => document.querySelector(sel);

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
export function uid() {
  if (self.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
export const pad = (n) => String(n).padStart(2, '0');
export const cle = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const deCle = (k) => { const [y, m, j] = k.split('-').map(Number); return new Date(y, m - 1, j); };
export const aujourdhui = () => cle(new Date());
export const cleValide = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k || '') && !Number.isNaN(deCle(k).getTime());
export function ajouterJours(k, n) { const d = deCle(k); d.setDate(d.getDate() + n); return cle(d); }
export function ecartJours(a, b) { return Math.round((deCle(b) - deCle(a)) / 86400000); }
export const dateLongue = (d = new Date()) => d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const dateCourte = (k) => deCle(k).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
export const dateMoyenne = (k) => deCle(k).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
export const moisLong = (d) => { const t = d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); };
export const heure = (d) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
export function quand(iso) {
  if (!iso) return 'jamais';
  const d = new Date(iso);
  return `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })} à ${heure(d)}`;
}
export function memeJour(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
export function joursDepuis(iso) {
  if (!iso) return null;
  const a = new Date(iso); a.setHours(0, 0, 0, 0);
  const b = new Date(); b.setHours(0, 0, 0, 0);
  return Math.round((b - a) / 86400000);
}
export function mo(bytes) {
  if (bytes < 1048576) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0).replace('.', ',')} Mo`;
}
export function duree(min) {
  if (!min) return '';
  const h = Math.floor(min / 60); const m = Math.round(min % 60);
  return h ? `${h} h${m ? ` ${pad(m)}` : ''}` : `${m} min`;
}
export function dureeSec(sec) {
  const m = Math.round(sec / 60);
  if (sec > 0 && m === 0) return '< 1 min';
  return duree(m) || '0 min';
}
export function chronoTexte(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
export function encreSur(hex) {
  const v = (hex || '#FFFFFF').replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36 ? '#3E3440' : '#FFFFFF';
}
export const pluriel = (n, mot, motPluriel) => `${n} ${n > 1 ? (motPluriel || `${mot}s`) : mot}`;

let toastTimer;
export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('visible'), 3800);
}

export async function securise(fn) {
  try { await fn(); } catch (err) {
    console.error(err);
    const quota = err && err.name === 'QuotaExceededError';
    toast(quota ? 'Stockage plein : libère de la place sur l’iPad puis réessaie.' : `Problème : ${err && err.message ? err.message : 'action impossible'}.`);
  }
}

/* ---------- Fenêtre de dialogue ---------- */
// handlers[choix](dialogue, bouton) : renvoyer false garde la fenêtre ouverte.
export function openDialog(html, handlers = {}, classe = '') {
  const d = $('#dialog');
  if (d.open) d.close();
  d.className = `dialog ${classe}`;
  d.innerHTML = `<div class="dialog-corps">${html}</div>`;
  d.onchange = null;
  d.oninput = null;
  d.onkeydown = null;
  return new Promise((resolve) => {
    let fini = false;
    const fermer = (v) => { if (fini) return; fini = true; if (d.open) d.close(); resolve(v); };
    d.onclick = (e) => {
      const b = e.target.closest('[data-choix]');
      if (!b) {
        if (e.target === d && classe.includes('dialog-cote')) fermer('annuler');
        return;
      }
      e.preventDefault();
      const v = b.dataset.choix;
      if (handlers[v]) {
        let r;
        try { r = handlers[v](d, b); } catch (err) { console.error(err); toast(`Problème : ${err.message}.`); return; }
        Promise.resolve(r)
          .then((res) => { if (res !== false) fermer(v); })
          .catch((err) => { console.error(err); toast(`Problème : ${err && err.message ? err.message : 'action impossible'}.`); });
      } else {
        fermer(v);
      }
    };
    d.oncancel = (e) => { e.preventDefault(); fermer('annuler'); };
    d.showModal();
    const premier = d.querySelector('[data-focus], input[type="text"]');
    if (premier) premier.focus();
  });
}

export function confirmer(titre, texte, bouton, classeBouton = 'danger') {
  return openDialog(`<h2>${esc(titre)}</h2><p class="texte">${esc(texte)}</p>
    <div class="actions"><button class="btn" data-choix="annuler" data-focus>Annuler</button><button class="btn ${classeBouton}" data-choix="ok">${esc(bouton)}</button></div>`);
}

/* ---------- Icônes ---------- */
const svg = (p, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
export const ICON = {
  accueil: svg('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>'),
  calendrier: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  taches: svg('<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>'),
  cartes: svg('<rect x="3" y="6" width="14" height="14" rx="2"/><path d="M7 3h12a2 2 0 012 2v12"/>'),
  plan: svg('<path d="M4 19V5M4 19h16"/><path d="M8 15l4-4 3 3 5-6"/>'),
  matieres: svg('<path d="M4 5h11a3 3 0 013 3v11H7a3 3 0 01-3-3z"/><path d="M4 16a3 3 0 013-3h11"/>'),
  sauvegarde: svg('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4"/><path d="M8 20v-6h8v6"/>'),
  reglages: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>', 1.6),
  haut: svg('<path d="M6 15l6-6 6 6"/>', 2.2),
  bas: svg('<path d="M6 9l6 6 6-6"/>', 2.2),
  gauche: svg('<path d="M15 6l-6 6 6 6"/>', 2.2),
  droite: svg('<path d="M9 6l6 6-6 6"/>', 2.2),
  crayon: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
  poubelle: svg('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 2.4),
  trombone: svg('<path d="M20 12l-7.5 7.5a5 5 0 01-7-7L13 5a3.5 3.5 0 015 5l-7.5 7.5a2 2 0 01-3-3L15 7"/>'),
  lien: svg('<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>'),
  play: svg('<path d="M7 5l12 7-12 7z" fill="currentColor"/>', 1.5),
  pause: svg('<path d="M8 5v14M16 5v14"/>', 3),
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>', 1.5),
  bulle: svg('<path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/><path d="M9 11h6M9 14h4"/>'),
  calculatrice: svg('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>'),
  import: svg('<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>'),
  dossier: svg('<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>'),
  melange: svg('<path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/>'),
  revision: svg('<path d="M4 12a8 8 0 0113.7-5.7L20 8"/><path d="M20 3v5h-5"/><path d="M20 12a8 8 0 01-13.7 5.7L4 16"/><path d="M4 21v-5h5"/>'),
};

/* ---------- Couleurs ---------- */
export function nuancier(nomGroupe, selection, palette = PALETTE) {
  const estPerso = selection && !palette.some((p) => p.c.toLowerCase() === selection.toLowerCase());
  return `<div class="nuancier" role="radiogroup" aria-label="Couleur">
    ${palette.map((p) => `<label><input type="radio" name="${nomGroupe}" value="${p.c}" ${p.c.toLowerCase() === (selection || '').toLowerCase() ? 'checked' : ''}><span class="rond" style="background:${p.c}"></span><span class="visually-hidden">${p.n}</span></label>`).join('')}
    <label class="perso"><input type="radio" name="${nomGroupe}" value="perso" ${estPerso ? 'checked' : ''} class="visually-hidden">
      <input type="color" data-perso="${nomGroupe}" value="${estPerso ? selection : palette[0].c}" aria-label="Choisir ma couleur"> Ma couleur</label>
  </div>`;
}

export function couleurChoisie(racine, nomGroupe, palette = PALETTE) {
  const coche = racine.querySelector(`input[name="${nomGroupe}"]:checked`);
  if (!coche) return palette[0].c;
  if (coche.value === 'perso') return racine.querySelector(`[data-perso="${nomGroupe}"]`).value.toUpperCase();
  return coche.value;
}

export const sansAccent = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export const matiere = (id) => state.subjects.find((s) => s.id === id) || null;
