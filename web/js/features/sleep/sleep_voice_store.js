/* ============================================================================
   SLEEP_VOICE_STORE.JS — локальное хранилище коротких фрагментов речи во сне.
   ----------------------------------------------------------------------------
   Зачем отдельный модуль:
     * сырое аудио НИКОГДА не уходит на сервер — только в IndexedDB устройства;
     * IndexedDB, а не localStorage: Blob-аудио в localStorage не помещается и
       синхронно тормозит главный поток;
     * лимиты: не больше 20 фрагментов и не больше 50 МБ суммарно — старые
       удаляются автоматически при каждой записи;
     * если IndexedDB недоступна (приватный режим/старый WebView), работает
       запасное хранилище в памяти вкладки — без падений приложения.

   Публичный API: window.SleepVoiceStore
     list()                -> Promise<Array<fragment>>  (по возрастанию времени)
     add(record)           -> Promise<number|string|null>  (id или null)
     remove(id)            -> Promise<void>
     clear()               -> Promise<void>
     stats()               -> Promise<{count, bytes}>
     MAX_FRAGMENTS, MAX_BYTES, DB_NAME
   fragment = { id, createdAt, durationMs, mime, size, blob, text, textSource }
   ============================================================================ */
(function () {
    "use strict";

    var DB_NAME = "synapse_sleep_voice_v1";
    var DB_VERSION = 1;
    var STORE = "fragments";
    var MAX_FRAGMENTS = 20;
    var MAX_BYTES = 50 * 1024 * 1024;
    var MAX_TEXT = 600;

    var mem = [];
    var memSeq = 1;
    var dbPromise = null;

    function openDb() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise(function (resolve, reject) {
            var idb = null;
            try { idb = window.indexedDB; } catch (e) { idb = null; }
            if (!idb) { reject(new Error("idb_unavailable")); return; }
            var req;
            try { req = idb.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
            req.onupgradeneeded = function () {
                try {
                    var db = req.result;
                    if (!db.objectStoreNames.contains(STORE)) {
                        var os = db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
                        try { os.createIndex("createdAt", "createdAt", { unique: false }); } catch (e) {}
                    }
                } catch (e) {}
            };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error || new Error("idb_open_failed")); };
            req.onblocked = function () { reject(new Error("idb_blocked")); };
        }).catch(function (e) {
            dbPromise = null;
            throw e;
        });
        return dbPromise;
    }

    function normalize(rec) {
        var src = rec || {};
        var blob = src.blob || null;
        var size = Number(src.size);
        if (!isFinite(size) || size <= 0) size = blob && blob.size ? blob.size : 0;
        var text = src.text == null ? "" : String(src.text).trim();
        return {
            createdAt: src.createdAt || new Date().toISOString(),
            durationMs: Math.max(0, Math.round(Number(src.durationMs) || 0)),
            mime: String(src.mime || (blob && blob.type) || "audio/webm"),
            size: size,
            blob: blob,
            text: text ? text.slice(0, MAX_TEXT) : null,
            textSource: text ? String(src.textSource || "device") : null
        };
    }

    function sortAsc(list) {
        return list.slice().sort(function (a, b) {
            var ta = Date.parse(a.createdAt) || 0;
            var tb = Date.parse(b.createdAt) || 0;
            return ta - tb;
        });
    }

    function pruneArray(list) {
        var sorted = sortAsc(list);
        var total = 0;
        var i;
        for (i = 0; i < sorted.length; i++) total += Number(sorted[i].size) || 0;
        while (sorted.length > MAX_FRAGMENTS || (total > MAX_BYTES && sorted.length > 1)) {
            var removed = sorted.shift();
            total -= Number(removed && removed.size) || 0;
        }
        return sorted;
    }

    function memAdd(rec) {
        var item = normalize(rec);
        item.id = "mem-" + (memSeq++);
        mem = pruneArray(mem.concat([item]));
        return item.id;
    }

    function memRemove(id) {
        mem = mem.filter(function (x) { return String(x.id) !== String(id); });
    }

    function idbAdd(db, rec) {
        return new Promise(function (resolve, reject) {
            var tx;
            try { tx = db.transaction(STORE, "readwrite"); } catch (e) { reject(e); return; }
            var req;
            try { req = tx.objectStore(STORE).add(rec); } catch (e) { reject(e); return; }
            tx.oncomplete = function () { resolve(req.result); };
            tx.onerror = function () { reject(tx.error || new Error("idb_add_failed")); };
            tx.onabort = function () { reject(tx.error || new Error("idb_add_aborted")); };
        });
    }

    function idbPrune(db) {
        return new Promise(function (resolve) {
            var tx;
            try { tx = db.transaction(STORE, "readwrite"); } catch (e) { resolve(); return; }
            var os = tx.objectStore(STORE);
            var req;
            try { req = os.getAll(); } catch (e) { resolve(); return; }
            req.onsuccess = function () {
                try {
                    var all = sortAsc(Array.isArray(req.result) ? req.result : []);
                    var total = 0;
                    var i;
                    for (i = 0; i < all.length; i++) total += Number(all[i].size) || 0;
                    while (all.length > MAX_FRAGMENTS || (total > MAX_BYTES && all.length > 1)) {
                        var victim = all.shift();
                        total -= Number(victim && victim.size) || 0;
                        if (victim && victim.id != null) {
                            try { os.delete(victim.id); } catch (e) {}
                        }
                    }
                } catch (e) {}
            };
            tx.oncomplete = function () { resolve(); };
            tx.onerror = function () { resolve(); };
            tx.onabort = function () { resolve(); };
        });
    }

    function idbList(db) {
        return new Promise(function (resolve, reject) {
            var tx;
            try { tx = db.transaction(STORE, "readonly"); } catch (e) { reject(e); return; }
            var req;
            try { req = tx.objectStore(STORE).getAll(); } catch (e) { reject(e); return; }
            tx.oncomplete = function () {
                resolve(sortAsc(Array.isArray(req.result) ? req.result : []));
            };
            tx.onerror = function () { reject(tx.error || new Error("idb_list_failed")); };
            tx.onabort = function () { reject(tx.error || new Error("idb_list_aborted")); };
        });
    }

    function add(record) {
        var rec = normalize(record);
        if (!rec.blob || !(rec.size > 0)) return Promise.resolve(null);
        return openDb().then(function (db) {
            return idbAdd(db, rec).then(function (id) {
                return idbPrune(db).then(function () { return id; });
            });
        }).catch(function () {
            return memAdd(rec);
        });
    }

    function list() {
        return openDb().then(function (db) {
            return idbList(db);
        }).catch(function () {
            return sortAsc(mem);
        });
    }

    function remove(id) {
        memRemove(id);
        return openDb().then(function (db) {
            return new Promise(function (resolve) {
                var tx;
                try { tx = db.transaction(STORE, "readwrite"); } catch (e) { resolve(); return; }
                try { tx.objectStore(STORE).delete(isFinite(Number(id)) ? Number(id) : id); } catch (e) {}
                tx.oncomplete = function () { resolve(); };
                tx.onerror = function () { resolve(); };
                tx.onabort = function () { resolve(); };
            });
        }).catch(function () {});
    }

    function clear() {
        mem = [];
        return openDb().then(function (db) {
            return new Promise(function (resolve) {
                var tx;
                try { tx = db.transaction(STORE, "readwrite"); } catch (e) { resolve(); return; }
                try { tx.objectStore(STORE).clear(); } catch (e) {}
                tx.oncomplete = function () { resolve(); };
                tx.onerror = function () { resolve(); };
                tx.onabort = function () { resolve(); };
            });
        }).catch(function () {});
    }

    function stats() {
        return list().then(function (items) {
            var bytes = 0;
            for (var i = 0; i < items.length; i++) bytes += Number(items[i].size) || 0;
            return { count: items.length, bytes: bytes };
        });
    }

    window.SleepVoiceStore = {
        list: list,
        add: add,
        remove: remove,
        clear: clear,
        stats: stats,
        MAX_FRAGMENTS: MAX_FRAGMENTS,
        MAX_BYTES: MAX_BYTES,
        DB_NAME: DB_NAME
    };

    try {
        window.__MODULES = window.__MODULES || {};
        window.__MODULES["features/sleep/sleep_voice_store"] = true;
    } catch (e) {}
})();
