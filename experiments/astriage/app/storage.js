"use strict";
const ASTRIAGE_DB = "astriage-v11";
function openAstriageDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(ASTRIAGE_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("launch");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function storeLaunch(payload) {
  const db = await openAstriageDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("launch", "readwrite");
    tx.objectStore("launch").put(payload, "current");
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
async function readLaunch() {
  const db = await openAstriageDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("launch", "readonly");
    const req = tx.objectStore("launch").get("current");
    req.onsuccess = () => { db.close(); resolve(req.result); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}
