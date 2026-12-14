/* Saves T70 Studio history as files in a folder you pick on your computer (Chrome / Edge on desktop). */
(function (root) {
  "use strict";
  const DB_NAME = "t70studio-handles", STORE = "handles", KEY = "folder";
  const MAIN_FILE = "t70-studio-data.json";

  const supported = typeof window !== "undefined" && "showDirectoryPicker" in window && "indexedDB" in window;

  function idb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function idbGet() {
    const db = await idb();
    return new Promise((res, rej) => {
      const t = db.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
      t.onsuccess = () => res(t.result || null);
      t.onerror = () => rej(t.error);
    });
  }
  async function idbSet(v) {
    const db = await idb();
    return new Promise((res, rej) => {
      const tx = db.transaction(STORE, "readwrite");
      if (v) tx.objectStore(STORE).put(v, KEY); else tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  }

  let handle = null;

  // "ready" = can read and write now, "needs-permission" = a click on Reconnect is needed, "off" = no folder chosen
  async function status() {
    if (!supported) return "unsupported";
    if (!handle) handle = await idbGet().catch(() => null);
    if (!handle) return "off";
    const p = await handle.queryPermission({ mode: "readwrite" });
    return p === "granted" ? "ready" : "needs-permission";
  }

  async function choose() {
    const h = await window.showDirectoryPicker({ id: "t70studio", mode: "readwrite", startIn: "documents" });
    handle = h;
    await idbSet(h);
    return h.name;
  }

  async function reconnect() { // must run from a click
    if (!handle) handle = await idbGet();
    if (!handle) return false;
    return (await handle.requestPermission({ mode: "readwrite" })) === "granted";
  }

  async function forget() { handle = null; await idbSet(null); }

  const folderName = () => (handle ? handle.name : null);

  async function writeFile(dir, name, text) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(text);
    await w.close();
  }

  // Writes the main file, plus one dated copy per day in a "Daily backups" subfolder.
  async function save(db, dayKey) {
    if ((await status()) !== "ready") return false;
    const text = JSON.stringify(db);
    await writeFile(handle, MAIN_FILE, text);
    const daily = await handle.getDirectoryHandle("Daily backups", { create: true });
    await writeFile(daily, "t70-studio-" + dayKey + ".json", text);
    return true;
  }

  async function load() {
    if ((await status()) !== "ready") return null;
    try {
      const fh = await handle.getFileHandle(MAIN_FILE);
      return JSON.parse(await (await fh.getFile()).text());
    } catch (e) { return null; } // no file yet
  }

  root.FolderStore = { supported, status, choose, reconnect, forget, save, load, folderName, MAIN_FILE };
})(window);
