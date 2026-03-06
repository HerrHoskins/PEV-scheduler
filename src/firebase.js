import { initializeApp } from "firebase/app";
import { getDatabase, ref, set, get, onValue } from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyAv7qUA3rCyFlli07Kp0uICNf24tjBP8T4",
  authDomain: "pev-scheduler-2026.firebaseapp.com",
  databaseURL: "https://pev-scheduler-2026-default-rtdb.firebaseio.com",
  projectId: "pev-scheduler-2026",
  storageBucket: "pev-scheduler-2026.firebasestorage.app",
  messagingSenderId: "122616033219",
  appId: "1:122616033219:web:346ada03bd3dd008f89776"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

// ── Safe key encoding (Firebase doesn't allow . # $ / [ ] in keys) ──────────
export function encodeKey(str) {
  return str
    .replace(/%/g, "%25")
    .replace(/\./g, "%2E")
    .replace(/#/g, "%23")
    .replace(/\$/g, "%24")
    .replace(/\[/g, "%5B")
    .replace(/\]/g, "%5D")
    .replace(/\//g, "%2F")
    .replace(/'/g, "%27")
    .replace(/ /g, "_");
}
export function decodeKey(str) {
  return decodeURIComponent(str.replace(/_/g, " "));
}

// ── Storage helpers ──────────────────────────────────────────────────────────
export async function dbGet(path) {
  try {
    const snapshot = await get(ref(db, path));
    return snapshot.exists() ? snapshot.val() : null;
  } catch (e) {
    console.error("dbGet error", path, e);
    return null;
  }
}

export async function dbSet(path, value) {
  try {
    await set(ref(db, path), value);
  } catch (e) {
    console.error("dbSet error", path, e);
  }
}

// Subscribe to a path with a callback — returns unsubscribe fn
export function dbSubscribe(path, callback) {
  const r = ref(db, path);
  const unsub = onValue(r, (snapshot) => {
    callback(snapshot.exists() ? snapshot.val() : null);
  });
  return unsub;
}
