/* =====================================================================
   МОДУЛЬ update_check — ПРОВЕРКА ОБНОВЛЕНИЙ APK.

   Как это работает.
   1. Запуск. Если приложение открыто в нативной оболочке Capacitor
      (window.APP_IS_NATIVE), а не в Telegram Mini App, идёт тихий запрос
      GET {API_BASE}/api/app/version — без заголовков авторизации, потому
      что initData вне Telegram просто нет.
   2. Ответ сравнивается с установленной версией (window.APP_VERSION):
        current <  latest  и  current >= min_supported  → мягкое обновление
        current <  min_supported                        → критическое
        иначе                                           → тишина
   3. Мягкое обновление — тёмная модалка с кнопками «Скачать обновление»,
      «Скачать через Telegram» и «Позже». «Позже» прячет ИМЕННО ЭТУ версию
      на сутки (localStorage synapse_update_snooze). Когда выйдет следующая —
      покажем снова.
   4. Критическое — полноэкранный блокирующий слой без «Позже»: при
      следующем запуске он появится опять.
   5. Ручная проверка из профиля (кнопка «Проверить обновления») — тот же
      запрос, но если обновлений нет, показываем тост «У вас актуальная
      версия».

   Чего модуль НЕ делает: не трогает разметку экранов, не переопределяет
   их рендер, не шлёт запросов в Telegram и в браузере. Всё, что он
   добавляет в интерфейс, — панель «О приложении» в конце #view-profile
   и свои overlay-слои, стили к которым инжектятся из JS.
   ===================================================================== */
(function () {
    "use strict";

    window.__MODULES = window.__MODULES || {};

    /* Ключ, в котором лежит «отложить до». Формат:
       {"version":"1.2.0","until":<Date.now()+86400000>} */
    var SNOOZE_KEY = "synapse_update_snooze";
    var SNOOZE_MS = 86400000;      // сутки
    var TIMEOUT_MS = 6000;         // дольше ждать сервер смысла нет
    var MODAL_ID = "upd-modal";
    var CRITICAL_ID = "upd-critical";
    var STYLE_ID = "upd-style";
    var ABOUT_ID = "profile-about";
    var TOAST_MS = 2500;

    /* id кнопок вынесены: по ним кликают тесты и обработчики. */
    var BTN = {
        softDownload: "upd-btn-download",
        softTelegram: "upd-btn-telegram",
        softLater: "upd-btn-later",
        critDownload: "upd-crit-download",
        critTelegram: "upd-crit-telegram",
        aboutCheck: "upd-about-check",
        aboutVersion: "upd-about-version"
    };

    /* ---------------- МЕЛОЧИ ---------------- */

    function el(id) { return document.getElementById(id); }

    function appVersion() {
        return String(window.APP_VERSION || "").trim() || "0.0.0";
    }

    function isNative() {
        return !!window.APP_IS_NATIVE;
    }

    /* Telegram Mini App узнаём по непустой подписи, которую подставляет
       telegram-web-app.js. Проверка по user-agent здесь не нужна. */
    function inTelegram() {
        try {
            var wa = window.Telegram && window.Telegram.WebApp;
            return !!(wa && typeof wa.initData === "string" && wa.initData.length > 0);
        } catch (e) { return false; }
    }

    function esc(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    /* ---------------- ВЕРСИИ ----------------
       Строгий разбор «X.Y.Z» с необязательным префиксом v. Всё, что не
       подходит (1.0, 1.0.0-beta, мусор), считаем невалидным: лучше
       промолчать, чем показать обновление по кривому номеру. */

    function parseVersion(raw) {
        if (raw == null) return null;
        var s = String(raw).trim();
        if (!s) return null;
        s = s.replace(/^[vV]\s*/, "");
        var m = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/.exec(s);
        if (!m) return null;
        var major = parseInt(m[1], 10);
        var minor = parseInt(m[2], 10);
        var patch = parseInt(m[3], 10);
        if (!isFinite(major) || !isFinite(minor) || !isFinite(patch)) return null;
        return { major: major, minor: minor, patch: patch };
    }

    function toText(v) { return v.major + "." + v.minor + "." + v.patch; }

    /* Сравнение уже разобранных версий. Внутри decide() работаем с ними,
       чтобы не разбирать строки повторно и не путать объект со строкой. */
    function compareParsed(x, y) {
        if (!x || !y) return 0;
        if (x.major !== y.major) return x.major < y.major ? -1 : 1;
        if (x.minor !== y.minor) return x.minor < y.minor ? -1 : 1;
        if (x.patch !== y.patch) return x.patch < y.patch ? -1 : 1;
        return 0;
    }

    /* Возвращает -1 / 0 / 1. Сравниваем ЧИСЛА, а не строки: иначе
       «1.0.10» оказалось бы меньше «1.0.9». Невалидные версии — 0. */
    function compareVersions(a, b) {
        var x = (a && typeof a === "object") ? a : parseVersion(a);
        var y = (b && typeof b === "object") ? b : parseVersion(b);
        return compareParsed(x, y);
    }

    /* "none" | "soft" | "critical". Пустой latest_version или мусор в
       номерах — "none": молчим, а не пугаем пользователя. */
    function decide(currentRaw, latestRaw, minRaw) {
        var cur = parseVersion(currentRaw);
        var latest = parseVersion(latestRaw);
        if (!cur || !latest) return "none";
        if (compareParsed(cur, latest) >= 0) return "none";
        var min = parseVersion(minRaw);
        if (min && compareParsed(cur, min) < 0) return "critical";
        return "soft";
    }

    /* release_notes может прийти строкой — приводим к массиву строк. */
    function normalizeNotes(raw) {
        var out = [];
        if (raw == null) return out;
        if (Array.isArray(raw)) {
            raw.forEach(function (n) {
                var t = String(n == null ? "" : n).trim();
                if (t) out.push(t);
            });
            return out.slice(0, 12);
        }
        String(raw).split(/\r?\n/).forEach(function (n) {
            var t = n.trim();
            if (t) out.push(t);
        });
        return out.slice(0, 12);
    }

    /* Ссылки пускаем только http(s): javascript:/data: в ответе сервера
       нам не нужны. */
    function safeHttpUrl(raw) {
        var s = String(raw == null ? "" : raw).trim();
        if (!s) return "";
        return /^https?:\/\/[^\s]+$/i.test(s) ? s : "";
    }

    /* ---------------- ОТЛОЖЕННОЕ ОБНОВЛЕНИЕ ---------------- */

    function readSnooze() {
        try {
            var raw = window.localStorage && window.localStorage.getItem(SNOOZE_KEY);
            if (!raw) return null;
            var obj = JSON.parse(raw);
            if (!obj || typeof obj !== "object") return null;
            var until = parseInt(obj.until, 10);
            return { version: String(obj.version || ""), until: isFinite(until) ? until : 0 };
        } catch (e) { return null; }
    }

    function writeSnooze(version) {
        var payload = { version: String(version || ""), until: Date.now() + SNOOZE_MS };
        try {
            window.localStorage.setItem(SNOOZE_KEY, JSON.stringify(payload));
        } catch (e) { /* приватный режим — просто не запомним */ }
        return payload;
    }

    function snoozeActive(latest) {
        var s = readSnooze();
        if (!s) return false;
        if (s.version !== String(latest || "")) return false;
        return s.until > Date.now();
    }

    function clearSnooze() {
        try { window.localStorage.removeItem(SNOOZE_KEY); } catch (e) { }
    }

    /* ---------------- СЕТЬ ---------------- */

    function versionUrl() {
        return String(window.API_BASE_URL || "") + "/api/app/version";
    }

    /* Таймаут через AbortController: если сервер молчит шесть секунд —
       закрываем соединение и молчим, никаких модалок про «нет сети». */
    function fetchVersion() {
        var base = String(window.API_BASE_URL || "");
        if (!base) return Promise.resolve(null);

        var ctrl = null;
        try { ctrl = new AbortController(); } catch (e) { ctrl = null; }

        var opts = {
            method: "GET",
            credentials: "omit",
            mode: "cors",
            cache: "no-store",
            redirect: "error",
            referrerPolicy: "no-referrer"
        };
        if (ctrl) opts.signal = ctrl.signal;

        var request;
        try { request = fetch(versionUrl(), opts); }
        catch (e) { request = Promise.reject(e); }

        return withTimeout(request, ctrl).then(function (res) {
            if (!res || !res.ok) return null;
            var body;
            try { body = res.json(); } catch (e) { return null; }
            return Promise.resolve(body).then(pickInfo, function () { return null; });
        });
    }

    function withTimeout(promise, ctrl) {
        return new Promise(function (resolve) {
            var settled = false;
            var timer = setTimeout(function () {
                if (settled) return;
                settled = true;
                try { if (ctrl) ctrl.abort(); } catch (e) { }
                resolve(null);
            }, TIMEOUT_MS);
            function finish(value) {
                if (settled) return;
                settled = true;
                try { clearTimeout(timer); } catch (e) { }
                resolve(value);
            }
            Promise.resolve(promise).then(finish, function () { finish(null); });
        });
    }

    /* Приводим ответ к безопасному виду. Нет latest_version — null
       (тихо игнорируем: сервер ответил, но проверять нечего). */
    function pickInfo(data) {
        if (!data || typeof data !== "object") return null;
        var latest = String(data.latest_version == null ? "" : data.latest_version).trim();
        if (!latest) return null;
        if (!parseVersion(latest)) return null;
        return {
            latest: latest,
            min: String(data.min_supported_version == null ? "" : data.min_supported_version).trim(),
            notes: normalizeNotes(data.release_notes),
            apkUrl: safeHttpUrl(data.apk_url),
            botUrl: safeHttpUrl(data.bot_apk_url)
        };
    }

    /* ---------------- ТОСТ ----------------
       В index.html есть showToast() и узел #toast — переиспользуем его,
       а не заводим второй механизм. Если глобальной функции нет (модуль
       подняли в отрыве от страницы), делаем ровно то же самое руками. */
    function toast(msg) {
        if (typeof window.showToast === "function") {
            try { window.showToast(msg); return; } catch (e) { }
        }
        var node = el("toast");
        if (!node) {
            if (!document.body) return;
            node = document.createElement("div");
            node.id = "toast";
            node.className = "toast";
            document.body.appendChild(node);
        }
        node.innerText = msg;
        node.classList.add("show");
        try { clearTimeout(window.__updToastTimer); } catch (e) { }
        window.__updToastTimer = setTimeout(function () {
            node.classList.remove("show");
        }, TOAST_MS);
    }

    function openLink(url) {
        var safe = safeHttpUrl(url);
        if (!safe) return false;
        try {
            var win = window.open(safe, "_blank");
            /* В нативном WebView window.open уходит в системный браузер.
               Если его заблокировали — идём тем же адресом сами. */
            if (!win) window.location.href = safe;
        } catch (e) {
            try { window.location.href = safe; } catch (e2) { }
        }
        return true;
    }

    /* ---------------- СТИЛИ ----------------
       Инжектим из JS, чтобы не раздувать index.html и не зависеть от
       порядка загрузки стилей. Тёмная карточка в духе остальных панелей. */
    var CSS = [
        '.upd-back{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;',
        'padding:18px;background:rgba(6,6,8,.78);backdrop-filter:blur(2px);}',
        '.upd-back.soft{z-index:15000;}',
        '.upd-back.critical{z-index:16000;background:#0a0a0c;align-items:stretch;padding:0;}',
        '.upd-card{width:100%;max-width:420px;background:#161616;border:1px solid #3a3a3a;border-radius:14px;',
        'padding:18px;color:#e8e8e8;font:inherit;max-height:86vh;overflow:auto;}',
        /* критический экран — не карточка, а весь экран: контент держим по
           центру, кнопки сразу под текстом, без пустоты до низа. */
        '.upd-back.critical .upd-card{max-width:520px;width:auto;max-height:100%;height:auto;border:0;',
        'border-radius:0;padding:24px;margin:auto;display:flex;flex-direction:column;gap:16px;',
        'justify-content:center;overflow:auto;}',
        '.upd-back.critical .upd-body{flex:0 0 auto;}',
        '.upd-kicker{font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#8f8f8f;}',
        '.upd-title{margin-top:8px;font-size:17px;font-weight:700;color:var(--amber-bright,#f5dfb0);line-height:1.3;}',
        '.upd-sub{margin-top:4px;font-size:11px;color:#a5a5a5;}',
        '.upd-body{flex:1;min-height:0;}',
        '.upd-notes{margin:14px 0 0;padding-left:18px;font-size:12px;line-height:1.55;color:#d6d6d6;}',
        '.upd-notes li{margin-bottom:6px;}',
        '.upd-empty{font-size:12px;color:#9a9a9a;margin-top:14px;}',
        '.upd-actions{display:flex;flex-direction:column;gap:8px;margin-top:16px;}',
        '.upd-btn{display:block;width:100%;padding:12px 14px;background:#1f1f1f;color:#ededed;',
        'border:1px solid #3a3a3a;border-radius:10px;font:inherit;font-size:13px;cursor:pointer;}',
        '.upd-btn:active{transform:translateY(1px);}',
        '.upd-btn-primary{background:var(--amber,#e2be7d);border-color:var(--amber,#e2be7d);',
        'color:#0b0b0d;font-weight:700;}',
        '.upd-btn-ghost{background:transparent;color:#9a9a9a;border-color:#2c2c2c;}',
        '.upd-back.critical .upd-actions{flex-direction:row;flex-wrap:wrap;}',
        '.upd-back.critical .upd-btn{flex:1 1 180px;width:auto;padding:14px;}',
        '.upd-foot{margin-top:12px;font-size:10px;color:#7d7d7d;line-height:1.4;}',
        /* панель «О приложении» в профиле */
        '.upd-about-row{display:flex;align-items:center;justify-content:space-between;gap:12px;}',
        '.upd-about-ver{font-size:12px;color:var(--amber,#e2be7d);letter-spacing:.04em;}',
        '.upd-about-hint{font-size:10px;color:var(--ash,#8f8f8f);margin-top:6px;line-height:1.4;}'
    ].join("");

    function ensureStyles() {
        if (document.getElementById(STYLE_ID)) return;
        if (!document.head) return;
        var style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = CSS;
        document.head.appendChild(style);
    }

    /* ---------------- ЭКРАНЫ ---------------- */

    function notesHtml(notes) {
        if (!notes || !notes.length) {
            return '<div class="upd-empty">Что нового — без подробностей. Ставьте и проверяйте.</div>';
        }
        return '<ul class="upd-notes">' + notes.map(function (n) {
            return "<li>" + esc(n) + "</li>";
        }).join("") + "</ul>";
    }

    function downloadButtons(prefix, info, crit) {
        var parts = [];
        if (info.apkUrl) {
            parts.push('<button type="button" class="upd-btn upd-btn-primary" id="' +
                prefix + '-download">Скачать обновление</button>');
        }
        if (info.botUrl) {
            parts.push('<button type="button" class="upd-btn" id="' +
                prefix + '-telegram">Скачать через Telegram</button>');
        }
        if (!crit) {
            parts.push('<button type="button" class="upd-btn upd-btn-ghost" id="' +
                prefix + '-later">Позже</button>');
        }
        return parts.join("");
    }

    function lockScroll(on) {
        if (!document.body) return;
        document.body.style.overflow = on ? "hidden" : "";
    }

    function closeAll() {
        [MODAL_ID, CRITICAL_ID].forEach(function (id) {
            var node = el(id);
            if (node && node.parentNode) node.parentNode.removeChild(node);
        });
        lockScroll(false);
    }

    function buildLayer(id, crit, info) {
        var back = document.createElement("div");
        back.id = id;
        back.className = "upd-back " + (crit ? "critical" : "soft");

        var notes = info.notes && info.notes.length
            ? notesHtml(info.notes)
            : '<div class="upd-empty">Список изменений пуст. Обновление ставится как обычно.</div>';

        var title = crit
            ? "Обновление обязательно"
            : "Доступна новая версия " + esc(info.latest);
        var sub = crit
            ? "Эта сборка " + esc(appVersion()) + " больше не поддерживается. Обновитесь, чтобы продолжить."
            : "Сейчас у вас " + esc(appVersion()) + ". Последняя — " + esc(info.latest) + ".";

        var prefix = crit ? "upd-crit" : "upd-btn";

        back.innerHTML =
            '<div class="upd-card" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
                '<div class="upd-kicker">SYNAPSE // ОБНОВЛЕНИЕ</div>' +
                '<div class="upd-title">' + title + '</div>' +
                '<div class="upd-sub">' + sub + '</div>' +
                '<div class="upd-body">' + notes + '</div>' +
                '<div class="upd-actions">' + downloadButtons(prefix, info, crit) + '</div>' +
                (crit
                    ? '<div class="upd-foot">Без обновления приложение не откроется. Скачайте APK и поставьте поверх старой версии — данные останутся.</div>'
                    : '<div class="upd-foot">Обновиться можно и позже: «Позже» прячет это напоминание на сутки.</div>') +
            '</div>';

        return back;
    }

    function showSoft(info) {
        closeAll();
        ensureStyles();
        var layer = buildLayer(MODAL_ID, false, info);
        document.body.appendChild(layer);
        lockScroll(true);

        bind(BTN.softDownload, function () { openLink(info.apkUrl); });
        bind(BTN.softTelegram, function () { openLink(info.botUrl); });
        bind(BTN.softLater, function () {
            writeSnooze(info.latest);
            closeAll();
            toast("Напомню о " + info.latest + " завтра");
        });
        layer.addEventListener("click", function (e) {
            if (e.target === layer) closeAll();
        });
        return true;
    }

    function showCritical(info) {
        closeAll();
        ensureStyles();
        var layer = buildLayer(CRITICAL_ID, true, info);
        document.body.appendChild(layer);
        lockScroll(true);

        bind(BTN.critDownload, function () { openLink(info.apkUrl); });
        bind(BTN.critTelegram, function () { openLink(info.botUrl); });
        /* Кнопки «Позже» здесь нет намеренно: критическое обновление
           нельзя отложить. Слой перекрывает и док-бар. */
        return true;
    }

    function bind(id, fn) {
        var node = el(id);
        if (!node) return;
        node.addEventListener("click", function (e) {
            e.preventDefault();
            fn();
        });
    }

    /* ---------------- ПАНЕЛЬ «О ПРИЛОЖЕНИИ» ---------------- */

    function aboutHtml() {
        return '' +
            '<div class="micro-row">' +
                '<span>О ПРИЛОЖЕНИИ</span>' +
                '<span style="color:var(--amber);">SYNAPSE</span>' +
            '</div>' +
            '<div class="upd-about-row">' +
                '<span class="upd-about-ver" id="' + BTN.aboutVersion + '">' +
                    esc(window.APP_VERSION_LABEL || ("Версия " + appVersion())) +
                '</span>' +
                '<button type="button" class="t-btn" id="' + BTN.aboutCheck + '" ' +
                    'style="width:auto;">Проверить обновления</button>' +
            '</div>' +
            '<div class="upd-about-hint">Проверка обновлений работает в приложении на Android. ' +
                'В Telegram и в браузере обновлять нечего — там всегда свежая версия.</div>';
    }

    /* Панель живёт в конце #view-profile. renderProfile() трогает только
       свои узлы (#prof-name, #skills-list, #sub-*), поэтому наша панель
       переживает перерисовку профиля. Функция идемпотентна. */
    function ensureAbout() {
        ensureStyles();
        var host = el("view-profile");
        if (!host) return null;
        var panel = document.getElementById(ABOUT_ID);
        if (!panel) {
            panel = document.createElement("div");
            panel.className = "t-panel";
            panel.id = ABOUT_ID;
            panel.innerHTML = aboutHtml();
            host.appendChild(panel);
        }
        var ver = el(BTN.aboutVersion);
        if (ver) ver.textContent = window.APP_VERSION_LABEL || ("Версия " + appVersion());
        var btn = el(BTN.aboutCheck);
        if (btn && !btn.__updBound) {
            btn.__updBound = true;
            btn.addEventListener("click", function (e) {
                if (e && e.preventDefault) e.preventDefault();
                checkNow();
            });
        }
        return panel;
    }

    /* ---------------- ПРОВЕРКА ---------------- */

    /* manual=true — нажали кнопку: показываем результат даже когда всё
       хорошо и игнорируем «Позже». Иначе — тихий фоновый режим. */
    function check(manual) {
        var base = String(window.API_BASE_URL || "");
        if (!base) return Promise.resolve(manual ? "offline" : "off");
        return fetchVersion().then(function (info) {
            if (!info) return manual ? "offline" : "off";
            var branch = decide(appVersion(), info.latest, info.min);
            if (branch === "none") return "none";
            if (branch === "critical") { showCritical(info); return "critical"; }
            if (!manual && snoozeActive(info.latest)) return "snoozed";
            showSoft(info);
            return "soft";
        }, function () {
            return manual ? "offline" : "off";
        });
    }

    function checkNow() {
        /* В Telegram и браузере обновлять нечего: страница всегда грузится
           с сервера. Раньше здесь всё равно шёл запрос и человек видел
           «у вас актуальная версия» или «не получилось проверить», хотя
           проверять было нечего. Говорим как есть. */
        if (!isNative()) {
            toast(inTelegram()
                ? "В Telegram обновления не нужны — приложение всегда открывается свежим."
                : "В браузере обновления не нужны — страница всегда свежая.");
            return Promise.resolve("web");
        }
        return check(true).then(function (result) {
            if (result === "none") toast("У вас актуальная версия " + appVersion());
            else if (result === "offline") toast("Сервер версий не ответил. Попробуй ещё раз через минуту.");
            else if (result === "off") toast("Адрес сервера не задан");
            return result;
        });
    }

    /* Всегда возвращает промис: на нём висят тесты и внешние вызовы. */
    function init() {
        ensureStyles();
        ensureAbout();
        /* В Telegram и в браузере проверка не нужна и не должна шуметь
           запросами: там обновляется не APK, а страница. */
        if (!isNative()) return Promise.resolve("off");
        if (inTelegram()) return Promise.resolve("telegram");
        return check(false);
    }

    /* ---------------- ПУБЛИЧНЫЙ ИНТЕРФЕЙС ---------------- */

    window.UpdateCheckModule = {
        /* Зовётся из renderAll(): только поддерживает панель в профиле,
           никаких модалок по перерисовке. */
        render: function () { ensureAbout(); },
        init: init,
        checkNow: checkNow,
        close: closeAll,
        /* Точки для автотеста (tests/update_check_test.html). */
        __test: {
            parseVersion: parseVersion,
            compareVersions: compareVersions,
            decide: decide,
            normalizeNotes: normalizeNotes,
            safeHttpUrl: safeHttpUrl,
            toText: toText,
            readSnooze: readSnooze,
            writeSnooze: writeSnooze,
            clearSnooze: clearSnooze,
            snoozeActive: snoozeActive,
            versionUrl: versionUrl,
            toastText: function () {
                var node = el("toast");
                return node ? String(node.innerText || node.textContent || "") : "";
            },
            SNOOZE_KEY: SNOOZE_KEY,
            SNOOZE_MS: SNOOZE_MS
        }
    };

    /* Автозапуск. В тестовой странице его выключают флагом, чтобы сами
       тесты управляли стабами (Telegram, fetch) до первого запроса. */
    if (!window.__UPDATE_CHECK_NO_AUTOINIT) {
        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", function () { init(); });
        } else {
            init();
        }
    }

    window.__MODULES["update_check"] = true;
})();
