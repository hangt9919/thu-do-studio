"use strict";
// Everything stays on this device (IndexedDB): settings/keys, model library, jobs with their images & videos.
window.DB = (() => {
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error("no idb"));
      const r = indexedDB.open("thu-do-studio", 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore("kv");
        d.createObjectStore("models", { keyPath: "id" });
        d.createObjectStore("jobs", { keyPath: "id" });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode), s = t.objectStore(store);
      const q = fn(s);
      t.oncomplete = () => res(q && q.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  const all = store => tx(store, "readonly", s => s.getAll());
  return {
    get: k => tx("kv", "readonly", s => s.get(k)),
    set: (k, v) => tx("kv", "readwrite", s => s.put(v, k)),
    del: k => tx("kv", "readwrite", s => s.delete(k)),
    models: async () => ((await all("models")) || []).sort((a, b) => a.order - b.order),
    putModel: m => tx("models", "readwrite", s => s.put(m)),
    delModel: id => tx("models", "readwrite", s => s.delete(id)),
    jobs: async () => ((await all("jobs")) || []).sort((a, b) => b.id - a.id),
    job: id => tx("jobs", "readonly", s => s.get(id)),
    putJob: j => tx("jobs", "readwrite", s => s.put(j)),
    delJob: id => tx("jobs", "readwrite", s => s.delete(id)),
  };
})();
