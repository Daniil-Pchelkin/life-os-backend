/* ============================================================================
   ЛЮДИ — друзья, заявки, поиск, чат и шеринг результатов
   ----------------------------------------------------------------------------
   Один самодостаточный модуль: экран «Друзья» с тремя вкладками, личный чат
   1-на-1 и отправка карточек результатов. Данные — remote-first через
   window.apiFetch (/social/...), без собственного localStorage: друзья и
   переписка живут на сервере и общие для всех устройств.

   Контракт модуля как у соседей: IIFE, флаг window.__FRIENDS_INIT,
   window.__MODULES["friends"] = true и window.friendsModule.render().
   Разметка index.html и стили других экранов не меняются: всё внутри
   #view-friends, классы с префиксом fr-.
   ========================================================================== */
(function () {
    "use strict";

    if (window.__FRIENDS_INIT) return;
    window.__FRIENDS_INIT = true;
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["friends"] = true;

    var POLL_MS = 5000;
    var MAX_TEXT = 2000;
    var KIND_GLYPH = { streak: "▲", course: "▤", achievement: "✦", stat: "◆" };
    var KIND_LABEL = {
        streak: "СЕРИЯ",
        course: "КУРС",
        achievement: "ДОСТИЖЕНИЕ",
        stat: "ПРОГРЕСС"
    };

    var S = {
        tab: "friends",
        friends: [],
        friendsLoaded: false,
        friendsLoading: false,
        friendsAttempted: false,
        friendsError: "",
        requests: { incoming: [], outgoing: [] },
        requestsLoaded: false,
        requestsLoading: false,
        requestsAttempted: false,
        requestsError: "",
        search: { q: "", results: null, searched: false, loading: false, error: "" },
        chat: {
            user: null,
            messages: [],
            lastId: 0,
            loading: false,
            sending: false,
            error: "",
            token: 0,
            built: false
        },
        share: { open: false, friendId: 0, cardKey: "", sending: false, error: "" },
        pollTimer: null,
        pollBusy: false
    };

    var shellReady = false;
    var clickWired = false;
    var chatSeq = 0;

    /* ------------------------------------------------------------- helpers -- */

    function host() {
        return document.getElementById("view-friends");
    }

    function isActive() {
        var h = host();
        if (!h || !h.classList) return false;
        return h.classList.contains("active");
    }

    function esc(value) {
        return String(value == null ? "" : value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function num(value) {
        var n = Number(value);
        return isFinite(n) ? n : 0;
    }

    function userName(user) {
        if (!user) return "Друг";
        if (user.username) return "@" + String(user.username).replace(/^@+/, "");
        return "ID " + String(user.telegram_id == null ? "—" : user.telegram_id);
    }

    function avatarLetter(user) {
        var raw = user && user.username ? String(user.username).replace(/^@+/, "") : "";
        if (raw) return raw.charAt(0).toUpperCase();
        var id = user && user.telegram_id != null ? String(user.telegram_id) : "";
        return id ? id.charAt(0) : "?";
    }

    function parseDate(value) {
        if (!value) return null;
        var d = new Date(value);
        return isNaN(d.getTime()) ? null : d;
    }

    function pad2(n) {
        return (n < 10 ? "0" : "") + n;
    }

    function fmtTime(value) {
        var d = parseDate(value);
        if (!d) return "";
        return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    }

    function dayKey(value) {
        var d = parseDate(value);
        if (!d) return "";
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    function dayLabel(value) {
        var d = parseDate(value);
        if (!d) return "";
        var now = new Date();
        var today = dayKey(now);
        var key = dayKey(d);
        if (key === today) return "Сегодня";
        var y = new Date(now.getTime() - 86400000);
        if (key === dayKey(y)) return "Вчера";
        var months = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
        return d.getDate() + " " + months[d.getMonth()];
    }

    function plural(n, one, few, many) {
        var abs = Math.abs(num(n)) % 100;
        var last = abs % 10;
        if (abs > 10 && abs < 20) return many;
        if (last === 1) return one;
        if (last >= 2 && last <= 4) return few;
        return many;
    }

    function relTime(value) {        var d = parseDate(value);
        if (!d) return "";
        var diff = Date.now() - d.getTime();
        if (diff < 60000) return "сейчас";
        if (diff < 3600000) return Math.floor(diff / 60000) + " мин";
        if (diff < 86400000) return Math.floor(diff / 3600000) + " ч";
        if (diff < 172800000) return "вчера";
        var now = new Date();
        if (d.getFullYear() === now.getFullYear()) {
            var months = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
            return d.getDate() + " " + months[d.getMonth()];
        }
        return pad2(d.getDate()) + "." + pad2(d.getMonth() + 1) + "." + String(d.getFullYear()).slice(2);
    }

    /* ------------------------------------------------------------------ api -- */

    function api(path, options) {
        if (typeof window.apiFetch !== "function") {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "no_api" });
        }
        var p;
        try {
            p = window.apiFetch(path, options || {});
        } catch (e) {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "network" });
        }
        return Promise.resolve(p).then(function (res) {
            return res || { ok: false, status: 0, data: null, reason: "network" };
        }).catch(function () {
            return { ok: false, status: 0, data: null, reason: "network" };
        });
    }

    function humanError(res) {
        var status = res && res.status ? Number(res.status) : 0;
        var detail = res && res.data && typeof res.data.detail === "string" ? res.data.detail : "";
        if (status === 401) return "Нужно снова войти в приложение — сессия истекла.";
        if (status === 403) return detail || "Это не ваш друг. Сначала примите заявку.";
        if (status === 404) return detail || "Пользователь не найден.";
        if (status === 429) return "Слишком часто. Секунду — и попробуйте ещё раз.";
        if (status === 503 || status === 0) return "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.";
        return detail || "Не получилось. Попробуйте ещё раз.";
    }

    /* ---------------------------------------------------------------- иконки -- */

    function ico(name) {
        switch (name) {
            case "search":
                return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10.5" cy="10.5" r="6.2"/><path d="M15.2 15.2 20 20"/></svg>';
            case "plus":
                return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>';
            case "send":
                return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4.5 12 20 4.5 15.5 20l-3.4-6.1L4.5 12Z"/></svg>';
            case "back":
                return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.5 5 7.5 12l7 7"/></svg>';
            case "people":
                return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="9" cy="8.4" r="3.3"/><path d="M3.4 19.6c.5-3.3 2.8-5.2 5.6-5.2s5.1 1.9 5.6 5.2"/><path d="M15.4 5.6a3 3 0 0 1 0 5.7M16.8 14.6c2.2.3 3.6 2 3.9 4.4"/></svg>';
            case "chat":
                return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 5.5h16v10H9.5L4.8 19V5.5Z"/><path d="M8 9.5h8M8 12.2h5"/></svg>';
            case "close":
                return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 6 12 12M18 6 6 18"/></svg>';
            case "card":
                return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.5" y="5.5" width="17" height="13" rx="1"/><path d="M7.5 10h6M7.5 13.5h4"/><circle cx="17" cy="15" r="1.4"/></svg>';
            default:
                return "";
        }
    }

    /* ----------------------------------------------------------- карточки -- */

    function cardIcon(card) {
        var kind = card && card.kind ? card.kind : "achievement";
        return KIND_GLYPH[kind] || "✦";
    }

    function cardHtml(card) {
        if (!card || typeof card !== "object") return "";
        var kind = KIND_LABEL[card.kind] ? card.kind : "achievement";
        var title = card.title ? String(card.title) : "Результат";
        var subtitle = card.subtitle ? String(card.subtitle) : "";
        var value = card.value ? String(card.value) : "";
        var caption = card.caption ? String(card.caption) : "";
        var glyph = card.icon ? String(card.icon).slice(0, 4) : cardIcon(card);
        var html = '<div class="fr-card">';
        html += '<div class="fr-card-top"><span>' + esc(KIND_LABEL[kind]) + "</span>";
        html += '<span class="fr-card-ico">' + esc(glyph) + "</span></div>";
        if (value) html += '<div class="fr-card-value">' + esc(value) + "</div>";
        html += '<div class="fr-card-title">' + esc(title) + "</div>";
        if (subtitle) html += '<div class="fr-card-sub">' + esc(subtitle) + "</div>";
        html += '<div class="fr-card-foot"><span>SYNAPSE</span><span>' + (caption ? esc(caption) : "личный прогресс") + "</span></div>";
        html += "</div>";
        return html;
    }

    /* Карточки, которыми можно поделиться. Собираем из state мягко: любые
       поля могут отсутствовать, экран не должен падать из-за этого. */
    function buildShareCards() {
        var st = window.state || {};
        var cards = [];

        var streak = num(st.streak);
        cards.push({
            key: "streak",
            card: {
                kind: "streak",
                title: "Серия дней подряд",
                value: streak > 0 ? streak + " " + (streak === 1 ? "день" : (streak < 5 ? "дня" : "дней")) : "старт",
                subtitle: streak > 0 ? "Держу ритм каждый день" : "Сегодня начинаю серию",
                caption: "дисциплина",
                icon: "▲"
            }
        });

        var xp = 0;
        var stats = st.stats || {};
        ["mind", "body", "inner_state", "connections", "career"].forEach(function (key) {
            if (stats[key]) xp += num(stats[key].xp);
        });
        cards.push({
            key: "xp",
            card: {
                kind: "stat",
                title: "Опыт за путь",
                value: xp > 0 ? xp + " XP" : "0 XP",
                subtitle: "Сумма по всем столпам роста",
                caption: "прогресс",
                icon: "◆"
            }
        });

        var done = [];
        if (Array.isArray(st.completedCourses)) done = st.completedCourses;
        var total = Array.isArray(window.COURSES) ? window.COURSES.length : num(st.coursesTotal);
        cards.push({
            key: "courses",
            card: {
                kind: "course",
                title: "Пройдено курсов",
                value: done.length + (total > 0 ? " / " + total : ""),
                subtitle: done.length > 0 ? "Курсы закрыты тестами" : "Первый курс уже открыт",
                caption: "обучение",
                icon: "▤"
            }
        });

        var ach = Array.isArray(st.achievements) ? st.achievements : [];
        var last = ach.length ? ach[ach.length - 1] : null;
        var lastTitle = "";
        if (typeof last === "string") lastTitle = last;
        else if (last && typeof last === "object") lastTitle = last.title || last.name || "";
        cards.push({
            key: "achievement",
            card: {
                kind: "achievement",
                title: lastTitle || "Достижения",
                value: ach.length + " " + plural(ach.length, "знак", "знака", "знаков"),
                subtitle: lastTitle ? "Последнее, что получилось" : "Собираю victories по пути",
                caption: "победы",
                icon: "✦"
            }
        });

        return cards;
    }

    /* ------------------------------------------------------------- каркас -- */

    function ensureShell() {
        var h = host();
        if (!h) return false;
        if (shellReady && h.querySelector(".fr")) return true;

        h.innerHTML =
            '<div class="fr">' +
                '<header class="fr-head">' +
                    '<div class="fr-kicker">Люди · связи</div>' +
                    '<div class="fr-title-row">' +
                        '<h1 class="fr-title">Друзья</h1>' +
                        '<div class="fr-head-actions">' +
                            '<button type="button" class="fr-share" data-act="share">' + ico("card") + '<span>Поделиться</span></button>' +
                        "</div>" +
                    "</div>" +
                    '<p class="fr-sub">Личные сообщения и результаты — только для своих. Найдите человека по нику, отправьте заявку и делитесь тем, что получилось.</p>' +
                    '<div class="fr-stats" id="fr-stats"></div>' +
                "</header>" +
                '<div class="fr-tabs" role="tablist" aria-label="Разделы друзей" id="fr-tabs">' +
                    '<button type="button" class="fr-tab" role="tab" data-act="tab" data-tab="friends" aria-selected="true">Друзья</button>' +
                    '<button type="button" class="fr-tab" role="tab" data-act="tab" data-tab="requests" aria-selected="false">Заявки</button>' +
                    '<button type="button" class="fr-tab" role="tab" data-act="tab" data-tab="search" aria-selected="false">Поиск</button>' +
                "</div>" +
                '<div class="fr-body" id="fr-body"></div>' +
                '<div class="fr-chat is-hidden" id="fr-chat"></div>' +
                '<div class="fr-modal is-hidden" id="fr-modal" role="dialog" aria-modal="true"></div>' +
            "</div>";

        shellReady = true;
        if (!clickWired) {
            clickWired = true;
            h.addEventListener("click", onClick);
            h.addEventListener("keydown", onKeydown);
            h.addEventListener("input", onInput);
            document.addEventListener("keydown", onDocKeydown);
            document.addEventListener("visibilitychange", onVisibility);
        }
        return true;
    }

    function bodyEl() { return document.getElementById("fr-body"); }
    function chatEl() { return document.getElementById("fr-chat"); }
    function modalEl() { return document.getElementById("fr-modal"); }
    function tabsEl() { return document.getElementById("fr-tabs"); }

    function renderStats() {
        var el = document.getElementById("fr-stats");
        if (!el) return;
        var unread = 0;
        S.friends.forEach(function (f) { unread += num(f.unread); });
        var pending = S.requests.incoming.length;
        var friendsLabel = S.friendsLoaded ? String(S.friends.length) : "—";
        var unreadLabel = S.friendsLoaded ? String(unread) : "—";
        var pendingLabel = S.requestsLoaded ? String(pending) : "—";
        el.innerHTML =
            "<span><b>" + esc(friendsLabel) + "</b>" + plural(S.friends.length, "друг", "друга", "друзей") + "</span>" +
            "<span" + (unread > 0 ? ' class="is-live"' : "") + "><b>" + esc(unreadLabel) + "</b>" + plural(unread, "непрочитанное", "непрочитанных", "непрочитанных") + "</span>" +
            "<span><b>" + esc(pendingLabel) + "</b>" + plural(pending, "заявка", "заявки", "заявок") + "</span>";
    }

    function renderTabs() {
        var el = tabsEl();
        if (!el) return;
        var tabs = el.querySelectorAll("[data-act='tab']");
        for (var i = 0; i < tabs.length; i++) {
            var name = tabs[i].getAttribute("data-tab");
            var selected = name === S.tab;
            tabs[i].setAttribute("aria-selected", selected ? "true" : "false");
            var count = "";
            if (name === "requests" && S.requests.incoming.length > 0) {
                count = '<span class="fr-tab-count">' + S.requests.incoming.length + "</span>";
            } else if (name === "friends" && S.friendsLoaded) {
                var unread = 0;
                S.friends.forEach(function (f) { unread += num(f.unread); });
                if (unread > 0) count = '<span class="fr-tab-count">' + unread + "</span>";
            }
            tabs[i].innerHTML = (name === "friends" ? "Друзья" : name === "requests" ? "Заявки" : "Поиск") + count;
        }
    }

    function showChatMode(open) {
        var b = bodyEl();
        var t = tabsEl();
        var c = chatEl();
        if (b) b.style.display = open ? "none" : "";
        if (t) t.style.display = open ? "none" : "";
        if (c) c.classList.toggle("is-hidden", !open);
    }

    /* ---------------------------------------------------------- отрисовка -- */

    function render() {
        if (!isActive()) { stopPolling(); return; }
        if (!ensureShell()) return;

        renderStats();
        renderTabs();

        if (S.chat.user) {
            showChatMode(true);
            paintChat();
            if (!S.chat.built) {
                buildChat();
                S.chat.built = true;
                loadMessages(false);
                startPolling();
            }
            return;
        }

        showChatMode(false);
        paintPanel();
        maybeLoad();
    }

    function maybeLoad() {
        if (!S.friendsLoaded && !S.friendsLoading && !S.friendsAttempted) loadFriends(false);
        if (!S.requestsLoaded && !S.requestsLoading && !S.requestsAttempted) loadRequests(false);
    }

    function paintPanel() {
        var el = bodyEl();
        if (!el) return;
        var active = document.activeElement;
        if (active && el.contains(active) && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) return;

        if (S.tab === "friends") el.innerHTML = friendsHtml();
        else if (S.tab === "requests") el.innerHTML = requestsHtml();
        else el.innerHTML = searchHtml();
    }

    function errorHtml(text) {
        if (!text) return "";
        return '<div class="fr-error"><span>!</span><span>' + esc(text) + "</span></div>";
    }

    function skeletonHtml(rows) {
        var html = '<div class="fr-skeleton">';
        for (var i = 0; i < rows; i++) html += '<div class="fr-skel"></div>';
        return html + "</div>";
    }

    function emptyHtml(icon, title, text, action) {
        return '<div class="fr-empty">' +
            '<span class="fr-empty-ico">' + ico(icon) + "</span>" +
            "<b>" + esc(title) + "</b>" +
            "<p>" + esc(text) + "</p>" +
            (action || "") +
            "</div>";
    }

    function friendsHtml() {
        if (S.friendsLoading && !S.friendsLoaded) return skeletonHtml(4);
        var html = errorHtml(S.friendsError);
        if (!S.friendsLoaded) {
            if (S.friendsError) {
                return html + emptyHtml("people", "Не удалось загрузить", "Друзья живут на сервере — попробуйте ещё раз.", '<button type="button" class="fr-btn is-primary" data-act="retry-friends">Повторить</button>');
            }
            return skeletonHtml(3);
        }
        if (!S.friends.length) {
            return html + emptyHtml(
                "people",
                "Пока никого рядом",
                "Найдите друга по нику или Telegram ID — заявка появится на вкладке «Заявки».",
                '<button type="button" class="fr-btn is-primary" data-act="tab" data-tab="search">Найти друга</button>'
            );
        }
        html += '<div class="fr-section-head">' + S.friends.length + " " + plural(S.friends.length, "друг", "друга", "друзей") + "</div>";
        html += '<div class="fr-list">';
        S.friends.forEach(function (f) {
            var last = f.last_message;
            var preview;
            if (last && last.card) {
                preview = '<span class="is-card">Карточка · ' + esc(last.card.title || "результат") + "</span>";
            } else if (last && last.text) {
                var mineLast;
                if (window.state && window.state.telegram_id != null) mineLast = num(last.from_id) === num(window.state.telegram_id);
                else mineLast = num(last.from_id) !== num(f.telegram_id);
                preview = esc((mineLast ? "Вы: " : "") + last.text);
            } else {
                preview = '<span class="is-empty">Пока без сообщений</span>';
            }
            var unread = num(f.unread);
            html += '<button type="button" class="fr-row" data-act="chat" data-id="' + esc(f.telegram_id) + '" data-username="' + esc(f.username || "") + '">' +
                '<span class="fr-avatar">' + esc(avatarLetter(f)) + "</span>" +
                '<span class="fr-row-main">' +
                    '<span class="fr-row-name"><b>' + esc(userName(f)) + "</b>" + (f.username ? "<span>ID " + esc(f.telegram_id) + "</span>" : "") + "</span>" +
                    '<span class="fr-row-preview">' + preview + "</span>" +
                "</span>" +
                '<span class="fr-row-side">' +
                    (last && last.created_at ? '<span class="fr-row-time">' + esc(relTime(last.created_at)) + "</span>" : "") +
                    (unread > 0 ? '<span class="fr-badge">' + (unread > 99 ? "99+" : unread) + "</span>" : "") +
                "</span>" +
            "</button>";
        });
        html += "</div>";
        return html;
    }

    function requestsHtml() {
        if (S.requestsLoading && !S.requestsLoaded) return skeletonHtml(3);
        var html = errorHtml(S.requestsError);
        if (!S.requestsLoaded) {
            if (S.requestsError) {
                return html + emptyHtml("people", "Не удалось загрузить", "Заявки приходят с сервера — попробуйте ещё раз.", '<button type="button" class="fr-btn is-primary" data-act="retry-requests">Повторить</button>');
            }
            return skeletonHtml(3);
        }

        var inc = S.requests.incoming || [];
        var out = S.requests.outgoing || [];

        html += '<div class="fr-section-head">Хотят добавить</div>';
        if (!inc.length) {
            html += emptyHtml("people", "Новых заявок нет", "Когда кто-то захочет добавить вас, заявка появится здесь.");
        } else {
            inc.forEach(function (r) {
                html += '<div class="fr-request">' +
                    '<span class="fr-avatar">' + esc(avatarLetter(r)) + "</span>" +
                    '<span class="fr-row-main">' +
                        '<span class="fr-row-name"><b>' + esc(userName(r)) + "</b></span>" +
                        '<span class="fr-row-preview">' + (r.created_at ? "заявка · " + esc(relTime(r.created_at)) : "хочет добавить вас") + "</span>" +
                    "</span>" +
                    '<span class="fr-request-actions">' +
                        '<button type="button" class="fr-btn is-primary is-sm" data-act="accept" data-id="' + esc(r.telegram_id) + '">Принять</button>' +
                        '<button type="button" class="fr-btn is-quiet is-sm" data-act="decline" data-id="' + esc(r.telegram_id) + '">Отклонить</button>' +
                    "</span>" +
                "</div>";
            });
        }

        html += '<div class="fr-section-head" style="margin-top:16px">Отправленные</div>';
        if (!out.length) {
            html += '<p class="fr-hint">Вы пока никого не добавляли. Найдите человека на вкладке «Поиск».</p>';
        } else {
            out.forEach(function (r) {
                html += '<div class="fr-request">' +
                    '<span class="fr-avatar">' + esc(avatarLetter(r)) + "</span>" +
                    '<span class="fr-row-main">' +
                        '<span class="fr-row-name"><b>' + esc(userName(r)) + "</b></span>" +
                        '<span class="fr-row-preview">ждём ответа' + (r.created_at ? " · " + esc(relTime(r.created_at)) : "") + "</span>" +
                    "</span>" +
                    '<span class="fr-request-actions"><span class="fr-tag is-wait">отправлена</span></span>' +
                "</div>";
            });
        }
        return html;
    }

    function searchHtml() {
        var s = S.search;
        var value = s.q ? String(s.q).replace(/"/g, "&quot;") : "";
        var html = '<div class="fr-search">' +
            '<input class="fr-input" id="fr-search-input" type="text" inputmode="search" autocomplete="off" spellcheck="false"' +
            ' placeholder="@username или ID" value="' + value + '" aria-label="Поиск человека">' +
            '<button type="button" class="fr-btn is-primary" data-act="search">' + ico("search") + "<span>Найти</span></button>" +
        "</div>";
        html += '<p class="fr-hint">Ник — как в Telegram, без ошибок. ID — число из профиля. Видно только имя, ник и статус заявки: чужие данные не показываем.</p>';
        html += errorHtml(s.error);

        if (s.loading) return html + skeletonHtml(3);
        if (!s.searched) {
            return html + emptyHtml("search", "Найдите человека", "Введите @ник или числовой ID. Можно добавить в друзья или сразу написать, если вы уже друзья.");
        }
        if (!s.results || !s.results.length) {
            return html + emptyHtml("search", "Никого не нашли", "Проверьте написание ника. Поиск идёт по точному ID или началу ника.");
        }
        html += '<div class="fr-section-head">Найдено · ' + s.results.length + "</div>";
        s.results.forEach(function (u) {
            var relation = u.relation || "none";
            var actions = "";
            if (relation === "friends") {
                actions = '<span class="fr-tag is-friend">в друзьях</span>';
                actions += '<button type="button" class="fr-btn is-sm" data-act="chat" data-id="' + esc(u.telegram_id) + '" data-username="' + esc(u.username || "") + '">Написать</button>';
            } else if (relation === "outgoing") {
                actions = '<span class="fr-tag is-wait">заявка</span><button type="button" class="fr-btn is-sm" disabled>Добавить</button>';
            } else if (relation === "incoming") {
                actions = '<span class="fr-tag is-wait">вас зовут</span>' +
                    '<button type="button" class="fr-btn is-primary is-sm" data-act="accept" data-id="' + esc(u.telegram_id) + '">Принять</button>';
            } else {
                actions = '<button type="button" class="fr-btn is-primary is-sm" data-act="add" data-id="' + esc(u.telegram_id) + '" data-username="' + esc(u.username || "") + '">Добавить</button>' +
                    '<button type="button" class="fr-btn is-sm" disabled title="Сначала добавьте в друзья">Написать</button>';
            }
            html += '<div class="fr-result">' +
                '<span class="fr-avatar">' + esc(avatarLetter(u)) + "</span>" +
                '<span class="fr-row-main">' +
                    '<span class="fr-row-name"><b>' + esc(userName(u)) + "</b>" +
                    (u.username ? "<span>ID " + esc(u.telegram_id) + "</span>" : "") + "</span>" +
                    '<span class="fr-row-preview">' + (u.username ? "профиль Synapse" : "профиль без ника") + "</span>" +
                "</span>" +
                '<span class="fr-result-actions">' + actions + "</span>" +
            "</div>";
        });
        return html;
    }

    /* -------------------------------------------------------------- чат dom -- */

    function chatUserFrom(id, username) {
        return { telegram_id: num(id), username: username || "" };
    }

    function findFriend(id) {
        var found = null;
        S.friends.forEach(function (f) {
            if (num(f.telegram_id) === num(id)) found = f;
        });
        return found;
    }

    function buildChat() {
        var c = chatEl();
        if (!c || !S.chat.user) return;
        var u = S.chat.user;
        c.innerHTML =
            '<div class="fr-chat-head">' +
                '<button type="button" class="fr-icon-btn" data-act="back" aria-label="Назад к списку">' + ico("back") + "</button>" +
                '<span class="fr-avatar is-sm">' + esc(avatarLetter(u)) + "</span>" +
                '<span class="fr-chat-who"><b>' + esc(userName(u)) + "</b><small>личная переписка</small></span>" +
                '<button type="button" class="fr-icon-btn" data-act="share" data-id="' + esc(u.telegram_id) + '" aria-label="Поделиться результатом">' + ico("card") + "</button>" +
            "</div>" +
            '<div class="fr-thread" id="fr-thread"></div>' +
            '<div class="fr-compose">' +
                '<textarea id="fr-msg-input" rows="1" maxlength="' + MAX_TEXT + '" placeholder="Сообщение… Enter — отправить" aria-label="Текст сообщения"></textarea>' +
                '<button type="button" class="fr-send" data-act="send" aria-label="Отправить">' + ico("send") + "</button>" +
            "</div>" +
            '<div class="fr-chat-foot" id="fr-chat-foot"></div>';
    }

    function paintChat() {
        if (!S.chat.user) return;
        var c = chatEl();
        if (!c) return;
        var who = c.querySelector(".fr-chat-who b");
        if (who) who.textContent = userName(S.chat.user);
        paintThread();
        paintChatError();
    }

    function paintThread() {
        var thread = document.getElementById("fr-thread");
        if (!thread) return;
        if (S.chat.loading && !S.chat.messages.length) {
            thread.innerHTML = skeletonHtml(3);
            return;
        }
        if (!S.chat.messages.length) {
            thread.innerHTML = '<div class="fr-empty" style="border:none;padding:26px 14px">' +
                '<span class="fr-empty-ico">' + ico("chat") + "</span>" +
                "<b>Начните разговор</b>" +
                "<p>Простое «привет» работает лучше всего. А ещё можно отправить карточку результата.</p>" +
            "</div>";
            return;
        }
        var html = "";
        var lastDay = "";
        var myId = window.state && window.state.telegram_id != null ? num(window.state.telegram_id) : null;
        S.chat.messages.forEach(function (m) {
            var day = dayKey(m.created_at);
            if (day && day !== lastDay) {
                html += '<div class="fr-day">' + esc(dayLabel(m.created_at)) + "</div>";
                lastDay = day;
            }
            var mine;
            if (myId != null) mine = num(m.from_id) === myId;
            else mine = !!S.chat.user && num(m.from_id) !== num(S.chat.user.telegram_id);
            var text = m.text ? '<div class="fr-bubble-text">' + esc(m.text) + "</div>" : "";
            var card = m.card ? cardHtml(m.card) : "";
            var meta = esc(fmtTime(m.created_at));
            if (mine) meta += " · " + (m.read_at ? '<span class="is-read">прочитано</span>' : "отправлено");
            html += '<div class="fr-msg' + (mine ? " is-me" : "") + '">' +
                '<div class="fr-bubble">' + card + text + '<div class="fr-meta">' + meta + "</div></div>" +
            "</div>";
        });
        var thread2 = document.getElementById("fr-thread");
        var nearBottom = true;
        if (thread2) nearBottom = thread2.scrollHeight - thread2.scrollTop - thread2.clientHeight < 90;
        thread.innerHTML = html;
        if (nearBottom) thread.scrollTop = thread.scrollHeight;
    }

    function paintChatError() {
        var foot = document.getElementById("fr-chat-foot");
        if (!foot) return;
        foot.textContent = S.chat.error || "";
    }

    /* -------------------------------------------------------------- данные -- */

    function loadFriends(silent) {
        if (S.friendsLoading) return;
        S.friendsLoading = true;
        S.friendsAttempted = true;
        if (!silent && !S.friendsLoaded) paintPanel();
        api("/social/friends", { method: "GET" }).then(function (res) {
            S.friendsLoading = false;
            if (res.ok && res.data && Array.isArray(res.data.friends)) {
                S.friends = res.data.friends;
                S.friendsLoaded = true;
                S.friendsError = "";
            } else {
                S.friendsError = humanError(res);
            }
            if (S.share.open) paintShare();
            if (isActive()) render();
        });
    }

    function loadRequests(silent) {
        if (S.requestsLoading) return;
        S.requestsLoading = true;
        S.requestsAttempted = true;
        if (!silent && !S.requestsLoaded) paintPanel();
        api("/social/requests", { method: "GET" }).then(function (res) {
            S.requestsLoading = false;
            if (res.ok && res.data) {
                S.requests.incoming = Array.isArray(res.data.incoming) ? res.data.incoming : [];
                S.requests.outgoing = Array.isArray(res.data.outgoing) ? res.data.outgoing : [];
                S.requestsLoaded = true;
                S.requestsError = "";
            } else {
                S.requestsError = humanError(res);
            }
            if (isActive()) render();
        });
    }

    function openChat(user) {
        if (!user || user.telegram_id == null) return;
        stopPolling();
        chatSeq += 1;
        S.chat.user = user;
        S.chat.messages = [];
        S.chat.lastId = 0;
        S.chat.loading = true;
        S.chat.sending = false;
        S.chat.error = "";
        S.chat.token = chatSeq;
        S.chat.built = false;
        showChatMode(true);
        var c = chatEl();
        if (c) c.innerHTML = skeletonHtml(3);
        render();
        paintThread();
    }

    function closeChat() {
        stopPolling();
        chatSeq += 1;
        S.chat.user = null;
        S.chat.messages = [];
        S.chat.lastId = 0;
        S.chat.loading = false;
        S.chat.sending = false;
        S.chat.error = "";
        S.chat.token = 0;
        S.chat.built = false;
        var c = chatEl();
        if (c) { c.innerHTML = ""; c.classList.add("is-hidden"); }
        showChatMode(false);
        paintPanel();
        loadFriends(true);
    }

    function mergeMessages(list) {
        if (!Array.isArray(list) || !list.length) return 0;
        var seen = {};
        S.chat.messages.forEach(function (m) { seen[String(m.id)] = true; });
        var added = 0;
        list.forEach(function (m) {
            if (!m || m.id == null) return;
            if (seen[String(m.id)]) return;
            seen[String(m.id)] = true;
            S.chat.messages.push(m);
            if (num(m.id) > S.chat.lastId) S.chat.lastId = num(m.id);
            added += 1;
        });
        if (added) {
            S.chat.messages.sort(function (a, b) { return num(a.id) - num(b.id); });
        }
        return added;
    }

    function loadMessages(silent) {
        if (!S.chat.user) return;
        var session = S.chat.token;
        if (!silent) {
            S.chat.loading = true;
            paintThread();
        }
        var path = "/social/messages/" + encodeURIComponent(S.chat.user.telegram_id) + "?limit=50&since=" + Math.max(0, num(S.chat.lastId));
        api(path, { method: "GET" }).then(function (res) {
            if (session !== S.chat.token) return;
            if (!res.ok || !res.data) {
                if (!silent) {
                    S.chat.loading = false;
                    S.chat.error = humanError(res);
                    paintChatError();
                    paintThread();
                }
                return;
            }
            if (res.data.friend) {
                S.chat.user = {
                    telegram_id: res.data.friend.telegram_id,
                    username: res.data.friend.username || S.chat.user.username
                };
            }
            S.chat.loading = false;
            S.chat.error = "";
            var added = mergeMessages(res.data.messages);
            paintChat();
            if (added) markRead();
            if (silent && added) {
                var bubble = findFriend(S.chat.user.telegram_id);
                if (bubble) bubble.unread = 0;
                paintChatError();
            }
            renderStats();
        });
    }

    function markRead() {
        if (!S.chat.user) return;
        var me = window.state && window.state.telegram_id != null ? num(window.state.telegram_id) : null;
        var need = false;
        S.chat.messages.forEach(function (m) {
            var incoming = me != null ? num(m.from_id) !== me : num(m.from_id) === num(S.chat.user.telegram_id);
            if (incoming && !m.read_at) need = true;
        });
        if (!need) return;
        var last = S.chat.messages[S.chat.messages.length - 1];
        if (!last) return;
        var upTo = num(last.id);
        if (!upTo) return;
        var session = S.chat.token;
        api("/social/messages/" + encodeURIComponent(S.chat.user.telegram_id) + "/read", {
            method: "POST",
            body: { up_to: upTo }
        }).then(function (res) {
            if (session !== S.chat.token) return;
            if (!res.ok) return;
            var now = new Date().toISOString();
            S.chat.messages.forEach(function (m) {
                if (num(m.id) <= upTo && !m.read_at) m.read_at = now;
            });
            var friend = findFriend(S.chat.user.telegram_id);
            if (friend) friend.unread = 0;
            renderStats();
        });
    }

    function sendMessage() {
        if (!S.chat.user || S.chat.sending) return;
        var input = document.getElementById("fr-msg-input");
        if (!input) return;
        var text = String(input.value || "").replace(/\s+$/, "");
        if (!text) { input.focus(); return; }
        if (text.length > MAX_TEXT) {
            S.chat.error = "Слишком длинное сообщение. Сократите до " + MAX_TEXT + " символов.";
            paintChatError();
            return;
        }
        S.chat.sending = true;
        S.chat.error = "";
        paintChatError();
        var session = S.chat.token;
        api("/social/messages/" + encodeURIComponent(S.chat.user.telegram_id), {
            method: "POST",
            body: { text: text, card: null }
        }).then(function (res) {
            if (session !== S.chat.token) return;
            S.chat.sending = false;
            if (!res.ok) {
                S.chat.error = humanError(res);
                paintChatError();
                return;
            }
            input.value = "";
            autoGrow(input);
            if (res.data && res.data.message) {
                mergeMessages([res.data.message]);
                paintChat();
                var thread = document.getElementById("fr-thread");
                if (thread) thread.scrollTop = thread.scrollHeight;
            }
            var friend = findFriend(S.chat.user.telegram_id);
            if (friend && res.data && res.data.message) {
                friend.last_message = res.data.message;
                friend.unread = 0;
                renderStats();
            }
        });
    }

    /* -------------------------------------------------------------- поиск -- */

    function doSearch() {
        var input = document.getElementById("fr-search-input");
        var q = input ? String(input.value || "").trim() : "";
        S.search.q = q;
        S.search.error = "";
        if (q.replace(/^@+/, "").length < 2) {
            S.search.error = "Введите ник или ID — минимум 2 символа.";
            S.search.results = null;
            S.search.loading = false;
            S.search.searched = false;
            paintPanel();
            if (input) input.focus();
            return;
        }
        S.search.loading = true;
        S.search.searched = true;
        paintPanel();
        api("/social/search?q=" + encodeURIComponent(q) + "&limit=12", { method: "GET" }).then(function (res) {
            S.search.loading = false;
            if (res.ok && res.data && Array.isArray(res.data.users)) {
                S.search.results = res.data.users;
                S.search.error = "";
            } else {
                S.search.results = [];
                S.search.error = humanError(res);
            }
            if (S.tab === "search") paintPanel();
            var again = document.getElementById("fr-search-input");
            if (again && document.activeElement !== again) again.focus();
        });
    }

    function addFriend(id, username) {
        api("/social/requests", { method: "POST", body: { user_id: num(id) } }).then(function (res) {
            if (!res.ok) {
                S.search.error = humanError(res);
                paintPanel();
                return;
            }
            var status = res.data && res.data.status ? res.data.status : "pending";
            S.search.results = (S.search.results || []).map(function (u) {
                if (num(u.telegram_id) !== num(id)) return u;
                var copy = { telegram_id: u.telegram_id, username: u.username };
                copy.relation = status === "friends" ? "friends" : "outgoing";
                return copy;
            });
            paintPanel();
            loadFriends(true);
            loadRequests(true);
        });
    }

    function answerRequest(id, accept) {
        var action = accept ? "accept" : "decline";
        api("/social/requests/" + encodeURIComponent(id) + "/" + action, { method: "POST", body: {} }).then(function (res) {
            if (!res.ok) {
                S.requestsError = humanError(res);
                S.search.error = humanError(res);
                paintPanel();
                return;
            }
            S.requests.incoming = (S.requests.incoming || []).filter(function (r) { return num(r.telegram_id) !== num(id); });
            if (accept) {
                S.friendsLoaded = false;
                loadFriends(true);
            }
            loadRequests(true);
            paintPanel();
            renderTabs();
            renderStats();
        });
    }

    /* --------------------------------------------------------------- шеринг -- */

    function openShare(friendId) {
        if (!S.friendsLoaded) loadFriends(true);
        S.share = {
            open: true,
            friendId: friendId ? num(friendId) : 0,
            cardKey: "",
            sending: false,
            error: ""
        };
        paintShare();
    }

    function closeShare() {
        S.share.open = false;
        var m = modalEl();
        if (m) {
            m.classList.add("is-hidden");
            m.innerHTML = "";
        }
    }

    function paintShare() {
        var m = modalEl();
        if (!m) return;
        if (!S.share.open) {
            m.classList.add("is-hidden");
            return;
        }
        m.classList.remove("is-hidden");

        var cards = buildShareCards();
        if (!S.share.cardKey && cards.length) S.share.cardKey = cards[0].key;
        if (!S.share.friendId && S.friends.length) S.share.friendId = num(S.friends[0].telegram_id);
        var cardsHtml = "";
        cards.forEach(function (item, idx) {
            var on = S.share.cardKey === item.key || (!S.share.cardKey && idx === 0);
            var c = item.card;
            cardsHtml += '<button type="button" class="fr-card-option" data-act="pick-card" data-key="' + esc(item.key) + '" aria-pressed="' + (on ? "true" : "false") + '">' +
                '<span class="fr-card-kicker">' + esc(KIND_LABEL[c.kind] || "КАРТОЧКА") + "</span>" +
                "<b>" + esc(c.value) + "</b>" +
                "<span>" + esc(c.title) + "</span>" +
            "</button>";
        });

        var friendsPick = "";
        if (!S.friends.length) {
            friendsPick = emptyHtml("people", "Нужен хотя бы один друг", "Сначала найдите человека и примите заявку — тогда получится поделиться.", '<button type="button" class="fr-btn is-primary" data-act="goto-search">Найти друзей</button>');
        } else {
            var chips = '<div class="fr-chips">';
            S.friends.forEach(function (f) {
                var on = num(f.telegram_id) === num(S.share.friendId);
                chips += '<button type="button" class="fr-chip" data-act="pick-friend" data-id="' + esc(f.telegram_id) + '" aria-pressed="' + (on ? "true" : "false") + '">' +
                    '<span class="fr-avatar is-sm">' + esc(avatarLetter(f)) + "</span>" + esc(userName(f)) +
                "</button>";
            });
            chips += "</div>";
            friendsPick = chips;
        }

        var chosen = null;
        cards.forEach(function (item) {
            if (item.key === S.share.cardKey) chosen = item.card;
        });
        if (!chosen) chosen = cards[0] ? cards[0].card : null;

        m.innerHTML = '<div class="fr-modal-panel" role="document">' +
            '<div class="fr-modal-head">' +
                "<div>" +
                    '<h2 class="fr-modal-title">Поделиться</h2>' +
                    '<p class="fr-modal-sub">Друг получит карточку в личный чат — аккуратно и по делу.</p>' +
                "</div>" +
                '<button type="button" class="fr-icon-btn" data-act="share-close" aria-label="Закрыть">' + ico("close") + "</button>" +
            "</div>" +
            errorHtml(S.share.error) +
            '<span class="fr-field-label">Кому</span>' +
            friendsPick +
            '<span class="fr-field-label">Что показать</span>' +
            '<div class="fr-cards-grid">' + cardsHtml + "</div>" +
            (chosen ? '<div class="fr-preview">' + cardHtml(chosen) + "</div>" : "") +
            '<div class="fr-modal-actions">' +
                '<button type="button" class="fr-btn is-quiet" data-act="share-close">Отмена</button>' +
                '<button type="button" class="fr-btn is-primary" data-act="share-send"' + (S.friends.length ? "" : " disabled") + ">" +
                    (S.share.sending ? "Отправляем…" : "Отправить") +
                "</button>" +
            "</div>" +
        "</div>";
    }

    function sendShare() {
        if (S.share.sending) return;
        if (!S.share.friendId) {
            S.share.error = "Выберите, кому отправить карточку.";
            paintShare();
            return;
        }
        var cards = buildShareCards();
        var card = null;
        cards.forEach(function (item) {
            if (item.key === S.share.cardKey) card = item.card;
        });
        if (!card) card = cards[0] ? cards[0].card : null;
        if (!card) {
            S.share.error = "Не удалось собрать карточку прогресса.";
            paintShare();
            return;
        }
        S.share.sending = true;
        S.share.error = "";
        paintShare();
        api("/social/messages/" + encodeURIComponent(S.share.friendId), {
            method: "POST",
            body: { text: "", card: card }
        }).then(function (res) {
            S.share.sending = false;
            if (!res.ok) {
                S.share.error = humanError(res);
                paintShare();
                return;
            }
            var friend = findFriend(S.share.friendId);
            var user = friend ? { telegram_id: friend.telegram_id, username: friend.username } : { telegram_id: S.share.friendId, username: "" };
            closeShare();
            openChat(user);
        });
    }

    /* --------------------------------------------------------- обработчики -- */

    function closestAction(target) {
        var el = target;
        while (el && el !== document) {
            if (el.getAttribute && el.getAttribute("data-act")) return el;
            el = el.parentNode;
        }
        return null;
    }

    function onClick(event) {
        if (event.target === modalEl()) {
            if (S.share.open) closeShare();
            return;
        }
        var el = closestAction(event.target);
        if (!el) return;
        var act = el.getAttribute("data-act");

        if (act === "tab") {
            var tab = el.getAttribute("data-tab");
            if (!tab) return;
            if (S.chat.user) closeChat();
            S.tab = tab;
            renderTabs();
            paintPanel();
            maybeLoad();
            if (tab === "search") {
                var inp = document.getElementById("fr-search-input");
                if (inp) {
                    try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); }
                }
            }
            return;
        }

        if (act === "chat") {
            openChat(chatUserFrom(el.getAttribute("data-id"), el.getAttribute("data-username")));
            return;
        }

        if (act === "search") { doSearch(); return; }

        if (act === "add") {
            addFriend(el.getAttribute("data-id"), el.getAttribute("data-username"));
            return;
        }

        if (act === "accept") { answerRequest(el.getAttribute("data-id"), true); return; }
        if (act === "decline") { answerRequest(el.getAttribute("data-id"), false); return; }

        if (act === "retry-friends") {
            S.friendsAttempted = false;
            S.friendsError = "";
            loadFriends(false);
            return;
        }

        if (act === "retry-requests") {
            S.requestsAttempted = false;
            S.requestsError = "";
            loadRequests(false);
            return;
        }

        if (act === "back") { closeChat(); return; }

        if (act === "send") { sendMessage(); return; }

        if (act === "share") {
            var fid = el.getAttribute("data-id");
            if (S.chat.user) openShare(fid || S.chat.user.telegram_id);
            else openShare(fid || 0);
            return;
        }

        if (act === "share-close") { closeShare(); return; }

        if (act === "goto-search") {
            closeShare();
            if (S.chat.user) closeChat();
            S.tab = "search";
            renderTabs();
            paintPanel();
            return;
        }

        if (act === "pick-friend") {
            S.share.friendId = num(el.getAttribute("data-id"));
            paintShare();
            return;
        }

        if (act === "pick-card") {
            S.share.cardKey = el.getAttribute("data-key") || "";
            paintShare();
            return;
        }

        if (act === "share-send") { sendShare(); return; }
    }

    function onKeydown(event) {
        var target = event.target;
        if (!target || !target.id) return;
        if (target.id === "fr-search-input" && event.key === "Enter") {
            event.preventDefault();
            doSearch();
            return;
        }
        if (target.id === "fr-msg-input" && event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            sendMessage();
        }
    }

    function onInput(event) {
        var target = event.target;
        if (!target || !target.id) return;
        if (target.id === "fr-search-input") {
            S.search.q = String(target.value || "");
        }
        if (target.id === "fr-msg-input") autoGrow(target);
    }

    function autoGrow(el) {
        if (!el) return;
        el.style.height = "auto";
        el.style.height = Math.min(96, Math.max(34, el.scrollHeight)) + "px";
    }

    function onDocKeydown(event) {
        if (event.key !== "Escape") return;
        if (S.share.open) { closeShare(); return; }
        if (S.chat.user) closeChat();
    }

    function onVisibility() {
        if (document.hidden) return;
        if (S.chat.user) loadMessages(true);
    }

    /* ------------------------------------------------------------- поллинг -- */

    function startPolling() {
        stopPolling();
        if (!S.chat.user) return;
        /* Единый опрос /api/sync/state (index.html): вместо собственного
           setInterval подписываемся на общий тик и тихо дочитываем переписку
           только когда чат открыт и вкладка видима. */
        if (window.SynapseSync && typeof window.SynapseSync.subscribe === "function") {
            S.syncUnsub = window.SynapseSync.subscribe(function () {
                if (!S.chat.user) { stopPolling(); return; }
                if (!isActive()) { stopPolling(); return; }
                if (document.hidden) return;
                if (S.pollBusy || S.chat.sending) return;
                S.pollBusy = true;
                loadMessagesSilent();
            });
            return;
        }
        S.pollTimer = setInterval(function () {
            if (!S.chat.user) { stopPolling(); return; }
            if (!isActive()) { stopPolling(); return; }
            if (document.hidden) return;
            if (S.pollBusy || S.chat.sending) return;
            S.pollBusy = true;
            loadMessagesSilent();
        }, POLL_MS);
    }

    function loadMessagesSilent() {
        if (!S.chat.user) { S.pollBusy = false; return; }
        var session = S.chat.token;
        var path = "/social/messages/" + encodeURIComponent(S.chat.user.telegram_id) + "?limit=50&since=" + Math.max(0, num(S.chat.lastId));
        api(path, { method: "GET" }).then(function (res) {
            S.pollBusy = false;
            if (session !== S.chat.token) return;
            if (!res.ok || !res.data) return;
            var added = mergeMessages(res.data.messages);
            if (!added) return;
            paintChat();
            var thread = document.getElementById("fr-thread");
            if (thread) thread.scrollTop = thread.scrollHeight;
            markRead();
            var friend = findFriend(S.chat.user.telegram_id);
            if (friend) { friend.unread = 0; }
            renderStats();
        }).catch(function () {
            S.pollBusy = false;
        });
    }

    function stopPolling() {
        if (typeof S.syncUnsub === "function") {
            try { S.syncUnsub(); } catch (e) {}
            S.syncUnsub = null;
        }
        if (S.pollTimer) {
            clearInterval(S.pollTimer);
            S.pollTimer = null;
        }
        S.pollBusy = false;
    }

    /* ---------------------------------------------------------------- API -- */

    window.friendsModule = {
        render: render,
        open: function (tab) {
            if (tab === "friends" || tab === "requests" || tab === "search") S.tab = tab;
            render();
        },
        openChat: openChat,
        closeChat: closeChat,
        closeShare: closeShare,
        showShare: openShare,
        refresh: function () {
            S.friendsLoaded = false;
            S.friendsAttempted = false;
            S.requestsLoaded = false;
            S.requestsAttempted = false;
            render();
        },
        state: S,
        cards: buildShareCards
    };
})();
