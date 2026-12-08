// Sauvegardes :
// - rapide : un fichier .json avec toutes les données, sans les fichiers joints (quelques Ko) ;
// - complète : un fichier .zip avec les données ET les fichiers joints, chacun vérifié par empreinte.
import { exportAll, replaceAll, setMeta, SCHEMA_VERSION, STORES } from './db.js';
import { createZip, readZip, isZip } from './zip.js';

export const APP_ID = 'caca';
export const BACKUP_FORMAT = 1;

async function sha256(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function counts(data) {
  const c = {};
  ['subjects', 'tasks', 'files', 'sessions', 'decks', 'cards'].forEach((s) => { c[s] = (data[s] || []).length; });
  return c;
}

const p2 = (n) => String(n).padStart(2, '0');
const horodatage = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}h${p2(d.getMinutes())}`;

// Construit la sauvegarde et renvoie le fichier prêt à enregistrer.
export async function buildBackupFile(appVersion, complete) {
  const all = await exportAll();
  const now = new Date();
  const { files = [], ...rest } = all;
  if (!complete) {
    const data = rest;
    const backup = {
      app: APP_ID, format: BACKUP_FORMAT, kind: 'rapide', schemaVersion: SCHEMA_VERSION, appVersion,
      exportedAt: now.toISOString(), counts: counts(data), checksum: await sha256(JSON.stringify(data)), data,
    };
    return new File([JSON.stringify(backup)], `caca-sauvegarde-rapide-${horodatage(now)}.json`, { type: 'application/json' });
  }
  const entries = [];
  const metas = [];
  for (const f of files) {
    const bytes = new Uint8Array(await f.blob.arrayBuffer());
    const { blob, ...meta } = f;
    metas.push({ ...meta, sha256: await sha256(bytes) });
    entries.push({ name: `fichiers/${f.id}`, data: bytes });
  }
  const data = { ...rest, files: metas };
  const backup = {
    app: APP_ID, format: BACKUP_FORMAT, kind: 'complete', schemaVersion: SCHEMA_VERSION, appVersion,
    exportedAt: now.toISOString(), counts: counts(data), checksum: await sha256(JSON.stringify(data)), data,
  };
  entries.unshift({ name: 'sauvegarde.json', data: new TextEncoder().encode(JSON.stringify(backup)) });
  return new File([createZip(entries, now)], `caca-sauvegarde-complete-${horodatage(now)}.zip`, { type: 'application/zip' });
}

function base64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

// Vérifie un fichier de sauvegarde (.json ou .zip) sans rien modifier.
export async function verifyBackupFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let backup;
  let archive = null;
  const illisible = 'Ce fichier n’est pas une sauvegarde lisible (format invalide).';
  if (isZip(bytes)) {
    try { archive = readZip(bytes); } catch (err) { return { ok: false, errors: [err && err.message ? err.message : illisible] }; }
    const json = archive.get('sauvegarde.json');
    if (!json) return { ok: false, errors: ['Cette archive ne contient pas de sauvegarde de l’app.'] };
    try { backup = JSON.parse(new TextDecoder().decode(json)); } catch { return { ok: false, errors: [illisible] }; }
  } else {
    try { backup = JSON.parse(new TextDecoder().decode(bytes)); } catch { return { ok: false, errors: [illisible] }; }
  }
  const errors = [];
  if (!backup || backup.app !== APP_ID) errors.push('Ce fichier ne vient pas de l’app caca.');
  else {
    if (backup.format !== BACKUP_FORMAT) errors.push('Format de sauvegarde inconnu.');
    if (typeof backup.schemaVersion !== 'number' || backup.schemaVersion > SCHEMA_VERSION) {
      errors.push('Cette sauvegarde vient d’une version plus récente de l’app : mets d’abord l’app à jour.');
    }
    if (!backup.data || typeof backup.data !== 'object') errors.push('La sauvegarde ne contient pas de données.');
    else {
      STORES.forEach((s) => {
        if (backup.data[s] !== undefined && !Array.isArray(backup.data[s])) errors.push(`Partie « ${s} » abîmée.`);
      });
      const sum = await sha256(JSON.stringify(backup.data));
      if (sum !== backup.checksum) errors.push('L’empreinte ne correspond pas : le fichier a été modifié ou abîmé.');
      if (archive && errors.length === 0) {
        for (const f of backup.data.files || []) {
          const b = archive.get(`fichiers/${f.id}`);
          if (!b) { errors.push(`Le fichier joint « ${f.name} » manque dans l’archive.`); continue; }
          if (await sha256(b) !== f.sha256) errors.push(`Le fichier joint « ${f.name} » est abîmé.`);
        }
      }
    }
  }
  // Ancien format (1.1.0) : sauvegarde complète en .json, fichiers inclus en texte.
  const kind = backup && backup.kind ? backup.kind : (backup && backup.data && Array.isArray(backup.data.files) ? 'complete' : 'rapide');
  const d = backup && backup.data ? backup.data : {};
  return {
    ok: errors.length === 0,
    errors,
    backup,
    archive,
    kind,
    summary: backup && backup.data ? {
      exportedAt: backup.exportedAt,
      appVersion: backup.appVersion,
      subjects: (d.subjects || []).length,
      tasks: (d.tasks || []).length,
      files: (d.files || []).length,
      cards: (d.cards || []).length,
      sessions: (d.sessions || []).length,
    } : null,
  };
}

export async function restoreVerified(v) {
  const data = { ...v.backup.data };
  if (v.kind === 'complete') {
    try {
      data.files = (data.files || []).map((f) => {
        const { sha256: _s, base64, ...meta } = f;
        const type = meta.type || 'application/octet-stream';
        if (v.archive) return { ...meta, blob: new Blob([v.archive.get(`fichiers/${f.id}`)], { type }) };
        return { ...meta, blob: base64ToBlob(base64 || '', type) };
      });
    } catch {
      throw new Error('Un fichier joint de la sauvegarde est abîmé : rien n’a été modifié.');
    }
    await replaceAll(data);
  } else {
    // Sauvegarde rapide : on garde les fichiers joints déjà présents dans l'app.
    delete data.files;
    await replaceAll(data, { garderFichiers: true });
  }
  await setMeta('lastRestoreAt', new Date().toISOString());
}

// Enregistre un fichier : menu Partager de l'iPad (« Enregistrer dans Fichiers »),
// sinon téléchargement classique.
export async function saveFile(file) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return 'shared';
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancelled';
      if (err && err.name === 'NotAllowedError') return 'needs-tap';
      throw err;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}
