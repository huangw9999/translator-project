const DB_NAME = "realtime_translator_db";
const DB_VERSION = 1;
const SESSION_STORE = "sessions";
const SEGMENT_STORE = "segments";

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(SESSION_STORE)) {
        db.createObjectStore(SESSION_STORE, { keyPath: "sessionId" });
      }

      if (!db.objectStoreNames.contains(SEGMENT_STORE)) {
        const store = db.createObjectStore(SEGMENT_STORE, { keyPath: "id" });
        store.createIndex("sessionId", "sessionId", { unique: false });
        store.createIndex("isFinal", "isFinal", { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function putSession(session) {
  const db = await openDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(SESSION_STORE, "readwrite");
    tx.objectStore(SESSION_STORE).put(session);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function putSegment(segment) {
  const db = await openDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(SEGMENT_STORE, "readwrite");
    tx.objectStore(SEGMENT_STORE).put(segment);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getAllSegments() {
  const db = await openDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(SEGMENT_STORE, "readonly");
    const req = tx.objectStore(SEGMENT_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function clearAllSegments() {
  const db = await openDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(SEGMENT_STORE, "readwrite");
    tx.objectStore(SEGMENT_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
