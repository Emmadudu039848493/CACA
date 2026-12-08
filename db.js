// Base de données locale (IndexedDB). Tout reste sur l'appareil.
// Chaque nouvelle version du schéma ajoute une étape dans onupgradeneeded :
// les données existantes ne sont jamais effacées par une mise à jour.

export const DB_NAME = 'caca';
export const SCHEMA_VERSION = 3;
export const STORES = ['meta', 'subjects', 'tasks', 'files', 'sessions', 'decks', 'cards', 'reviews', 'notes'];

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in self)) {
      reject(new Error('Le stockage local n’est pas disponible sur cet appareil.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, SCHEMA_VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (event.oldVersion < 1) {
        db.createObjectStore('meta', { keyPath: 'key' });
        db.createObjectStore('subjects', { keyPath: 'id' });
      }
      if (event.oldVersion < 2) {
        const tasks = db.createObjectStore('tasks', { keyPath: 'id' });
        tasks.createIndex('date', 'date');
        db.createObjectStore('files', { keyPath: 'id' });
      }
      if (event.oldVersion < 3) {
        const sessions = db.createObjectStore('sessions', { keyPath: 'id' });
        sessions.createIndex('taskId', 'taskId');
        db.createObjectStore('decks', { keyPath: 'id' });
        const cards = db.createObjectStore('cards', { keyPath: 'id' });
        cards.createIndex('deckId', 'deckId');
        db.createObjectStore('reviews', { keyPath: 'id' });
        db.createObjectStore('notes', { keyPath: 'id' });
      }
      // Versions futures : if (event.oldVersion < 4) { ... }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); location.reload(); };
      resolve(db);
    };
    request.onerror = () => { dbPromise = null; reject(request.error); };
    request.onblocked = () => {
      dbPromise = null;
      reject(new Error('L’app est ouverte ailleurs. Ferme les autres fenêtres de l’app puis réessaie.'));
    };
  });
  return dbPromise;
}

function asPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('L’enregistrement a été annulé.'));
  });
}

export async function getAll(store) {
  const db = await openDB();
  return asPromise(db.transaction(store).objectStore(store).getAll());
}

export async function put(store, value) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  await done(tx);
  return value;
}

export async function putMany(store, values) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  values.forEach((v) => os.put(v));
  await done(tx);
}

export async function remove(store, key) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  await done(tx);
}

export async function getMeta(key, fallback = null) {
  const db = await openDB();
  const row = await asPromise(db.transaction('meta').objectStore('meta').get(key));
  return row ? row.value : fallback;
}

export function setMeta(key, value) {
  return put('meta', { key, value });
}

// Lecture de toute la base en une seule transaction (pour la sauvegarde).
export async function exportAll() {
  const db = await openDB();
  const tx = db.transaction(STORES);
  const requests = STORES.map((s) => asPromise(tx.objectStore(s).getAll()));
  const results = await Promise.all(requests);
  const data = {};
  STORES.forEach((s, i) => { data[s] = results[i]; });
  return data;
}

// Remplacement complet en une seule transaction : tout ou rien.
export async function replaceAll(data, { garderFichiers = false } = {}) {
  const db = await openDB();
  const tx = db.transaction(STORES, 'readwrite');
  STORES.forEach((s) => {
    if (garderFichiers && s === 'files') return;
    const os = tx.objectStore(s);
    os.clear();
    (data[s] || []).forEach((v) => os.put(v));
  });
  await done(tx);
}

export async function get(store, key) {
  const db = await openDB();
  return asPromise(db.transaction(store).objectStore(store).get(key));
}

// Enregistre une tâche, ajoute ses nouveaux fichiers et retire ceux supprimés, en une seule transaction.
export async function saveTaskWithFiles(task, newFiles, removedFileIds) {
  const db = await openDB();
  const tx = db.transaction(['tasks', 'files'], 'readwrite');
  tx.objectStore('tasks').put(task);
  newFiles.forEach((f) => tx.objectStore('files').put(f));
  removedFileIds.forEach((id) => tx.objectStore('files').delete(id));
  await done(tx);
}

export async function deleteTaskWithFiles(taskId, fileIds) {
  const db = await openDB();
  const tx = db.transaction(['tasks', 'files'], 'readwrite');
  tx.objectStore('tasks').delete(taskId);
  fileIds.forEach((id) => tx.objectStore('files').delete(id));
  await done(tx);
}

export async function deleteMany(store, keys) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  keys.forEach((k) => tx.objectStore(store).delete(k));
  await done(tx);
}

// Plusieurs écritures dans plusieurs tables, tout ou rien.
export async function batch(ops) {
  const stores = [...new Set(ops.map((o) => o.store))];
  const db = await openDB();
  const tx = db.transaction(stores, 'readwrite');
  ops.forEach((o) => {
    const os = tx.objectStore(o.store);
    if (o.del) os.delete(o.del); else os.put(o.value);
  });
  await done(tx);
}
