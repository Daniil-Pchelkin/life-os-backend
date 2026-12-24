/* =====================================================================
   «ГРАФ МЫСЛЕЙ» — живая карта заметок (аналог Graph View в Obsidian).

   Что делает модуль
   =================
   * Canvas 2D-граф: светящиеся узлы-сферы, подписи, force-физика
     (отталкивание + пружины по связям + тяга к центру), левитация;
   * перетаскивание узлов с инерцией, pan/zoom (колесо, pinch), кнопки
     камеры; наведение/тап подсвечивает узел и его прямых соседей;
   * заметки: создание/редактирование/удаление, Markdown-рендер
     (заголовки, **жирный**, *курсив*, списки, `код`, ссылки), теги;
   * автосвязи [[Заголовок]] и общие #теги, режимы «Все/Ссылки/Теги»;
   * живой поиск с плавным наведением камеры на лучшее совпадение;
   * GraphStore: remote-first через window.apiFetch, fallback localStorage
     `so939_graph_v1`, демо-данные при пустом хранилище.

   Модуль ничего не редактирует вне #view-graph и вставляет свои стили
   один раз (префикс gr-). Анимация работает только когда открыт раздел.

   Контракт данных: docs/reading-graph-spec.md
   GraphNote = { uid, title, body, tags: string[], createdAt, updatedAt }
   ===================================================================== */
(function () {
    "use strict";

    if (window.__GRAPH_INIT) return;
    window.__GRAPH_INIT = true;

    /* ============================ КОНСТАНТЫ ============================ */

    var VIEW_ID = "view-graph";
    var STYLE_ID = "gr-css";
    var LS_NOTES = "so939_graph_v1";
    var LS_MODE = "so939_graph_mode_v1";
    var LS_DEMO = "so939_graph_demo_v1";

    var MODES = { all: true, links: true, tags: true };
    var MODE_LABEL = { all: "ВСЕ", links: "ССЫЛКИ", tags: "ТЕГИ" };
    var STEP = 1000 / 60;

    /* Физика. Значения подобраны так, чтобы 6–40 узлов собирались в
       «созвездие» за пару секунд и не слипались в кучу. */
    var REPULSION = 2600;
    var SPRING_LINK = 125;
    var SPRING_TAG = 175;
    var DAMPING = 0.9;
    var MAX_SPEED = 7;

    var hasOwn = Object.prototype.hasOwnProperty;

    /* ============================ УТИЛИТЫ ============================= */

    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

    function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    function keyOfTitle(t) {
        return String(t == null ? "" : t).replace(/\s+/g, " ").trim().toLowerCase();
    }

    function makeUid() {
        return "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }

    function normTag(t) {
        return String(t == null ? "" : t)
            .replace(/^#+/, "")
            .replace(/\s+/g, "-")
            .replace(/[^\wа-яёА-ЯЁ-]/g, "")
            .replace(/-+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 24);
    }

    function normalizeTags(raw) {
        var arr = Array.isArray(raw) ? raw : String(raw == null ? "" : raw).split(/[,\s]+/);
        var out = [], seen = {};
        for (var i = 0; i < arr.length && out.length < 10; i++) {
            var t = normTag(arr[i]);
            if (!t) continue;
            var k = t.toLowerCase();
            if (seen[k]) continue;
            seen[k] = true;
            out.push(t);
        }
        return out;
    }

    function nowIso() { return new Date().toISOString(); }

    function fmtDate(iso) {
        var d = new Date(iso);
        if (!d || isNaN(d.getTime())) return "";
        var dd = d.getDate() < 10 ? "0" + d.getDate() : String(d.getDate());
        var mm = (d.getMonth() + 1) < 10 ? "0" + (d.getMonth() + 1) : String(d.getMonth() + 1);
        return dd + "." + mm + "." + d.getFullYear();
    }

    function normalizeNote(raw) {
        raw = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
        var uid = (typeof raw.uid === "string" && /^[\w:.-]{1,80}$/.test(raw.uid)) ? raw.uid : makeUid();
        var title = String(raw.title == null ? "" : raw.title).replace(/\s+/g, " ").trim().slice(0, 120);
        var body = String(raw.body == null ? "" : raw.body).slice(0, 20000);
        var tags = normalizeTags(raw.tags);
        var created = typeof raw.createdAt === "string" && raw.createdAt.length <= 40 ? raw.createdAt : nowIso();
        var updated = typeof raw.updatedAt === "string" && raw.updatedAt.length <= 40 ? raw.updatedAt : created;
        return { uid: uid, title: title, body: body, tags: tags, createdAt: created, updatedAt: updated };
    }

    function readJson(key) {
        try {
            var raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }

    function writeJson(key, val) {
        try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* приватный режим */ }
    }

    /* ============================= ДЕМО =============================== */

    function demoNotes() {
        var t = "2026-12-01T09:00:00.000Z";
        var arr = [
            {
                uid: "demo_discipline",
                title: "Дисциплина",
                body: "Дисциплина — это не сила воли, а **система**. Важнее всего [[Среда]], в которой действие становится лёгким.\n\n## Три правила\n- убрать лишнее трение\n- делать маленький шаг каждый день\n- не спорить с собой утром\n\nПравило двух минут: `начать можно за 120 секунд`.\n\n#дисциплина #система",
                tags: ["дисциплина", "система"],
                createdAt: t, updatedAt: t, demo: true
            },
            {
                uid: "demo_environment",
                title: "Среда",
                body: "Среда формирует поведение сильнее мотивации. Хочешь другую жизнь — поменяй [[Привычки]] и окружение.\n\nСмотри также [[Дисциплина]].\n\n#система #привычки",
                tags: ["система", "привычки"],
                createdAt: t, updatedAt: t, demo: true
            },
            {
                uid: "demo_habits",
                title: "Привычки",
                body: "Привычка = сигнал → действие → награда. Награда должна приходить сразу.\n\n- [x] зарядка после воды\n- [ ] читать 20 минут\n\nСвязано с [[Дисциплина]] и [[Среда]].\n\n#привычки #дисциплина",
                tags: ["привычки", "дисциплина"],
                createdAt: t, updatedAt: t, demo: true
            },
            {
                uid: "demo_books",
                title: "Книги",
                body: "Читаю, чтобы менять модель мира, а не чтобы «пробежать» страницы.\n\n## Что работает\n- одна книга — одна идея в неделю\n- конспект своими словами\n\nЛучшее о [[Мышление]] и [[Деньги]].\n\n#книги",
                tags: ["книги"],
                createdAt: t, updatedAt: t, demo: true
            },
            {
                uid: "demo_thinking",
                title: "Мышление",
                body: "Модели мышления: инверсия, второй порядок, круг компетенций.\n\nПлохое решение обычно выглядит удобным сегодня. Хорошее — скучным.\n\nИсточник идей — [[Книги]].\n\n#мышление #книги",
                tags: ["мышление", "книги"],
                createdAt: t, updatedAt: t, demo: true
            },
            {
                uid: "demo_money",
                title: "Деньги",
                body: "Деньги — это сохранённое время. Сначала подушка, потом риск.\n\n- 3 месяца расходов\n- автоматический перевод в день зарплаты\n- не путать статус с капиталом\n\nПомогают [[Дисциплина]] и [[Мышление]].\n\n#деньги #система",
                tags: ["деньги", "система"],
                createdAt: t, updatedAt: t, demo: true
            }
        ];
        return arr.map(normalizeNote);
    }

    function demoDismissed() {
        return readJson(LS_DEMO) === true;
    }

    function dismissDemo() {
        writeJson(LS_DEMO, true);
    }

    /* =========================== GRAPHSTORE ============================ */

    var store = (function () {
        var notes = [];
        var demo = false;
        var syncMode = "local";     // remote | local | demo
        var listeners = [];

        function notify() {
            for (var i = 0; i < listeners.length; i++) {
                try { listeners[i](); } catch (e) { }
            }
        }

        function persistLocal() {
            if (demo) return;      // демо не пишется в хранилище
            writeJson(LS_NOTES, { notes: notes });
        }

        function setSync(m) {
            syncMode = m;
            try { renderChrome(); } catch (e) { }
            notify();
        }

        /* Тихо пробуем сервер. При любой ошибке остаёмся на localStorage —
           для пользователя это выглядит как обычное сохранение. */
        function pushRemote(method, path, body) {
            if (typeof window.apiFetch !== "function") return;
            Promise.resolve()
                .then(function () { return window.apiFetch(path, { method: method, body: body }); })
                .then(function (res) {
                    if (res && res.ok) {
                        setSync("remote");
                    } else {
                        setSync("local");
                    }
                })
                .catch(function () { setSync("local"); });
        }

        function loadLocal() {
            var raw = readJson(LS_NOTES);
            var list = raw && Array.isArray(raw.notes) ? raw.notes : [];
            var out = [], seen = {};
            for (var i = 0; i < list.length && out.length < 500; i++) {
                var n = normalizeNote(list[i]);
                if (n.title && !seen[n.uid]) { seen[n.uid] = true; out.push(n); }
            }
            return out;
        }

        return {
            getNotes: function () { return notes; },
            isDemo: function () { return demo; },
            syncMode: function () { return syncMode; },
            onChange: function (fn) { listeners.push(fn); },

            /* remote-first: сервер → localStorage → демо */
            load: function () {
                var local = loadLocal();
                notes = local;
                demo = false;
                syncMode = "local";

                var finish = function () {
                    if (!notes.length && !demoDismissed()) {
                        notes = demoNotes();
                        demo = true;
                        syncMode = "demo";
                    } else if (notes.length) {
                        demo = false;
                    }
                    notify();
                };

                if (typeof window.apiFetch !== "function") {
                    finish();
                    return Promise.resolve();
                }

                return Promise.resolve()
                    .then(function () { return window.apiFetch("/graph/notes"); })
                    .then(function (res) {
                        if (res && res.ok && res.data && Array.isArray(res.data.notes)) {
                            var list = [], seen = {};
                            for (var i = 0; i < res.data.notes.length && list.length < 500; i++) {
                                var n = normalizeNote(res.data.notes[i]);
                                if (n.title && !seen[n.uid]) { seen[n.uid] = true; list.push(n); }
                            }
                            notes = list;
                            demo = false;
                            syncMode = "remote";
                            writeJson(LS_NOTES, { notes: notes });
                            if (!notes.length && !demoDismissed()) {
                                notes = demoNotes();
                                demo = true;
                                syncMode = "demo";
                            }
                        } else {
                            finish();
                        }
                    })
                    .catch(function () { finish(); })
                    .then(function () {
                        if (!demo && notes.length) syncMode = "local";
                        notify();
                    });
            },

            create: function (fields) {
                if (demo) {
                    demo = false;
                    dismissDemo();
                    notes = [];
                }
                var n = normalizeNote({
                    uid: makeUid(),
                    title: fields.title,
                    body: fields.body,
                    tags: fields.tags,
                    createdAt: nowIso(),
                    updatedAt: nowIso()
                });
                notes = notes.concat([n]);
                syncMode = "local";
                persistLocal();
                notify();
                pushRemote("POST", "/graph/notes", {
                    uid: n.uid, title: n.title, body: n.body, tags: n.tags
                });
                return n;
            },

            /* Создать/обновить заметку с ЗАДАННЫМ uid (нужно дневнику: uid = diary-<date>).
               Идемпотентно: повторный вызов с теми же полями ничего не пишет. */
            upsertWithUid: function (fields) {
                var uid = fields && fields.uid;
                var n = normalizeNote({
                    uid: uid,
                    title: fields.title,
                    body: fields.body,
                    tags: fields.tags,
                    createdAt: fields.createdAt || nowIso(),
                    updatedAt: nowIso()
                });
                if (demo) {
                    demo = false;
                    dismissDemo();
                    notes = [];
                }
                var idx = -1;
                for (var i = 0; i < notes.length; i++) if (notes[i].uid === n.uid) { idx = i; break; }
                if (idx >= 0) {
                    var src = notes[idx];
                    /* сохранённую дату создания не теряем */
                    n.createdAt = src.createdAt || n.createdAt;
                    if (src.title === n.title && src.body === n.body &&
                        src.tags.join("|").toLowerCase() === n.tags.join("|").toLowerCase()) {
                        return { note: src, changed: false };
                    }
                    notes = notes.slice();
                    notes[idx] = n;
                    syncMode = "local";
                    persistLocal();
                    notify();
                    pushRemote("PUT", "/graph/notes/" + encodeURIComponent(n.uid), {
                        title: n.title, body: n.body, tags: n.tags
                    });
                    return { note: n, changed: true };
                }
                notes = notes.concat([n]);
                syncMode = "local";
                persistLocal();
                notify();
                pushRemote("POST", "/graph/notes", {
                    uid: n.uid, title: n.title, body: n.body, tags: n.tags
                });
                return { note: n, changed: true };
            },

            update: function (uid, fields) {
                var idx = -1;
                for (var i = 0; i < notes.length; i++) if (notes[i].uid === uid) { idx = i; break; }
                if (idx < 0) return null;
                var src = notes[idx];
                var n = normalizeNote({
                    uid: src.uid,
                    title: fields.title != null ? fields.title : src.title,
                    body: fields.body != null ? fields.body : src.body,
                    tags: fields.tags != null ? fields.tags : src.tags,
                    createdAt: src.createdAt,
                    updatedAt: nowIso()
                });
                notes = notes.slice();
                notes[idx] = n;
                syncMode = "local";
                persistLocal();
                notify();
                pushRemote("PUT", "/graph/notes/" + encodeURIComponent(n.uid), {
                    title: n.title, body: n.body, tags: n.tags
                });
                return n;
            },

            remove: function (uid) {
                var keep = [];
                for (var i = 0; i < notes.length; i++) if (notes[i].uid !== uid) keep.push(notes[i]);
                if (keep.length === notes.length) return false;
                notes = keep;
                syncMode = "local";
                persistLocal();
                notify();
                pushRemote("DELETE", "/graph/notes/" + encodeURIComponent(uid), null);
                return true;
            },

            /* «Очистить демо»: запоминаем отказ, чтобы демо не вернулось. */
            clearDemo: function () {
                demo = false;
                notes = [];
                dismissDemo();
                writeJson(LS_NOTES, { notes: [] });
                syncMode = "local";
                notify();
            },

            find: function (uid) {
                for (var i = 0; i < notes.length; i++) if (notes[i].uid === uid) return notes[i];
                return null;
            },

            findByTitle: function (title) {
                var k = keyOfTitle(title);
                for (var i = 0; i < notes.length; i++) if (keyOfTitle(notes[i].title) === k) return notes[i];
                return null;
            }
        };
    })();

    /* ======================= МОДЕЛЬ ГРАФА / СВЯЗИ ====================== */

    var nodes = [];
    var allEdges = [];
    var visibleEdgesCache = [];
    var adjacency = {};
    var builtOnce = false;
    var mode = (function () {
        var m = readJson(LS_MODE);
        return (typeof m === "string" && MODES[m]) ? m : "all";
    })();

    var searchQuery = "";
    var searchMatches = [];
    var searchBest = null;
    var searchIndex = -1;
    var matchSet = {};
    var hoverUid = null;
    var selectedUid = null;

    function wikiTargets(body) {
        var out = [], re = /\[\[([^\[\]\n]{1,120})\]\]/g, m;
        while ((m = re.exec(String(body || "")))) {
            var t = m[1].replace(/\s+/g, " ").trim();
            if (t) out.push(t);
        }
        return out;
    }

    function pairKey(a, b) { return a < b ? a + "|" + b : b + "|" + a; }

    function spawn(idx) {
        var angle = idx * 2.399963229728653 + 0.9;
        var rad = 105 + 27 * Math.sqrt(idx + 1) + Math.random() * 18;
        return { x: Math.cos(angle) * rad, y: Math.sin(angle) * rad };
    }

    function rebuildGraph(first) {
        var prev = {};
        for (var i = 0; i < nodes.length; i++) prev[nodes[i].uid] = nodes[i];

        var list = store.getNotes();
        var byTitle = {};
        var realNodes = [];
        var noteByUid = {};

        for (i = 0; i < list.length; i++) {
            var note = list[i];
            var k = keyOfTitle(note.title);
            if (!k || hasOwn.call(byTitle, k)) continue;
            byTitle[k] = note.uid;
            noteByUid[note.uid] = note;
        }

        /* Узлы-заготовки для [[ссылок]] без заметки. */
        var skeletons = [];
        var skelSeen = {};
        for (i = 0; i < list.length; i++) {
            var targets = wikiTargets(list[i].body);
            for (var j = 0; j < targets.length; j++) {
                var tk = keyOfTitle(targets[j]);
                if (!tk || hasOwn.call(byTitle, tk) || skelSeen[tk]) continue;
                if (skeletons.length >= 60) break;
                skelSeen[tk] = true;
                var display = targets[j].replace(/\s+/g, " ").trim().slice(0, 120);
                skeletons.push({
                    uid: "sk_" + tk.replace(/[^\wа-яёА-ЯЁ-]/g, "_").slice(0, 60),
                    title: display,
                    body: "",
                    tags: [],
                    skeleton: true,
                    createdAt: "", updatedAt: ""
                });
            }
        }

        nodes = [];
        var all = list.slice();
        for (i = 0; i < skeletons.length; i++) all.push(skeletons[i]);

        for (i = 0; i < all.length; i++) {
            var src = all[i];
            var old = prev[src.uid];
            var pos = old ? { x: old.x, y: old.y } : spawn(i);
            var n = old || {
                uid: src.uid,
                x: pos.x, y: pos.y,
                vx: 0, vy: 0,
                phase: Math.random() * Math.PI * 2,
                phase2: Math.random() * Math.PI * 2,
                amp: 4 + Math.random() * 5,
                r: 12,
                deg: 0,
                sx: 0, sy: 0,
                dragging: false
            };
            n.note = src;
            n.title = src.title;
            n.skeleton = !!src.skeleton;
            n.demo = !!(src.demo || (store.isDemo() && !src.skeleton));
            n.x = old ? old.x : pos.x;
            n.y = old ? old.y : pos.y;
            if (!old) { n.vx = 0; n.vy = 0; }
            nodes.push(n);
        }

        /* Связи по [[ссылкам]]. */
        allEdges = [];
        var edgeSeen = {};
        var linkPairs = {};
        var byUid = {};
        for (i = 0; i < nodes.length; i++) byUid[nodes[i].uid] = nodes[i];

        for (i = 0; i < list.length; i++) {
            var noteA = list[i];
            var aNode = byUid[noteA.uid];
            if (!aNode) continue;
            var wtargets = wikiTargets(noteA.body);
            for (j = 0; j < wtargets.length; j++) {
                var targetUid = byTitle[keyOfTitle(wtargets[j])] || null;
                var sk = "sk_" + keyOfTitle(wtargets[j]).replace(/[^\wа-яёА-ЯЁ-]/g, "_").slice(0, 60);
                if (!targetUid && byUid[sk] && byUid[sk].skeleton) targetUid = sk;
                if (!targetUid || targetUid === noteA.uid) continue;
                var pk = pairKey(noteA.uid, targetUid);
                var ek = "link:" + pk;
                if (edgeSeen[ek]) continue;
                edgeSeen[ek] = true;
                linkPairs[pk] = true;
                allEdges.push({ a: noteA.uid, b: targetUid, type: "link" });
            }
        }

        /* Связи по общим тегам (одна линия на пару, теги аккумулируем). */
        var tagMap = {}, tagOrder = [];
        for (i = 0; i < list.length; i++) {
            var nt = list[i].tags || [];
            for (j = 0; j < nt.length; j++) {
                var tg = String(nt[j]).toLowerCase();
                if (!tagMap[tg]) { tagMap[tg] = []; tagOrder.push(tg); }
                if (tagMap[tg].indexOf(list[i].uid) < 0) tagMap[tg].push(list[i].uid);
            }
        }
        var tagPairs = {};
        for (i = 0; i < tagOrder.length; i++) {
            var group = tagMap[tagOrder[i]].slice(0, 14);
            for (var x = 0; x < group.length; x++) {
                for (var y = x + 1; y < group.length; y++) {
                    var qk = pairKey(group[x], group[y]);
                    if (!tagPairs[qk]) { tagPairs[qk] = { a: group[x], b: group[y], tags: [] }; }
                    if (tagPairs[qk].tags.indexOf(tagOrder[i]) < 0) tagPairs[qk].tags.push(tagOrder[i]);
                }
            }
        }
        Object.keys(tagPairs).forEach(function (qk) {
            var p = tagPairs[qk];
            allEdges.push({ a: p.a, b: p.b, type: "tag", tags: p.tags });
        });

        /* Степень: все связи, независимо от режима. */
        adjacency = {};
        for (i = 0; i < nodes.length; i++) adjacency[nodes[i].uid] = {};
        for (i = 0; i < allEdges.length; i++) {
            var e = allEdges[i];
            if (!adjacency[e.a] || !adjacency[e.b]) continue;
            adjacency[e.a][e.b] = true;
            adjacency[e.b][e.a] = true;
        }
        for (i = 0; i < nodes.length; i++) {
            var deg = Object.keys(adjacency[nodes[i].uid] || {}).length;
            nodes[i].deg = deg;
            nodes[i].r = 10 + Math.min(deg, 14) * 2.1;
        }

        visibleEdgesCache = computeVisibleEdges();

        if (first) {
            for (i = 0; i < 170; i++) simulate();
            builtOnce = true;
        } else {
            for (i = 0; i < 25; i++) simulate();
        }

        if (first || !camera.ready) fitCamera(true);
        renderChrome();
    }

    function computeVisibleEdges() {
        var want = mode === "links" ? "link" : (mode === "tags" ? "tag" : null);
        var out = [];
        var linkPairs = {};
        var i;
        if (mode === "all") {
            for (i = 0; i < allEdges.length; i++) {
                if (allEdges[i].type === "link") linkPairs[pairKey(allEdges[i].a, allEdges[i].b)] = true;
            }
        }
        for (i = 0; i < allEdges.length; i++) {
            var e = allEdges[i];
            if (want && e.type !== want) continue;
            if (mode === "all" && e.type === "tag" && linkPairs[pairKey(e.a, e.b)]) continue;
            out.push(e);
        }
        return out;
    }

    /* ============================ ФИЗИКА ============================== */

    function simulate() {
        var n = nodes.length, i, j;

        for (i = 0; i < n; i++) {
            var a = nodes[i];
            if (a.dragging) { a.vx = 0; a.vy = 0; continue; }
            a.vx *= DAMPING;
            a.vy *= DAMPING;
        }

        for (i = 0; i < n; i++) {
            a = nodes[i];
            for (j = i + 1; j < n; j++) {
                var b = nodes[j];
                var dx = b.x - a.x;
                var dy = b.y - a.y;
                var d2 = dx * dx + dy * dy + 0.01;
                var d = Math.sqrt(d2);
                var f = REPULSION / (d2 + 400);
                var minD = (a.r + b.r) * 1.55;
                if (d < minD) f += (minD - d) * 0.09;
                var ux = dx / d, uy = dy / d;
                a.vx -= ux * f; a.vy -= uy * f;
                b.vx += ux * f; b.vy += uy * f;
            }
        }

        for (i = 0; i < allEdges.length; i++) {
            var e = allEdges[i];
            var na = null, nb = null;
            for (j = 0; j < n; j++) {
                if (nodes[j].uid === e.a) na = nodes[j];
                else if (nodes[j].uid === e.b) nb = nodes[j];
                if (na && nb) break;
            }
            if (!na || !nb) continue;
            var ex = nb.x - na.x, ey = nb.y - na.y;
            var ed = Math.sqrt(ex * ex + ey * ey) + 0.01;
            var L = e.type === "link" ? SPRING_LINK : SPRING_TAG;
            var k = e.type === "link" ? 0.0022 : 0.0010;
            var sf = (ed - L) * k;
            var rvx = nb.vx - na.vx, rvy = nb.vy - na.vy;
            sf += (rvx * (ex / ed) + rvy * (ey / ed)) * 0.026;
            var sx = (ex / ed) * sf, sy = (ey / ed) * sf;
            na.vx += sx; na.vy += sy;
            nb.vx -= sx; nb.vy -= sy;
        }

        for (i = 0; i < n; i++) {
            a = nodes[i];
            if (a.dragging) continue;
            a.vx -= a.x * 0.0009;
            a.vy -= a.y * 0.0009;
            a.vx = clamp(a.vx, -MAX_SPEED, MAX_SPEED);
            a.vy = clamp(a.vy, -MAX_SPEED, MAX_SPEED);
            a.x = clamp(a.x + a.vx, -5000, 5000);
            a.y = clamp(a.y + a.vy, -5000, 5000);
        }
    }

    /* ============================ КАМЕРА ============================== */

    var camera = {
        x: 0, y: 0, z: 1,
        tx: 0, ty: 0, tz: 1,
        vx: 0, vy: 0,
        ready: false
    };

    var W = 1, H = 1;

    function cssSize() {
        var stage = document.getElementById("gr-stage");
        if (!stage) return { w: 0, h: 0 };
        var r = stage.getBoundingClientRect();
        return { w: Math.max(0, Math.round(r.width)), h: Math.max(0, Math.round(r.height)) };
    }

    function fitCamera(instant) {
        /* Канвас мог быть ещё не измерен (view скрыт) — тогда не «подгоняем»
           камеру по размеру 1×1, а дождёмся первого реального кадра. */
        if (W < 60 || H < 60) return;
        if (!nodes.length) {
            camera.tz = 1; camera.tx = 0; camera.ty = 0;
            if (instant) { camera.z = 1; camera.x = 0; camera.y = 0; camera.ready = true; }
            return;
        }
        var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (var i = 0; i < nodes.length; i++) {
            var n = nodes[i];
            if (n.x < minX) minX = n.x;
            if (n.x > maxX) maxX = n.x;
            if (n.y < minY) minY = n.y;
            if (n.y > maxY) maxY = n.y;
        }
        var gw = Math.max(1, maxX - minX);
        var gh = Math.max(1, maxY - minY);
        var sidePad = Math.min(70, W * 0.12);
        var topPad = Math.min(190, H * 0.24);
        var bottomPad = 90;
        var zx = (W - sidePad * 2) / gw;
        var zy = (H - topPad - bottomPad) / gh;
        var z = clamp(Math.min(zx, zy, 1.35), 0.4, 1.6);
        var cx = (minX + maxX) / 2;
        var cy = (minY + maxY) / 2;
        var availCenterY = topPad + (H - topPad - bottomPad) / 2;

        camera.tz = z;
        camera.tx = cx;
        camera.ty = cy - (availCenterY - H / 2) / z;
        if (instant) {
            camera.z = camera.tz;
            camera.x = camera.tx;
            camera.y = camera.ty;
            camera.ready = true;
        }
    }

    function centerOnNode(n, zBoost) {
        if (!n) return;
        var z = Math.max(camera.z, zBoost || 1.05);
        camera.tz = clamp(z, 0.4, 2.2);
        camera.tx = n.x;
        camera.ty = n.y - (0.04 * H) / camera.tz;
        if (!running) {
            camera.z = camera.tz; camera.x = camera.tx; camera.y = camera.ty;
            draw(performance.now());
        }
    }

    function zoomAt(px, py, nz) {
        nz = clamp(nz, 0.35, 3.5);
        var wx = (px - W / 2) / camera.z + camera.x;
        var wy = (py - H / 2) / camera.z + camera.y;
        camera.tz = nz;
        camera.tx = wx - (px - W / 2) / nz;
        camera.ty = wy - (py - H / 2) / nz;
    }

    function updateCamera() {
        var ease = 0.16;
        camera.z += (camera.tz - camera.z) * ease;
        camera.x += (camera.tx - camera.x) * ease;
        camera.y += (camera.ty - camera.y) * ease;
        if (Math.abs(camera.tz - camera.z) < 0.0005) camera.z = camera.tz;
        if (Math.abs(camera.tx - camera.x) < 0.05) camera.x = camera.tx;
        if (Math.abs(camera.ty - camera.y) < 0.05) camera.y = camera.ty;
    }

    /* ============================ CANVAS ============================== */

    var canvas = null, ctx = null;
    var running = false, rafId = 0, lastTs = 0, acc = 0;
    var reducedMotion = false;
    try {
        var mq = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
        reducedMotion = !!(mq && mq.matches);
        if (mq && mq.addEventListener) mq.addEventListener("change", function (e) { reducedMotion = !!e.matches; });
    } catch (e) { }

    function resizeCanvas() {
        if (!canvas) return false;
        var sz = cssSize();
        if (!sz.w || !sz.h) return false;
        W = sz.w; H = sz.h;
        var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        var pw = Math.round(W * dpr), ph = Math.round(H * dpr);
        if (canvas.width !== pw || canvas.height !== ph) {
            canvas.width = pw;
            canvas.height = ph;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return true;
    }

    function isActive() {
        var v = document.getElementById(VIEW_ID);
        return !!(v && v.classList.contains("active"));
    }

    function start() {
        if (!canvas || !isActive()) { drawOnce(); return; }
        if (running) return;
        if (!resizeCanvas()) return;
        if (!camera.ready) fitCamera(true);
        running = true;
        lastTs = performance.now();
        acc = 0;
        rafId = requestAnimationFrame(frame);
    }

    function stop() {
        running = false;
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    }

    function drawOnce() {
        if (!isActive()) return;
        if (!resizeCanvas()) return;
        if (!camera.ready) fitCamera(true);
        draw(performance.now());
    }

    function frame(ts) {
        if (!running) return;
        rafId = requestAnimationFrame(frame);
        var dt = Math.min(50, Math.max(0, ts - lastTs));
        lastTs = ts;
        acc += dt;
        var steps = 0;
        while (acc >= STEP && steps < 3) { simulate(); acc -= STEP; steps++; }
        if (steps === 3) acc = 0;
        updateCamera();
        draw(ts);
    }

    function driftOf(n, t) {
        var amp = reducedMotion ? Math.min(1.2, n.amp * 0.22) : n.amp;
        var speed = reducedMotion ? 0.28 : 0.55;
        return {
            x: Math.sin(t * speed + n.phase) * amp,
            y: Math.cos(t * speed * 0.77 + n.phase2) * amp * 0.8
        };
    }

    function roundedRect(c, x, y, w, h, r) {
        c.beginPath();
        c.moveTo(x + r, y);
        c.arcTo(x + w, y, x + w, y + h, r);
        c.arcTo(x + w, y + h, x, y + h, r);
        c.arcTo(x, y + h, x, y, r);
        c.arcTo(x, y, x + w, y, r);
        c.closePath();
    }

    /* Палитра полотна. Светлая «бумага» остаётся без изменений, тёмная
       «Чёрная ночь» берёт цвета из тех же токенов, что и CSS. */
    var GRAPH_LIGHT = {
        isDark: false, bg: "#f1eadd", bgRgb: "241,234,221",
        inkRgb: "30,27,22", mutedRgb: "107,99,87",
        accentRgb: "184,71,42", deepRgb: "143,53,32", greenRgb: "86,107,74",
        noteRgb: "250,247,239", gridDot: "rgba(30,27,22,0.10)"
    };
    var GRAPH_DARK = {
        isDark: true, bg: "#0b0c0e", bgRgb: "11,12,14",
        inkRgb: "240,235,225", mutedRgb: "154,146,133",
        accentRgb: "224,106,77", deepRgb: "240,138,110", greenRgb: "150,174,134",
        noteRgb: "21,22,26", gridDot: "rgba(240,235,225,0.09)"
    };
    var graphPal = GRAPH_LIGHT;

    function refreshGraphPalette() {
        var dark = false;
        try { dark = document.documentElement.dataset.theme === "black"; } catch (e) {}
        graphPal = dark ? GRAPH_DARK : GRAPH_LIGHT;
        return graphPal;
    }

    /* ==================== НЕЙРОСЕТЬ: геометрия и фон ==================== */

    function hashStr(s) {
        var h = 2166136261;
        s = String(s || "");
        for (var i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }

    function unitOf(seed) {
        var x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
        return x - Math.floor(x);
    }

    /* Точка на квадратичной кривой Безье (аксоны и дендриты). */
    function qPoint(x0, y0, cx, cy, x1, y1, u) {
        var m = 1 - u;
        return {
            x: m * m * x0 + 2 * m * u * cx + u * u * x1,
            y: m * m * y0 + 2 * m * u * cy + u * u * y1
        };
    }

    /* Фоновая нейросеть: детерминированный каркас «созвездий», который
       перестраивается только при смене размеров полотна. */
    var bgNet = null, bgNetKey = "";

    function buildBgNet() {
        var key = W + "x" + H;
        if (bgNet && bgNetKey === key) return bgNet;
        bgNetKey = key;
        var seed = 0x9395a;
        function rnd() {
            seed = (seed * 1664525 + 1013904223) % 4294967296;
            return seed / 4294967296;
        }
        var count = Math.max(9, Math.min(20, Math.round(W * H / 24000)));
        var pts = [], i, j;
        for (i = 0; i < count; i++) {
            pts.push({
                x: 0.04 + rnd() * 0.92, y: 0.06 + rnd() * 0.88,
                r: 1.2 + rnd() * 2.2, ph: rnd() * 6.283, warm: rnd() < 0.68
            });
        }
        var seen = {}, edges = [];
        for (i = 0; i < count; i++) {
            var near = [];
            for (j = 0; j < count; j++) if (j !== i) {
                var dx = (pts[j].x - pts[i].x) * W, dy = (pts[j].y - pts[i].y) * H;
                near.push({ j: j, d: dx * dx + dy * dy });
            }
            near.sort(function (a, b) { return a.d - b.d; });
            var links = Math.min(near.length, 2);
            for (var k = 0; k < links; k++) {
                var o = near[k].j;
                var pk = (i < o ? i : o) + ":" + (i < o ? o : i);
                if (seen[pk]) continue;
                seen[pk] = 1;
                edges.push({
                    a: i, b: o, bend: (rnd() - 0.5) * 0.34,
                    ph: rnd(), sp: 0.05 + rnd() * 0.08, on: rnd() < 0.72
                });
            }
        }
        bgNet = { pts: pts, edges: edges };
        return bgNet;
    }

    function drawBgNet(t) {
        var G = graphPal;
        var net = buildBgNet();
        var pts = net.pts, i, e;
        var ox = -camera.x * camera.z * 0.045, oy = -camera.y * camera.z * 0.045;
        var px = [], py = [];
        for (i = 0; i < pts.length; i++) {
            px.push(pts[i].x * W + ox + (reducedMotion ? 0 : Math.sin(t * 0.21 + pts[i].ph) * 2.2));
            py.push(pts[i].y * H + oy + (reducedMotion ? 0 : Math.cos(t * 0.17 + pts[i].ph * 1.3) * 2.2));
        }
        ctx.save();
        ctx.lineCap = "round";
        for (i = 0; i < net.edges.length; i++) {
            e = net.edges[i];
            var ax = px[e.a], ay = py[e.a], bx = px[e.b], by = py[e.b];
            var dx = bx - ax, dy = by - ay;
            var mx = (ax + bx) / 2 - dy * e.bend, my = (ay + by) / 2 + dx * e.bend;
            var col = G.inkRgb;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.quadraticCurveTo(mx, my, bx, by);
            ctx.strokeStyle = "rgba(" + col + ",0.06)";
            ctx.lineWidth = 1;
            ctx.stroke();
            if (e.on && !reducedMotion) {
                var u = ((t * e.sp + e.ph) % 1 + 1) % 1;
                var q = qPoint(ax, ay, mx, my, bx, by, u);
                var fade = Math.sin(u * Math.PI);
                ctx.beginPath();
                ctx.arc(q.x, q.y, 1.5, 0, 6.283);
                ctx.fillStyle = "rgba(" + col + "," + (0.28 * fade).toFixed(3) + ")";
                ctx.fill();
            }
        }
        for (i = 0; i < pts.length; i++) {
            var p = pts[i];
            var rr = p.r + (reducedMotion ? 0 : Math.sin(t * 0.6 + p.ph) * 0.35);
            /* типографская точка на полях — без свечения и градиентов */
            ctx.fillStyle = "rgba(" + (p.warm ? G.inkRgb : G.mutedRgb) + "," + (p.warm ? 0.16 : 0.15) + ")";
            ctx.beginPath();
            ctx.arc(px[i], py[i], Math.max(0.9, rr * 0.42), 0, 6.283);
            ctx.fill();
        }
        ctx.restore();
    }

    /* Дендритное дерево узла: детерминировано по uid, считается один раз. */
    function dendritesOf(nd) {
        if (nd._dend) return nd._dend;
        var h = hashStr(nd.uid);
        var count = nd.skeleton ? 3 : (nd.deg >= 6 ? 6 : (nd.deg >= 3 ? 5 : 4));
        var base = unitOf(h % 9973) * 6.283;
        var arr = [], maxLen = 0;
        for (var i = 0; i < count; i++) {
            var len = (nd.r * 1.1 + 9) * (0.8 + 0.55 * unitOf(h + i * 17.13));
            if (len > maxLen) maxLen = len;
            arr.push({
                ang: base + i * (6.283 / count) + (unitOf(h + i * 5.7) - 0.5) * 0.85,
                len: len,
                bend: (unitOf(h + i * 9.31) - 0.5) * 0.8,
                w: 0.65 + unitOf(h + i * 3.3) * 0.55,
                ph: unitOf(h + i * 11.7) * 6.283,
                sp: 0.22 + unitOf(h + i * 7.9) * 0.26
            });
        }
        nd._dend = arr;
        nd._dendMax = maxLen;
        return arr;
    }

    function drawDendrites(nd, t, r, sx, sy, alphaN, hot) {
        var G = graphPal;
        var ds = dendritesOf(nd);
        var z = Math.max(0.35, camera.z);
        var cool = !!nd.skeleton;
        var rgb = cool ? G.greenRgb : G.inkRgb;
        var tip = cool ? G.greenRgb : G.accentRgb;
        ctx.save();
        ctx.lineCap = "round";
        for (var i = 0; i < ds.length; i++) {
            var d = ds[i];
            var len = d.len * z;
            var x1 = sx + Math.cos(d.ang + d.bend * 0.85) * len;
            var y1 = sy + Math.sin(d.ang + d.bend * 0.85) * len;
            var cx = sx + Math.cos(d.ang) * len * 0.5 + Math.cos(d.ang + 1.5708) * len * d.bend * 0.42;
            var cy = sy + Math.sin(d.ang) * len * 0.5 + Math.sin(d.ang + 1.5708) * len * d.bend * 0.42;
            var wave = reducedMotion ? 0.55 : 0.5 + 0.5 * Math.sin(t * 1.35 + d.ph);
            var a = alphaN * (cool ? 0.20 : (0.24 + 0.14 * wave)) * (hot ? 1.5 : 1);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.quadraticCurveTo(cx, cy, x1, y1);
            ctx.strokeStyle = "rgba(" + rgb + "," + Math.min(0.62, a).toFixed(3) + ")";
            var mainW = Math.max(0.75, (0.7 + d.w) * (0.55 + 0.35 * z));
            ctx.lineWidth = mainW;
            ctx.stroke();

            /* терминальная веточка (бифуркация) на конце дендрита */
            var ta = d.ang + d.bend;
            var tl = len * 0.24;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x1 + Math.cos(ta - 0.55) * tl, y1 + Math.sin(ta - 0.55) * tl);
            ctx.moveTo(x1, y1);
            ctx.lineTo(x1 + Math.cos(ta + 0.5) * tl * 0.8, y1 + Math.sin(ta + 0.5) * tl * 0.8);
            ctx.lineWidth = Math.max(0.55, mainW * 0.62);
            ctx.stroke();

            /* синаптическая бляшка на конце */
            ctx.beginPath();
            ctx.arc(x1, y1, Math.max(0.9, Math.min(2.3, r * 0.085)), 0, 6.283);
            ctx.fillStyle = "rgba(" + rgb + "," + Math.min(0.66, a * 1.7).toFixed(3) + ")";
            ctx.fill();

            /* импульс, бегущий по дендриту */
            if (!reducedMotion && alphaN > 0.42 && len > 8) {
                var u = ((t * d.sp + d.ph) % 1 + 1) % 1;
                u = u * u * (3 - 2 * u);
                var q = qPoint(sx, sy, cx, cy, x1, y1, 0.12 + u * 0.88);
                var fade = Math.sin(Math.min(1, u * 1.08) * Math.PI);
                ctx.beginPath();
                ctx.arc(q.x, q.y, Math.max(1.2, r * 0.13), 0, 6.283);
                ctx.fillStyle = "rgba(" + tip + "," + (0.55 * fade * alphaN).toFixed(3) + ")";
                ctx.fill();
            }
        }
        ctx.restore();
    }

    function drawBackground(t) {
        /* чистая бумага — без свечений, линз и градиентов */
        ctx.fillStyle = graphPal.bg;
        ctx.fillRect(0, 0, W, H);

        /* едва заметная точечная сетка — как на миллиметровке полевого блокнота */
        var step = 56;
        var ox = ((-camera.x * camera.z) % step + step) % step;
        var oy = ((-camera.y * camera.z) % step + step) % step;
        ctx.fillStyle = graphPal.gridDot;
        for (var x = ox; x < W; x += step) {
            for (var y = oy; y < H; y += step) {
                ctx.fillRect(x, y, 1.2, 1.2);
            }
        }

        if (typeof t === "number") drawBgNet(t);
    }

    function nodeAlpha(n) {
        if (searchQuery) {
            if (searchBest === n.uid) return 1;
            if (matchSet[n.uid]) return 0.95;
            return 0.13;
        }
        var focus = hoverUid || selectedUid;
        if (focus) {
            if (n.uid === focus) return 1;
            if (adjacency[focus] && adjacency[focus][n.uid]) return 0.92;
            return 0.16;
        }
        return 1;
    }

    function edgeAlpha(e, a1, a2, hot) {
        if (hot) return 0.9;
        if (searchQuery) {
            if (matchSet[e.a] && matchSet[e.b]) return 0.34;
            return 0.05;
        }
        if (hoverUid || selectedUid) return 0.06;
        return e.type === "link" ? 0.24 : (mode === "tags" ? 0.3 : 0.14);
    }

    function truncateLabel(text, maxW) {
        var t = String(text || "");
        if (!t) return "";
        if (ctx.measureText(t).width <= maxW) return t;
        var lo = 0, hi = t.length;
        while (lo < hi) {
            var mid = Math.ceil((lo + hi) / 2);
            if (ctx.measureText(t.slice(0, mid) + "…").width <= maxW) lo = mid;
            else hi = mid - 1;
        }
        return t.slice(0, Math.max(1, lo)) + "…";
    }

    function draw(ts) {
        if (!ctx || !resizeCanvas()) return;
        var G = refreshGraphPalette();
        var t = ts / 1000;
        var focusUid = searchQuery ? searchBest : (hoverUid || selectedUid);

        ctx.setTransform(Math.min(window.devicePixelRatio || 1, 2.5), 0, 0, Math.min(window.devicePixelRatio || 1, 2.5), 0, 0);
        ctx.clearRect(0, 0, W, H);
        drawBackground(t);

        /* Экранные координаты с учётом левитации. */
        for (var i = 0; i < nodes.length; i++) {
            var n = nodes[i];
            var dr = driftOf(n, t);
            n.sx = (n.x + dr.x - camera.x) * camera.z + W / 2;
            n.sy = (n.y + dr.y - camera.y) * camera.z + H / 2;
            n.driftX = dr.x; n.driftY = dr.y;
        }

        /* Связи-аксоны: лёгкая дуга, синаптические бляшки, бегущие импульсы. */
        ctx.lineCap = "round";
        var nodeByUid = {};
        for (i = 0; i < nodes.length; i++) nodeByUid[nodes[i].uid] = nodes[i];
        for (i = 0; i < visibleEdgesCache.length; i++) {
            var e = visibleEdgesCache[i];
            var a = nodeByUid[e.a], b = nodeByUid[e.b];
            if (!a || !b) continue;
            var hotEdge = !!(focusUid && (e.a === focusUid || e.b === focusUid));
            var alpha = edgeAlpha(e, 1, 1, hotEdge);
            if (alpha <= 0.015) continue;
            var edx = b.sx - a.sx, edy = b.sy - a.sy;
            var elen = Math.sqrt(edx * edx + edy * edy) || 1;
            var eh = hashStr(e.a + "\u2192" + e.b);
            var curv = ((eh % 1000) / 1000 - 0.5) * Math.min(elen * 0.16, 30);
            if (e.type === "tag") curv *= 0.6;
            var nx = -edy / elen, ny = edx / elen;
            var cmx = (a.sx + b.sx) / 2 + nx * curv, cmy = (a.sy + b.sy) / 2 + ny * curv;
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.quadraticCurveTo(cmx, cmy, b.sx, b.sy);
            if (e.type === "link") {
                ctx.setLineDash([]);
                ctx.strokeStyle = "rgba(" + (hotEdge ? G.accentRgb : G.inkRgb) + "," + (hotEdge ? Math.min(1, alpha * 1.05) : Math.min(0.62, alpha * 1.2)) + ")";
                ctx.lineWidth = hotEdge ? 1.7 : 0.9;
            } else {
                ctx.setLineDash([2, 4]);
                ctx.strokeStyle = "rgba(" + G.greenRgb + "," + (hotEdge ? Math.min(1, alpha * 1.2) : Math.min(0.55, alpha * 0.9)) + ")";
                ctx.lineWidth = hotEdge ? 1.3 : 0.9;
            }
            ctx.stroke();
            ctx.setLineDash([]);

            /* Синаптические терминали у поверхности сом. */
            var ra = Math.max(a.r * camera.z, 2.5) + 2.6, rb = Math.max(b.r * camera.z, 2.5) + 2.6;
            if (elen > ra + rb + 4) {
                var ua = ra / elen, ub = 1 - rb / elen;
                var spa = qPoint(a.sx, a.sy, cmx, cmy, b.sx, b.sy, ua);
                var spb = qPoint(a.sx, a.sy, cmx, cmy, b.sx, b.sy, ub);
                var br = e.type === "link" ? (hotEdge ? 2.0 : 1.5) : 1.3;
                var bcol = e.type === "link" ? (hotEdge ? G.accentRgb : G.inkRgb) : G.greenRgb;
                var balpha = Math.min(0.85, alpha * (hotEdge ? 2.4 : 2.1));
                ctx.fillStyle = "rgba(" + bcol + "," + balpha.toFixed(3) + ")";
                ctx.beginPath(); ctx.arc(spa.x, spa.y, br, 0, 6.283); ctx.fill();
                ctx.beginPath(); ctx.arc(spb.x, spb.y, br * 0.85, 0, 6.283); ctx.fill();
            }

            /* Импульс, бегущий по аксону. */
            var showPulse = !reducedMotion && alpha > 0.12 && elen > 16;
            if (showPulse) {
                var nPulse = hotEdge ? 2 : 1;
                var pcol = e.type === "link" ? (hotEdge ? G.accentRgb : G.deepRgb) : G.greenRgb;
                var pSpeed = e.type === "link" ? (0.16 + ((eh >> 3) % 100) / 100 * 0.10) : 0.11;
                for (var pk = 0; pk < nPulse; pk++) {
                    var pu = ((t * pSpeed + (eh % 100) / 100 + pk * 0.5) % 1 + 1) % 1;
                    var pq = qPoint(a.sx, a.sy, cmx, cmy, b.sx, b.sy, pu);
                    var gain = hotEdge ? 1 : 0.72;
                    ctx.beginPath();
                    ctx.arc(pq.x, pq.y, hotEdge ? 2.3 : 1.8, 0, 6.283);
                    ctx.fillStyle = "rgba(" + pcol + "," + (0.9 * gain).toFixed(3) + ")";
                    ctx.fill();
                }
            }

            /* Подпись тега на подсвеченной теговой связи. */
            if (hotEdge && e.type === "tag" && mode !== "links" && e.tags && e.tags.length) {
                var tq = qPoint(a.sx, a.sy, cmx, cmy, b.sx, b.sy, 0.5);
                ctx.font = "9px 'JetBrains Mono', ui-monospace, monospace";
                ctx.fillStyle = "rgba(" + G.greenRgb + ",0.85)";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText("#" + e.tags[0], tq.x, tq.y - 6);
            }
        }

        /* Узлы: сначала мелкие, чтобы хабы были сверху. */
        var order = nodes.slice().sort(function (p, q) { return p.r - q.r; });
        for (i = 0; i < order.length; i++) {
            var nd = order[i];
            var alphaN = nodeAlpha(nd);
            var r = nd.r * camera.z;
            if (r < 2.5) r = 2.5;
            var hot = !!(focusUid && focusUid === nd.uid);
            var matched = !!matchSet[nd.uid];
            var sx = nd.sx, sy = nd.sy;

            /* Дендритное дерево (под сомой). */
            drawDendrites(nd, t, r, sx, sy, alphaN, hot || matched);

            /* Узлы-«печати»: плоская заливка, кольцо, точка. Без гало и свечения. */
            if (hot || matched) {
                /* активный узел — терракотовая печать */
                ctx.beginPath();
                ctx.arc(sx, sy, r, 0, Math.PI * 2);
                ctx.fillStyle = "rgba(" + G.accentRgb + "," + (0.96 * alphaN) + ")";
                ctx.fill();
                ctx.lineWidth = Math.max(1, r * 0.1);
                ctx.strokeStyle = "rgba(" + G.deepRgb + "," + (0.9 * alphaN) + ")";
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(sx, sy, r * 0.34, 0, Math.PI * 2);
                ctx.fillStyle = "rgba(" + G.noteRgb + "," + (0.94 * alphaN) + ")";
                ctx.fill();
            } else if (nd.skeleton) {
                /* тег — оливковая пунктирная печать */
                ctx.beginPath();
                ctx.arc(sx, sy, r * 0.86, 0, Math.PI * 2);
                ctx.fillStyle = "rgba(" + G.noteRgb + "," + (0.9 * alphaN) + ")";
                ctx.fill();
                ctx.setLineDash([2.4, 2.4]);
                ctx.strokeStyle = "rgba(" + G.greenRgb + "," + (0.8 * alphaN) + ")";
                ctx.lineWidth = 1.1;
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.beginPath();
                ctx.arc(sx, sy, Math.max(1.4, r * 0.3), 0, Math.PI * 2);
                ctx.fillStyle = "rgba(" + G.greenRgb + "," + (0.86 * alphaN) + ")";
                ctx.fill();
            } else {
                /* заметка — чернильная печать: бумага, кольцо, жирная точка */
                ctx.beginPath();
                ctx.arc(sx, sy, r, 0, Math.PI * 2);
                ctx.fillStyle = "rgba(" + G.noteRgb + "," + (0.96 * alphaN) + ")";
                ctx.fill();
                ctx.lineWidth = Math.max(1.2, r * 0.125);
                ctx.strokeStyle = "rgba(" + G.inkRgb + "," + (0.86 * alphaN) + ")";
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(sx, sy, r * 0.30, 0, Math.PI * 2);
                ctx.fillStyle = "rgba(" + G.inkRgb + "," + (0.88 * alphaN) + ")";
                ctx.fill();
            }

            /* Кольцо поиска/наведения. */
            if (hot || matched) {
                var pulse = reducedMotion ? 0 : Math.sin(t * 2.4) * 1.2;
                ctx.beginPath();
                ctx.arc(sx, sy, r + 5 + pulse, 0, Math.PI * 2);
                ctx.strokeStyle = "rgba(" + G.accentRgb + "," + (matched ? 0.85 : 0.6) + ")";
                ctx.lineWidth = 1.1;
                ctx.stroke();
            }
        }

        /* Подписи: раскладываем вокруг узла, избегая наложений. */
        ctx.textBaseline = "middle";
        var labels = [];
        var isHot = false, label = "";
        for (i = 0; i < nodes.length; i++) {
            nd = nodes[i];
            alphaN = nodeAlpha(nd);
            r = Math.max(2.5, nd.r * camera.z);
            isHot = !!(focusUid && focusUid === nd.uid) || !!matchSet[nd.uid];
            if (alphaN < 0.22 && !isHot) continue;
            ctx.font = isHot
                ? "600 13px 'Literata', Georgia, 'Times New Roman', serif"
                : "400 11.5px 'Golos Text', 'Segoe UI', system-ui, -apple-system, sans-serif";
            label = truncateLabel(nd.title, isHot ? 156 : 112);
            if (!label) continue;
            var orbit = r + Math.min((nd._dendMax || 0) * camera.z, r * 1.15) * 0.52;
            labels.push({
                n: nd, text: label, hot: isHot, alpha: alphaN, r: r, orbit: orbit,
                lw: ctx.measureText(label).width,
                prio: (isHot ? 100 : 0) + nd.deg
            });
        }
        labels.sort(function (p, q) { return q.prio - p.prio; });

        var placed = [];
        for (i = 0; i < labels.length; i++) {
            var L = labels[i];
            nd = L.n; r = L.r;
            var orb = L.orbit || r;
            var lw = L.lw;
            var cand = [
                { x: nd.sx - lw / 2, y: nd.sy + orb + 4, align: "center" },      // снизу
                { x: nd.sx - lw / 2, y: nd.sy - orb - 22, align: "center" },     // сверху
                { x: nd.sx + orb + 8, y: nd.sy - 9, align: "left" },              // справа
                { x: nd.sx - orb - 8 - lw, y: nd.sy - 9, align: "left" }          // слева
            ];
            var box = null;
            for (var ci = 0; ci < cand.length; ci++) {
                var c = cand[ci];
                if (c.x < 4 || c.x + lw > W - 4 || c.y < 2 || c.y + 18 > H - 2) continue;
                var rect = { x: c.x, y: c.y, w: lw, h: 18 };
                var clash = false;
                for (var pi = 0; pi < placed.length; pi++) {
                    var p = placed[pi];
                    if (rect.x < p.x + p.w + 2 && rect.x + rect.w + 2 > p.x &&
                        rect.y < p.y + p.h + 1 && rect.y + rect.h + 1 > p.y) { clash = true; break; }
                }
                if (!clash) { box = rect; box.align = c.align; break; }
            }
            if (!box) continue;                     // лучше без подписи, чем каша
            placed.push(box);

            var tx = box.align === "center" ? box.x + lw / 2 : box.x;
            var ty = box.y + 9;
            ctx.textAlign = box.align;
            if (L.hot) {
                ctx.fillStyle = "rgba(" + G.noteRgb + ",0.97)";
                roundedRect(ctx, box.x - 6, box.y - 1, lw + 12, 20, 3);
                ctx.fill();
                ctx.strokeStyle = "rgba(" + G.accentRgb + ",0.55)";
                ctx.lineWidth = 0.8;
                ctx.stroke();
                ctx.fillStyle = "rgba(" + G.deepRgb + "," + (0.98 * L.alpha) + ")";
            } else {
                /* бумажная обводка, чтобы подпись читалась поверх линий */
                ctx.strokeStyle = "rgba(" + G.bgRgb + ",0.88)";
                ctx.lineWidth = 3;
                ctx.lineJoin = "round";
                ctx.strokeText(L.text, tx, ty);
                ctx.fillStyle = "rgba(" + G.inkRgb + "," + (0.82 * L.alpha) + ")";
            }
            ctx.fillText(L.text, tx, ty);
        }

        /* Пустое состояние / «ничего не найдено». */
        if (!nodes.length) {
            ctx.textAlign = "center";
            ctx.fillStyle = "rgba(" + G.accentRgb + ",0.95)";
            ctx.font = "600 12px 'JetBrains Mono', ui-monospace, monospace";
            ctx.fillText("ПОКА ПУСТО", W / 2, H / 2 - 12);
            ctx.fillStyle = "rgba(" + G.mutedRgb + ",0.9)";
            ctx.font = "400 13px 'Golos Text', 'Segoe UI', system-ui, sans-serif";
            ctx.fillText("＋ новая запись — первый узел графа", W / 2, H / 2 + 14);
        } else if (searchQuery && !searchMatches.length) {
            ctx.textAlign = "center";
            ctx.fillStyle = "rgba(" + G.deepRgb + ",0.9)";
            ctx.font = "10.5px 'JetBrains Mono', ui-monospace, monospace";
            ctx.fillText("НИЧЕГО НЕ НАЙДЕНО", W / 2, H - 40);
        }
    }

    /* ========================== ВЗАИМОДЕЙСТВИЕ ======================== */

    var pointers = {};
    var pointerCount = 0;
    var dragNode = null;
    var dragMoved = false;
    var dragLastX = 0, dragLastY = 0;
    var dragLastWX = 0, dragLastWY = 0;
    var tapCandidate = null, tapStartX = 0, tapStartY = 0, tapStartT = 0;
    var panning = false;
    var panLastX = 0, panLastY = 0;
    var panVX = 0, panVY = 0;
    var pinch = null;
    var pinchUsed = false;

    function screenToWorld(px, py) {
        return {
            x: (px - W / 2) / camera.z + camera.x,
            y: (py - H / 2) / camera.z + camera.y
        };
    }

    function hitNode(px, py) {
        for (var i = nodes.length - 1; i >= 0; i--) {
            var n = nodes[i];
            var dx = px - n.sx, dy = py - n.sy;
            var rr = Math.max(14, n.r * camera.z + 7);
            if (dx * dx + dy * dy <= rr * rr) return n;
        }
        return null;
    }

    function pointerPos(e) {
        var r = canvas.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    function onPointerDown(e) {
        if (!canvas) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        var p = pointerPos(e);
        try { canvas.setPointerCapture(e.pointerId); } catch (err) { }
        pointers[e.pointerId] = p;
        pointerCount = Object.keys(pointers).length;
        pinchUsed = false;
        panVX = panVY = 0;

        if (pointerCount >= 2) {
            /* Второй палец: начинаем pinch, отменяем drag/pan. */
            if (dragNode) { dragNode.dragging = false; dragNode = null; }
            panning = false;
            var ids = Object.keys(pointers);
            var p1 = pointers[ids[0]], p2 = pointers[ids[1]];
            var mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
            var dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
            pinch = {
                dist: dist,
                z: camera.z,
                mid: mid,
                cam: { x: camera.x, y: camera.y }
            };
            return;
        }

        var n = hitNode(p.x, p.y);
        if (n) {
            dragNode = n;
            n.dragging = true;
            dragMoved = false;
            tapCandidate = n;
            tapStartX = p.x; tapStartY = p.y; tapStartT = performance.now();
            dragLastX = p.x; dragLastY = p.y;
            var w = screenToWorld(p.x, p.y);
            dragLastWX = w.x; dragLastWY = w.y;
            n.x = w.x; n.y = w.y;
            n.vx = 0; n.vy = 0;
            selectedUid = n.uid;
            canvas.classList.add("gr-grabbing");
        } else {
            panning = true;
            panLastX = p.x; panLastY = p.y;
            tapCandidate = null;
            canvas.classList.add("gr-grabbing");
        }
    }

    function onPointerMove(e) {
        if (!canvas) return;
        var p = pointerPos(e);
        var known = hasOwn.call(pointers, e.pointerId);
        if (known) pointers[e.pointerId] = p;

        if (pinch && Object.keys(pointers).length >= 2) {
            var ids = Object.keys(pointers);
            var p1 = pointers[ids[0]], p2 = pointers[ids[1]];
            var mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
            var dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
            var nz = clamp(pinch.z * (dist / pinch.dist), 0.35, 3.5);
            var wx = (pinch.mid.x - W / 2) / pinch.z + pinch.cam.x;
            var wy = (pinch.mid.y - H / 2) / pinch.z + pinch.cam.y;
            camera.z = nz;
            camera.tz = nz;
            camera.x = wx - (mid.x - W / 2) / nz;
            camera.y = wy - (mid.y - H / 2) / nz;
            camera.tx = camera.x; camera.ty = camera.y;
            pinchUsed = true;
            return;
        }

        if (dragNode && known) {
            var w = screenToWorld(p.x, p.y);
            var ddx = p.x - dragLastX, ddy = p.y - dragLastY;
            if (Math.abs(ddx) + Math.abs(ddy) > 2.5) dragMoved = true;
            dragLastX = p.x; dragLastY = p.y;
            dragNode.x = w.x; dragNode.y = w.y;
            dragNode.vx = (w.x - dragLastWX) * 0.55;
            dragNode.vy = (w.y - dragLastWY) * 0.55;
            dragLastWX = w.x; dragLastWY = w.y;
            return;
        }

        if (panning && known) {
            var pdx = p.x - panLastX, pdy = p.y - panLastY;
            panLastX = p.x; panLastY = p.y;
            camera.x -= pdx / camera.z;
            camera.y -= pdy / camera.z;
            camera.tx = camera.x; camera.ty = camera.y;
            panVX = -pdx / camera.z;
            panVY = -pdy / camera.z;
            return;
        }

        /* Наведение мышью. */
        if (e.pointerType === "mouse") {
            var hit = hitNode(p.x, p.y);
            var uid = hit ? hit.uid : null;
            if (uid !== hoverUid) {
                hoverUid = uid;
                canvas.style.cursor = hit ? "pointer" : "grab";
                if (!running) draw(performance.now());
            }
        }
    }

    function endPointer(e) {
        var p = pointerPos(e);
        var known = hasOwn.call(pointers, e.pointerId);
        delete pointers[e.pointerId];
        pointerCount = Object.keys(pointers).length;

        if (pinch) {
            if (pointerCount >= 2) return;
            pinch = null;
            if (pinchUsed) {
                dragNode = null;
                panning = false;
                tapCandidate = null;
                pinchUsed = false;
                return;
            }
        }

        if (dragNode) {
            var elapsed = performance.now() - tapStartT;
            var moved = Math.hypot(p.x - tapStartX, p.y - tapStartY);
            var n = dragNode;
            n.dragging = false;
            if (!moved || (moved < 9 && elapsed < 480)) {
                n.vx = 0; n.vy = 0;
                selectedUid = n.uid;
                openNodePanel(n);
            } else if (!dragMoved) {
                n.vx = 0; n.vy = 0;
            }
            dragNode = null;
            tapCandidate = null;
            canvas.classList.remove("gr-grabbing");
            return;
        }

        if (panning) {
            panning = false;
            camera.tx = camera.x;
            camera.ty = camera.y;
            /* Инерция камеры. */
            var ivx = clamp(panVX, -60, 60), ivy = clamp(panVY, -60, 60);
            if (Math.abs(ivx) + Math.abs(ivy) > 1) {
                var decay = function () {
                    if (!running) return;
                    camera.x += ivx / camera.z;
                    camera.y += ivy / camera.z;
                    camera.tx = camera.x; camera.ty = camera.y;
                    ivx *= 0.92; ivy *= 0.92;
                    if (Math.abs(ivx) + Math.abs(ivy) > 0.2) requestAnimationFrame(decay);
                };
                requestAnimationFrame(decay);
            }
            canvas.classList.remove("gr-grabbing");
            if (known && Math.hypot(p.x - panLastX, p.y - panLastY) < 6) {
                selectedUid = null;
                if (!running) draw(performance.now());
            }
            return;
        }

        if (known && e.pointerType !== "mouse" && !pinchUsed) {
            /* одиночный тап по пустому месту */
            selectedUid = null;
        }
    }

    function onWheel(e) {
        e.preventDefault();
        var r = canvas.getBoundingClientRect();
        var factor = Math.exp(-e.deltaY * 0.0016);
        zoomAt(e.clientX - r.left, e.clientY - r.top, camera.tz * factor);
    }

    function attachCanvasEvents() {
        canvas.addEventListener("pointerdown", function (e) {
            e.preventDefault();
            onPointerDown(e);
        }, { passive: false });
        canvas.addEventListener("pointermove", function (e) {
            if (e.cancelable) e.preventDefault();
            onPointerMove(e);
        }, { passive: false });
        canvas.addEventListener("pointerup", function (e) {
            if (e.cancelable) e.preventDefault();
            endPointer(e);
        }, { passive: false });
        canvas.addEventListener("pointercancel", function (e) {
            try { endPointer(e); } catch (err) { }
        }, { passive: false });
        canvas.addEventListener("pointerleave", function () {
            if (!nodes.length) return;
            hoverUid = null;
            if (canvas) canvas.style.cursor = "grab";
            if (!running) draw(performance.now());
        });
        canvas.addEventListener("wheel", onWheel, { passive: false });

        /* WebView: жёстко гасим скролл и нативный зум на канвасе. */
        canvas.addEventListener("touchstart", function (e) {
            if (e.cancelable) e.preventDefault();
        }, { passive: false });
        canvas.addEventListener("touchmove", function (e) {
            if (e.cancelable) e.preventDefault();
        }, { passive: false });
        canvas.addEventListener("gesturestart", function (e) {
            if (e.cancelable) e.preventDefault();
        }, { passive: false });
    }

    /* ============================ MARKDOWN ============================ */

    function inlineMd(escaped) {
        var s = escaped;

        /* `код` */
        s = s.replace(/`([^`\n]+)`/g, function (m, code) {
            return "<code>" + code + "</code>";
        });

        /* **жирный** */
        s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
        /* *курсив* */
        s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");

        /* [[ссылка]] — до обычных ссылок, текст уже экранирован */
        s = s.replace(/\[\[([^\[\]\n]{1,120})\]\]/g, function (m, title) {
            return '<span class="gr-md-wiki" data-wiki="' + title + '" role="link" tabindex="0">[[' + title + "]]</span>";
        });

        /* #тег */
        s = s.replace(/(^|[\s(])#([\wа-яёА-ЯЁ-]{1,32})/g, function (m, pre, tag) {
            return pre + '<span class="gr-md-tag" data-tag="' + tag + '">#' + tag + "</span>";
        });

        /* http(s)-ссылки */
        s = s.replace(/https?:\/\/[^\s<]+/g, function (url) {
            var clean = url.replace(/[.,;:!?)\]}]+$/, "");
            var tail = url.slice(clean.length);
            return '<a class="gr-md-a" href="' + clean + '" target="_blank" rel="noopener noreferrer">' + clean + "</a>" + tail;
        });

        return s;
    }

    function renderMarkdown(text) {
        var escaped = esc(text);
        var lines = escaped.split(/\r?\n/);
        var html = "", inList = false;

        function closeList() {
            if (inList) { html += "</ul>"; inList = false; }
        }

        for (var i = 0; i < lines.length; i++) {
            var line = lines[i];
            var trimmed = line.replace(/^\s+|\s+$/g, "");

            if (/^\s*[-*]\s+/.test(line)) {
                if (!inList) { html += "<ul>"; inList = true; }
                html += "<li>" + inlineMd(line.replace(/^\s*[-*]\s+/, "")) + "</li>";
                continue;
            }
            closeList();

            if (!trimmed) continue;

            var h = /^(#{1,3})\s+(.+)$/.exec(line);
            if (h) {
                var level = h[1].length === 1 ? 3 : 4;
                html += "<h" + level + ">" + inlineMd(h[2]) + "</h" + level + ">";
                continue;
            }
            if (/^\s*>\s?/.test(line)) {
                html += "<blockquote>" + inlineMd(line.replace(/^\s*>\s?/, "")) + "</blockquote>";
                continue;
            }
            if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) {
                html += "<hr>";
                continue;
            }
            html += "<p>" + inlineMd(line) + "</p>";
        }
        closeList();
        return html;
    }

    /* ============================== UI ================================ */

    var ui = {};
    var modalOpen = false;
    var panel = { mode: "view", uid: null, skeletonTitle: null, demoNote: null, pendingDelete: false, deleteTimer: 0 };
    var built = false;

    var CSS = [
        /* Полноэкранный раздел: во весь viewport, но над нижним доком. */
        "#view-graph.active{position:fixed;left:0;right:0;top:0;bottom:calc(96px + env(safe-area-inset-bottom,0px));",
        "z-index:50;display:block;overflow:hidden;background:#f8f4eb;",
        "font-family:var(--u2-sans,'Segoe UI',system-ui,-apple-system,Roboto,sans-serif);}",
        "#view-graph .gr-stage{position:absolute;inset:0;overflow:hidden;background:#f8f4eb;}",
        "#view-graph{position:relative;height:calc(100vh - 128px);min-height:540px;}",
        "#view-graph .gr-canvas{display:block;width:100%;height:100%;touch-action:none;",
        "-webkit-user-select:none;user-select:none;cursor:grab;outline:none;}",
        "#view-graph .gr-canvas.gr-grabbing{cursor:grabbing;}",

        /* Верхняя панель */
        "#view-graph .gr-top{position:absolute;left:50%;transform:translateX(-50%);",
        "top:calc(58px + env(safe-area-inset-top,0px));width:min(660px,calc(100% - 20px));",
        "display:flex;flex-direction:column;gap:7px;padding:10px;z-index:6;pointer-events:none;}",
        "#view-graph .gr-top > *{pointer-events:auto;}",
        "#view-graph .gr-panel{background:rgba(248,244,235,.78);border:1px solid var(--u2-line-2,rgba(44,40,34,.16));",
        "border-radius:16px;padding:9px 10px;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);",
        "box-shadow:0 14px 36px rgba(248,244,235,.45);display:flex;flex-direction:column;gap:8px;}",
        "#view-graph .gr-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;}",
        "#view-graph .gr-brand{min-width:0;display:flex;flex-direction:column;gap:2px;}",
        "#view-graph .gr-brand-k{font:700 10px/1 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.16em;",
        "color:var(--u2-amber-hi,#dbd7dd);text-transform:uppercase;white-space:nowrap;}",
        "#view-graph .gr-brand-s{font:9px/1.3 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.05em;",
        "color:var(--u2-muted,#6b6357);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        "#view-graph .gr-sync{flex:none;font:700 8px/1 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.12em;",
        "padding:5px 7px;border-radius:999px;border:1px solid var(--u2-line-2,rgba(44,40,34,.16));",
        "color:var(--u2-muted,#6b6357);text-transform:uppercase;}",
        "#view-graph .gr-sync.remote{color:#486a53;border-color:rgba(72,106,83,.35);}",
        "#view-graph .gr-sync.demo{color:var(--u2-amber,#dbd7dd);border-color:rgba(42,38,32,.4);background:rgba(42,38,32,.08);}",

        /* поиск */
        "#view-graph .gr-search{display:flex;align-items:center;gap:8px;min-height:38px;padding:0 10px;",
        "background:rgba(248,244,235,.38);border:1px solid var(--u2-line-2,rgba(44,40,34,.16));border-radius:11px;",
        "transition:border-color .18s var(--u2-ease);}",
        "#view-graph .gr-search:focus-within{border-color:rgba(42,38,32,.55);background:rgba(42,38,32,.04);}",
        "#view-graph .gr-search svg{flex:none;width:15px;height:15px;color:var(--u2-amber-dim,#35332d);}",
        "#view-graph .gr-search-input{flex:1;min-width:0;background:none;border:0;outline:none;",
        "font:12.5px/1.3 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:var(--u2-text,#2c2822);padding:8px 0;}",
        "#view-graph .gr-search-input::placeholder{color:rgba(107,99,87,.8);}",
        "#view-graph .gr-search-count{flex:none;font:700 9px/1 'JetBrains Mono',ui-monospace,monospace;",
        "letter-spacing:.06em;color:var(--u2-amber,#dbd7dd);min-width:12px;text-align:right;}",
        "#view-graph .gr-search-clear{flex:none;width:26px;height:26px;border:0;border-radius:8px;background:transparent;",
        "color:var(--u2-muted,#6b6357);font:16px/1 var(--u2-sans,sans-serif);cursor:pointer;display:none;align-items:center;justify-content:center;}",
        "#view-graph .gr-search-clear.on{display:flex;}",
        "#view-graph .gr-search-clear:active{background:rgba(44,40,34,.08);}",

        /* сегменты режима + зум */
        "#view-graph .gr-tools{gap:6px;}",
        "#view-graph .gr-seg{display:flex;flex:1;min-width:0;gap:2px;padding:2px;border-radius:10px;",
        "background:rgba(248,244,235,.32);border:1px solid var(--u2-line,rgba(44,40,34,.08));}",
        "#view-graph .gr-seg-btn{flex:1;min-width:0;height:28px;border:0;border-radius:8px;background:transparent;",
        "color:var(--u2-muted,#6b6357);font:600 9px/1 'JetBrains Mono',ui-monospace,monospace;",
        "letter-spacing:.06em;cursor:pointer;padding:0 4px;white-space:nowrap;",
        "transition:background .16s var(--u2-ease),color .16s var(--u2-ease);}",
        "#view-graph .gr-seg-btn.active{background:var(--u2-amber,#dbd7dd);color:#f8f4eb;font-weight:700;}",
        "#view-graph .gr-zoom{display:flex;flex:none;gap:4px;}",
        "#view-graph .gr-zbtn{width:32px;height:32px;border-radius:9px;border:1px solid var(--u2-line-2,rgba(44,40,34,.16));",
        "background:rgba(248,244,235,.32);color:var(--u2-amber,#dbd7dd);font:600 15px/1 'JetBrains Mono',ui-monospace,monospace;",
        "cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;}",
        "#view-graph .gr-zbtn svg{width:14px;height:14px;}",
        "#view-graph .gr-zbtn:active{background:rgba(42,38,32,.16);}",

        /* демо */
        "#view-graph .gr-demo{display:flex;align-items:center;gap:8px;justify-content:space-between;",
        "padding:6px 8px;border:1px dashed rgba(42,38,32,.35);border-radius:10px;background:rgba(42,38,32,.05);}",
        "#view-graph .gr-demo[hidden]{display:none!important;}",
        "#view-graph .gr-demo-k{font:700 8.5px/1.3 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.12em;",
        "color:var(--u2-amber,#dbd7dd);text-transform:uppercase;}",
        "#view-graph .gr-demo-s{font:9.5px/1.3 var(--u2-sans,sans-serif);color:var(--u2-muted,#6b6357);}",
        "#view-graph .gr-demo-clear{flex:none;border:0;background:none;color:var(--u2-amber,#dbd7dd);",
        "font:700 8.5px/1 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.08em;cursor:pointer;padding:4px 2px;}",

        /* FAB */
        "#view-graph .gr-fab{position:absolute;right:14px;bottom:14px;z-index:7;height:44px;padding:0 18px;",
        "border:1px solid rgba(42,38,32,.65);border-radius:999px;background:var(--u2-amber,#dbd7dd);",
        "color:#f1ebe0;font:700 10.5px/1 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.09em;",
        "text-transform:uppercase;cursor:pointer;display:inline-flex;align-items:center;gap:7px;",
        "box-shadow:0 10px 28px rgba(42,38,32,.28),0 0 0 6px rgba(42,38,32,.05);",
        "transition:transform .15s var(--u2-ease),background .15s;}",
        "#view-graph .gr-fab:hover{background:var(--u2-amber-hi,#dbd7dd);}",
        "#view-graph .gr-fab:active{transform:scale(.97);}",
        "#view-graph .gr-fab i{font-style:normal;font-size:15px;line-height:1;margin-top:-1px;}",

        /* модалка заметки */
        ".gr-modal{position:fixed;inset:0;z-index:420;display:none;align-items:flex-end;justify-content:center;",
        "padding:10px 10px calc(10px + env(safe-area-inset-bottom,0px));",
        "background:rgba(248,244,235,.72);backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px);}",
        ".gr-modal.open{display:flex;animation:gr-fade .18s ease both;}",
        "@keyframes gr-fade{from{opacity:0}to{opacity:1}}",
        ".gr-sheet{width:100%;max-width:560px;max-height:86vh;display:flex;flex-direction:column;",
        "background:linear-gradient(180deg,rgba(28,26,22,.03),rgba(28,26,22,0) 120px),#f1ebe0;",
        "border:1px solid rgba(44,40,34,.16);border-radius:20px;overflow:hidden;",
        "box-shadow:0 30px 80px rgba(248,244,235,.6);animation:gr-sheet-in .26s var(--u2-ease,cubic-bezier(.22,.61,.36,1)) both;}",
        "@keyframes gr-sheet-in{from{opacity:0;transform:translateY(22px) scale(.99)}to{opacity:1;transform:none}}",
        ".gr-sheet-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:10px;",
        "padding:14px 16px 6px;}",
        ".gr-kicker{font:700 8.5px/1.3 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.16em;",
        "color:var(--u2-amber,#dbd7dd);text-transform:uppercase;}",
        ".gr-x{flex:none;width:34px;height:34px;border:1px solid rgba(44,40,34,.12);border-radius:10px;",
        "background:rgba(28,26,22,.02);color:var(--u2-muted,#6b6357);font:18px/1 var(--u2-sans,sans-serif);",
        "cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;}",
        ".gr-x:active{background:rgba(44,40,34,.08);color:var(--u2-text,#2c2822);}",
        ".gr-sheet-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;",
        "padding:4px 16px 16px;-webkit-overflow-scrolling:touch;}",
        ".gr-sheet-foot{flex:none;display:flex;gap:8px;flex-wrap:wrap;padding:12px 16px calc(14px + env(safe-area-inset-bottom,0px));",
        "border-top:1px solid rgba(44,40,34,.08);background:rgba(248,244,235,.5);}",

        /* заметка */
        ".gr-note-title{font:600 20px/1.25 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:var(--u2-text,#2c2822);",
        "letter-spacing:-.01em;word-break:break-word;margin:2px 0 6px;}",
        ".gr-note-meta{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:12px;",
        "font:9px/1.4 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.04em;color:var(--u2-muted,#6b6357);}",
        ".gr-tags{display:flex;flex-wrap:wrap;gap:5px;margin:2px 0 10px;}",
        ".gr-tag{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:999px;",
        "border:1px solid rgba(42,38,32,.28);background:rgba(42,38,32,.07);",
        "color:var(--u2-amber,#dbd7dd);font:600 9px/1 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.02em;}",
        ".gr-note-body{font:13px/1.65 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:var(--u2-text,#2c2822);word-break:break-word;}",
        ".gr-note-body p{margin:0 0 9px;}",
        ".gr-note-body h3{font:600 15px/1.35 var(--u2-sans,sans-serif);color:var(--u2-amber-hi,#dbd7dd);margin:14px 0 7px;}",
        ".gr-note-body h4{font:600 13px/1.35 var(--u2-sans,sans-serif);color:var(--u2-amber,#dbd7dd);margin:12px 0 6px;}",
        ".gr-note-body ul{margin:0 0 10px;padding-left:18px;}",
        ".gr-note-body li{margin:0 0 4px;}",
        ".gr-note-body li::marker{color:var(--u2-amber,#dbd7dd);}",
        ".gr-note-body blockquote{margin:0 0 10px;padding:6px 10px;border-left:2px solid var(--u2-amber-dim,#35332d);",
        "background:rgba(42,38,32,.05);color:var(--u2-muted,#6b6357);}",
        ".gr-note-body hr{border:0;border-top:1px solid rgba(44,40,34,.1);margin:12px 0;}",
        ".gr-note-body code{padding:1px 5px;border-radius:5px;background:rgba(42,38,32,.12);",
        "border:1px solid rgba(42,38,32,.14);font:11.5px/1.5 'JetBrains Mono',ui-monospace,monospace;color:var(--u2-amber-hi,#dbd7dd);}",
        ".gr-note-body strong{color:var(--ink);font-weight:600;}",
        ".gr-note-body em{color:var(--u2-amber-hi,#dbd7dd);}",
        ".gr-md-wiki{color:var(--u2-amber,#dbd7dd);border-bottom:1px dotted rgba(42,38,32,.55);cursor:pointer;}",
        ".gr-md-tag{color:var(--u2-amber,#dbd7dd);background:rgba(42,38,32,.08);border-radius:5px;padding:0 4px;",
        "font:600 11px/1.5 'JetBrains Mono',ui-monospace,monospace;cursor:pointer;}",
        ".gr-md-a{color:#35332d;text-decoration:underline;text-underline-offset:2px;word-break:break-all;}",
        ".gr-note-links{margin-top:16px;padding-top:12px;border-top:1px solid rgba(44,40,34,.08);}",
        ".gr-note-links-k{font:700 8.5px/1.3 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.13em;",
        "color:var(--u2-muted,#6b6357);text-transform:uppercase;margin-bottom:7px;}",
        ".gr-note-link{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 9px;margin:0 5px 5px 0;",
        "border:1px solid rgba(44,40,34,.16);border-radius:8px;background:rgba(28,26,22,.02);",
        "color:var(--u2-text,#2c2822);font:10.5px/1 var(--u2-sans,sans-serif);cursor:pointer;}",
        ".gr-note-link:hover{border-color:rgba(42,38,32,.45);color:var(--u2-amber-hi,#dbd7dd);}",
        ".gr-note-link i{font-style:normal;font-size:8px;color:var(--u2-amber-dim,#35332d);}",
        ".gr-demo-banner{display:flex;flex-direction:column;gap:3px;padding:9px 11px;margin:2px 0 12px;",
        "border:1px dashed rgba(42,38,32,.4);border-radius:10px;background:rgba(42,38,32,.06);}",
        ".gr-demo-banner b{font:700 9px/1.3 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.12em;",
        "color:var(--u2-amber,#dbd7dd);text-transform:uppercase;}",
        ".gr-demo-banner span{font:10.5px/1.45 var(--u2-sans,sans-serif);color:var(--u2-muted,#6b6357);}",

        /* кнопки */
        ".gr-btn{flex:1 1 120px;min-height:42px;padding:0 12px;border-radius:12px;",
        "border:1px solid rgba(44,40,34,.16);background:rgba(28,26,22,.03);",
        "color:var(--u2-text,#2c2822);font:700 9.5px/1 'JetBrains Mono',ui-monospace,monospace;",
        "letter-spacing:.08em;text-transform:uppercase;cursor:pointer;",
        "display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:all .15s var(--u2-ease);}",
        ".gr-btn:active{transform:scale(.985);}",
        ".gr-btn-primary{background:var(--u2-amber,#dbd7dd);border-color:var(--u2-amber,#dbd7dd);color:#f1ebe0;}",
        ".gr-btn-primary:hover{background:var(--u2-amber-hi,#dbd7dd);}",
        ".gr-btn-danger{color:var(--ink);border-color:rgba(42,38,32,.4);}",
        ".gr-btn-danger.solid{background:#35332d;border-color:#35332d;color:var(--ink);}",
        ".gr-btn-ghost{color:var(--u2-muted,#6b6357);}",
        ".gr-btn[disabled]{opacity:.45;pointer-events:none;}",

        /* форма */
        ".gr-field{display:flex;flex-direction:column;gap:5px;margin-bottom:12px;}",
        ".gr-field > label{font:700 8.5px/1.3 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.13em;",
        "color:var(--u2-muted,#6b6357);text-transform:uppercase;}",
        ".gr-in,.gr-ta{width:100%;background:rgba(248,244,235,.38);border:1px solid rgba(44,40,34,.16);",
        "border-radius:11px;color:var(--u2-text,#2c2822);font:13px/1.5 var(--u2-sans,'Segoe UI',system-ui,sans-serif);",
        "padding:10px 11px;outline:none;transition:border-color .16s,background .16s;}",
        ".gr-in:focus,.gr-ta:focus{border-color:rgba(42,38,32,.6);background:rgba(42,38,32,.04);}",
        ".gr-ta{min-height:170px;max-height:42vh;resize:vertical;font:12px/1.6 'JetBrains Mono',ui-monospace,monospace;}",
        ".gr-hint{font:9.5px/1.5 'JetBrains Mono',ui-monospace,monospace;color:rgba(107,99,87,.85);}",
        ".gr-hint b{color:var(--u2-amber,#dbd7dd);font-weight:600;}",
        ".gr-tagprev{display:flex;flex-wrap:wrap;gap:4px;min-height:0;}",
        ".gr-invalid{animation:gr-shake .3s ease;border-color:rgba(42,38,32,.8)!important;}",
        "@keyframes gr-shake{0%,100%{transform:none}25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}",

        "@media (max-width:420px){",
        "#view-graph .gr-top{width:calc(100% - 16px);padding:8px;gap:6px;}",
        "#view-graph .gr-brand-k{font-size:9px;}",
        "#view-graph .gr-seg-btn{font-size:8.5px;}",
        "#view-graph .gr-fab{height:42px;padding:0 15px;font-size:9.5px;}",
        "}",
        "@media (prefers-reduced-motion:reduce){",
        "#view-graph .gr-canvas,.gr-sheet,.gr-modal{animation:none!important;}",
        "}",

        /* ——— полевая правка: бумага, чернила, терракота (без стекла и свечений) ——— */
        "#view-graph .gr-stage{background:#f1eadd!important;}",
        "#view-graph .gr-panel{background:rgba(250,247,239,.96);border:1px solid #cfc4b0;border-radius:3px;padding:10px 11px 11px;backdrop-filter:none;-webkit-backdrop-filter:none;box-shadow:none;}",
        "#view-graph .gr-brand-k{font:700 9px/1 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.24em;color:var(--ink);}",
        "#view-graph .gr-brand-s{font:8.5px/1.4 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.05em;color:#6f6759;}",
        "#view-graph .gr-sync{border-radius:2px;font:700 8px/1 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.14em;color:#6f6759;border-color:#cfc4b0;}",
        "#view-graph .gr-sync.demo{color:var(--ink);border-color:var(--ink);background:transparent;}",
        "#view-graph .gr-sync.remote{color:#566b4a;border-color:#9aa582;background:transparent;}",
        "#view-graph .gr-search{background:#faf7ef;border:1px solid #cfc4b0;border-radius:2px;min-height:40px;}",
        "#view-graph .gr-search:focus-within{border-color:var(--ink);background:#faf7ef;}",
        "#view-graph .gr-search svg{color:var(--ink);}",
        "#view-graph .gr-search-input{font:400 13px/1.3 'Golos Text',system-ui,sans-serif;color:#1e1b16;}",
        "#view-graph .gr-search .gr-search-input:focus{outline:none!important;border-color:transparent!important;box-shadow:none!important;background:transparent!important;border-radius:0!important;padding:8px 0!important;}",
        "#view-graph .gr-search-input::placeholder{color:#857b69;}",
        "#view-graph .gr-seg{background:#faf7ef;border:1px solid #cfc4b0;border-radius:2px;padding:0;gap:0;}",
        "#view-graph .gr-seg-btn{border-radius:0;font:600 9px/1 'JetBrains Mono',ui-monospace,monospace;color:#6f6759;letter-spacing:.12em;height:32px;}",
        "#view-graph .gr-seg-btn.active{background:#f1eadd;color:var(--ink);box-shadow:inset 0 -2px 0 #dbd7dd;font-weight:700;}",
        "#view-graph .gr-zbtn{border-radius:2px;background:#faf7ef;border-color:#cfc4b0;color:var(--ink);width:34px;}",
        "#view-graph .gr-zbtn:active{background:#f1eadd;}",
        "#view-graph .gr-demo{border:0;border-top:1px dashed #cfc4b0;border-radius:0;background:transparent;padding:8px 0 1px;}",
        "#view-graph .gr-demo-k{letter-spacing:.2em;color:var(--ink);}",
        "#view-graph .gr-demo-s{font:400 11px/1.4 'Golos Text',system-ui,sans-serif;color:#6f6759;}",
        "#view-graph .gr-demo-clear{font-weight:700;letter-spacing:.12em;}",
        "#view-graph .gr-fab{border-radius:2px;font:700 9.5px/1 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.16em;background:var(--ink);border-color:var(--ink);color:#faf7ef;padding:0 16px;height:42px;right:12px;bottom:12px;box-shadow:none;}",
        "#view-graph .gr-fab:hover{background:#35332d;border-color:#35332d;}",
        ".gr-modal{background:rgba(30,27,22,.3);backdrop-filter:none;-webkit-backdrop-filter:none;}",
        ".gr-sheet{background:#f1eadd;border:1px solid #cfc4b0;border-radius:4px;box-shadow:none;}",
        ".gr-sheet-head{border-bottom:1px solid #cfc4b0;padding:14px 16px 10px;}",
        ".gr-kicker{font:700 8.5px/1.3 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.22em;color:var(--ink);}",
        ".gr-note-title{font:500 24px/1.2 'Literata',Georgia,serif;color:#1e1b16;letter-spacing:0;}",
        ".gr-note-body{font:400 14px/1.65 'Golos Text',system-ui,sans-serif;color:#1e1b16;}",
        ".gr-note-body h3{font:500 18px/1.3 'Literata',Georgia,serif;color:#1e1b16;}",
        ".gr-note-body h4{font:600 15px/1.3 'Golos Text',system-ui,sans-serif;color:#1e1b16;}",
        ".gr-note-body strong{color:#1e1b16;}",
        ".gr-note-body em{color:#6f6759;}",
        ".gr-note-body blockquote{border-left:2px solid #dbd7dd;background:transparent;color:#443e35;padding:2px 0 2px 12px;}",
        ".gr-note-body code{background:#efe7d9;border:1px solid #cfc4b0;border-radius:2px;color:#35332d;}",
        ".gr-tag{border-radius:2px;border:1px solid #cfc4b0;background:#faf7ef;color:#35332d;}",
        ".gr-sheet-foot{background:#faf7ef;border-top:1px solid #cfc4b0;}",
        ".gr-x{border-radius:2px;border:1px solid #cfc4b0;background:#faf7ef;color:#6f6759;}",
        ".gr-in,.gr-ta{background:#faf7ef;border:1px solid #cfc4b0;border-radius:2px;color:#1e1b16;font-family:'Golos Text',system-ui,sans-serif;}",
        ".gr-ta{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:12px;}",
        ".gr-btn{border-radius:2px;border:1px solid #cfc4b0;background:#faf7ef;color:#1e1b16;}",
        ".gr-btn-primary{background:var(--ink);border-color:var(--ink);color:#faf7ef;}",
        ".gr-btn-primary:hover{background:#35332d;}",
        ".gr-btn-danger{color:#35332d;border-color:#c9a59a;}",
        ".gr-btn-danger.solid{background:#35332d;border-color:#35332d;color:#faf7ef;}",
        ".gr-demo-banner{border-radius:2px;border:1px dashed #cfc4b0;background:transparent;}",
        ".gr-note-link{border-radius:2px;border-color:#cfc4b0;background:#faf7ef;color:#1e1b16;}"
    ].join("");

    function injectCSS() {
        if (document.getElementById(STYLE_ID)) return;
        var s = document.createElement("style");
        s.id = STYLE_ID;
        s.textContent = CSS;
        document.head.appendChild(s);
    }

    function svgSearch() {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>';
    }
    function svgTarget() {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
    }

    function buildUI() {
        var view = document.getElementById(VIEW_ID);
        if (!view || built) return;
        built = true;
        injectCSS();
        view.innerHTML = "";

        var stage = el("div", "gr-stage");
        stage.id = "gr-stage";
        canvas = document.createElement("canvas");
        canvas.className = "gr-canvas";
        canvas.setAttribute("aria-label", "Граф мыслей");
        stage.appendChild(canvas);
        view.appendChild(stage);
        ctx = canvas.getContext("2d");

        /* Верхняя панель */
        var top = el("div", "gr-top");
        var panelBox = el("div", "gr-panel");

        var row1 = el("div", "gr-row");
        var brand = el("div", "gr-brand");
        brand.appendChild(el("span", "gr-brand-k", "ГРАФ МЫСЛЕЙ"));
        ui.stats = el("span", "gr-brand-s", "ЗАМЕТОК: 0 · СВЯЗЕЙ: 0");
        brand.appendChild(ui.stats);
        var sync = el("div", "gr-sync", "ЛОКАЛЬНО");
        ui.sync = sync;
        row1.appendChild(brand);
        row1.appendChild(sync);

        var search = el("div", "gr-search");
        var ico = el("span");
        ico.innerHTML = svgSearch();
        search.appendChild(ico.firstChild);
        ui.search = document.createElement("input");
        ui.search.className = "gr-search-input";
        ui.search.type = "text";
        ui.search.placeholder = "Поиск по заметкам, тегам, тексту…";
        ui.search.setAttribute("autocomplete", "off");
        ui.search.setAttribute("spellcheck", "false");
        ui.search.setAttribute("enterkeyhint", "search");
        search.appendChild(ui.search);
        ui.count = el("span", "gr-search-count", "");
        search.appendChild(ui.count);
        ui.clear = el("button", "gr-search-clear", "×");
        ui.clear.type = "button";
        ui.clear.title = "Очистить поиск";
        search.appendChild(ui.clear);

        var row3 = el("div", "gr-row gr-tools");
        var seg = el("div", "gr-seg");
        var modes = ["all", "links", "tags"];
        ui.modeBtns = {};
        for (var i = 0; i < modes.length; i++) {
            var b = el("button", "gr-seg-btn", MODE_LABEL[modes[i]]);
            b.type = "button";
            b.setAttribute("data-mode", modes[i]);
            b.addEventListener("click", (function (m) {
                return function () { setMode(m); };
            })(modes[i]));
            seg.appendChild(b);
            ui.modeBtns[modes[i]] = b;
        }
        var zoom = el("div", "gr-zoom");
        var minus = el("button", "gr-zbtn", "−");
        minus.type = "button"; minus.title = "Уменьшить";
        minus.addEventListener("click", function () { zoomAt(W / 2, H / 2, camera.tz / 1.28); });
        var plus = el("button", "gr-zbtn", "+");
        plus.type = "button"; plus.title = "Увеличить";
        plus.addEventListener("click", function () { zoomAt(W / 2, H / 2, camera.tz * 1.28); });
        var reset = el("button", "gr-zbtn");
        reset.type = "button"; reset.title = "Сбросить камеру";
        reset.innerHTML = svgTarget();
        reset.addEventListener("click", function () {
            searchQuery = ui.search.value = "";
            ui.count.textContent = "";
            ui.clear.classList.remove("on");
            searchMatches = []; matchSet = {}; searchBest = null;
            fitCamera(false);
        });
        zoom.appendChild(minus); zoom.appendChild(plus); zoom.appendChild(reset);

        row3.appendChild(seg);
        row3.appendChild(zoom);

        var demoRow = el("div", "gr-demo");
        demoRow.hidden = true;
        var demoLeft = el("div");
        demoLeft.appendChild(el("span", "gr-demo-k", "ДЕМО"));
        demoLeft.appendChild(el("span", "gr-demo-s", "  примеры, не сохраняются"));
        var demoClear = el("button", "gr-demo-clear", "ОЧИСТИТЬ");
        demoClear.type = "button";
        demoClear.addEventListener("click", clearDemo);
        demoRow.appendChild(demoLeft);
        demoRow.appendChild(demoClear);
        ui.demoRow = demoRow;

        panelBox.appendChild(row1);
        panelBox.appendChild(search);
        panelBox.appendChild(row3);
        panelBox.appendChild(demoRow);
        top.appendChild(panelBox);
        view.appendChild(top);

        var fab = el("button", "gr-fab");
        fab.type = "button";
        fab.innerHTML = "<i>+</i>НОВАЯ ЗАПИСЬ";
        fab.addEventListener("click", function () { openNewNote(""); });
        view.appendChild(fab);

        /* Модалка */
        var modal = el("div", "gr-modal");
        modal.id = "gr-modal";
        var sheet = el("div", "gr-sheet");
        sheet.setAttribute("role", "dialog");
        sheet.setAttribute("aria-modal", "true");
        var head = el("div", "gr-sheet-head");
        ui.kicker = el("div", "gr-kicker", "ЗАМЕТКА");
        var x = el("button", "gr-x", "×");
        x.type = "button"; x.title = "Закрыть";
        x.addEventListener("click", closePanel);
        head.appendChild(ui.kicker);
        head.appendChild(x);
        ui.body = el("div", "gr-sheet-body");
        ui.foot = el("div", "gr-sheet-foot");
        sheet.appendChild(head);
        sheet.appendChild(ui.body);
        sheet.appendChild(ui.foot);
        modal.appendChild(sheet);
        modal.addEventListener("click", function (e) { if (e.target === modal) closePanel(); });
        document.body.appendChild(modal);
        ui.modal = modal;

        /* события */
        attachCanvasEvents();
        ui.search.addEventListener("input", function () { runSearch(ui.search.value); });
        ui.search.addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); nextSearchMatch(); }
            else if (e.key === "Escape") {
                ui.search.value = "";
                runSearch("");
                ui.search.blur();
            }
        });
        ui.clear.addEventListener("click", function () {
            ui.search.value = "";
            runSearch("");
            ui.search.focus();
        });

        document.addEventListener("keydown", function (e) {
            if (e.key === "Escape" && modalOpen) { closePanel(); }
        });
        window.addEventListener("resize", onResize, { passive: true });
        window.addEventListener("orientationchange", onResize, { passive: true });
        if (window.visualViewport && window.visualViewport.addEventListener) {
            window.visualViewport.addEventListener("resize", onResize, { passive: true });
        }
        document.addEventListener("visibilitychange", function () {
            if (document.hidden) stop();
            else if (isActive()) start();
        });

        document.body.addEventListener("click", function (e) {
            var t = e.target;
            if (!t || !t.closest) return;
            var wiki = t.closest(".gr-md-wiki");
            if (wiki) {
                var title = wiki.getAttribute("data-wiki") || "";
                closePanel();
                setTimeout(function () { openNote(title); }, 60);
                return;
            }
            var tag = t.closest(".gr-md-tag");
            if (tag) {
                var tg = tag.getAttribute("data-tag") || "";
                closePanel();
                ui.search.value = tg;
                runSearch(tg);
                return;
            }
            var link = t.closest("[data-open-note]");
            if (link) {
                var uid = link.getAttribute("data-open-note");
                var note = store.find(uid);
                if (note) {
                    var node = findNode(note.uid);
                    if (node) openNodePanel(node);
                    else openNote(note.title);
                }
            }
        });

        syncModeUI();
    }

    function onResize() {
        if (!canvas) return;
        if (!resizeCanvas()) return;
        if (running) return;
        draw(performance.now());
    }

    function renderChrome() {
        if (!ui.stats) return;
        var linkCount = 0, tagCount = 0;
        for (var i = 0; i < allEdges.length; i++) {
            if (allEdges[i].type === "link") linkCount++; else tagCount++;
        }
        var skel = 0;
        for (i = 0; i < nodes.length; i++) if (nodes[i].skeleton) skel++;
        var real = nodes.length - skel;
        var totalEdges = mode === "links" ? linkCount : (mode === "tags" ? tagCount : allEdges.length);
        var s = "ЗАМЕТОК: " + real + " · СВЯЗЕЙ: " + totalEdges;
        if (skel) s += " · ЗАГОТОВОК: " + skel;
        ui.stats.textContent = s;

        if (ui.demoRow) ui.demoRow.hidden = !store.isDemo();
        if (ui.modeBtns) {
            Object.keys(ui.modeBtns).forEach(function (m) {
                ui.modeBtns[m].classList.toggle("active", m === mode);
            });
        }
        syncModeUI();
    }

    function syncModeUI() {
        if (!ui.sync) return;
        var m = store.isDemo() ? "demo" : (store.syncMode() === "remote" ? "remote" : "local");
        ui.sync.textContent = m === "demo" ? "ДЕМО" : (m === "remote" ? "СЕРВЕР" : "ЛОКАЛЬНО");
        ui.sync.className = "gr-sync" + (m === "demo" ? " demo" : (m === "remote" ? " remote" : ""));
    }

    function findNode(uid) {
        for (var i = 0; i < nodes.length; i++) if (nodes[i].uid === uid) return nodes[i];
        return null;
    }

    /* ============================= ПОИСК ============================== */

    function runSearch(raw) {
        searchQuery = String(raw || "").trim();
        searchMatches = [];
        searchBest = null;
        searchIndex = -1;
        matchSet = {};

        if (ui.clear) ui.clear.classList.toggle("on", !!searchQuery);

        if (!searchQuery) {
            if (ui.count) ui.count.textContent = "";
            if (!running) draw(performance.now());
            return;
        }

        var q = searchQuery.toLowerCase();
        var isTag = q.charAt(0) === "#";
        var qt = isTag ? q.slice(1) : q;

        for (var i = 0; i < nodes.length; i++) {
            var n = nodes[i];
            var title = String(n.title || "").toLowerCase();
            var body = n.note && n.note.body ? String(n.note.body).toLowerCase() : "";
            var tags = n.note && n.note.tags ? n.note.tags.join(" ").toLowerCase() : "";
            var score = 0;

            if (isTag) {
                if (tags.split(/\s+/).indexOf(qt) >= 0) score = 80;
            } else {
                if (title === q) score = 120;
                else if (title.indexOf(q) >= 0) score = 80;
                else if (tags.indexOf(q) >= 0) score = 55;
                else if (body.indexOf(q) >= 0) score = 30;
            }
            if (score > 0) {
                searchMatches.push({ uid: n.uid, score: score });
                matchSet[n.uid] = true;
            }
        }
        searchMatches.sort(function (a, b) { return b.score - a.score; });
        if (ui.count) ui.count.textContent = searchMatches.length ? String(searchMatches.length) : "0";

        if (searchMatches.length) {
            searchIndex = 0;
            searchBest = searchMatches[0].uid;
            var node = findNode(searchBest);
            if (node) centerOnNode(node, 1.1);
        } else {
            searchBest = null;
        }
        if (!running) draw(performance.now());
    }

    function nextSearchMatch() {
        if (!searchMatches.length) return;
        searchIndex = (searchIndex + 1) % searchMatches.length;
        searchBest = searchMatches[searchIndex].uid;
        var node = findNode(searchBest);
        if (node) centerOnNode(node, 1.15);
    }

    /* ========================= ПАНЕЛЬ ЗАМЕТКИ ========================= */

    function mkBtn(label, cls, fn) {
        var b = el("button", "gr-btn" + (cls ? " " + cls : ""), label);
        b.type = "button";
        b.addEventListener("click", fn);
        return b;
    }

    function openPanel() {
        if (!ui.modal) return;
        ui.modal.classList.add("open");
        modalOpen = true;
        try { document.body.style.overflow = "hidden"; } catch (e) { }
    }

    function closePanel() {
        if (!ui.modal) return;
        ui.modal.classList.remove("open");
        modalOpen = false;
        panel.pendingDelete = false;
        clearTimeout(panel.deleteTimer);
        try { document.body.style.overflow = ""; } catch (e) { }
        if (!running) draw(performance.now());
    }

    function tagChips(tags) {
        var wrap = el("div", "gr-tags");
        for (var i = 0; i < tags.length; i++) {
            wrap.appendChild(el("span", "gr-tag", "#" + tags[i]));
        }
        return wrap;
    }

    function openNodePanel(node) {
        if (!node) return;
        selectedUid = node.uid;
        if (node.skeleton) {
            panel = { mode: "skeleton", uid: null, skeletonTitle: node.title, demoNote: null, pendingDelete: false };
            renderSkeletonPanel(node);
            openPanel();
            return;
        }
        var note = node.note;
        if (!note) return;
        if (note.demo || node.demo) {
            panel = { mode: "demo", uid: note.uid, skeletonTitle: null, demoNote: note, pendingDelete: false };
            renderDemoPanel(note);
            openPanel();
            return;
        }
        panel = { mode: "view", uid: note.uid, skeletonTitle: null, demoNote: null, pendingDelete: false };
        renderNotePanel(note);
        openPanel();
    }

    function panelBase(kicker) {
        ui.kicker.textContent = kicker;
        ui.body.innerHTML = "";
        ui.foot.innerHTML = "";
    }

    function noteConnections(uid) {
        var out = [], seen = {};
        for (var i = 0; i < allEdges.length; i++) {
            var e = allEdges[i];
            if (e.a !== uid && e.b !== uid) continue;
            var other = e.a === uid ? e.b : e.a;
            if (seen[other]) {
                /* добавляем тип связи к уже существующей */
                for (var j = 0; j < out.length; j++) if (out[j].uid === other && e.type === "tag") out[j].tag = true;
                continue;
            }
            seen[other] = true;
            var n = findNode(other);
            out.push({ uid: other, title: n ? n.title : other, link: e.type === "link", tag: e.type === "tag" });
        }
        return out;
    }

    function renderNotePanel(note) {
        panelBase("ЗАМЕТКА // " + (note.tags.length ? "#" + note.tags[0] : "БЕЗ ТЕГОВ"));
        var now = document.createElement("div");
        now.className = "gr-now";
        var title = el("div", "gr-note-title", note.title);
        var meta = el("div", "gr-note-meta", "ИЗМЕНЕНО " + fmtDate(note.updatedAt || note.createdAt));
        ui.body.appendChild(title);
        ui.body.appendChild(meta);
        if (note.tags.length) ui.body.appendChild(tagChips(note.tags));

        var diaryDate = diaryDateFromUid(note.uid);
        if (diaryDate) {
            var hint = el("div", "gr-demo-banner");
            hint.appendChild(el("b", null, "ИЗ ДНЕВНИКА // " + diaryDate));
            hint.appendChild(el("span", null, "Узел синхронизирован с записью дневника. Текст меняется в дневнике, здесь он только читается."));
            ui.body.appendChild(hint);
        }

        var md = el("div", "gr-note-body");
        md.innerHTML = renderMarkdown(note.body || "_текст пуст_");
        ui.body.appendChild(md);

        var conns = noteConnections(note.uid);
        if (conns.length) {
            var box = el("div", "gr-note-links");
            box.appendChild(el("div", "gr-note-links-k", "СВЯЗИ // " + conns.length));
            var wrap = el("div");
            for (var i = 0; i < conns.length && i < 30; i++) {
                var c = conns[i];
                var b = el("button", "gr-note-link");
                b.type = "button";
                b.setAttribute("data-open-note", c.uid);
                b.appendChild(el("i", null, c.link ? "↗" : "#"));
                b.appendChild(document.createTextNode(c.title));
                wrap.appendChild(b);
            }
            box.appendChild(wrap);
            ui.body.appendChild(box);
        }

        ui.body.scrollTop = 0;
        if (diaryDate) {
            ui.foot.appendChild(mkBtn("ОТКРЫТЬ ДНЕВНИК", "gr-btn-primary", function () {
                closePanel();
                openDiaryAt(diaryDate);
            }));
            ui.foot.appendChild(mkBtn("ЗАКРЫТЬ", "gr-btn-ghost", closePanel));
            return;
        }
        ui.foot.appendChild(mkBtn("ИЗМЕНИТЬ", "", function () { openEditForm(note); }));
        ui.foot.appendChild(mkBtn("УДАЛИТЬ", "gr-btn-danger", function (ev) { askDelete(note, ev.currentTarget); }));
        ui.foot.appendChild(mkBtn("ЗАКРЫТЬ", "gr-btn-ghost", closePanel));
    }

    function renderDemoPanel(note) {
        panelBase("ДЕМО-ЗАПИСЬ");
        var banner = el("div", "gr-demo-banner");
        banner.appendChild(el("b", null, "ПРИМЕР // НЕ СОХРАНЯЕТСЯ"));
        banner.appendChild(el("span", null, "Это демонстрационная заметка. Создай свою — граф станет твоим."));
        ui.body.appendChild(banner);
        ui.body.appendChild(el("div", "gr-note-title", note.title));
        ui.body.appendChild(el("div", "gr-note-meta", "ДЕМО-ДАННЫЕ"));
        if (note.tags.length) ui.body.appendChild(tagChips(note.tags));
        var md = el("div", "gr-note-body");
        md.innerHTML = renderMarkdown(note.body || "");
        ui.body.appendChild(md);
        ui.body.scrollTop = 0;

        ui.foot.appendChild(mkBtn("СОЗДАТЬ СВОЮ", "gr-btn-primary", function () { openNewNote(""); }));
        ui.foot.appendChild(mkBtn("ОЧИСТИТЬ ДЕМО", "gr-btn-danger", function () {
            clearDemo();
            closePanel();
        }));
        ui.foot.appendChild(mkBtn("ЗАКРЫТЬ", "gr-btn-ghost", closePanel));
    }

    function renderSkeletonPanel(node) {
        panelBase("УЗЕЛ-ЗАГОТОВКА");
        var banner = el("div", "gr-demo-banner");
        banner.appendChild(el("b", null, "ЗАГОТОВКА"));
        banner.appendChild(el("span", null, "На этот заголовок ссылается [[ссылка]] в другой заметке, но самой заметки пока нет."));
        ui.body.appendChild(banner);
        ui.body.appendChild(el("div", "gr-note-title", node.title));
        var md = el("div", "gr-note-body");
        md.innerHTML = "<p>Пустой узел появился автоматически. Создай заметку — и связь оживёт.</p>";
        ui.body.appendChild(md);
        ui.body.scrollTop = 0;
        ui.foot.appendChild(mkBtn("СОЗДАТЬ ЗАМЕТКУ", "gr-btn-primary", function () { openNewNote(node.title); }));
        ui.foot.appendChild(mkBtn("ЗАКРЫТЬ", "gr-btn-ghost", closePanel));
    }

    function openNewNote(prefill) {
        panel = { mode: "new", uid: null, skeletonTitle: null, demoNote: null, pendingDelete: false };
        renderForm({ title: prefill || "", body: "", tags: [] }, false);
        openPanel();
    }

    function openEditForm(note) {
        panel = { mode: "edit", uid: note.uid, skeletonTitle: null, demoNote: null, pendingDelete: false };
        renderForm(note, true);
        openPanel();
    }

    function renderForm(note, isEdit) {
        panelBase(isEdit ? "РЕДАКТИРОВАНИЕ" : "НОВАЯ ЗАПИСЬ");

        var fTitle = el("div", "gr-field");
        fTitle.appendChild(el("label", null, "ЗАГОЛОВОК"));
        var inTitle = document.createElement("input");
        inTitle.className = "gr-in";
        inTitle.type = "text";
        inTitle.maxLength = 120;
        inTitle.placeholder = "О чём эта мысль?";
        inTitle.value = note.title || "";
        fTitle.appendChild(inTitle);
        ui.body.appendChild(fTitle);

        var fBody = el("div", "gr-field");
        fBody.appendChild(el("label", null, "ТЕКСТ"));
        var ta = document.createElement("textarea");
        ta.className = "gr-ta";
        ta.maxLength = 20000;
        ta.placeholder = "Пиши свободно. [[Название]] создаст связь, #тег — метку.";
        ta.value = note.body || "";
        fBody.appendChild(ta);
        var hint = el("div", "gr-hint");
        hint.innerHTML = "<b>[[Название]]</b> — связь с заметкой · <b>#тег</b> — метка · поддерживается **жирный**, *курсив*, `код`, списки и ссылки";
        fBody.appendChild(hint);
        ui.body.appendChild(fBody);

        var fTags = el("div", "gr-field");
        fTags.appendChild(el("label", null, "ТЕГИ // до 10"));
        var inTags = document.createElement("input");
        inTags.className = "gr-in";
        inTags.type = "text";
        inTags.maxLength = 200;
        inTags.placeholder = "дисциплина, книги, деньги";
        inTags.value = (note.tags || []).join(", ");
        fTags.appendChild(inTags);
        var prev = el("div", "gr-tagprev");
        fTags.appendChild(prev);
        ui.body.appendChild(fTags);

        function refreshPreview() {
            prev.innerHTML = "";
            var tags = normalizeTags(inTags.value);
            for (var i = 0; i < tags.length; i++) prev.appendChild(el("span", "gr-tag", "#" + tags[i]));
        }
        inTags.addEventListener("input", refreshPreview);
        refreshPreview();

        ui.body.scrollTop = 0;
        ui.foot.appendChild(mkBtn("СОХРАНИТЬ", "gr-btn-primary", function () {
            var title = inTitle.value.replace(/\s+/g, " ").trim().slice(0, 120);
            if (!title) {
                inTitle.classList.add("gr-invalid");
                setTimeout(function () { inTitle.classList.remove("gr-invalid"); }, 500);
                inTitle.focus();
                return;
            }
            var body = ta.value.slice(0, 20000);
            var tags = normalizeTags(inTags.value);
            if (isEdit) {
                store.update(panel.uid, { title: title, body: body, tags: tags });
                toast("ЗАМЕТКА ОБНОВЛЕНА");
            } else {
                store.create({ title: title, body: body, tags: tags });
                toast("ЗАМЕТКА СОЗДАНА");
            }
            closePanel();
            rebuildGraph(false);
        }));
        ui.foot.appendChild(mkBtn("ОТМЕНА", "gr-btn-ghost", closePanel));

        setTimeout(function () { try { inTitle.focus(); } catch (e) { } }, 120);
    }

    function askDelete(note, btn) {
        if (panel.pendingDelete) {
            clearTimeout(panel.deleteTimer);
            store.remove(note.uid);
            toast("ЗАМЕТКА УДАЛЕНА");
            closePanel();
            rebuildGraph(false);
            return;
        }
        panel.pendingDelete = true;
        btn.textContent = "ТОЧНО УДАЛИТЬ?";
        btn.classList.add("solid");
        clearTimeout(panel.deleteTimer);
        panel.deleteTimer = setTimeout(function () {
            panel.pendingDelete = false;
            if (btn && btn.isConnected) {
                btn.textContent = "УДАЛИТЬ";
                btn.classList.remove("solid");
            }
        }, 4000);
    }

    function clearDemo() {
        store.clearDemo();
        toast("ДЕМО ОЧИЩЕНО");
        searchQuery = "";
        if (ui.search) ui.search.value = "";
        if (ui.count) ui.count.textContent = "";
        if (ui.clear) ui.clear.classList.remove("on");
        searchMatches = []; matchSet = {}; searchBest = null;
        rebuildGraph(false);
        fitCamera(false);
    }

    function toast(msg) {
        try {
            if (typeof window.showToast === "function") window.showToast(msg);
        } catch (e) { }
        if (ui.stats) {
            var old = ui.stats.textContent;
            ui.stats.textContent = msg;
            setTimeout(function () { if (ui.stats) renderChrome(); }, 1400);
        }
    }

    /* ========================= ПУБЛИЧНОЕ API ========================== */

    function setMode(m) {
        if (!MODES[m] || m === mode) return;
        mode = m;
        writeJson(LS_MODE, m);
        visibleEdgesCache = computeVisibleEdges();
        renderChrome();
        if (!running) draw(performance.now());
    }

    function openNote(ref) {
        if (ref == null) return;
        var node = findNode(String(ref));
        if (!node) {
            var note = store.findByTitle(String(ref));
            if (note) node = findNode(note.uid);
        }
        if (!node) {
            /* Заготовка? */
            for (var i = 0; i < nodes.length; i++) {
                if (nodes[i].skeleton && keyOfTitle(nodes[i].title) === keyOfTitle(ref)) { node = nodes[i]; break; }
            }
        }
        if (node) { openNodePanel(node); return; }
        openNewNote(String(ref));
    }

    function refresh() {
        return store.load().then(function () {
            rebuildGraph(false);
        });
    }

    /* ============================ СТАРТ =============================== */

    /* ===================== СИНХРОНИЗАЦИЯ С ДНЕВНИКОМ ==================== */
    /* Каждая запись дневника живёт в графе узлом с фиксированным uid
       diary-<YYYY-MM-DD>. Так синхронизация идемпотентна: повторный проход
       не плодит дубликаты, а сервер (таблица graph_notes) и localStorage
       получают один и тот же набор узлов. */

    var DIARY_UID_RE = /^diary-(\d{4}-\d{2}-\d{2})$/;
    var DIARY_TAG = "дневник";

    function appState() {
        try {
            if (window.state && typeof window.state === "object") return window.state;
        } catch (e) { }
        return null;
    }

    function diaryEntries() {
        var s = appState();
        var list = (s && Array.isArray(s.diary)) ? s.diary : [];
        if (window.__DIARY && typeof window.__DIARY.normalizeDiary === "function") {
            try {
                var res = window.__DIARY.normalizeDiary(list);
                /* normalizeDiary возвращает {list, changed}: принимаем обе формы */
                if (res && Array.isArray(res.list)) list = res.list;
                else if (Array.isArray(res)) list = res;
            } catch (e) { }
        }
        return Array.isArray(list) ? list : [];
    }

    function diaryFirstLine(text) {
        var s = String(text == null ? "" : text).replace(/\r\n?/g, "\n");
        var lines = s.split("\n");
        for (var i = 0; i < lines.length; i++) {
            var t = lines[i].replace(/\s+/g, " ").trim();
            if (t) return t;
        }
        return "";
    }

    function diaryNodeTitle(date, text) {
        var line = diaryFirstLine(text);
        var base = line ? (date + " — " + line) : date;
        return base.slice(0, 120);
    }

    function diaryNodeTags(entry) {
        var raw = [DIARY_TAG];
        if (entry && Array.isArray(entry.tags)) raw = raw.concat(entry.tags);
        return normalizeTags(raw);
    }

    /* Возвращает Promise<{created,updated,removed,total}>. Ошибки сервера
       не ломают локальную синхронизацию: store уже записал данные в LS. */
    function syncDiaryNotes() {
        var entries = diaryEntries();
        var wanted = {};
        var created = 0, updated = 0, removed = 0;

        for (var i = 0; i < entries.length && i < 1000; i++) {
            var e = entries[i] || {};
            var date = typeof e.date === "string" ? e.date : "";
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
            var text = String(e.text == null ? "" : e.text);
            var uid = "diary-" + date;
            if (!text.replace(/\s+/g, "")) {
                /* пустая запись = узел не нужен */
                continue;
            }
            wanted[uid] = true;
            var title = diaryNodeTitle(date, text);
            var tags = diaryNodeTags(e);
            var existed = !!store.find(uid);
            var res = store.upsertWithUid({
                uid: uid,
                title: title,
                body: text,
                tags: tags,
                createdAt: (typeof e.createdAt === "string" && e.createdAt) ? e.createdAt : nowIso()
            });
            if (res && res.changed) {
                if (existed) updated++; else created++;
            }
        }

        var all = store.getNotes().slice();
        for (var j = 0; j < all.length; j++) {
            var n = all[j];
            if (!n || !DIARY_UID_RE.test(n.uid)) continue;
            if (wanted[n.uid]) continue;
            if (store.remove(n.uid)) removed++;
        }

        var changed = (created + updated + removed) > 0;
        if (changed) {
            try { rebuildGraph(true); } catch (e) { }
            try { updateChrome(); } catch (e2) { }
        }
        return Promise.resolve({ created: created, updated: updated, removed: removed, total: entries.length });
    }

    /* =====================================================================
       Пересказы уроков курсов → заметки графа.
       Источник правды: window.state.courseExplanations, ключ "<courseId>:<idx>".
       Эта страница (index.html) не зовёт API графа напрямую: модуль сам
       забирает объяснения при загрузке, при входе на вкладку «Граф» и по
       window.__GRAPH.syncExplains() сразу после отправки пересказа.
       uid: lesson-<courseId>-<idx>, поэтому повторная отправка обновляет
       узел, а не плодит дубли. Если пересказ стёрли из состояния — узел
       удаляется, как у дневника.
       ===================================================================== */
    var LESSON_UID_RE = /^lesson-/;

    function courseExplainItems() {
        try {
            var st = window.state || {};
            var ce = st.courseExplanations;
            if (!ce || typeof ce !== "object") return [];
            var out = [];
            Object.keys(ce).slice(0, 2000).forEach(function (key) {
                var v = ce[key];
                if (!v || typeof v !== "object") return;
                var body = String(v.text == null ? "" : v.text);
                if (!body.replace(/\s+/g, "")) return;
                var parts = String(key).split(":");
                var idx = Number(parts[1]);
                out.push({
                    key: String(key),
                    course: parts[0] || "",
                    idx: isFinite(idx) ? idx : 0,
                    text: body,
                    title: String(v.title || ""),
                    courseTitle: String(v.course || ""),
                    kind: v.kind === "day" ? "day" : "module",
                    no: Number(v.no) || (isFinite(idx) ? idx + 1 : 1),
                    at: String(v.at || "")
                });
            });
            return out;
        } catch (e) {
            return [];
        }
    }

    function syncCourseExplains() {
        var items = courseExplainItems();
        var wanted = {};
        var created = 0, updated = 0, removed = 0;

        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            var uid = "lesson-" + it.key.replace(/[^a-z0-9_:-]/gi, "");
            if (uid.length > 120) uid = uid.slice(0, 120);
            wanted[uid] = true;
            var unit = it.kind === "day" ? "день" : "модуль";
            var title = (it.courseTitle ? it.courseTitle + " · " : "") + (it.title || ("Урок " + it.no));
            if (title.length > 90) title = title.slice(0, 88) + "…";
            var existed = !!store.find(uid);
            var res = store.upsertWithUid({
                uid: uid,
                title: title,
                body: it.text,
                tags: ["курс", it.course, unit + " " + it.no, "объяснение"],
                createdAt: /^\d{4}-\d{2}-\d{2}/.test(it.at) ? it.at : nowIso()
            });
            if (res && res.changed) {
                if (existed) updated++; else created++;
            }
        }

        var all = store.getNotes().slice();
        for (var j = 0; j < all.length; j++) {
            var n = all[j];
            if (!n || !LESSON_UID_RE.test(n.uid)) continue;
            if (wanted[n.uid]) continue;
            if (store.remove(n.uid)) removed++;
        }

        var changed = (created + updated + removed) > 0;
        if (changed) {
            try { rebuildGraph(true); } catch (e) { }
            try { updateChrome(); } catch (e2) { }
        }
        return Promise.resolve({ created: created, updated: updated, removed: removed, total: items.length });
    }

    function diaryDateFromUid(uid) {
        var m = DIARY_UID_RE.exec(String(uid || ""));
        return m ? m[1] : "";
    }

    function openDiaryAt(date) {
        if (!date) return false;
        try {
            if (window.__DIARY && typeof window.__DIARY.selectDate === "function") {
                window.__DIARY.selectDate(date);
            }
        } catch (e) { }
        try {
            if (typeof window.switchView === "function") window.switchView("diary");
        } catch (e2) { return false; }
        return true;
    }

    function hookSwitch() {
        if (typeof window.switchView !== "function") {
            setTimeout(hookSwitch, 200);
            return;
        }
        if (window.switchView.__graphHooked) return;
        var orig = window.switchView;
        var wrapped = function (v) {
            var r = orig.apply(this, arguments);
            setTimeout(function () {
                if (v === "graph") {
                    /* при каждом входе подтягиваем свежие записи дневника
                       и пересказы уроков курсов */
                    syncDiaryNotes().then(function () {
                        return syncCourseExplains();
                    }).then(function () { start(); }, function () { start(); });
                }
                else { stop(); hoverUid = null; }
            }, 0);
            return r;
        };
        wrapped.__graphHooked = true;
        window.switchView = wrapped;
    }

    function boot() {
        var view = document.getElementById(VIEW_ID);
        if (!view) return;
        buildUI();
        hookSwitch();
        resizeCanvas();
        store.load().then(function () {
            return syncDiaryNotes();
        }).then(function () {
            return syncCourseExplains();
        }).then(function () {
            rebuildGraph(true);
            updateChrome();
            if (isActive()) start();
        });
    }

    function updateChrome() {
        renderChrome();
        if (ui.search) runSearch(ui.search.value);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }
    document.addEventListener("synapse-theme-change", function () {
        refreshGraphPalette();
        try { drawOnce(); } catch (e) {}
    });

    window.__GRAPH = {
        refresh: refresh,
        openNote: openNote,
        setMode: setMode,
        syncDiary: syncDiaryNotes,
        syncExplains: syncCourseExplains
    };
    window.graphModule = {
        render: function () {
            if (!built) { try { boot(); } catch (e) { } return; }
            renderChrome();
            if (isActive()) start();
        }
    };
    window.__MODULES = window.__MODULES || {};
    window.__MODULES.graph = true;
})();
