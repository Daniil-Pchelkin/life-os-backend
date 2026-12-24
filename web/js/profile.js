/* ============================================================
   Synapse — профиль

   Экран профиля: шапка с аватаром и статистикой, фотографии,
   публикации, просмотр фото, переход в настройки и в чат.
   Данные: GET /social/profile, GET /social/profile/{id},
   POST /social/profile/photos, DELETE /social/profile/photos/{id}.

   Модуль сам рисует содержимое #view-profile (внутри #sp-root)
   и подменяет старый inline renderProfile().
   ============================================================ */
(function () {
    "use strict";

    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (window.SynapseProfile && window.SynapseProfile.__ready) return;

    var HOST_ID = "view-profile";
    var ROOT_ID = "sp-root";
    var FILE_INPUT_ID = "sp-photo-input";
    var MAX_PHOTOS = 12;
    var MAX_PHOTO_BYTES = 2 * 1024 * 1024;
    var MAX_SOURCE_BYTES = 40 * 1024 * 1024;
    var COMPRESS_ABOVE = 1.5 * 1024 * 1024;
    var MAX_SIDE = 1200;
    var JPEG_QUALITY = 0.85;

    var ALLOWED_TYPES = { "image/jpeg": true, "image/jpg": true, "image/png": true, "image/webp": true };
    var ALLOWED_EXT = /\.(jpe?g|png|webp)$/i;
    var DATA_IMAGE_RE = /^data:image\/(?:jpeg|png|webp);base64,/i;

    var ICON = {
        settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
        arrowLeft: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
        send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
        camera: '<path d="M4 8h3l1.6-2h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.2"/>',
        trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6.5 7 7.5 20h9L17.5 7"/><path d="M10 11v5.5M14 11v5.5"/>',
        x: '<path d="M6 6l12 12M18 6 6 18"/>',
        image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5-8 9"/>',
        refresh: '<path d="M20 11a8 8 0 0 0-14.9-3"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.9 3"/><path d="M20 20v-4h-4"/>',
        chat: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.6-.7L3 21l1.8-5A8.4 8.4 0 1 1 21 11.5Z"/>',
        note: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 12h6M9 16h4"/>',
        calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
        alert: '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17h.01"/>',
        chevronLeft: '<path d="m14.5 5-7 7 7 7"/>',
        chevronRight: '<path d="m9.5 5 7 7-7 7"/>'
    };

    var S = {
        inited: false,
        host: null,
        root: null,
        myId: null,
        targetId: null,
        pendingName: "",
        data: null,
        loading: false,
        loadingKey: null,
        loadedKey: null,
        error: null,
        seq: 0,
        leftProfile: false,
        uploading: false,
        deleting: {},
        avatarFailed: false,
        badPhotos: {},
        lightbox: null,
        focusAfterPaint: null,
        lockApplied: false,
        lastView: null,
        returnView: null,
        returnToOwn: false
    };

    var toastEl = null;
    var toastTimer = 0;
    var toastHideTimer = 0;

    /* ------------------------------------------------ helpers -- */

    function isPlainObject(v) {
        return !!v && typeof v === "object" && !Array.isArray(v);
    }

    function text(v) {
        return typeof v === "string" ? v.trim() : "";
    }

    function esc(v) {
        return String(v == null ? "" : v).replace(/[&<>"']/g, function (ch) {
            if (ch === "&") return "&amp;";
            if (ch === "<") return "&lt;";
            if (ch === ">") return "&gt;";
            if (ch === '"') return "&quot;";
            return "&#39;";
        });
    }

    function toInt(v) {
        var n = Number(v);
        return isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
    }

    function fmtInt(n) {
        return String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, "\u2009");
    }

    function plural(n, one, few, many) {
        var abs = Math.abs(n) % 100;
        var last = abs % 10;
        if (abs > 10 && abs < 20) return many;
        if (last > 1 && last < 5) return few;
        if (last === 1) return one;
        return many;
    }

    function icon(name, extraClass) {
        return '<svg class="sp-icon' + (extraClass ? " " + extraClass : "") + '" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICON[name] || "") + "</svg>";
    }

    function userError(message) {
        var err = new Error(message);
        err.userMessage = message;
        return err;
    }

    function cleanHint(v) {
        if (typeof v !== "string") return "";
        return v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    }

    /* ------------------------------------------- urls and data -- */

    /*
     * Корневые ссылки с бэка ("/social/photos/...") живут на API-хосте,
     * а не на статическом фронте, поэтому подставляем API_BASE_URL.
     * Для видео data:-ссылки не разрешаем.
     */
    function resolveMediaUrl(raw, allowDataImage) {
        if (typeof raw !== "string") return "";
        var u = raw.trim();
        if (!u || /[\u0000-\u001f\u007f]/.test(u)) return "";
        if (/^https?:\/\//i.test(u)) return u;
        if (allowDataImage === true && DATA_IMAGE_RE.test(u)) return u;
        if (u.charAt(0) === "/" && u.charAt(1) !== "/" && u.charAt(1) !== "\\") {
            var base = typeof window.API_BASE_URL === "string" ? window.API_BASE_URL : "";
            return base + u;
        }
        return "";
    }

    function normalizePhoto(p, index) {
        var id = p && p.id != null ? p.id : null;
        var url = p && typeof p.url === "string" ? p.url.trim() : "";
        return {
            _k: id != null ? "id:" + String(id) : "p:" + index + ":" + url,
            id: id,
            url: url,
            created_at: p && p.created_at != null ? p.created_at : null
        };
    }

    function normalizePhotos(list) {
        var out = [];
        for (var i = 0; i < list.length; i++) {
            if (isPlainObject(list[i])) out.push(normalizePhoto(list[i], out.length));
        }
        return out;
    }

    function normalizeProfile(raw, targetId) {
        var isMe = raw.is_me === true || (raw.is_me == null && targetId == null);
        var xp = toInt(raw.xp);
        var lvl = Number(raw.level);
        var level = isFinite(lvl) && lvl >= 1 ? Math.floor(lvl) : (Math.floor(xp / 100) + 1);
        var posts = Array.isArray(raw.posts) ? raw.posts.filter(isPlainObject) : [];
        return {
            is_me: isMe,
            can_message: raw.can_message !== false,
            telegram_id: raw.telegram_id != null ? raw.telegram_id : (raw.user_id != null ? raw.user_id : null),
            username: text(raw.username),
            avatar_url: text(raw.avatar_url),
            xp: xp,
            level: level,
            streak: toInt(raw.streak),
            photos: normalizePhotos(Array.isArray(raw.photos) ? raw.photos : []),
            posts: posts,
            posts_count: raw.posts_count != null ? toInt(raw.posts_count) : posts.length
        };
    }

    function displayName(data) {
        var fromData = data ? text(data.username) : "";
        if (fromData) return fromData;
        if (S.pendingName) return S.pendingName;
        return "Пользователь";
    }

    /* Выбранный в настройках знак-медальон (state.avatarId, его пишет
       chooseAvatar из index.html). Фото профиля с сервера важнее знака. */
    function chosenAvatarId() {
        try {
            if (typeof state === "undefined" || !state) return "";
            var id = state.avatarId;
            if (typeof id !== "string" || !id) return "";
            if (window.AvatarKit && typeof window.AvatarKit.get === "function") {
                return window.AvatarKit.get(id) ? id : "";
            }
        } catch (e) {}
        return "";
    }

    function initialOf(name) {
        var s = String(name || "").replace(/^@+/, "").trim();
        if (!s) return "?";
        var chars = Array.from(s);
        return String(chars[0] || "?").toUpperCase();
    }

    function normalizeTags(raw) {
        var source = [];
        if (Array.isArray(raw)) source = raw;
        else if (typeof raw === "string") source = raw.split(/[,;\n]+/);
        var out = [];
        var seen = {};
        for (var i = 0; i < source.length && out.length < 12; i++) {
            if (typeof source[i] !== "string") continue;
            var t = source[i].trim().replace(/^#+/, "").trim();
            if (!t) continue;
            t = t.slice(0, 40);
            var k = t.toLowerCase();
            if (seen[k]) continue;
            seen[k] = true;
            out.push(t);
        }
        return out;
    }

    function parseDate(value) {
        if (value == null || value === "") return null;
        var d;
        if (typeof value === "number" && isFinite(value)) {
            d = new Date(value < 1e12 ? value * 1000 : value);
        } else if (typeof value === "string") {
            var s = value.trim();
            if (!s) return null;
            d = new Date(s);
        } else if (value instanceof Date) {
            d = value;
        } else {
            return null;
        }
        return isNaN(d.getTime()) ? null : d;
    }

    function formatDate(value) {
        var d = parseDate(value);
        if (!d) return "";
        try {
            return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(d);
        } catch (e) {
            var day = String(d.getDate());
            var month = String(d.getMonth() + 1);
            return (day.length < 2 ? "0" + day : day) + "." + (month.length < 2 ? "0" + month : month) + "." + d.getFullYear();
        }
    }

    function datetimeAttr(value) {
        if (typeof value === "number" && isFinite(value)) {
            var d = new Date(value < 1e12 ? value * 1000 : value);
            return isNaN(d.getTime()) ? "" : d.toISOString();
        }
        return typeof value === "string" ? value.trim() : "";
    }

    function apiErrorText(res, fallback) {
        var st = res && Number(res.status) ? Number(res.status) : 0;
        if (st === 401) return "Нужно снова войти в профиль.";
        if (st === 403) return "Нет доступа к этому действию.";
        if (st === 404) return "Профиль или фото уже недоступны.";
        if (st === 413) return "Фото больше 2 МБ. Попробуйте выбрать файл поменьше.";
        if (!st) return "Нет связи с сервером. Проверьте подключение и попробуйте ещё раз.";
        return fallback;
    }

    function errorInfo(res, targetId) {
        var st = res && Number(res.status) ? Number(res.status) : 0;
        if (st === 404) {
            return {
                title: targetId == null ? "Профиль недоступен" : "Профиль не найден",
                hint: targetId == null ? "Не удалось открыть ваш профиль. Попробуйте обновить экран." : "Возможно, ссылка устарела или пользователь скрыл профиль."
            };
        }
        if (st === 401 || st === 403) {
            return { title: "Нет доступа к профилю", hint: "Войдите в аккаунт ещё раз или откройте приложение из Telegram." };
        }
        if (!st) {
            return { title: "Нет связи", hint: "Проверьте подключение к интернету и попробуйте ещё раз." };
        }
        return { title: "Не удалось загрузить профиль", hint: "Сервер не ответил. Попробуйте ещё раз чуть позже." };
    }

    function parseMaybeJson(data) {
        if (typeof data === "string") {
            try { return JSON.parse(data); } catch (e) { return data; }
        }
        return data;
    }

    function callApi(path, options) {
        if (typeof window.apiFetch !== "function") return Promise.reject(new Error("api_unavailable"));
        return Promise.resolve().then(function () {
            return window.apiFetch(path, options || { method: "GET" });
        });
    }

    /* -------------------------------------------- module state -- */

    function activeView() {
        if (typeof window.__currentView === "string" && window.__currentView) return window.__currentView;
        var v = document.querySelector(".view.active");
        return v && v.id ? v.id.replace(/^view-/, "") : "";
    }

    function keyFor(targetId) {
        return targetId == null ? "me" : "user:" + String(targetId);
    }

    function normalizeTarget(userId) {
        if (userId == null) return null;
        var s = String(userId).trim();
        if (!s) return null;
        if (S.myId != null && s === String(S.myId)) return null;
        return s;
    }

    function setScrollLock(on) {
        var want = !!on;
        if (S.lockApplied === want) return;
        S.lockApplied = want;
        if (document.body) document.body.classList.toggle("sp-lightbox-open", want);
    }

    function toast(message) {
        if (typeof window.showToast === "function") {
            try { window.showToast(message); return; } catch (e) {}
        }
        if (!document.body) return;
        if (!toastEl || !toastEl.isConnected) {
            toastEl = document.createElement("div");
            toastEl.className = "sp-toast";
            toastEl.setAttribute("role", "status");
            toastEl.setAttribute("aria-live", "polite");
            toastEl.hidden = true;
            document.body.appendChild(toastEl);
        }
        toastEl.textContent = message;
        toastEl.hidden = false;
        toastEl.classList.remove("sp-toast-show");
        void toastEl.offsetWidth;
        toastEl.classList.add("sp-toast-show");
        if (toastTimer) clearTimeout(toastTimer);
        if (toastHideTimer) clearTimeout(toastHideTimer);
        toastTimer = setTimeout(function () {
            if (!toastEl) return;
            toastEl.classList.remove("sp-toast-show");
            toastHideTimer = setTimeout(function () {
                if (toastEl) toastEl.hidden = true;
            }, 240);
        }, 2800);
    }

    /* ----------------------------------------------- rendering -- */

    function avatarHtml(data) {
        var name = displayName(data);
        var alt = "Аватар: " + name;
        var url = S.avatarFailed ? "" : resolveMediaUrl(data.avatar_url, true);
        if (url) {
            return '<div class="sp-avatar-wrap"><span class="sp-avatar-halo" aria-hidden="true"></span><div class="sp-avatar">' +
                '<img class="sp-avatar-img" data-sp-avatar-img src="' + esc(url) + '" alt="' + esc(alt) + '" decoding="async" referrerpolicy="no-referrer">' +
                "</div></div>";
        }
        var kitId = chosenAvatarId();
        if (kitId && window.AvatarKit && typeof window.AvatarKit.html === "function") {
            return '<div class="sp-avatar-wrap"><span class="sp-avatar-halo" aria-hidden="true"></span>' +
                '<div class="sp-avatar sp-avatar-kit" role="img" aria-label="' + esc(alt) + '">' +
                window.AvatarKit.html(kitId, "av-xl") +
                "</div></div>";
        }
        return '<div class="sp-avatar-wrap"><span class="sp-avatar-halo" aria-hidden="true"></span><div class="sp-avatar">' +
            '<span class="sp-avatar-initial" role="img" aria-label="' + esc(alt) + '">' + esc(initialOf(name)) + "</span>" +
            "</div></div>";
    }

    function statHtml(value, label, unit, aria) {
        return '<div class="sp-stat" role="listitem" aria-label="' + esc(aria) + '">' +
            '<span class="sp-stat-value"><span class="sp-stat-number">' + esc(value) + "</span>" +
            (unit ? '<span class="sp-stat-unit">' + esc(unit) + "</span>" : "") + "</span>" +
            '<span class="sp-stat-label">' + esc(label) + "</span>" +
            "</div>";
    }

    function heroHtml(data) {
        var name = displayName(data);
        var isMe = data.is_me;
        var level = data.level;
        var xp = data.xp;
        var streak = data.streak;
        var days = plural(streak, "день", "дня", "дней");
        var actions = "";
        if (isMe) {
            actions = '<button type="button" class="sp-btn sp-btn-soft" data-sp-action="settings">' + icon("settings") + "<span>Настройки</span></button>";
        } else {
            actions = '<button type="button" class="sp-btn sp-btn-ghost" data-sp-action="back">' + icon("arrowLeft") + "<span>Назад</span></button>";
            if (data.can_message) {
                actions += '<button type="button" class="sp-btn sp-btn-gold" data-sp-action="message" title="Написать ' + esc(name) + '">' + icon("send") + "<span>Написать</span></button>";
            }
        }
        return '<header class="sp-hero">' +
            '<div class="sp-hero-glow" aria-hidden="true"></div>' +
            '<div class="sp-hero-head">' + avatarHtml(data) +
                '<div class="sp-ident">' +
                    '<span class="sp-eyebrow">' + (isMe ? "Мой профиль" : "Профиль участника") + "</span>" +
                    '<h1 class="sp-name">' + esc(name) + "</h1>" +
                "</div>" +
            "</div>" +
            '<div class="sp-stats" role="list" aria-label="Статистика профиля">' +
                statHtml(String(level), "Уровень", "", "Уровень: " + level) +
                statHtml(fmtInt(xp), "Опыт", "XP", "Опыт: " + xp + " XP") +
                statHtml(String(streak), "Серия", days, "Серия: " + streak + " " + days + " подряд") +
            "</div>" +
            '<div class="sp-actions">' + actions + "</div>" +
        "</header>";
    }

    function addTileHtml(count) {
        var busy = S.uploading;
        var maxed = count >= MAX_PHOTOS;
        var disabled = busy || maxed;
        var inner;
        var aria;
        if (busy) {
            inner = '<span class="sp-spinner" aria-hidden="true"></span><span>Загрузка…</span>';
            aria = "Загрузка фото";
        } else if (maxed) {
            inner = icon("camera") + "<span>Лимит 12</span>";
            aria = "Достигнут лимит: 12 фото";
        } else {
            inner = icon("camera") + "<span>Добавить фото</span>";
            aria = "Добавить фото";
        }
        return '<button type="button" class="sp-photo-add" data-sp-action="add-photo" aria-label="' + aria + '"' +
            (disabled ? " disabled" : "") + (busy ? ' aria-busy="true"' : "") + ">" + inner + "</button>";
    }

    function photoTileHtml(photo, index) {
        var key = photo._k;
        var total = S.data && S.data.photos ? S.data.photos.length : 1;
        var label = "Фото " + (index + 1) + " из " + total;
        var src = S.badPhotos[key] ? "" : resolveMediaUrl(photo.url, true);
        var content;
        if (src) {
            content = '<img class="sp-photo-img" data-sp-photo-img data-sp-photo-key="' + esc(key) + '" src="' + esc(src) + '" alt="' + esc(label) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" draggable="false">';
        } else {
            content = '<span class="sp-photo-fallback" role="img" aria-label="Фото недоступно">' + icon("image") + "<span>Фото недоступно</span></span>";
        }
        var openBtn = '<button type="button" class="sp-photo-open" data-sp-photo-open="' + esc(key) + '" aria-label="' + esc("Открыть: " + label) + '"' + (src ? "" : " disabled") + ">" + content + "</button>";
        var delBtn = "";
        if (S.data && S.data.is_me && photo.id != null) {
            var busy = !!S.deleting[key];
            delBtn = '<button type="button" class="sp-photo-del' + (busy ? " sp-is-busy" : "") + '" data-sp-photo-del="' + esc(key) + '" aria-label="' + esc("Удалить: " + label) + '" title="Удалить фото"' + (busy ? ' disabled aria-busy="true"' : "") + ">" + icon("trash") + "</button>";
        }
        return '<div class="sp-photo-tile' + (src ? "" : " sp-photo-broken") + '">' + openBtn + delBtn + "</div>";
    }

    function emptyStateHtml(iconName, title, hint) {
        return '<div class="sp-empty">' +
            '<span class="sp-empty-icon" aria-hidden="true">' + icon(iconName) + "</span>" +
            '<p class="sp-empty-title">' + esc(title) + "</p>" +
            (hint ? '<p class="sp-empty-hint">' + esc(hint) + "</p>" : "") +
            "</div>";
    }

    function photosPanelHtml(data) {
        var photos = data.photos || [];
        var isMe = data.is_me;
        var countText = isMe ? (photos.length + " из " + MAX_PHOTOS) : (photos.length + " " + plural(photos.length, "фото", "фото", "фото"));
        var countAria = isMe ? ("Загружено " + photos.length + " из " + MAX_PHOTOS) : "";
        var head = '<div class="sp-section-head"><h2 class="sp-section-title" id="sp-photos-title">' + icon("image", "sp-section-icon") + "<span>Фотографии</span></h2>" +
            '<span class="sp-count"' + (countAria ? ' aria-label="' + esc(countAria) + '"' : "") + ">" + esc(countText) + "</span></div>";
        if (!isMe && photos.length === 0) {
            return '<section class="sp-panel sp-photos" aria-labelledby="sp-photos-title">' + head +
                emptyStateHtml("image", "Пока нет фотографий", "Пользователь ещё не добавил фото.") + "</section>";
        }
        var tiles = "";
        if (isMe) tiles += addTileHtml(photos.length);
        for (var i = 0; i < photos.length; i++) tiles += photoTileHtml(photos[i], i);
        var gridClass = "sp-photo-grid" + (isMe && photos.length === 0 ? " sp-photo-grid-empty" : "");
        var hint = "";
        if (isMe && photos.length === 0) hint = '<p class="sp-photos-hint">JPEG, PNG или WebP, до 2 МБ. Можно добавить до 12 фото.</p>';
        return '<section class="sp-panel sp-photos" aria-labelledby="sp-photos-title">' + head +
            '<div class="' + gridClass + '">' + tiles + "</div>" + hint + "</section>";
    }

    function postCardHtml(post) {
        var title = text(post.title);
        var body = text(post.body);
        var videoUrl = resolveMediaUrl(post.video_url, false);
        var tags = normalizeTags(post.tags);
        var dateText = formatDate(post.created_at);
        var content = "";
        if (title) content += '<h3 class="sp-post-title">' + esc(title) + "</h3>";
        if (body) content += '<p class="sp-post-text">' + esc(body) + "</p>";
        if (videoUrl) content += '<div class="sp-post-video"><video controls preload="metadata" playsinline src="' + esc(videoUrl) + '"></video></div>';
        if (tags.length) {
            content += '<ul class="sp-tags" aria-label="Теги">';
            for (var i = 0; i < tags.length; i++) content += '<li class="sp-tag">#' + esc(tags[i]) + "</li>";
            content += "</ul>";
        }
        if (!content) content = '<p class="sp-post-text sp-post-text-muted">Пост без текста</p>';
        var meta = "";
        if (dateText) {
            var dt = datetimeAttr(post.created_at);
            meta = '<time class="sp-date"' + (dt ? ' datetime="' + esc(dt) + '"' : "") + ">" + icon("calendar") + "<span>" + esc(dateText) + "</span></time>";
        }
        return '<article class="sp-post">' + content + '<div class="sp-post-foot">' + meta + "</div></article>";
    }

    function postsPanelHtml(data) {
        var posts = data.posts || [];
        var countText = posts.length + " " + plural(posts.length, "пост", "поста", "постов");
        var head = '<div class="sp-section-head"><h2 class="sp-section-title" id="sp-posts-title">' + icon("note", "sp-section-icon") + "<span>Посты</span></h2>" +
            (posts.length ? '<span class="sp-count">' + esc(countText) + "</span>" : "") + "</div>";
        if (!posts.length) {
            var hint = data.is_me ? "Вы ещё ничего не публиковали." : "У пользователя пока нет публикаций.";
            return '<section class="sp-panel sp-posts" aria-labelledby="sp-posts-title">' + head +
                emptyStateHtml("note", "Пока нет постов", hint) + "</section>";
        }
        var cards = "";
        for (var i = 0; i < posts.length; i++) cards += postCardHtml(posts[i]);
        return '<section class="sp-panel sp-posts" aria-labelledby="sp-posts-title">' + head +
            '<div class="sp-post-list">' + cards + "</div></section>";
    }

    function lightboxHtml() {
        if (!S.lightbox || !S.data) return "";
        var photos = S.data.photos || [];
        var index = -1;
        for (var i = 0; i < photos.length; i++) {
            if (photos[i]._k === S.lightbox) { index = i; break; }
        }
        if (index < 0) return "";
        var photo = photos[index];
        if (S.badPhotos[photo._k]) return "";
        var src = resolveMediaUrl(photo.url, true);
        if (!src) return "";
        var many = photos.length > 1;
        var caption = (index + 1) + " из " + photos.length;
        return '<div class="sp-lightbox" data-sp-lightbox-backdrop role="dialog" aria-modal="true" aria-label="Просмотр фото">' +
            '<div class="sp-lightbox-dialog">' +
                '<button type="button" class="sp-lightbox-close" data-sp-action="close-lightbox" aria-label="Закрыть просмотр">' + icon("x") + "</button>" +
                (many ? '<button type="button" class="sp-lightbox-nav sp-lightbox-prev" data-sp-action="lightbox-prev" aria-label="Предыдущее фото">' + icon("chevronLeft") + "</button>" : "") +
                '<figure class="sp-lightbox-figure">' +
                    '<img class="sp-lightbox-img" data-sp-lightbox-img data-sp-photo-key="' + esc(photo._k) + '" src="' + esc(src) + '" alt="' + esc("Фото " + (index + 1) + " из " + photos.length) + '" draggable="false">' +
                    '<figcaption class="sp-lightbox-caption">' + esc(caption) + "</figcaption>" +
                "</figure>" +
                (many ? '<button type="button" class="sp-lightbox-nav sp-lightbox-next" data-sp-action="lightbox-next" aria-label="Следующее фото">' + icon("chevronRight") + "</button>" : "") +
            "</div>" +
        "</div>";
    }

    function shellHtml(data) {
        return '<div class="sp-shell">' + heroHtml(data) +
            '<div class="sp-body">' + photosPanelHtml(data) + postsPanelHtml(data) + "</div>" +
            '<input type="file" id="' + FILE_INPUT_ID + '" class="sp-visually-hidden" accept="image/jpeg,image/png,image/webp" tabindex="-1" aria-hidden="true">' +
        "</div>";
    }

    function skeletonHtml() {
        var tile = '<span class="sp-skel sp-skel-tile"></span>';
        return '<div class="sp-shell">' +
            '<div class="sp-skel-hero" aria-hidden="true">' +
                '<div class="sp-skel-head"><span class="sp-skel sp-skel-avatar"></span><div class="sp-skel-lines"><span class="sp-skel sp-skel-line sp-skel-line-sm"></span><span class="sp-skel sp-skel-line sp-skel-line-lg"></span></div></div>' +
                '<div class="sp-skel-stats"><span class="sp-skel sp-skel-stat"></span><span class="sp-skel sp-skel-stat"></span><span class="sp-skel sp-skel-stat"></span></div>' +
                '<span class="sp-skel sp-skel-btn"></span>' +
            "</div>" +
            '<div class="sp-body">' +
                '<div class="sp-skel-panel" aria-hidden="true"><div class="sp-skel-row"><span class="sp-skel sp-skel-line sp-skel-line-title"></span><span class="sp-skel sp-skel-pill"></span></div><div class="sp-skel-grid">' + tile + tile + tile + tile + tile + tile + "</div></div>" +
                '<div class="sp-skel-panel" aria-hidden="true"><div class="sp-skel-row"><span class="sp-skel sp-skel-line sp-skel-line-title"></span></div><div class="sp-skel-post"><span class="sp-skel sp-skel-line sp-skel-line-mid"></span><span class="sp-skel sp-skel-line"></span><span class="sp-skel sp-skel-line"></span><span class="sp-skel sp-skel-line sp-skel-line-short"></span></div><div class="sp-skel-post"><span class="sp-skel sp-skel-line sp-skel-line-mid"></span><span class="sp-skel sp-skel-line"></span><span class="sp-skel sp-skel-line sp-skel-line-short"></span></div></div>' +
            "</div>" +
            '<span class="sp-visually-hidden" role="status">Загружаю профиль…</span>' +
        "</div>";
    }

    function errorHtml() {
        var err = S.error || {};
        var actions = '<button type="button" class="sp-btn sp-btn-gold" data-sp-action="retry">' + icon("refresh") + "<span>Повторить</span></button>";
        if (S.targetId != null) {
            actions += '<button type="button" class="sp-btn sp-btn-ghost" data-sp-action="back">' + icon("arrowLeft") + "<span>Назад</span></button>";
        }
        return '<div class="sp-shell"><div class="sp-error" role="alert">' +
            '<span class="sp-error-icon" aria-hidden="true">' + icon("alert") + "</span>" +
            '<h2 class="sp-error-title">' + esc(err.title || "Не удалось загрузить профиль") + "</h2>" +
            '<p class="sp-error-hint">' + esc(err.hint || "Попробуйте ещё раз.") + "</p>" +
            '<div class="sp-error-actions">' + actions + "</div>" +
        "</div></div>";
    }

    function applyFocus() {
        if (!S.focusAfterPaint || !S.root) return;
        var f = S.focusAfterPaint;
        S.focusAfterPaint = null;
        var target = null;
        var i;
        if (f === "lightbox") {
            target = S.root.querySelector('[data-sp-action="close-lightbox"]');
        } else if (f === "add") {
            target = S.root.querySelector('[data-sp-action="add-photo"]');
        } else if (f.indexOf("photo:") === 0) {
            var key = f.slice(6);
            var btns = S.root.querySelectorAll("[data-sp-photo-open]");
            for (i = 0; i < btns.length; i++) {
                if (btns[i].getAttribute("data-sp-photo-open") === key) { target = btns[i]; break; }
            }
        }
        if (target && typeof target.focus === "function" && !target.disabled) {
            try { target.focus({ preventScroll: true }); } catch (e) { try { target.focus(); } catch (e2) {} }
        }
    }

    function paint() {
        if (!ensureRoot()) return;
        var root = S.root;
        var mode = "loading";
        var html;
        if (S.loading) {
            html = skeletonHtml();
        } else if (S.error) {
            mode = "error";
            html = errorHtml();
        } else if (S.data) {
            mode = S.data.is_me ? "own" : "other";
            html = shellHtml(S.data) + lightboxHtml();
        } else {
            html = skeletonHtml();
        }
        root.setAttribute("data-sp-mode", mode);
        root.innerHTML = html;
        root.setAttribute("aria-busy", mode === "loading" ? "true" : "false");
        if (S.lightbox && !root.querySelector(".sp-lightbox")) S.lightbox = null;
        setScrollLock(!!S.lightbox);
        applyFocus();
    }

    /* ----------------------------------------------- root wiring -- */

    function bindRoot(root) {
        if (root.__spBound) return;
        root.__spBound = true;
        root.addEventListener("click", onClick);
        root.addEventListener("change", onChange);
        root.addEventListener("error", onError, true);
    }

    function ensureRoot() {
        var host = document.getElementById(HOST_ID);
        if (!host) { S.root = null; S.host = null; return false; }
        S.host = host;
        if (S.root && S.root.isConnected && S.root.parentNode === host) return true;
        var existing = document.getElementById(ROOT_ID);
        if (existing && existing.parentNode === host) {
            S.root = existing;
            bindRoot(existing);
            return true;
        }
        var root = document.createElement("div");
        root.id = ROOT_ID;
        root.className = "sp";
        root.setAttribute("data-sp-root", "");
        host.insertBefore(root, host.firstChild);
        S.root = root;
        bindRoot(root);
        return true;
    }

    function init() {
        if (S.inited) return true;
        var host = document.getElementById(HOST_ID);
        if (!host) return false;
        /* Убираем старую разметку профиля (личное дело, архетип и т.п.). */
        host.innerHTML = "";
        S.root = null;
        S.host = host;
        if (!ensureRoot()) return false;
        S.inited = true;
        document.addEventListener("keydown", onKeydown);
        window.addEventListener("synapse:open-profile", onOpenProfileEvent);
        window.addEventListener("pagehide", onPageHide);
        bindAvatarWatch();
        return true;
    }

    /* Настройки рисуют выбор знака в #avatar-picker (index.html). Когда
       выбор меняется, перерисовываем свой профиль — иначе медальон
       оставался бы старым до перезагрузки. */
    var avatarWatcher = null;
    function bindAvatarWatch() {
        if (avatarWatcher || typeof MutationObserver !== "function") return;
        var picker = document.getElementById("avatar-picker");
        if (!picker) return;
        avatarWatcher = new MutationObserver(function () {
            if (activeView() !== "profile") return;
            if (S.loading || !S.data || !S.data.is_me) return;
            paint();
        });
        avatarWatcher.observe(picker, {
            attributes: true,
            attributeFilter: ["class"],
            childList: true,
            subtree: true
        });
    }

    function leaveProfileView() {
        if (S.leftProfile) return;
        S.leftProfile = true;
        S.seq++;
        S.loading = false;
        S.loadingKey = null;
        S.loadedKey = null;
        S.error = null;
        S.data = null;
        S.targetId = null;
        S.pendingName = "";
        S.uploading = false;
        S.deleting = {};
        S.avatarFailed = false;
        S.badPhotos = {};
        S.lightbox = null;
        S.focusAfterPaint = null;
        setScrollLock(false);
        if (S.root) S.root.innerHTML = "";
    }

    function viewExists(name) {
        return typeof name === "string" && !!name && name !== "profile" && !!document.getElementById("view-" + name);
    }

    function goToView(name) {
        if (!viewExists(name)) return false;
        try {
            if (window.__NAV && typeof window.__NAV.go === "function") {
                window.__NAV.go(name);
                return true;
            }
            if (typeof window.switchView === "function") {
                window.switchView(name);
                return true;
            }
        } catch (e) {}
        return false;
    }

    function render() {
        if (!S.inited && !init()) return;
        var view = activeView();
        if (view !== "profile") {
            if (view) {
                S.lastView = view;
                S.returnView = view;
            }
            S.returnToOwn = false;
            leaveProfileView();
            return;
        }
        if (S.lastView && S.lastView !== "profile") S.returnView = S.lastView;
        S.lastView = "profile";
        S.leftProfile = false;
        var key = keyFor(S.targetId);
        if (S.loadedKey === key && S.data) { paint(); return; }
        if (S.loading && S.loadingKey === key) { paint(); return; }
        load();
    }

    function load() {
        if (!S.inited && !init()) return;
        var target = S.targetId;
        var key = keyFor(target);
        var seq = ++S.seq;
        S.loading = true;
        S.loadingKey = key;
        S.loadedKey = null;
        S.error = null;
        S.data = null;
        S.avatarFailed = false;
        S.badPhotos = {};
        S.lightbox = null;
        paint();

        var path = target == null ? "/social/profile" : "/social/profile/" + encodeURIComponent(String(target));
        var request;
        try {
            request = callApi(path, { method: "GET" });
        } catch (e) {
            request = Promise.reject(e);
        }
        request.then(function (res) {
            if (seq !== S.seq || keyFor(S.targetId) !== key) return;
            S.loading = false;
            S.loadingKey = null;
            var data = parseMaybeJson(res && res.data);
            if (!res || res.ok !== true || !data || typeof data !== "object" || Array.isArray(data)) {
                S.error = errorInfo(res, target);
                paint();
                return;
            }
            S.data = normalizeProfile(data, target);
            S.error = null;
            if (S.data.is_me) {
                var mid = S.data.telegram_id != null ? String(S.data.telegram_id) : "";
                if (!mid && target != null) mid = String(target);
                if (mid) S.myId = mid;
                if (S.targetId != null) S.targetId = null;
                S.pendingName = "";
            }
            S.loadedKey = keyFor(S.targetId);
            paint();
        }, function () {
            if (seq !== S.seq || keyFor(S.targetId) !== key) return;
            S.loading = false;
            S.loadingKey = null;
            S.error = { title: "Нет связи", hint: "Проверьте подключение к интернету и попробуйте ещё раз." };
            paint();
        }).catch(function () {
            if (seq !== S.seq) return;
            S.loading = false;
            S.loadingKey = null;
            S.error = { title: "Не удалось загрузить профиль", hint: "Попробуйте ещё раз чуть позже." };
            try { paint(); } catch (e) {}
        });
    }

    /* -------------------------------------------- public actions -- */

    /**
     * Открыть профиль. Без userId (или со своим id) — показать свой.
     * Возвращает управление сразу; данные подгружаются в фоне.
     */
    function open(userId, hintName) {
        if (userId && typeof userId === "object") {
            if (!hintName && typeof userId.username === "string") hintName = userId.username;
            if (userId.telegram_id != null) userId = userId.telegram_id;
            else if (userId.userId != null) userId = userId.userId;
            else if (userId.id != null) userId = userId.id;
            else userId = null;
        }
        if (!S.inited && !init()) return;
        var id = normalizeTarget(userId);
        var current = activeView();
        // «Назад» из чужого профиля всегда ведёт на свой, если открыли его
        // поверх профиля. Если открыли из другого раздела — вернём тот раздел.
        S.returnToOwn = current === "profile";
        if (current !== "profile") {
            if (current) {
                S.returnView = current;
                S.lastView = current;
            }
        }
        S.pendingName = id == null ? "" : cleanHint(hintName);
        S.lightbox = null;
        S.focusAfterPaint = null;
        S.avatarFailed = false;
        S.badPhotos = {};
        S.deleting = {};
        if (id !== S.targetId) S.uploading = false;
        S.targetId = id;
        if (current !== "profile") {
            if (typeof window.switchView === "function") {
                try { window.switchView("profile"); } catch (e) {}
            }
        }
        var key = keyFor(id);
        if (S.loading && S.loadingKey === key) { paint(); return; }
        if (S.loadedKey === key && S.data && S.data.is_me === (id == null)) { paint(); return; }
        load();
    }

    function close() {
        if (!S.inited && !init()) return;
        S.pendingName = "";
        S.lightbox = null;
        S.focusAfterPaint = null;
        S.avatarFailed = false;
        S.badPhotos = {};
        S.deleting = {};
        var wasOther = S.targetId != null;
        var back = S.returnView;
        var toOwn = S.returnToOwn;
        S.returnToOwn = false;
        S.targetId = null;
        if (activeView() !== "profile") {
            if (S.data && S.data.is_me) paint();
            else load();
            return;
        }
        if (wasOther && toOwn) {
            load();
            return;
        }
        if (!back && wasOther) {
            // Публичный профиль открыт напрямую, без предыдущего экрана:
            // возвращаемся к своему профилю.
            load();
            return;
        }
        if (!back && !wasOther && viewExists("more")) back = "more";
        if (back && goToView(back)) return;
        if (!wasOther && S.data && S.data.is_me) { paint(); return; }
        load();
    }

    function refresh() {
        if (!S.inited && !init()) return;
        load();
    }

    function onOpenProfileEvent(e) {
        var d = e && e.detail;
        if (d == null) return;
        if (typeof d === "string" || typeof d === "number") { open(d); return; }
        if (typeof d !== "object") return;
        var id = d.userId != null ? d.userId : (d.user_id != null ? d.user_id : d.telegram_id);
        if (id == null || id === "") return;
        open(id, typeof d.username === "string" ? d.username : "");
    }

    function openSettingsSafe() {
        if (typeof window.openSettings === "function") {
            try { window.openSettings(); return; } catch (e) {}
        }
        toast("Настройки временно недоступны.");
    }

    function writeMessage() {
        if (!S.data || S.data.is_me) return;
        var detail = {
            userId: S.data.telegram_id != null ? S.data.telegram_id : S.targetId,
            username: displayName(S.data)
        };
        var handled = false;
        if (window.SynapseChats && typeof window.SynapseChats.openChat === "function") {
            try {
                window.SynapseChats.openChat(detail.userId, detail.username);
                handled = true;
            } catch (e) {
                handled = false;
            }
        }
        if (handled) return;
        var ev;
        try {
            ev = new CustomEvent("synapse:open-chat", { detail: detail, cancelable: true });
        } catch (e) {
            ev = document.createEvent("CustomEvent");
            ev.initCustomEvent("synapse:open-chat", true, true, detail);
        }
        window.dispatchEvent(ev);
    }

    /* --------------------------------------------- photo viewing -- */

    function openLightbox(key) {
        if (!S.data) return;
        var photos = S.data.photos || [];
        var photo = null;
        for (var i = 0; i < photos.length; i++) {
            if (photos[i]._k === key) { photo = photos[i]; break; }
        }
        if (!photo || S.badPhotos[key] || !resolveMediaUrl(photo.url, true)) return;
        S.lightbox = key;
        S.focusAfterPaint = "lightbox";
        paint();
    }

    function closeLightbox(restoreFocus) {
        if (!S.lightbox) return;
        var key = S.lightbox;
        S.lightbox = null;
        if (restoreFocus !== false) S.focusAfterPaint = "photo:" + key;
        paint();
    }

    function stepLightbox(dir) {
        if (!S.data || !S.lightbox) return;
        var photos = S.data.photos || [];
        var index = -1;
        for (var i = 0; i < photos.length; i++) {
            if (photos[i]._k === S.lightbox) { index = i; break; }
        }
        if (index < 0) return;
        var count = photos.length;
        for (var step = 1; step <= count; step++) {
            var next = photos[(index + dir * step + count * step) % count];
            if (next && !S.badPhotos[next._k] && resolveMediaUrl(next.url, true)) {
                S.lightbox = next._k;
                S.focusAfterPaint = "lightbox";
                paint();
                return;
            }
        }
    }

    /* ------------------------------------------- upload and delete -- */

    function base64Bytes(dataUrl) {
        var comma = dataUrl.indexOf(",");
        if (comma < 0) return 0;
        var b64 = dataUrl.slice(comma + 1);
        var padding = b64.slice(-2) === "==" ? 2 : (b64.slice(-1) === "=" ? 1 : 0);
        return Math.max(0, Math.floor(b64.length * 3 / 4) - padding);
    }

    function readFileAsDataUrl(file) {
        return new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(typeof reader.result === "string" ? reader.result : ""); };
            reader.onerror = function () { reject(userError("Не удалось прочитать файл. Выберите другое фото.")); };
            reader.onabort = reader.onerror;
            reader.readAsDataURL(file);
        });
    }

    function loadImageFile(file) {
        return new Promise(function (resolve, reject) {
            if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") { reject(new Error("blob_unavailable")); return; }
            var url;
            try { url = URL.createObjectURL(file); } catch (e) { reject(new Error("blob_unavailable")); return; }
            var img = new Image();
            img.onload = function () {
                try { URL.revokeObjectURL(url); } catch (e) {}
                resolve(img);
            };
            img.onerror = function () {
                try { URL.revokeObjectURL(url); } catch (e) {}
                reject(new Error("decode_failed"));
            };
            img.src = url;
        });
    }

    function drawJpeg(img, width, height, quality) {
        var canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        var ctx = canvas.getContext && canvas.getContext("2d");
        if (!ctx) throw userError("Браузер не смог обработать фото. Попробуйте другое изображение.");
        ctx.fillStyle = "#f1ebe0";
        ctx.fillRect(0, 0, width, height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, width, height);
        var out = "";
        try { out = canvas.toDataURL("image/jpeg", quality); } catch (e) { throw userError("Не удалось обработать фото. Попробуйте другое изображение."); }
        if (out.indexOf("data:image/jpeg;base64,") !== 0) throw userError("Не удалось обработать фото. Попробуйте другое изображение.");
        return out;
    }

    function compressToJpeg(file) {
        return loadImageFile(file).then(function (img) {
            var w = img.naturalWidth || img.width;
            var h = img.naturalHeight || img.height;
            if (!w || !h) throw userError("Не удалось открыть это изображение. Выберите другое фото.");
            var scale = Math.min(1, MAX_SIDE / Math.max(w, h));
            var cw = Math.max(1, Math.round(w * scale));
            var ch = Math.max(1, Math.round(h * scale));
            var qualities = [JPEG_QUALITY, 0.7, 0.55, 0.4];
            var dataUrl = "";
            var i;
            for (i = 0; i < qualities.length; i++) {
                dataUrl = drawJpeg(img, cw, ch, qualities[i]);
                if (base64Bytes(dataUrl) <= MAX_PHOTO_BYTES) return dataUrl;
            }
            var small = Math.min(1, 900 / Math.max(w, h));
            dataUrl = drawJpeg(img, Math.max(1, Math.round(w * small)), Math.max(1, Math.round(h * small)), 0.6);
            if (base64Bytes(dataUrl) <= MAX_PHOTO_BYTES) return dataUrl;
            throw userError("Не удалось уменьшить фото до 2 МБ. Попробуйте другое изображение.");
        }, function () {
            throw userError("Не удалось открыть это изображение. Выберите другое фото.");
        });
    }

    function preparePhotoDataUrl(file) {
        if (file.size <= COMPRESS_ABOVE) {
            return readFileAsDataUrl(file).then(function (dataUrl) {
                if (dataUrl && DATA_IMAGE_RE.test(dataUrl) && base64Bytes(dataUrl) <= MAX_PHOTO_BYTES) return dataUrl;
                return compressToJpeg(file);
            });
        }
        return compressToJpeg(file);
    }

    function triggerFilePicker() {
        if (!S.data || !S.data.is_me || S.uploading) return;
        if (S.data.photos.length >= MAX_PHOTOS) {
            toast("В галерее уже " + MAX_PHOTOS + " фото — это максимум.");
            return;
        }
        var input = S.root && S.root.querySelector("#" + FILE_INPUT_ID);
        if (input) {
            input.value = "";
            try { input.click(); } catch (e) {}
        }
    }

    function handleFile(file) {
        if (!file || S.uploading) return;
        if (!S.data || !S.data.is_me) return;
        var profileRef = S.data;
        if (profileRef.photos.length >= MAX_PHOTOS) {
            toast("В галерее уже " + MAX_PHOTOS + " фото — это максимум.");
            return;
        }
        var type = String(file.type || "").toLowerCase();
        var name = String(file.name || "");
        if (!ALLOWED_TYPES[type] && !(type === "" && ALLOWED_EXT.test(name))) {
            toast("Подойдёт только JPEG, PNG или WebP.");
            return;
        }
        if (file.size > MAX_SOURCE_BYTES) {
            toast("Файл слишком большой. Выберите фото до 40 МБ.");
            return;
        }
        S.uploading = true;
        paint();
        preparePhotoDataUrl(file).then(function (dataUrl) {
            return callApi("/social/profile/photos", { method: "POST", body: { data_url: dataUrl } });
        }).then(function (res) {
            var data = parseMaybeJson(res && res.data);
            var raw = isPlainObject(data) ? (isPlainObject(data.photo) ? data.photo : data) : null;
            if (!res || res.ok !== true || !raw || (raw.id == null && !text(raw.url))) {
                throw userError(apiErrorText(res, "Не удалось загрузить фото. Попробуйте ещё раз."));
            }
            if (S.data === profileRef && profileRef.is_me) {
                profileRef.photos.unshift(normalizePhoto(raw, 0));
                toast("Фото добавлено");
            }
        }).catch(function (err) {
            toast(err && err.userMessage ? err.userMessage : "Не удалось загрузить фото. Проверьте подключение и попробуйте ещё раз.");
        }).then(function () {
            S.uploading = false;
            if (S.root) paint();
        });
    }

    function syncDeleteButton(key) {
        if (!S.root) return;
        var btns = S.root.querySelectorAll("[data-sp-photo-del]");
        for (var i = 0; i < btns.length; i++) {
            if (btns[i].getAttribute("data-sp-photo-del") !== key) continue;
            var busy = !!S.deleting[key];
            btns[i].disabled = busy;
            btns[i].classList.toggle("sp-is-busy", busy);
            if (busy) btns[i].setAttribute("aria-busy", "true");
            else btns[i].removeAttribute("aria-busy");
        }
    }

    function handleDelete(key) {
        if (!S.data || !S.data.is_me || S.deleting[key]) return;
        var profileRef = S.data;
        var photo = null;
        for (var i = 0; i < profileRef.photos.length; i++) {
            if (profileRef.photos[i]._k === key) { photo = profileRef.photos[i]; break; }
        }
        if (!photo || photo.id == null) return;
        var ok = true;
        if (typeof window.confirm === "function") {
            try { ok = window.confirm("Удалить это фото из профиля?"); } catch (e) { ok = true; }
        }
        if (!ok) return;
        S.deleting[key] = true;
        syncDeleteButton(key);
        callApi("/social/profile/photos/" + encodeURIComponent(String(photo.id)), { method: "DELETE" }).then(function (res) {
            var success = !!res && (res.ok === true || Number(res.status) === 404);
            if (S.data === profileRef) delete S.deleting[key];
            if (success) {
                if (S.data === profileRef) {
                    profileRef.photos = profileRef.photos.filter(function (p) { return p !== photo; });
                    delete S.badPhotos[key];
                    if (S.lightbox === key) S.lightbox = null;
                    S.focusAfterPaint = "add";
                    paint();
                }
                toast("Фото удалено");
            } else {
                if (S.data === profileRef) syncDeleteButton(key);
                toast(apiErrorText(res, "Не удалось удалить фото. Попробуйте ещё раз."));
            }
        }, function () {
            if (S.data === profileRef) {
                delete S.deleting[key];
                syncDeleteButton(key);
            }
            toast("Не удалось удалить фото. Проверьте подключение и попробуйте ещё раз.");
        });
    }

    /* ------------------------------------------------- events -- */

    function onClick(e) {
        var t = e.target;
        if (!t || t.nodeType !== 1) return;
        if (t.hasAttribute("data-sp-lightbox-backdrop")) { closeLightbox(true); return; }
        var actionEl = t.closest("[data-sp-action]");
        if (actionEl) {
            var action = actionEl.getAttribute("data-sp-action");
            if (action === "close-lightbox") closeLightbox(true);
            else if (action === "lightbox-prev") stepLightbox(-1);
            else if (action === "lightbox-next") stepLightbox(1);
            else if (action === "add-photo") { if (!actionEl.disabled) triggerFilePicker(); }
            else if (action === "settings") openSettingsSafe();
            else if (action === "message") writeMessage();
            else if (action === "back") close();
            else if (action === "retry") { load(); }
            return;
        }
        var delEl = t.closest("[data-sp-photo-del]");
        if (delEl) {
            if (!delEl.disabled) handleDelete(delEl.getAttribute("data-sp-photo-del") || "");
            return;
        }
        var openEl = t.closest("[data-sp-photo-open]");
        if (openEl) {
            if (!openEl.disabled) openLightbox(openEl.getAttribute("data-sp-photo-open") || "");
        }
    }

    function onChange(e) {
        var t = e.target;
        if (!t || t.id !== FILE_INPUT_ID) return;
        var files = t.files;
        if (!files || !files.length) return;
        var file = files[0];
        t.value = "";
        handleFile(file);
    }

    function onError(e) {
        var t = e.target;
        if (!t || t.nodeType !== 1) return;
        if (t.hasAttribute("data-sp-avatar-img")) {
            if (!S.avatarFailed) { S.avatarFailed = true; paint(); }
            return;
        }
        if (t.hasAttribute("data-sp-photo-img")) {
            var key = t.getAttribute("data-sp-photo-key") || "";
            if (!S.badPhotos[key]) { S.badPhotos[key] = true; paint(); }
            return;
        }
        if (t.hasAttribute("data-sp-lightbox-img")) {
            var lk = t.getAttribute("data-sp-photo-key") || "";
            S.badPhotos[lk] = true;
            S.lightbox = null;
            toast("Не удалось открыть фото.");
            paint();
        }
    }

    function onKeydown(e) {
        if (!S.lightbox && !(S.root && S.root.querySelector(".sp-lightbox"))) return;
        var key = e.key;
        if (key === "Escape") {
            e.preventDefault();
            closeLightbox(true);
            return;
        }
        if (key === "ArrowLeft" || key === "ArrowRight") {
            e.preventDefault();
            stepLightbox(key === "ArrowRight" ? 1 : -1);
            return;
        }
        if (key === "Tab" && S.root) {
            var dialog = S.root.querySelector(".sp-lightbox");
            if (!dialog) return;
            var nodes = dialog.querySelectorAll('button:not([disabled]):not([tabindex="-1"]), [href], [tabindex]:not([tabindex="-1"])');
            if (!nodes.length) return;
            var first = nodes[0];
            var last = nodes[nodes.length - 1];
            var active = document.activeElement;
            if (e.shiftKey && (active === first || !dialog.contains(active))) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && (active === last || !dialog.contains(active))) {
                e.preventDefault();
                first.focus();
            }
        }
    }

    function onPageHide() {
        setScrollLock(false);
    }

    /* ------------------------------------------ load and exports -- */

    window.SynapseProfile = {
        __ready: true,
        open: open,
        refresh: refresh,
        close: close
    };

    /* Старый inline renderProfile() вызывался из renderAll(); заменяем его. */
    window.renderProfile = function () {
        try { render(); } catch (e) {}
    };

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["profile"] = true;

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () { try { init(); } catch (e) {} }, { once: true });
    } else {
        try { init(); } catch (e) {}
    }
})();
