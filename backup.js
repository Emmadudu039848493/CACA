// Sauvegarde et restauration : un fichier JSON vérifié par une empreinte SHA-256.
import { exportAll, replaceAll, setMeta, SCHEMA_VERSION, STORES } from './db.js';

export const APP_ID = 'caca';
export const BACKUP_FORMAT = 1;

async function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function counts(data) {
  return { subjects: (data.subjects || []).length };
}

export async function buildBackup(appVersion) {
  const data = await exportAll();
  return {
    app: APP_ID,
    format: BACKUP_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    appVersion,
    exportedAt: new Date().toISOString(),
    counts: counts(data),
    checksum: await sha256(JSON.stringify(data)),
    data,
  };
}

export function backupFileName(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `caca-sauvegarde-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}h${p(date.getMinutes())}.json`;
}

export function backupToFile(backup) {
  const text = JSON.stringify(backup, null, 1);
  const name = backupFileName(new Date(backup.exportedAt));
  return new File([text], name, { type: 'application/json' });
}

// Vérifie un fichier de sauvegarde sans rien modifier.
export async function verifyBackup(text) {
  const errors = [];
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['Ce fichier n’est pas une sauvegarde lisible (format invalide).'] };
  }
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
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    backup,
    summary: backup && backup.data ? {
      exportedAt: backup.exportedAt,
      appVersion: backup.appVersion,
      subjects: Array.isArray(backup.data.subjects) ? backup.data.subjects.length : 0,
    } : null,
  };
}

export async function restoreBackup(backup) {
  await replaceAll(backup.data);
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
