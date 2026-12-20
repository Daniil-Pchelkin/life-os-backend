/* =====================================================================
   SYNAPSE BACKUP — резервная копия и восстановление данных.

   Копирует локальные данные приложения (ключи so939_*, synapse_*,
   axiom_*) в один JSON-файл и умеет восстановить их обратно.
   Токены входа не экспортируются и не перезаписываются.
   ===================================================================== */
(function () {
    "use strict";

    var PREFIXES = ["so939_", "synapse_", "axiom_"];
    var TOKEN_RE = /(token|auth|session)/i;
    var FORMAT = "synapse-backup-v1";

    function isAppKey(key) {
        if (typeof key !== "string" || !key || key.length > 200) return false;
        for (var i = 0; i < PREFIXES.length; i++) {
            if (key.indexOf(PREFIXES[i]) === 0) return true;
        }
        return false;
    }

    function isSeedKey(key) {
        return isAppKey(key) && !TOKEN_RE.test(key);
    }

    function collect() {
        var keys = {};
        var count = 0;
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (!isSeedKey(k)) continue;
                var v = localStorage.getItem(k);
                if (typeof v === "string") {
                    keys[k] = v;
                    count++;
                }
            }
        } catch (e) { /* ignore */ }
        return { keys: keys, count: count };
    }

    function buildPayload() {
        var c = collect();
        return {
            format: FORMAT,
            app: "Synapse",
            exportedAt: new Date().toISOString(),
            keys: c.keys
        };
    }

    function fileName() {
        var d = new Date();
        function p(n) { return (n < 10 ? "0" : "") + n; }
        return "synapse-backup-" + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + ".json";
    }

    function toast(text) {
        if (typeof window.showToast === "function") {
            try { window.showToast(text); return; } catch (e) { /* ignore */ }
        }
    }

    function exportBackup() {
        try {
            var payload = buildPayload();
            var count = Object.keys(payload.keys).length;
            if (!count) {
                toast("Пока нечего сохранять — данных в приложении нет.");
                return null;
            }
            var json = JSON.stringify(payload, null, 2);
            var name = fileName();
            var blob = new Blob([json], { type: "application/json;charset=utf-8" });
            var file = new File([blob], name, { type: "application/json" });

            if (navigator.canShare && window.File && navigator.canShare({ files: [file] })) {
                navigator.share({ files: [file], title: "Synapse — резервная копия" }).then(function () {
                    toast("Резервная копия сохранена.");
                }, function (err) {
                    if (err && err.name === "AbortError") return;
                    download(blob, name, count);
                });
                return payload;
            }
            download(blob, name, count);
            return payload;
        } catch (e) {
            toast("Не получилось создать резервную копию.");
            return null;
        }
    }

    function download(blob, name, count) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        setTimeout(function () {
            try { a.remove(); } catch (e) { /* ignore */ }
            try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
        }, 1500);
        toast("Резервная копия сохранена: " + count + " разделов данных.");
    }

    function parseBackup(text) {
        if (typeof text !== "string" || text.length > 8 * 1024 * 1024) throw new Error("Слишком большой файл");
        var data;
        try { data = JSON.parse(text); } catch (e) { throw new Error("Файл повреждён"); }
        if (!data || typeof data !== "object" || data.format !== FORMAT) throw new Error("Это не резервная копия Synapse");
        if (!data.keys || typeof data.keys !== "object" || Array.isArray(data.keys)) throw new Error("В копии нет данных");
        var keys = {};
        var count = 0;
        var names = Object.keys(data.keys);
        for (var i = 0; i < names.length; i++) {
            var k = names[i];
            if (!isSeedKey(k) || k === "__proto__" || k === "constructor" || k === "prototype") continue;
            if (typeof data.keys[k] !== "string") continue;
            keys[k] = data.keys[k];
            count++;
        }
        if (!count) throw new Error("В копии нет данных приложения");
        return { keys: keys, count: count, exportedAt: data.exportedAt || "" };
    }

    function restoreFromText(text) {
        var parsed;
        try {
            parsed = parseBackup(text);
            var when = "";
            try {
                if (parsed.exportedAt) {
                    var dt = new Date(parsed.exportedAt);
                    if (!isNaN(dt.getTime())) {
                        when = " от " + dt.toLocaleDateString("ru-RU") + " " + dt.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
                    }
                }
            } catch (e) { when = ""; }
            var question = "Восстановить данные из копии" + when + "?\n\n" +
                "Текущие локальные записи приложения будут заменены (" + parsed.count + " разделов). " +
                "Токен входа останется прежним.";
            if (typeof window.confirm === "function" && !window.confirm(question)) return false;

            var toRemove = [];
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (isSeedKey(k)) toRemove.push(k);
            }
            for (var j = 0; j < toRemove.length; j++) localStorage.removeItem(toRemove[j]);
            var ks = Object.keys(parsed.keys);
            for (var m = 0; m < ks.length; m++) localStorage.setItem(ks[m], parsed.keys[ks[m]]);
            toast("Данные восстановлены. Перезагружаю приложение…");
            setTimeout(function () { try { location.reload(); } catch (e) {} }, 700);
            return true;
        } catch (e) {
            var msg = (e && e.message) ? e.message : "Не получилось восстановить";
            toast("Ошибка: " + msg);
            return false;
        }
    }

    function pickFile() {
        var inp = document.getElementById("backup-file");
        if (inp) {
            inp.value = "";
            inp.click();
        }
    }

    function ensureDom() {
        if (document.getElementById("backup-file")) return;
        var inp = document.createElement("input");
        inp.type = "file";
        inp.id = "backup-file";
        inp.accept = "application/json,.json";
        inp.style.display = "none";
        inp.addEventListener("change", function () {
            var f = inp.files && inp.files[0];
            if (!f) return;
            var reader = new FileReader();
            reader.onload = function () {
                restoreFromText(String(reader.result || ""));
                inp.value = "";
            };
            reader.onerror = function () { toast("Не удалось прочитать файл."); inp.value = ""; };
            reader.readAsText(f, "utf-8");
        });
        document.body.appendChild(inp);
    }

    function init() {
        try { ensureDom(); } catch (e) { /* ignore */ }
        window.SynapseBackup = {
            export: exportBackup,
            exportText: function () { return JSON.stringify(buildPayload(), null, 2); },
            restore: restoreFromText,
            pick: pickFile,
            collect: collect
        };
    }

    if (typeof document !== "undefined" && document.readyState === "loading") {
        try { document.addEventListener("DOMContentLoaded", init); } catch (e) { init(); }
    } else {
        init();
    }
})();
