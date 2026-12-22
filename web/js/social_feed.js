/* ============================================================
   social_feed.js — лента сообщества «Пульс» на вкладке «Сегодня»
   ------------------------------------------------------------
   Что делает:
     • монтирует <section id="home-feed"> сразу под hero (#u2-hero),
       не дублирует секцию при повторных входах;
     • прячет старые панели «Главное на сегодня» (#ft-today),
       полосу сфер (#hudbar-panel) и подпись (#u2-sph-note)
       (css/social_feed.css + подстраховка inline-стилем);
     • тянет посты с /social/posts (см. .tmp/social_feed_contract.md),
       поддерживает «Показать ещё» по next_before_id;
     • карточки: автор, стиль текста, теги, видео, 5 реакций,
       комментарии, репост, удаление своего поста;
     • публикация через window.SynapsePostComposer (если он загружен).

   Публичный API: window.SynapseSocialFeed =
       { refresh, publish, loadMore, openComposer }.

   ВАЖНО: ui_home.js в reorder() всегда ставит #home-panel сразу после
   hero. Чтобы не устраивать бесконечную «перестановку» через два
   MutationObserver, #home-feed встаёт после служебной цепочки
   hero → #home-panel → #ft-today → #hudbar-panel → #u2-sph-note.
   Панели из цепочки скрыты/нулевой высоты, поэтому визуально лента
   идёт сразу после hero, а порядок DOM стабилен.
   ============================================================ */
(function () {
    "use strict";

    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (window.SynapseSocialFeed && window.SynapseSocialFeed.__ready) return;

    var FEED_ID = "home-feed";
    var HOST_ID = "view-home";
    var HERO_ID = "u2-hero";
    var TOAST_ID = "sf-toast";
    /* Панели, которые прячем (требование пользователя). */
    var HIDDEN_IDS = ["ft-today", "hudbar-panel", "u2-sph-note"];
    /* Служебная цепочка ui_home, после которой ставим ленту. */
    var CHAIN_IDS = ["home-panel", "ft-today", "hudbar-panel", "u2-sph-note"];
    /* Сколько ждём появления hero, прежде чем показать ленту в начале #view-home. */
    var HERO_WAIT_MS = 4000;

    var PAGE_LIMIT = 20;
    var COMMENTS_LIMIT = 50;
    var COMMENT_MAX = 1000;

    var REACTIONS = [
        { id: "fire", emoji: "🔥", label: "Огонь" },
        { id: "strong", emoji: "💪", label: "Сила" },
        { id: "insight", emoji: "💡", label: "Инсайт" },
        { id: "support", emoji: "🤝", label: "Поддержка" },
        { id: "heart", emoji: "❤️", label: "Сердце" }
    ];
    var REACTION_MAP = {};
    (function () {
        for (var i = 0; i < REACTIONS.length; i++) REACTION_MAP[REACTIONS[i].id] = REACTIONS[i];
    })();

    var FONT_OK = { sans: 1, serif: 1, mono: 1, display: 1 };

    /* Только статические SVG-константы — пользовательские данные сюда не попадают. */
    var ICON = {
        plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
        comment: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 11.8a7.8 7.8 0 0 1-7.8 7.8H8.6L4 22.2v-5.1a7.8 7.8 0 0 1 2.3-9.4 7.8 7.8 0 0 1 6.4-3.7h0a7.8 7.8 0 0 1 7.8 7.8z"/></svg>',
        repost: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5A3.5 3.5 0 0 1 7.5 6H19"/><path d="M15.5 2.5 19 6l-3.5 3.5"/><path d="M20 14.5a3.5 3.5 0 0 1-3.5 3.5H5"/><path d="M8.5 21.5 5 18l3.5-3.5"/></svg>',
        trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l.8 12.1a1.9 1.9 0 0 0 1.9 1.9h5.6a1.9 1.9 0 0 0 1.9-1.9L17.5 7"/><path d="M10 11v6M14 11v6"/></svg>'
    };

    /* ---------------- СОСТОЯНИЕ ---------------- */

    var S = {
        posts: [],
        nextBeforeId: null,
        loaded: false,        /* первая страница успешно загружена хоть раз */
        loading: false,       /* идёт первичная загрузка/обновление */
        loadingMore: false,
        error: "",            /* ошибка загрузки первой страницы */
        moreError: "",
        loadSeq: 0,
        comments: {},         /* id -> { open, loaded, loading, error, items, total, sending, sendError, draft } */
        busy: {}              /* "id:rx" | "id:repost" | "id:del" */
    };

    var ui = {
        booted: false,
        observer: null,
        attrObserver: null,
        heroTimer: null,
        fallback: false,
        lastActive: false,
        enterTimer: null,
        toastTimer: null,
        hookTimer: null,
        hookTries: 0,
        eventsBound: false
    };

    /* ---------------- МЕЛКИЕ УТИЛИТЫ ---------------- */

    function byId(id) {
        try { return document.getElementById(id); } catch (e) { return null; }
    }

    function str(v) { return v == null ? "" : String(v); }

    function num(v, d) {
        var n = Number(v);
        return isFinite(n) ? n : (d || 0);
    }

    function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }

    function asArray(v) { return Array.isArray(v) ? v : []; }

    function mk(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined && text !== null) n.textContent = String(text);
        return n;
    }

    function clearNode(n) {
        if (!n) return;
        while (n.firstChild) n.removeChild(n.firstChild);
    }

    function iconNode(name) {
        var s = document.createElement("span");
        s.className = "sf-ic";
        s.setAttribute("aria-hidden", "true");
        s.innerHTML = ICON[name] || "";
        return s;
    }

    function closestByAttr(node, attr) {
        var n = node;
        while (n && n !== document) {
            if (n.getAttribute && n.hasAttribute && n.hasAttribute(attr)) return n;
            n = n.parentNode;
        }
        return null;
    }

    function closestByClass(node, cls) {
        var n = node;
        while (n && n !== document) {
            if (n.classList && n.classList.contains && n.classList.contains(cls)) return n;
            n = n.parentNode;
        }
        return null;
    }

    /* ---------------- ХЕШ / АВАТАР ---------------- */

    function hashStr(s) {
        s = str(s);
        var h = 2166136261;
        for (var i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }

    function firstChar(s) {
        s = str(s).trim();
        if (!s) return "?";
        try { return Array.from(s)[0].toUpperCase(); } catch (e) { return s.charAt(0).toUpperCase(); }
    }

    function authorInfo(post) {
        var a = post && post.author && typeof post.author === "object" ? post.author : {};
        var username = str(a.username).trim().replace(/^@+/, "");
        var display = str(a.name || a.display_name).trim();
        return {
            name: display || username || "Участник",
            username: username,
            initial: firstChar(display || username || "Участник"),
            seed: str(a.telegram_id != null ? a.telegram_id : "") + "|" + username,
            xp: num(a.xp, 0),
            streak: num(a.streak, 0)
        };
    }

    function avatarNode(info, small) {
        var n = mk("span", "sf-avatar" + (small ? " sf-avatar-sm" : ""), info.initial);
        n.setAttribute("aria-hidden", "true");
        var h = hashStr(info.seed) % 360;
        n.style.setProperty("--sf-av-a", "hsl(" + h + ", 46%, 42%)");
        n.style.setProperty("--sf-av-b", "hsl(" + ((h + 34) % 360) + ", 42%, 25%)");
        return n;
    }

    /* ---------------- ДАТЫ ---------------- */

    var MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

    function parseDate(iso) {
        if (!iso) return null;
        var t = Date.parse(iso);
        if (!isFinite(t)) return null;
        return new Date(t);
    }

    function timeAgo(iso) {
        var d = parseDate(iso);
        if (!d) return "";
        var diff = Date.now() - d.getTime();
        if (diff < 0) diff = 0;
        var min = Math.floor(diff / 60000);
        if (min < 1) return "только что";
        if (min < 60) return min + " мин назад";
        var h = Math.floor(min / 60);
        if (h < 24) return h + " ч назад";
        var days = Math.floor(h / 24);
        if (days === 1) return "вчера";
        if (days < 7) return days + " дн. назад";
        var now = new Date();
        var out = d.getDate() + " " + MONTHS[d.getMonth()];
        if (d.getFullYear() !== now.getFullYear()) out += " " + d.getFullYear();
        return out;
    }

    function fullDate(iso) {
        var d = parseDate(iso);
        if (!d) return "";
        try {
            return d.toLocaleString("ru-RU", {
                day: "numeric", month: "long", year: "numeric",
                hour: "2-digit", minute: "2-digit"
            });
        } catch (e) {
            return d.toISOString();
        }
    }

    /* ---------------- ОШИБКИ / ТОСТ ---------------- */

    function toast(msg) {
        try {
            if (!document.body) return;
            var t = byId(TOAST_ID);
            if (!t) {
                t = mk("div", "sf-toast");
                t.id = TOAST_ID;
                t.setAttribute("role", "status");
                t.setAttribute("aria-live", "polite");
                document.body.appendChild(t);
            }
            t.textContent = str(msg);
            t.classList.add("is-show");
            if (ui.toastTimer) clearTimeout(ui.toastTimer);
            ui.toastTimer = setTimeout(function () {
                try { t.classList.remove("is-show"); } catch (e) { /* тихо */ }
            }, 2800);
        } catch (e) { /* тихо */ }
    }

    function describeError(res, data) {
        var status = res && res.status;
        var reason = res && res.reason;
        var detail = data && (data.detail != null ? data.detail : (data.message != null ? data.message : data.error));
        if (Array.isArray(detail)) {
            detail = detail.map(function (x) { return x && (x.msg || x.message) ? (x.msg || x.message) : str(x); }).join("; ");
        }
        if (detail && typeof detail === "object") detail = str(detail.message || detail.error || "");
        detail = str(detail).trim();
        if (detail && detail.length <= 240) return detail;
        if (status === 401) return "Нужно войти заново";
        if (status === 403) return "Недостаточно прав";
        if (status === 404) return "Не найдено";
        if (status === 422) return "Проверьте введённые данные";
        if (status === 429) return "Слишком часто. Попробуйте чуть позже";
        if (status === 503) return "Сервер временно недоступен";
        if (reason === "timeout") return "Сервер не отвечает. Попробуйте ещё раз";
        if (reason === "network" || status === 0) return "Нет связи с сервером";
        if (status) return "Ошибка сервера (" + status + ")";
        return "Что-то пошло не так";
    }

    function apiError(message) {
        var e = new Error(message || "Что-то пошло не так");
        return e;
    }

    /* window.apiFetch возвращает конверт {ok, status, data, reason}.
       Умеем и «сырой» JSON {ok, ...} — на случай моков/другой обёртки. */
    function apiCall(path, options) {
        var f = window.apiFetch;
        if (typeof f !== "function") return Promise.reject(apiError("Сервер пока недоступен"));
        var p;
        try { p = f(path, options || {}); } catch (e) { return Promise.reject(apiError("Не удалось отправить запрос")); }
        return Promise.resolve(p).then(function (res) {
            if (!res || typeof res !== "object") throw apiError("Пустой ответ сервера");
            var isEnvelope = has(res, "data") && (has(res, "status") || has(res, "reason"));
            if (isEnvelope) {
                var data = res.data;
                if (res.ok !== true || (data && data.ok === false)) throw apiError(describeError(res, data));
                return data && typeof data === "object" ? data : {};
            }
            if (res.ok === false) throw apiError(describeError(null, res));
            return res;
        });
    }

    /* ---------------- ДАННЫЕ ПОСТА ---------------- */

    function normalizeReactions(r) {
        var out = {};
        for (var i = 0; i < REACTIONS.length; i++) {
            var k = REACTIONS[i].id;
            var n = r && typeof r === "object" ? Number(r[k]) : 0;
            out[k] = isFinite(n) && n > 0 ? Math.floor(n) : 0;
        }
        return out;
    }

    function safeStyle(st) {
        st = st && typeof st === "object" ? st : {};
        var color = str(st.color || "");
        return {
            font: FONT_OK[st.font] ? st.font : "sans",
            color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : "#f3d08a",
            size: st.size === "s" || st.size === "l" ? st.size : "m",
            align: st.align === "center" ? "center" : "left",
            bold: !!st.bold,
            italic: !!st.italic
        };
    }

    function findPost(id) {
        var k = String(id);
        for (var i = 0; i < S.posts.length; i++) {
            if (S.posts[i] && String(S.posts[i].id) === k) return S.posts[i];
        }
        return null;
    }

    function findCard(id) {
        var feed = byId(FEED_ID);
        if (!feed) return null;
        var cards = feed.querySelectorAll(".sf-card");
        var k = String(id);
        for (var i = 0; i < cards.length; i++) {
            if (cards[i].getAttribute("data-post-id") === k) return cards[i];
        }
        return null;
    }

    function commentsState(id) {
        var k = String(id);
        if (!S.comments[k]) {
            S.comments[k] = {
                open: false, loaded: false, loading: false, error: "",
                items: [], total: null, sending: false, sendError: "", draft: ""
            };
        }
        return S.comments[k];
    }

    /* ---------------- DOM КАРТОЧКИ ---------------- */

    function buildReactionRow(post) {
        var row = mk("div", "sf-reactions");
        row.setAttribute("role", "group");
        row.setAttribute("aria-label", "Реакции");
        var rx = post.reactions && typeof post.reactions === "object" ? post.reactions : {};
        for (var i = 0; i < REACTIONS.length; i++) {
            var r = REACTIONS[i];
            var n = num(rx[r.id], 0);
            var active = post.my_reaction === r.id;
            var b = mk("button", "sf-rx");
            b.type = "button";
            b.setAttribute("data-sf-act", "react");
            b.setAttribute("data-rx", r.id);
            b.title = r.label;
            b.setAttribute("aria-pressed", active ? "true" : "false");
            b.setAttribute("aria-label", r.label + ": " + n + (active ? ", выбрано" : ""));
            b.appendChild(mk("span", "sf-rx-emoji", r.emoji));
            b.appendChild(mk("span", "sf-rx-count", String(n)));
            row.appendChild(b);
        }
        return row;
    }

    function buildCommentItem(item) {
        item = item && typeof item === "object" ? item : {};
        var info = authorInfo({ author: item.author });
        var wrap = mk("div", "sf-c-item");
        if (item.id != null) wrap.setAttribute("data-comment-id", str(item.id));
        wrap.appendChild(avatarNode(info, true));
        var body = mk("div", "sf-c-body");
        var head = mk("div", "sf-c-head");
        head.appendChild(mk("span", "sf-c-name", info.name));
        var t = mk("span", "sf-c-time", timeAgo(item.created_at));
        var fd = fullDate(item.created_at);
        if (fd) t.title = fd;
        head.appendChild(t);
        body.appendChild(head);
        body.appendChild(mk("p", "sf-c-text", str(item.text)));
        wrap.appendChild(body);
        return wrap;
    }

    function buildCommentsPanel(post) {
        var c = commentsState(post.id);
        var panel = mk("div", "sf-comments");
        panel.hidden = true;
        panel.appendChild(mk("div", "sf-c-status"));
        panel.appendChild(mk("div", "sf-c-list"));
        var form = mk("form", "sf-c-form");
        form.setAttribute("novalidate", "");
        var ta = document.createElement("textarea");
        ta.className = "sf-c-input";
        ta.rows = 1;
        ta.maxLength = COMMENT_MAX;
        ta.placeholder = "Написать комментарий…";
        ta.setAttribute("aria-label", "Комментарий к посту");
        ta.value = str(c.draft);
        form.appendChild(ta);
        var send = mk("button", "sf-c-send", "Отправить");
        send.type = "submit";
        form.appendChild(send);
        panel.appendChild(form);
        var err = mk("div", "sf-c-err");
        err.hidden = true;
        panel.appendChild(err);
        return panel;
    }

    function buildCard(post) {
        post = post && typeof post === "object" ? post : {};
        var a = authorInfo(post);
        var style = safeStyle(post.style);
        var card = mk("article", "sf-card");
        card.setAttribute("data-post-id", str(post.id));

        /* --- шапка: аватар, имя, мета, удаление --- */
        var head = mk("header", "sf-post-head");
        head.appendChild(avatarNode(a, false));
        var who = mk("div", "sf-who");
        var nameRow = mk("div", "sf-name-row");
        nameRow.appendChild(mk("span", "sf-name", a.name));
        if (post.mine === true) nameRow.appendChild(mk("span", "sf-badge", "Ваш пост"));
        who.appendChild(nameRow);

        var meta = mk("div", "sf-meta");
        if (a.name !== a.username && a.username) meta.appendChild(mk("span", "sf-handle", "@" + a.username));
        var timeText = timeAgo(post.created_at);
        if (timeText) {
            var timeEl = mk("span", "sf-time", timeText);
            var fd = fullDate(post.created_at);
            if (fd) timeEl.title = fd;
            meta.appendChild(timeEl);
        }
        if (a.xp > 0) meta.appendChild(mk("span", "sf-xp", "✦ " + a.xp + " XP"));
        if (a.streak > 0) meta.appendChild(mk("span", "sf-streak", "🔥 " + a.streak));
        if (meta.firstChild) who.appendChild(meta);
        head.appendChild(who);

        if (post.mine === true) {
            var del = mk("button", "sf-del");
            del.type = "button";
            del.setAttribute("data-sf-act", "delete");
            del.setAttribute("aria-label", "Удалить пост");
            del.title = "Удалить пост";
            del.appendChild(iconNode("trash"));
            head.appendChild(del);
        }
        card.appendChild(head);

        /* --- заголовок --- */
        var title = str(post.title).trim();
        if (title) card.appendChild(mk("h3", "sf-post-title", title));

        /* --- текст со стилями автора (классы + CSS-переменная цвета) --- */
        var body = str(post.body);
        if (body.trim()) {
            var bodyEl = mk("div", "sf-body sf-font-" + style.font + " sf-size-" + style.size +
                " sf-align-" + style.align + (style.bold ? " sf-bold" : "") + (style.italic ? " sf-italic" : ""));
            bodyEl.style.setProperty("--sf-post-color", style.color);
            bodyEl.appendChild(mk("p", "sf-body-text", body));
            card.appendChild(bodyEl);
        }

        /* --- теги --- */
        var tags = asArray(post.tags).map(function (t) {
            return str(t).replace(/^#+/, "").trim();
        }).filter(Boolean);
        if (tags.length) {
            var tagBox = mk("div", "sf-tags");
            for (var ti = 0; ti < tags.length; ti++) tagBox.appendChild(mk("span", "sf-tag", "#" + tags[ti]));
            card.appendChild(tagBox);
        }

        /* --- видео --- */
        if (typeof post.video_url === "string" && post.video_url.trim()) {
            var v = document.createElement("video");
            v.className = "sf-video";
            v.controls = true;
            v.setAttribute("controls", "");
            v.setAttribute("playsinline", "");
            v.setAttribute("preload", "metadata");
            v.setAttribute("aria-label", "Видео к посту");
            v.src = (window.API_BASE_URL || "") + post.video_url;
            card.appendChild(v);
        }

        /* --- реакции --- */
        card.appendChild(buildReactionRow(post));

        /* --- действия --- */
        var actions = mk("div", "sf-actions");
        var cb = mk("button", "sf-act sf-act-comments");
        cb.type = "button";
        cb.setAttribute("data-sf-act", "comments");
        cb.setAttribute("aria-expanded", "false");
        cb.appendChild(iconNode("comment"));
        cb.appendChild(mk("span", "sf-comments-label", "Комментарии (" + num(post.comments_count, 0) + ")"));
        actions.appendChild(cb);

        var rb = mk("button", "sf-act sf-act-repost");
        rb.type = "button";
        rb.setAttribute("data-sf-act", "repost");
        rb.setAttribute("aria-pressed", post.reposted ? "true" : "false");
        rb.appendChild(iconNode("repost"));
        rb.appendChild(mk("span", "sf-repost-label", "Репост"));
        actions.appendChild(rb);
        card.appendChild(actions);

        /* --- панель комментариев (свёрнута) --- */
        card.appendChild(buildCommentsPanel(post));

        /* --- актуальные подписи/состояния --- */
        paintRepostButton(card, post);
        paintComments(card, post);
        return card;
    }

    function paintReactions(card, post) {
        if (!card || !post) return;
        var rx = post.reactions && typeof post.reactions === "object" ? post.reactions : {};
        var buttons = card.querySelectorAll(".sf-rx");
        for (var i = 0; i < buttons.length; i++) {
            var b = buttons[i];
            var k = b.getAttribute("data-rx");
            var meta = REACTION_MAP[k] || { label: k };
            var n = num(rx[k], 0);
            var active = post.my_reaction === k;
            b.setAttribute("aria-pressed", active ? "true" : "false");
            b.setAttribute("aria-label", meta.label + ": " + n + (active ? ", выбрано" : ""));
            var cnt = b.querySelector(".sf-rx-count");
            if (cnt) cnt.textContent = String(n);
        }
    }

    function paintRepostButton(card, post) {
        if (!card || !post) return;
        var btn = card.querySelector(".sf-act-repost");
        if (!btn) return;
        var count = num(post.reposts_count, 0);
        var label = btn.querySelector(".sf-repost-label");
        if (label) label.textContent = (post.reposted ? "Репостнуто" : "Репост") + (count > 0 ? " · " + count : "");
        btn.setAttribute("aria-pressed", post.reposted ? "true" : "false");
        btn.classList.toggle("is-active", !!post.reposted);
    }

    function paintComments(card, post) {
        if (!card || !post) return;
        var c = commentsState(post.id);
        var panel = card.querySelector(".sf-comments");
        if (!panel) return;
        panel.hidden = !c.open;

        var btn = card.querySelector(".sf-act-comments");
        if (btn) {
            btn.setAttribute("aria-expanded", c.open ? "true" : "false");
            btn.classList.toggle("is-open", !!c.open);
            var lbl = btn.querySelector(".sf-comments-label");
            if (lbl) lbl.textContent = "Комментарии (" + num(post.comments_count, 0) + ")";
        }

        /* статус: загрузка / ошибка / пусто */
        var status = panel.querySelector(".sf-c-status");
        if (status) {
            clearNode(status);
            status.className = "sf-c-status";
            if (c.loading && !c.items.length) {
                status.hidden = false;
                status.textContent = "Загружаем комментарии…";
            } else if (c.error) {
                status.hidden = false;
                status.className = "sf-c-status sf-c-status-err";
                status.appendChild(mk("span", "sf-c-err-text", c.error));
                var retry = mk("button", "sf-c-retry", "Повторить");
                retry.type = "button";
                retry.setAttribute("data-sf-act", "comments-retry");
                status.appendChild(retry);
            } else if (c.loaded && !c.items.length) {
                status.hidden = false;
                status.textContent = "Пока нет комментариев — напишите первым.";
            } else {
                status.hidden = true;
            }
        }

        /* список */
        var list = panel.querySelector(".sf-c-list");
        if (list) {
            clearNode(list);
            for (var i = 0; i < c.items.length; i++) list.appendChild(buildCommentItem(c.items[i]));
        }

        /* форма */
        var input = panel.querySelector(".sf-c-input");
        if (input && input.value !== c.draft) input.value = c.draft;
        var send = panel.querySelector(".sf-c-send");
        if (send) {
            send.disabled = !!c.sending || !str(c.draft).trim();
            send.textContent = c.sending ? "Отправляем…" : "Отправить";
        }
        var err = panel.querySelector(".sf-c-err");
        if (err) {
            err.hidden = !c.sendError;
            err.textContent = c.sendError || "";
        }
    }

    /* ---------------- СОСТОЯНИЯ ЛЕНТЫ (skeleton / error / empty) ---------------- */

    function buildSkeleton() {
        var wrap = mk("div", "sf-skeleton");
        wrap.setAttribute("role", "status");
        wrap.setAttribute("aria-live", "polite");
        wrap.appendChild(mk("div", "sf-loading-label", "Загружаем ленту…"));
        for (var i = 0; i < 2; i++) {
            var card = mk("div", "sf-sk-card");
            card.setAttribute("aria-hidden", "true");
            var row = mk("div", "sf-sk-row");
            row.appendChild(mk("span", "sf-sk sf-sk-av"));
            var stack = mk("span", "sf-sk-stack");
            stack.appendChild(mk("span", "sf-sk sf-sk-l1"));
            stack.appendChild(mk("span", "sf-sk sf-sk-l2"));
            row.appendChild(stack);
            card.appendChild(row);
            card.appendChild(mk("span", "sf-sk sf-sk-title"));
            card.appendChild(mk("span", "sf-sk sf-sk-line sf-sk-90"));
            card.appendChild(mk("span", "sf-sk sf-sk-line sf-sk-70"));
            var pills = mk("div", "sf-sk-pills");
            for (var j = 0; j < 5; j++) pills.appendChild(mk("span", "sf-sk sf-sk-pill"));
            card.appendChild(pills);
            wrap.appendChild(card);
        }
        return wrap;
    }

    function buildStateBox(kind, message) {
        var box = mk("div", "sf-state sf-state-" + kind);
        box.appendChild(mk("div", "sf-state-ico", kind === "error" ? "⚠" : "✦"));
        box.appendChild(mk("div", "sf-state-title", kind === "error" ? "Не удалось загрузить ленту" : "Пока никого нет"));
        var text = kind === "error"
            ? (message || "Проверьте соединение и попробуйте ещё раз.")
            : "Здесь появятся посты сообщества. Будьте первым — поделитесь опытом.";
        box.appendChild(mk("div", "sf-state-text", text));
        var retry = mk("button", "sf-retry", "Повторить");
        retry.type = "button";
        retry.setAttribute("data-sf-act", "retry");
        box.appendChild(retry);
        return box;
    }

    /* ---------------- КАРКАС ЛЕНТЫ ---------------- */

    function buildFeed() {
        var sec = mk("section", "home-feed sf-feed");
        sec.id = FEED_ID;
        sec.setAttribute("aria-label", "Посты сообщества");

        var head = mk("header", "sf-head");
        var main = mk("div", "sf-head-main");
        main.appendChild(mk("div", "sf-eyebrow", "Посты сообщества"));
        main.appendChild(mk("h2", "sf-title", "Пульс"));
        main.appendChild(mk("p", "sf-sub", "Опыт и мысли о саморазвитии"));
        head.appendChild(main);

        var cbtn = mk("button", "sf-compose-btn");
        cbtn.type = "button";
        cbtn.setAttribute("data-sf-act", "compose");
        cbtn.appendChild(iconNode("plus"));
        cbtn.appendChild(mk("span", "sf-compose-label", "Выложить пост"));
        head.appendChild(cbtn);
        sec.appendChild(head);

        sec.appendChild(mk("div", "sf-list"));

        var foot = mk("div", "sf-foot");
        var msg = mk("div", "sf-more-msg");
        msg.hidden = true;
        foot.appendChild(msg);
        var more = mk("button", "sf-more-btn", "Показать ещё");
        more.type = "button";
        more.setAttribute("data-sf-act", "more");
        more.hidden = true;
        foot.appendChild(more);
        var end = mk("div", "sf-end", "Больше постов пока нет");
        end.hidden = true;
        foot.appendChild(end);
        sec.appendChild(foot);
        return sec;
    }

    function updateFooter(feed) {
        if (!feed) return;
        var more = feed.querySelector(".sf-more-btn");
        var end = feed.querySelector(".sf-end");
        var msg = feed.querySelector(".sf-more-msg");
        var hasMore = S.nextBeforeId != null;
        if (msg) {
            msg.hidden = !S.moreError;
            msg.textContent = S.moreError ? ("Не удалось загрузить ещё: " + S.moreError) : "";
        }
        if (more) {
            more.hidden = !hasMore;
            more.disabled = !!S.loadingMore;
            more.textContent = S.loadingMore ? "Загружаем…" : (S.moreError ? "Повторить" : "Показать ещё");
        }
        if (end) end.hidden = !(S.loaded && !hasMore && S.posts.length > 0 && !S.error);
    }

    function paintFeed(feed) {
        if (!feed) return;
        var list = feed.querySelector(".sf-list");
        if (!list) return;
        clearNode(list);

        if (!S.loaded && S.error) {
            list.appendChild(buildStateBox("error", S.error));
            updateFooter(feed);
            return;
        }
        if (!S.loaded) {
            list.appendChild(buildSkeleton());
            updateFooter(feed);
            return;
        }
        if (!S.posts.length) {
            list.appendChild(buildStateBox("empty", ""));
            updateFooter(feed);
            return;
        }
        var frag = document.createDocumentFragment();
        for (var i = 0; i < S.posts.length; i++) {
            frag.appendChild(buildCard(S.posts[i]));
        }
        list.appendChild(frag);
        updateFooter(feed);
    }

    function renderFeed() {
        var feed = mount();
        if (!feed) return;
        paintFeed(feed);
    }

    /* ---------------- МОНТИРОВАНИЕ ---------------- */

    function hideLegacyPanels() {
        for (var i = 0; i < HIDDEN_IDS.length; i++) {
            var n = byId(HIDDEN_IDS[i]);
            if (n && n.style) {
                try {
                    if (n.style.getPropertyValue("display") !== "none") {
                        n.style.setProperty("display", "none", "important");
                    }
                } catch (e) { /* тихо */ }
            }
        }
    }

    function bindFeed(feed) {
        if (!feed || feed.__sfBound) return;
        feed.__sfBound = true;
        feed.addEventListener("click", onFeedClick, false);
        feed.addEventListener("input", onFeedInput, false);
        feed.addEventListener("submit", onFeedSubmit, false);
        feed.addEventListener("keydown", onFeedKeydown, false);
    }

    /* Ставим ленту после «цепочки» ui_home, идущей от hero. */
    function placeAfterChain(host, feed, hero) {
        var anchor = hero;
        var n = anchor.nextElementSibling;
        while (n && n !== feed && n.id && CHAIN_IDS.indexOf(n.id) >= 0) {
            anchor = n;
            n = n.nextElementSibling;
        }
        if (anchor.nextElementSibling !== feed) host.insertBefore(feed, anchor.nextSibling);
    }

    function waitForHero() {
        if (ui.heroTimer) return;
        var started = Date.now();
        ui.heroTimer = setInterval(function () {
            var hero = byId(HERO_ID);
            if (hero) {
                clearInterval(ui.heroTimer);
                ui.heroTimer = null;
                mount();
                return;
            }
            if (Date.now() - started > HERO_WAIT_MS) {
                clearInterval(ui.heroTimer);
                ui.heroTimer = null;
                ui.fallback = true;
                mount();
            }
        }, 180);
    }

    function mount() {
        var host = byId(HOST_ID);
        if (!host) return null;
        hideLegacyPanels();
        var feed = byId(FEED_ID);
        var isNew = false;
        if (!feed) {
            feed = buildFeed();
            isNew = true;
        }
        if (!feed.__sfBound) bindFeed(feed);

        var hero = byId(HERO_ID);
        if (hero && hero.parentNode === host) {
            ui.fallback = false;
            if (ui.heroTimer) { clearInterval(ui.heroTimer); ui.heroTimer = null; }
            placeAfterChain(host, feed, hero);
        } else if (ui.fallback) {
            if (feed.parentNode !== host) host.insertBefore(feed, host.firstChild || null);
        } else {
            waitForHero();
        }
        if (isNew || !feed.__sfRendered) {
            feed.__sfRendered = true;
            paintFeed(feed);
        }
        return feed;
    }

    /* ---------------- СОБЫТИЯ DOM ---------------- */

    function onFeedClick(ev) {
        var btn = closestByAttr(ev.target, "data-sf-act");
        if (!btn) return;
        var act = btn.getAttribute("data-sf-act");
        if (act === "compose") { openComposer(); return; }
        if (act === "retry") { refresh(); return; }
        if (act === "more") { loadMore(); return; }
        var card = closestByClass(btn, "sf-card");
        if (!card) return;
        var id = card.getAttribute("data-post-id");
        if (act === "react") react(id, btn.getAttribute("data-rx"));
        else if (act === "comments") toggleComments(id);
        else if (act === "comments-retry") { var cc = commentsState(id); if (!cc.loading) loadComments(id); }
        else if (act === "repost") toggleRepost(id);
        else if (act === "delete") deletePost(id);
    }

    function onFeedInput(ev) {
        var t = ev.target;
        if (!t || !t.classList || !t.classList.contains("sf-c-input")) return;
        var card = closestByClass(t, "sf-card");
        if (!card) return;
        var c = commentsState(card.getAttribute("data-post-id"));
        c.draft = t.value;
        var send = t.form && t.form.querySelector ? t.form.querySelector(".sf-c-send") : null;
        if (send) send.disabled = !!c.sending || !c.draft.trim();
        try {
            t.style.height = "auto";
            t.style.height = Math.min(t.scrollHeight, 140) + "px";
        } catch (e) { /* тихо */ }
    }

    function onFeedSubmit(ev) {
        var form = ev.target;
        if (!form || !form.classList || !form.classList.contains("sf-c-form")) return;
        ev.preventDefault();
        var card = closestByClass(form, "sf-card");
        if (!card) return;
        sendComment(card.getAttribute("data-post-id"));
    }

    function onFeedKeydown(ev) {
        if (!ev || ev.key !== "Enter" || !(ev.ctrlKey || ev.metaKey)) return;
        var t = ev.target;
        if (!t || !t.classList || !t.classList.contains("sf-c-input")) return;
        ev.preventDefault();
        var card = closestByClass(t, "sf-card");
        if (card) sendComment(card.getAttribute("data-post-id"));
    }

    /* ---------------- ДЕЙСТВИЯ ---------------- */

    function react(id, reaction) {
        var post = findPost(id);
        if (!post || !REACTION_MAP[reaction]) return Promise.resolve(false);
        var key = String(id) + ":rx";
        if (S.busy[key]) return Promise.resolve(false);
        S.busy[key] = true;
        var card = findCard(id);
        if (card) {
            var btns = card.querySelectorAll(".sf-rx");
            for (var i = 0; i < btns.length; i++) { btns[i].disabled = true; btns[i].classList.add("is-busy"); }
        }
        return apiCall("/social/posts/" + encodeURIComponent(String(id)) + "/reactions", {
            method: "POST",
            body: { reaction: reaction }
        }).then(function (data) {
            delete S.busy[key];
            if (data && data.reactions && typeof data.reactions === "object") post.reactions = normalizeReactions(data.reactions);
            if (data && has(data, "my_reaction")) post.my_reaction = data.my_reaction || null;
            var c2 = findCard(id);
            paintReactions(c2, post);
            if (c2) {
                var bs = c2.querySelectorAll(".sf-rx");
                for (var j = 0; j < bs.length; j++) { bs[j].disabled = false; bs[j].classList.remove("is-busy"); }
            }
            return true;
        }).catch(function (err) {
            delete S.busy[key];
            var c2 = findCard(id);
            paintReactions(c2, post);
            if (c2) {
                var bs = c2.querySelectorAll(".sf-rx");
                for (var j = 0; j < bs.length; j++) { bs[j].disabled = false; bs[j].classList.remove("is-busy"); }
            }
            toast(err && err.message ? err.message : "Не удалось поставить реакцию");
            return false;
        });
    }

    function toggleComments(id) {
        var post = findPost(id);
        if (!post) return;
        var c = commentsState(id);
        c.open = !c.open;
        paintComments(findCard(id), post);
        if (c.open && !c.loaded && !c.loading) loadComments(id);
    }

    function loadComments(id) {
        var post = findPost(id);
        if (!post) return Promise.resolve(false);
        var c = commentsState(id);
        if (c.loading) return Promise.resolve(false);
        c.loading = true;
        c.error = "";
        paintComments(findCard(id), post);
        return apiCall("/social/posts/" + encodeURIComponent(String(id)) + "/comments?limit=" + COMMENTS_LIMIT, { method: "GET" })
            .then(function (data) {
                c.loading = false;
                c.loaded = true;
                c.error = "";
                c.items = asArray(data && data.comments);
                if (data && typeof data.total === "number") {
                    c.total = data.total;
                    post.comments_count = data.total;
                } else {
                    c.total = c.items.length;
                    post.comments_count = c.items.length;
                }
                paintComments(findCard(id), post);
                return true;
            })
            .catch(function (err) {
                c.loading = false;
                c.error = (err && err.message) ? err.message : "Не удалось загрузить комментарии";
                paintComments(findCard(id), post);
                return false;
            });
    }

    function sendComment(id) {
        var post = findPost(id);
        if (!post) return Promise.resolve(false);
        var c = commentsState(id);
        var text = str(c.draft).trim();
        if (!text || c.sending) return Promise.resolve(false);
        if (text.length > COMMENT_MAX) {
            c.sendError = "Комментарий слишком длинный (максимум " + COMMENT_MAX + " символов)";
            paintComments(findCard(id), post);
            return Promise.resolve(false);
        }
        c.sending = true;
        c.sendError = "";
        paintComments(findCard(id), post);
        return apiCall("/social/posts/" + encodeURIComponent(String(id)) + "/comments", {
            method: "POST",
            body: { text: text }
        }).then(function (data) {
            c.sending = false;
            var cc = data && typeof data.comments_count === "number" ? data.comments_count : null;
            if (cc != null) { c.total = cc; post.comments_count = cc; }
            c.draft = "";
            c.sendError = "";
            if (c.loaded && data && data.comment && typeof data.comment === "object") {
                var dup = false;
                for (var i = 0; i < c.items.length; i++) {
                    if (c.items[i] && data.comment.id != null && c.items[i].id === data.comment.id) { dup = true; break; }
                }
                if (!dup) c.items = c.items.concat([data.comment]);
                if (cc == null) post.comments_count = c.items.length;
                paintComments(findCard(id), post);
            } else {
                paintComments(findCard(id), post);
                loadComments(id);
            }
            return true;
        }).catch(function (err) {
            c.sending = false;
            c.sendError = (err && err.message) ? err.message : "Не удалось отправить комментарий";
            paintComments(findCard(id), post);
            return false;
        });
    }

    function toggleRepost(id) {
        var post = findPost(id);
        if (!post) return Promise.resolve(false);
        var key = String(id) + ":repost";
        if (S.busy[key]) return Promise.resolve(false);
        S.busy[key] = true;
        var card = findCard(id);
        var btn = card ? card.querySelector(".sf-act-repost") : null;
        if (btn) { btn.disabled = true; btn.classList.add("is-busy"); }
        return apiCall("/social/posts/" + encodeURIComponent(String(id)) + "/repost", { method: "POST", body: {} })
            .then(function (data) {
                delete S.busy[key];
                if (data && typeof data.reposted !== "undefined") post.reposted = !!data.reposted;
                if (data && typeof data.reposts_count === "number") post.reposts_count = data.reposts_count;
                var c2 = findCard(id);
                if (c2) {
                    var b2 = c2.querySelector(".sf-act-repost");
                    if (b2) { b2.disabled = false; b2.classList.remove("is-busy"); }
                }
                paintRepostButton(c2, post);
                return true;
            })
            .catch(function (err) {
                delete S.busy[key];
                var c2 = findCard(id);
                if (c2) {
                    var b2 = c2.querySelector(".sf-act-repost");
                    if (b2) { b2.disabled = false; b2.classList.remove("is-busy"); }
                }
                paintRepostButton(c2, post);
                toast(err && err.message ? err.message : "Не удалось сделать репост");
                return false;
            });
    }

    function deletePost(id) {
        var post = findPost(id);
        if (!post || post.mine !== true) return Promise.resolve(false);
        var key = String(id) + ":del";
        if (S.busy[key]) return Promise.resolve(false);
        var ok = false;
        try { ok = window.confirm("Удалить этот пост? Это действие нельзя отменить."); } catch (e) { ok = true; }
        if (!ok) return Promise.resolve(false);
        S.busy[key] = true;
        var card = findCard(id);
        if (card) card.classList.add("is-deleting");
        return apiCall("/social/posts/" + encodeURIComponent(String(id)), { method: "DELETE" })
            .then(function () {
                delete S.busy[key];
                var k = String(id);
                S.posts = S.posts.filter(function (p) { return String(p.id) !== k; });
                delete S.comments[k];
                renderFeed();
                toast("Пост удалён");
                return true;
            })
            .catch(function (err) {
                delete S.busy[key];
                var c2 = findCard(id);
                if (c2) c2.classList.remove("is-deleting");
                toast(err && err.message ? err.message : "Не удалось удалить пост");
                return false;
            });
    }

    /* ---------------- ЗАГРУЗКА ЛЕНТЫ ---------------- */

    function refresh() {
        mount();
        S.loadSeq++;
        var seq = S.loadSeq;
        S.error = "";
        S.moreError = "";
        S.loadingMore = false;
        if (!S.loaded) S.loading = true;
        renderFeed();
        return apiCall("/social/posts?limit=" + PAGE_LIMIT, { method: "GET" })
            .then(function (data) {
                if (seq !== S.loadSeq) return false;
                S.posts = asArray(data && data.posts);
                S.nextBeforeId = data && data.next_before_id != null ? data.next_before_id : null;
                S.loaded = true;
                S.loading = false;
                S.loadingMore = false;
                S.moreError = "";
                renderFeed();
                return true;
            })
            .catch(function (err) {
                if (seq !== S.loadSeq) return false;
                S.loading = false;
                var msg = (err && err.message) ? err.message : "Не удалось загрузить ленту";
                if (S.posts.length) {
                    toast("Не удалось обновить ленту: " + msg);
                    renderFeed();
                } else {
                    S.error = msg;
                    renderFeed();
                }
                return false;
            });
    }

    function loadMore() {
        if (S.loadingMore || S.loading) return Promise.resolve(false);
        if (S.nextBeforeId == null) return Promise.resolve(false);
        var seq = S.loadSeq;
        S.loadingMore = true;
        S.moreError = "";
        renderFeed();
        return apiCall("/social/posts?limit=" + PAGE_LIMIT + "&before_id=" + encodeURIComponent(String(S.nextBeforeId)), { method: "GET" })
            .then(function (data) {
                if (seq !== S.loadSeq) return false;
                var incoming = asArray(data && data.posts);
                var seen = {};
                for (var i = 0; i < S.posts.length; i++) seen[String(S.posts[i].id)] = true;
                for (var j = 0; j < incoming.length; j++) {
                    var p = incoming[j];
                    if (!p || seen[String(p.id)]) continue;
                    seen[String(p.id)] = true;
                    S.posts.push(p);
                }
                S.nextBeforeId = data && data.next_before_id != null ? data.next_before_id : null;
                S.loadingMore = false;
                S.moreError = "";
                renderFeed();
                return true;
            })
            .catch(function (err) {
                if (seq !== S.loadSeq) return false;
                S.loadingMore = false;
                S.moreError = (err && err.message) ? err.message : "Нет связи с сервером";
                renderFeed();
                return false;
            });
    }

    function upsertPostTop(post) {
        if (!post || typeof post !== "object" || post.id == null) return;
        var k = String(post.id);
        var out = [];
        for (var i = 0; i < S.posts.length; i++) {
            if (S.posts[i] && String(S.posts[i].id) !== k) out.push(S.posts[i]);
        }
        out.unshift(post);
        S.posts = out;
    }

    function publish(payload) {
        if (!payload || typeof payload !== "object") {
            toast("Не удалось опубликовать пост");
            return Promise.resolve(false);
        }
        return apiCall("/social/posts", { method: "POST", body: payload })
            .then(function (data) {
                var post = data && data.post;
                if (post && typeof post === "object") {
                    /* отменяем возможные устаревшие refresh/loadMore, чтобы новый пост не пропал */
                    S.loadSeq++;
                    S.loading = false;
                    S.loadingMore = false;
                    S.loaded = true;
                    S.error = "";
                    upsertPostTop(post);
                    renderFeed();
                } else {
                    refresh();
                }
                toast("Пост опубликован");
                return true;
            })
            .catch(function (err) {
                toast("Не удалось опубликовать пост" + (err && err.message ? ": " + err.message : ""));
                return false;
            });
    }

    function openComposer() {
        var C = window.SynapsePostComposer;
        if (!C || typeof C.open !== "function") {
            toast("Редактор поста не загрузился");
            return false;
        }
        try {
            var res = C.open({
                onSubmit: function (payload) { return publish(payload); }
            });
            if (res && typeof res.catch === "function") {
                res.catch(function () { toast("Редактор поста не загрузился"); });
            }
            return true;
        } catch (e) {
            toast("Редактор поста не загрузился");
            return false;
        }
    }

    /* ---------------- ВХОД НА ГЛАВНУЮ / НАБЛЮДЕНИЕ ---------------- */

    function isHomeActive() {
        var host = byId(HOST_ID);
        return !!(host && host.classList && host.classList.contains("active"));
    }

    function enterHome() {
        try {
            hideLegacyPanels();
            mount();
            if (ui.enterTimer) return;
            ui.enterTimer = setTimeout(function () {
                ui.enterTimer = null;
                try {
                    mount();
                    if (isHomeActive()) refresh();
                } catch (e) { /* тихо */ }
            }, 60);
        } catch (e) { /* тихо */ }
    }

    function onHostMutation() {
        try {
            hideLegacyPanels();
            mount();
        } catch (e) { /* тихо */ }
    }

    function onHostClass() {
        var active = isHomeActive();
        if (active && !ui.lastActive) enterHome();
        ui.lastActive = active;
    }

    function observeHome() {
        var host = byId(HOST_ID);
        if (!host || typeof window.MutationObserver !== "function") return;
        if (ui.observer) { try { ui.observer.disconnect(); } catch (e) { /* тихо */ } }
        if (ui.attrObserver) { try { ui.attrObserver.disconnect(); } catch (e) { /* тихо */ } }
        ui.observer = new window.MutationObserver(onHostMutation);
        ui.observer.observe(host, { childList: true });
        ui.attrObserver = new window.MutationObserver(onHostClass);
        ui.attrObserver.observe(host, { attributes: true, attributeFilter: ["class"] });
    }

    function wrapSwitchView() {
        try {
            if (typeof window.switchView !== "function") return false;
            if (window.switchView.__sfWrapped) return true;
            var orig = window.switchView;
            var wrapped = function (name) {
                var res = orig.apply(this, arguments);
                try { if (String(name) === "home") enterHome(); } catch (e) { /* тихо */ }
                return res;
            };
            wrapped.__sfWrapped = true;
            wrapped.__sfOrig = orig;
            window.switchView = wrapped;
            return true;
        } catch (e) { return false; }
    }

    function retryHook() {
        if (wrapSwitchView()) return;
        if (ui.hookTries >= 25) return;
        ui.hookTries++;
        ui.hookTimer = setTimeout(function () {
            ui.hookTimer = null;
            wrapSwitchView();
            retryHook();
        }, 200);
    }

    /* Сторонние публикации: композер/другой модуль может прислать событие. */
    function onPostPublished(ev) {
        try {
            if (ev && ev.__sfHandled) return;
            if (ev) ev.__sfHandled = true;
            var detail = ev && ev.detail;
            var post = detail && (detail.post || detail);
            if (post && typeof post === "object" && post.id != null) {
                S.loaded = true;
                S.error = "";
                upsertPostTop(post);
                renderFeed();
            } else {
                refresh();
            }
        } catch (e) { /* тихо */ }
    }

    function bindGlobalEvents() {
        if (ui.eventsBound) return;
        ui.eventsBound = true;
        try {
            window.addEventListener("synapse:post-published", onPostPublished, false);
            document.addEventListener("synapse:post-published", onPostPublished, false);
        } catch (e) { /* тихо */ }
    }

    /* ---------------- ЗАПУСК ---------------- */

    function boot() {
        if (ui.booted) return;
        ui.booted = true;
        try {
            hideLegacyPanels();
            bindGlobalEvents();
            observeHome();
            ui.lastActive = isHomeActive();
            mount();
            if (!wrapSwitchView()) retryHook();
            if (ui.lastActive) refresh();
        } catch (e) {
            try { if (window.console && console.warn) console.warn("[social_feed] boot", e); } catch (e2) { /* тихо */ }
        }
    }

    var publicApi = {
        __ready: true,
        version: "1.0.0",
        refresh: refresh,
        publish: publish,
        loadMore: loadMore,
        openComposer: openComposer
    };
    window.SynapseSocialFeed = publicApi;

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () {
            try { boot(); } catch (e) { /* тихо */ }
        }, { once: true });
    } else {
        boot();
    }

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["social_feed"] = true;
})();
