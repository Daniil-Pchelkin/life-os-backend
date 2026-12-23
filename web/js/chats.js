/* ============================================================================
   Synapse Chats — раздел «Чаты» (личные переписки)
   ----------------------------------------------------------------------------
   Модуль самодостаточен: создаёт разметку внутри <section id="view-chats">,
   общается с backend по /social/chats*, слушает события и сам следит за
   активностью вкладки (через switchView + MutationObserver).

   Публичный API:  window.SynapseChats = { openChat(userId, username),
                    refresh(), close(), state, render() }
                    window.chatsModule = window.SynapseChats (для renderAll)
   События:        window  "synapse:open-chat"  detail { userId, username }
                   window  "synapse:open-profile" detail { userId, username }
   ========================================================================== */
(function () {
    'use strict';

    if (window.SynapseChats && window.SynapseChats.__ready) return;

    var POLL_MS = 9000;
    var MAX_LEN = 2000;
    var MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    var MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

    var ICONS = {
        refresh: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>',
        back: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>',
        send: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>',
        search: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
        x: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
        chat: '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z"/></svg>',
        alert: '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>'
    };

    /* ------------------------------------------------------------ состояние */

    var state = {
        chats: [],
        chatsLoaded: false,
        listLoading: false,
        listError: null,
        search: '',
        mode: 'list',              // 'list' | 'thread'
        activeUserId: null,
        activeUser: null,
        messages: [],
        threadLoaded: false,
        threadLoading: false,
        threadFetching: false,
        threadError: null,
        threadToken: 0,
        sending: false,
        sendToken: 0,
        draft: '',
        sendError: null,
        stickBottom: true,
        pollTimer: null
    };

    var root = null;
    var section = null;
    var boundRoot = null;
    var viewObserver = null;
    var bodyObserver = null;
    var pollTimer = null;
    var lastActive = null;
    var booted = false;
    var localSeq = 0;
    var built = { shell: false, listHtml: '', msgsSig: '', msgsEl: null };

    /* ------------------------------------------------------------- утилиты */

    function esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function pad2(n) { return (n < 10 ? '0' : '') + n; }

    function cleanUsername(u) { return String(u == null ? '' : u).trim().replace(/^@+/, ''); }

    function safeImageUrl(u) {
        var s = String(u == null ? '' : u).trim();
        if (!s) return '';
        if (/^https?:\/\//i.test(s) || /^\/(?!\/)/.test(s)) return s;
        return '';
    }

    function userName(user) {
        if (!user) return 'Пользователь';
        var n = cleanUsername(user.username);
        if (n) return '@' + n;
        if (user.telegram_id != null && user.telegram_id !== '') return 'ID ' + user.telegram_id;
        return 'Пользователь';
    }

    function hashHue(s) {
        var h = 0;
        s = String(s == null ? '' : s);
        for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
        return h % 360;
    }

    function avatarHtml(user, extraCls) {
        user = user || {};
        var name = cleanUsername(user.username);
        var base = name ? name : String(user.telegram_id == null ? '?' : user.telegram_id);
        var letter = (base.charAt(0) || '?').toUpperCase();
        var hue = hashHue(user.telegram_id != null ? 'u' + user.telegram_id : (name || '?'));
        var url = safeImageUrl(user.avatar_url);
        return '<span class="sc-avatar ' + (extraCls || '') + '" style="--sc-av-h:' + hue + '" aria-hidden="true">' +
            '<span class="sc-avatar-letter">' + esc(letter) + '</span>' +
            (url ? '<img class="sc-av-img" src="' + esc(url) + '" alt="" loading="lazy" decoding="async">' : '') +
            '</span>';
    }

    function parseDate(v) {
        if (v == null || v === '') return null;
        if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
        if (typeof v === 'number') {
            var ms = v < 1e12 ? v * 1000 : v;
            var dn = new Date(ms);
            return isNaN(dn.getTime()) ? null : dn;
        }
        var s = String(v).trim();
        if (!s) return null;
        if (/^\d+$/.test(s)) return parseDate(Number(s));
        // SQLite-подобное "YYYY-MM-DD HH:MM:SS" без зоны считаем UTC
        if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
            s = s.replace(' ', 'T') + 'Z';
        }
        var d = new Date(s);
        return isNaN(d.getTime()) ? null : d;
    }

    function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }

    function dayDiff(a, b) { return Math.round((startOfDay(a) - startOfDay(b)) / 86400000); }

    function hhmm(d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }

    function dayLabel(d) {
        var now = new Date();
        var diff = dayDiff(now, d);
        if (diff === 0) return 'Сегодня';
        if (diff === 1) return 'Вчера';
        if (d.getFullYear() === now.getFullYear()) return d.getDate() + ' ' + MONTHS[d.getMonth()];
        return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
    }

    function listTime(v) {
        var d = parseDate(v);
        if (!d) return '';
        var now = new Date();
        var diff = dayDiff(now, d);
        if (diff === 0) return hhmm(d);
        if (diff === 1) return 'Вчера';
        if (d.getFullYear() === now.getFullYear()) return d.getDate() + ' ' + MONTHS_SHORT[d.getMonth()];
        return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getFullYear() % 100);
    }

    function plural(n, one, few, many) {
        var m = n % 100, k = n % 10;
        if (m > 10 && m < 20) return many;
        if (k === 1) return one;
        if (k > 1 && k < 5) return few;
        return many;
    }

    function parseCard(card) {
        if (!card) return null;
        if (typeof card === 'string') {
            try { card = JSON.parse(card); } catch (e) { return null; }
        }
        if (!card || typeof card !== 'object') return null;
        return card;
    }

    function normalizeMessage(m, peerId) {
        m = m || {};
        var card = parseCard(m.card);
        var mine;
        if (typeof m.mine === 'boolean') mine = m.mine;
        else if (peerId != null && m.from_id != null) mine = String(m.from_id) !== String(peerId);
        else mine = false;
        return {
            id: m.id,
            from_id: m.from_id,
            to_id: m.to_id,
            text: typeof m.text === 'string' ? m.text : (m.text == null ? '' : String(m.text)),
            card: card,
            created_at: m.created_at,
            read_at: m.read_at == null ? null : m.read_at,
            mine: !!mine,
            pending: false,
            failed: false
        };
    }

    function normalizeChat(c) {
        if (!c || !c.user) return null;
        var u = c.user;
        var last = c.last_message ? normalizeMessage(c.last_message, u.telegram_id) : null;
        return {
            user: {
                telegram_id: u.telegram_id,
                username: u.username || '',
                avatar_url: u.avatar_url || '',
                xp: u.xp,
                streak: u.streak
            },
            last_message: last,
            unread: Math.max(0, parseInt(c.unread, 10) || 0),
            updated_at: c.updated_at || (last ? last.created_at : null)
        };
    }

    function chatTime(c) {
        var d = parseDate(c.last_message ? c.last_message.created_at : c.updated_at) || parseDate(c.updated_at);
        return d ? d.getTime() : 0;
    }

    function humanError(res) {
        res = res || {};
        var status = Number(res.status) || 0;
        var reason = String(res.reason || res.error || '');
        if (status === 0) {
            if (reason === 'timeout') return 'Сервер не ответил вовремя. Проверьте соединение и попробуйте ещё раз.';
            return 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.';
        }
        if (status === 401) return 'Нужно снова открыть приложение из Telegram.';
        if (status === 403) return 'Нет доступа к этой переписке.';
        if (status === 404) return 'Переписка не найдена. Возможно, пользователь удалил аккаунт.';
        if (status === 413 || status === 400) return 'Сообщение слишком длинное или имеет неверный формат.';
        if (status === 429) return 'Слишком много запросов. Попробуйте через минуту.';
        if (status >= 500) return 'Сервис чатов временно недоступен. Попробуйте ещё раз чуть позже.';
        return (typeof res.error === 'string' && res.error) ? res.error : 'Не удалось выполнить запрос. Попробуйте ещё раз.';
    }

    /* --------------------------------------------------------------- запросы */

    function apiRequest(path, opts) {
        try {
            if (typeof window.apiFetch !== 'function') {
                return Promise.resolve({ ok: false, status: 0, reason: 'no_api', error: 'API недоступен' });
            }
            return Promise.resolve(window.apiFetch(path, opts || {})).catch(function () {
                return { ok: false, status: 0, reason: 'network', error: 'network' };
            });
        } catch (e) {
            return Promise.resolve({ ok: false, status: 0, reason: 'network', error: 'network' });
        }
    }

    function findChatByUid(uid) {
        for (var i = 0; i < state.chats.length; i++) {
            if (String(state.chats[i].user.telegram_id) === String(uid)) return state.chats[i];
        }
        return null;
    }

    function findLocalIndex(messages, localId) {
        for (var i = 0; i < messages.length; i++) {
            if (messages[i].localId === localId || messages[i].id === localId) return i;
        }
        return -1;
    }

    function hasMessageId(messages, id) {
        for (var i = 0; i < messages.length; i++) {
            if (!messages[i].local && String(messages[i].id) === String(id)) return true;
        }
        return false;
    }

    function mergeUser(base, fresh) {
        var out = {}, k;
        if (base) for (k in base) if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k];
        if (fresh) for (k in fresh) if (Object.prototype.hasOwnProperty.call(fresh, k) && fresh[k] != null && fresh[k] !== '') out[k] = fresh[k];
        return out;
    }

    function mergeIncoming(msg) {
        for (var i = 0; i < state.messages.length; i++) {
            var m = state.messages[i];
            if (!m.local && String(m.id) === String(msg.id)) {
                state.messages[i] = msg;
                return;
            }
        }
        state.messages.push(msg);
    }

    function lastServerId() {
        for (var i = state.messages.length - 1; i >= 0; i--) {
            var m = state.messages[i];
            if (!m.local && m.id != null && /^\d+$/.test(String(m.id))) return String(m.id);
        }
        return null;
    }

    function emitOpenProfile() {
        if (!state.activeUser) return;
        var detail = { userId: state.activeUser.telegram_id, username: cleanUsername(state.activeUser.username) };
        try { window.dispatchEvent(new CustomEvent('synapse:open-profile', { detail: detail })); } catch (e) { /* noop */ }
    }

    /* ------------------------------------------------------------ загрузка */

    function loadChats(opts) {
        opts = opts || {};
        if (state.listLoading) return Promise.resolve(null);
        state.listLoading = true;
        if (!opts.background) {
            state.listError = null;
            renderHeader();
        }
        if (!state.chatsLoaded) renderList();
        return apiRequest('/social/chats', { method: 'GET' }).then(function (res) {
            state.listLoading = false;
            if (res && res.ok && res.data && Array.isArray(res.data.chats)) {
                var list = [];
                for (var i = 0; i < res.data.chats.length; i++) {
                    var c = normalizeChat(res.data.chats[i]);
                    if (c) list.push(c);
                }
                list.sort(function (a, b) { return chatTime(b) - chatTime(a); });
                state.chats = list;
                state.chatsLoaded = true;
                state.listError = null;
            } else {
                state.listError = humanError(res);
            }
            renderHeader();
            renderList();
            renderSub();
            return res;
        });
    }

    function fetchThread(uid, opts) {
        opts = opts || {};
        if (uid == null) uid = state.activeUserId;
        if (uid == null || uid === '') return Promise.resolve(null);
        uid = String(uid);
        var token = state.threadToken;
        if (state.mode !== 'thread' || String(state.activeUserId) !== uid) return Promise.resolve(null);
        if (opts.initial) {
            if (state.threadLoading) return Promise.resolve(null);
            state.threadLoading = true;
            state.threadError = null;
            renderThread();
            renderHeader();
        } else {
            if (state.threadFetching || state.threadLoading || !state.threadLoaded) return Promise.resolve(null);
            state.threadFetching = true;
            if (opts.manual) renderHeader();
        }
        var url = '/social/chats/' + encodeURIComponent(uid);
        if (!opts.initial) {
            var after = lastServerId();
            if (after != null) url += '?after_id=' + encodeURIComponent(after);
        }
        return apiRequest(url, { method: 'GET' }).then(function (res) {
            if (token !== state.threadToken || String(state.activeUserId) !== uid || state.mode !== 'thread') return null;
            state.threadFetching = false;
            if (opts.initial) state.threadLoading = false;
            var ok = !!(res && res.ok && res.data && Array.isArray(res.data.messages));
            if (ok) {
                if (res.data.user) state.activeUser = mergeUser(state.activeUser, res.data.user);
                var incoming = [];
                for (var i = 0; i < res.data.messages.length; i++) incoming.push(normalizeMessage(res.data.messages[i], uid));
                if (opts.initial) {
                    var locals = [];
                    for (var j = 0; j < state.messages.length; j++) if (state.messages[j].local) locals.push(state.messages[j]);
                    state.messages = incoming.concat(locals);
                    state.threadLoaded = true;
                    state.threadError = null;
                    state.stickBottom = true;
                } else {
                    for (var k = 0; k < incoming.length; k++) mergeIncoming(incoming[k]);
                    state.threadLoaded = true;
                }
                if (incoming.length || opts.initial) markRead(uid);
            } else if (opts.initial) {
                state.threadError = humanError(res);
            }
            renderHeader();
            renderThread();
            return res;
        });
    }

    function markRead(uid) {
        if (state.activeUserId == null || String(state.activeUserId) !== String(uid)) return;
        apiRequest('/social/chats/' + encodeURIComponent(uid) + '/read', { method: 'POST', body: {} }).then(function (res) {
            if (res && res.ok) patchChatUnread(uid, 0);
        });
    }

    function patchChatUnread(uid, unread) {
        var ch = findChatByUid(uid);
        if (!ch) return;
        ch.unread = unread;
        if (state.mode === 'list' && isActiveView()) renderList();
    }

    function patchChatPreview(uid, msg) {
        var ch = findChatByUid(uid);
        if (!ch) return;
        ch.last_message = msg;
        ch.updated_at = msg.created_at;
        var idx = state.chats.indexOf(ch);
        if (idx > 0) {
            state.chats.splice(idx, 1);
            state.chats.unshift(ch);
        }
        if (state.mode === 'list' && isActiveView()) renderList();
    }

    function lastFailedId() {
        for (var i = state.messages.length - 1; i >= 0; i--) {
            var m = state.messages[i];
            if (m.local && m.failed) return m.localId || m.id;
        }
        return null;
    }

    /* -------------------------------------------------------------- отправка */

    function sendFromInput() {
        if (!root) return;
        var input = root.querySelector('#sc-compose-input');
        var text = String(input ? input.value : state.draft).trim();
        if (!text) return;
        if (text.length > MAX_LEN) text = text.slice(0, MAX_LEN);
        if (state.sending || !state.threadLoaded || !state.activeUserId) return;
        sendText(text);
    }

    function sendText(text) {
        if (!state.activeUserId || state.sending || !text) return;
        var uid = String(state.activeUserId);
        var token = state.threadToken;
        var sendToken = ++state.sendToken;
        var localId = 'local-' + (++localSeq) + '-' + Date.now();
        var local = {
            id: localId, localId: localId, local: true,
            from_id: 'me', to_id: uid, text: text, card: null,
            created_at: new Date().toISOString(), read_at: null,
            mine: true, pending: true, failed: false
        };
        state.messages.push(local);
        state.sending = true;
        state.sendError = null;
        state.draft = '';
        state.stickBottom = true;
        renderThread();

        apiRequest('/social/chats/' + encodeURIComponent(uid), { method: 'POST', body: { text: text } }).then(function (res) {
            if (sendToken !== state.sendToken || token !== state.threadToken || String(state.activeUserId) !== uid || state.mode !== 'thread') return;
            state.sending = false;
            var idx = findLocalIndex(state.messages, localId);
            if (res && res.ok && res.data && res.data.message) {
                var msg = normalizeMessage(res.data.message, uid);
                msg.mine = true; // своё отправленное сообщение всегда справа
                msg.localId = localId;
                if (idx !== -1) {
                    var dup = -1;
                    for (var i = 0; i < state.messages.length; i++) {
                        if (i !== idx && !state.messages[i].local && String(state.messages[i].id) === String(msg.id)) { dup = i; break; }
                    }
                    if (dup !== -1) state.messages.splice(idx, 1);
                    else state.messages[idx] = msg;
                } else if (!hasMessageId(state.messages, msg.id)) {
                    state.messages.push(msg);
                }
                state.sendError = null;
                patchChatPreview(uid, msg);
            } else {
                if (idx !== -1) {
                    state.messages[idx].pending = false;
                    state.messages[idx].failed = true;
                }
                state.sendError = humanError(res);
            }
            renderThread();
        });
    }

    function retryLocal(localId) {
        if (!localId) localId = lastFailedId();
        if (!localId) return;
        if (state.sending) return;
        var idx = findLocalIndex(state.messages, localId);
        if (idx === -1) return;
        var m = state.messages[idx];
        if (m.pending) return;
        var text = m.text;
        state.messages.splice(idx, 1);
        state.sendError = null;
        state.stickBottom = true;
        sendText(text);
    }

    /* ------------------------------------------------------------- рендеринг */

    function ensureHost() {
        var sec = document.getElementById('view-chats');
        if (!sec) {
            sec = document.createElement('section');
            sec.id = 'view-chats';
            sec.className = 'view';
            var main = document.getElementById('hud-shell') || document.querySelector('main') || document.body;
            if (main) main.appendChild(sec);
        }
        var host = document.getElementById('synapse-chats-root');
        if (!host) {
            host = document.createElement('div');
            host.id = 'synapse-chats-root';
            sec.appendChild(host);
        }
        if (!host.classList.contains('sc-root')) host.classList.add('sc-root');
        if (host.getAttribute('data-mode') !== state.mode) host.setAttribute('data-mode', state.mode);
        section = sec;
        root = host;
        return host;
    }

    function ensureShell() {
        ensureHost();
        if (built.shell && root.querySelector('.sc-shell')) return;
        root.innerHTML =
            '<div class="sc-shell">' +
                '<header class="sc-head" id="sc-head"></header>' +
                '<div class="sc-sub" id="sc-sub">' +
                    '<div class="sc-sub-inner">' +
                        '<div class="sc-search">' +
                            '<span class="sc-search-ico">' + ICONS.search + '</span>' +
                            '<input id="sc-search-input" class="sc-search-input" type="search" inputmode="search" placeholder="Поиск по имени пользователя" aria-label="Поиск по имени пользователя" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="64">' +
                            '<button type="button" class="sc-search-clear" id="sc-search-clear" data-sc-action="clear-search" aria-label="Очистить поиск" title="Очистить поиск" hidden>' + ICONS.x + '</button>' +
                        '</div>' +
                        '<div class="sc-count" id="sc-chats-count"></div>' +
                    '</div>' +
                '</div>' +
                '<div class="sc-main">' +
                    '<div class="sc-pane sc-list-pane">' +
                        '<div class="sc-list" id="sc-list" aria-label="Список чатов"></div>' +
                    '</div>' +
                    '<div class="sc-pane sc-thread-pane">' +
                        '<div class="sc-msgs" id="sc-msgs" role="log" aria-live="polite" aria-relevant="additions" aria-label="Сообщения"></div>' +
                        '<div class="sc-compose" id="sc-compose">' +
                            '<form class="sc-compose-inner" id="sc-compose-form" autocomplete="off" novalidate>' +
                                '<div class="sc-send-error" id="sc-send-error" role="alert" hidden></div>' +
                                '<div class="sc-compose-row">' +
                                    '<div class="sc-input-wrap">' +
                                        '<textarea id="sc-compose-input" class="sc-input" rows="1" maxlength="2000" placeholder="Сообщение…" aria-label="Текст сообщения" enterkeyhint="send"></textarea>' +
                                    '</div>' +
                                    '<button type="submit" class="sc-send" id="sc-send-btn" aria-label="Отправить сообщение" title="Отправить (Enter)" disabled>' + ICONS.send + '</button>' +
                                '</div>' +
                                '<div class="sc-compose-hint">' +
                                    '<span class="sc-hint-text">Enter — отправить · Shift+Enter — новая строка</span>' +
                                    '<span id="sc-count" class="sc-hint-count" aria-hidden="true">0 / 2000</span>' +
                                '</div>' +
                            '</form>' +
                        '</div>' +
                    '</div>' +
                '</div>' +
            '</div>';
        built.shell = true;
        built.listHtml = '';
        built.msgsSig = '';
        built.msgsEl = root.querySelector('#sc-msgs');
        if (built.msgsEl) built.msgsEl.addEventListener('scroll', onMsgsScroll, { passive: true });
    }

    function refreshBtnHtml(busy) {
        return '<button type="button" class="sc-icon-btn' + (busy ? ' is-busy' : '') + '" data-sc-action="refresh" aria-label="Обновить" title="Обновить"' + (busy ? ' aria-busy="true"' : '') + '>' + ICONS.refresh + '</button>';
    }

    function threadBusy() { return state.threadLoading || state.threadFetching; }

    function renderHeader() {
        if (!root) return;
        var head = root.querySelector('#sc-head');
        if (!head) return;
        var html;
        if (state.mode === 'thread') {
            var u = state.activeUser || {};
            var name = userName(u);
            var sub;
            if (u.xp != null) sub = 'XP ' + u.xp + (u.streak != null ? ' · серия ' + u.streak : '');
            else if (u.telegram_id != null && u.telegram_id !== '') sub = 'ID ' + u.telegram_id;
            else sub = 'Личный чат';
            html = '<div class="sc-head-inner">' +
                '<button type="button" class="sc-icon-btn sc-back" data-sc-action="back" aria-label="Назад к чатам" title="К списку чатов">' + ICONS.back + '</button>' +
                '<button type="button" class="sc-peer" data-sc-action="open-profile" title="Открыть профиль">' + avatarHtml(u, 'sc-av-sm') +
                    '<span class="sc-peer-txt"><span class="sc-peer-name">' + esc(name) + '</span><span class="sc-peer-sub">' + esc(sub) + '</span></span>' +
                '</button>' +
                '<span class="sc-head-spacer"></span>' +
                refreshBtnHtml(threadBusy()) +
                '</div>';
        } else {
            html = '<div class="sc-head-inner">' +
                '<div class="sc-head-title"><h1 class="sc-title">Чаты</h1><div class="sc-subtitle">Личные переписки</div></div>' +
                '<span class="sc-head-spacer"></span>' +
                refreshBtnHtml(state.listLoading) +
                '</div>';
        }
        if (built.headHtml !== html) {
            head.innerHTML = html;
            built.headHtml = html;
        }
    }

    function filteredChats() {
        var q = String(state.search || '').trim().toLowerCase().replace(/^@+/, '');
        if (!q) return state.chats.slice();
        return state.chats.filter(function (c) {
            var u = c.user || {};
            var n = cleanUsername(u.username).toLowerCase();
            return n.indexOf(q) !== -1 || String(u.telegram_id == null ? '' : u.telegram_id).toLowerCase().indexOf(q) !== -1;
        });
    }

    function listCountText() {
        if (!state.chatsLoaded) return '';
        var q = String(state.search || '').trim();
        if (q) return 'Найдено: ' + filteredChats().length;
        var n = state.chats.length;
        return n + ' ' + plural(n, 'чат', 'чата', 'чатов');
    }

    function renderSub() {
        if (!root) return;
        var sub = root.querySelector('#sc-sub');
        if (!sub) return;
        var visible = state.mode === 'list';
        if (sub.hidden !== !visible) sub.hidden = !visible;
        if (!visible) return;
        var input = root.querySelector('#sc-search-input');
        if (input && input.value !== state.search) input.value = state.search;
        var clr = root.querySelector('#sc-search-clear');
        if (clr) clr.hidden = !state.search;
        var cnt = root.querySelector('#sc-chats-count');
        if (cnt) {
            var t = listCountText();
            if (cnt.textContent !== t) cnt.textContent = t;
        }
    }

    function iconCircle(svg) {
        return '<span class="sc-state-ico" aria-hidden="true">' + svg + '</span>';
    }

    function skeletonHtml() {
        var row = '<div class="sc-skel" aria-hidden="true">' +
            '<div class="sc-skel-av sc-skel-shine"></div>' +
            '<div class="sc-skel-lines"><div class="sc-skel-line sc-skel-shine" style="width:32%"></div><div class="sc-skel-line sc-skel-shine" style="width:66%"></div></div>' +
            '</div>';
        return '<div class="sc-skel-list" role="status" aria-label="Загрузка чатов">' + row + row + row + row + '</div>';
    }

    function itemPreview(lm) {
        if (!lm) return 'Нет сообщений';
        if (lm.card) {
            var title = lm.card.title != null ? String(lm.card.title).trim() : '';
            return 'Репост: ' + (title || 'запись');
        }
        if (lm.text) {
            var t = String(lm.text).replace(/\s+/g, ' ').trim();
            if (t) return t;
        }
        return 'Сообщение';
    }

    function itemHtml(chat) {
        var u = chat.user || {};
        var name = userName(u);
        var lm = chat.last_message;
        var preview = itemPreview(lm);
        var unread = chat.unread > 0 ? chat.unread : 0;
        var badge = unread > 99 ? '99+' : String(unread);
        var timeVal = lm ? lm.created_at : chat.updated_at;
        var label = name + (unread ? ', непрочитанных сообщений: ' + unread : '') + '. ' + preview;
        return '<button type="button" class="sc-item' + (unread ? ' is-unread' : '') + '" data-sc-action="open-chat" data-user-id="' + esc(u.telegram_id) + '" data-username="' + esc(cleanUsername(u.username)) + '" aria-label="' + esc(label) + '">' +
            avatarHtml(u) +
            '<span class="sc-item-main">' +
                '<span class="sc-item-top"><span class="sc-item-name">' + esc(name) + '</span><span class="sc-item-time">' + esc(listTime(timeVal)) + '</span></span>' +
                '<span class="sc-item-bottom"><span class="sc-item-preview">' + esc(preview) + '</span>' +
                    (unread ? '<span class="sc-badge" aria-label="Непрочитанных: ' + esc(unread) + '">' + esc(badge) + '</span>' : '') +
                '</span>' +
            '</span>' +
            '</button>';
    }

    function renderList() {
        if (!root) return;
        var el = root.querySelector('#sc-list');
        if (!el) return;
        var html;
        if (state.listLoading && !state.chatsLoaded && !state.chats.length) {
            html = skeletonHtml();
        } else if (state.listError && !state.chats.length && !state.chatsLoaded) {
            html = '<div class="sc-state sc-state-error" role="alert">' + iconCircle(ICONS.alert) +
                '<div class="sc-state-title">Не удалось загрузить чаты</div>' +
                '<div class="sc-state-text">' + esc(state.listError) + '</div>' +
                '<button type="button" class="sc-btn-primary" data-sc-action="retry-list">Повторить</button>' +
                '</div>';
        } else if (state.listError && !state.chats.length) {
            html = '<div class="sc-state sc-state-error" role="alert">' + iconCircle(ICONS.alert) +
                '<div class="sc-state-title">Не удалось загрузить чаты</div>' +
                '<div class="sc-state-text">' + esc(state.listError) + '</div>' +
                '<button type="button" class="sc-btn-primary" data-sc-action="retry-list">Повторить</button>' +
                '</div>';
        } else {
            var items = filteredChats();
            html = '';
            if (state.listError) {
                html += '<div class="sc-banner" role="alert"><span>' + esc(state.listError) + '</span><button type="button" class="sc-btn-link" data-sc-action="retry-list">Повторить</button></div>';
            }
            if (!state.chatsLoaded && !state.chats.length) {
                html += skeletonHtml();
            } else if (!items.length) {
                if (String(state.search || '').trim()) {
                    html += '<div class="sc-state sc-state-search">' + iconCircle(ICONS.search) +
                        '<div class="sc-state-title">Ничего не найдено</div>' +
                        '<div class="sc-state-text">Среди ваших чатов нет пользователя «' + esc(String(state.search).trim()) + '».</div>' +
                        '<button type="button" class="sc-btn-primary sc-btn-ghost" data-sc-action="clear-search">Сбросить поиск</button>' +
                        '</div>';
                } else {
                    html += '<div class="sc-state sc-state-empty">' + iconCircle(ICONS.chat) +
                        '<div class="sc-state-text">Пока нет чатов. Загляните в профиль человека, чтобы написать ему.</div>' +
                        '</div>';
                }
            } else {
                for (var i = 0; i < items.length; i++) html += itemHtml(items[i]);
            }
        }
        if (html !== built.listHtml) {
            el.innerHTML = html;
            built.listHtml = html;
        }
        var busy = state.listLoading ? 'true' : 'false';
        if (el.getAttribute('aria-busy') !== busy) el.setAttribute('aria-busy', busy);
    }

    function repostHtml(card) {
        if (!card || typeof card !== 'object') return '';
        var author = card.author || {};
        var aname = cleanUsername(author.username) ? '@' + cleanUsername(author.username) : (author.telegram_id != null ? 'ID ' + author.telegram_id : '');
        var title = card.title != null && String(card.title).trim() !== '' ? String(card.title) : 'Запись';
        var excerpt = card.excerpt != null ? String(card.excerpt).trim() : '';
        var h = '<div class="sc-repost">';
        h += '<div class="sc-repost-kicker">Репост</div>';
        if (aname) h += '<div class="sc-repost-author">' + esc(aname) + '</div>';
        h += '<div class="sc-repost-title">' + esc(title) + '</div>';
        if (excerpt) h += '<div class="sc-repost-excerpt">' + esc(excerpt) + '</div>';
        h += '</div>';
        return h;
    }

    function buildMessagesHtml() {
        var msgs = state.messages;
        if (!msgs.length) {
            return '<div class="sc-state sc-thread-empty">' + iconCircle(ICONS.chat) +
                '<div class="sc-state-title">Начните разговор</div>' +
                '<div class="sc-state-text">Напишите первое сообщение — оно появится здесь.</div>' +
                '</div>';
        }
        var html = '';
        var lastDay = null;
        for (var i = 0; i < msgs.length; i++) {
            var m = msgs[i];
            var d = parseDate(m.created_at) || new Date();
            var dk = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
            if (dk !== lastDay) {
                html += '<div class="sc-day"><span>' + esc(dayLabel(d)) + '</span></div>';
                lastDay = dk;
            }
            var cls = 'sc-row ' + (m.mine ? 'mine' : 'theirs') + (m.pending ? ' is-pending' : '') + (m.failed ? ' is-failed' : '');
            html += '<div class="' + cls + '"' + (m.localId ? ' data-local-id="' + esc(m.localId) + '"' : '') + '>';
            html += '<div class="sc-bubble">';
            if (m.card) html += repostHtml(m.card);
            if (m.text !== '') html += '<div class="sc-msg-text">' + esc(m.text) + '</div>';
            html += '<div class="sc-meta"><time datetime="' + esc(d.toISOString()) + '">' + esc(hhmm(d)) + '</time>';
            if (m.pending) html += '<span class="sc-msg-state sc-msg-pending">Отправка…</span>';
            else if (m.failed) html += '<button type="button" class="sc-retry" data-sc-action="retry-send" data-local-id="' + esc(m.localId || m.id || '') + '" title="Отправить ещё раз">Не отправлено · Повторить</button>';
            html += '</div></div></div>';
        }
        return html;
    }

    function messagesSignature() {
        var t = state.threadToken + '|' + state.activeUserId + '|';
        if (state.threadLoading) return t + 'loading';
        if (state.threadError && !state.threadLoaded) return t + 'error:' + state.threadError;
        if (!state.threadLoaded) return t + 'idle';
        var out = [];
        for (var i = 0; i < state.messages.length; i++) {
            var m = state.messages[i];
            out.push([m.localId || m.id, m.pending ? 1 : 0, m.failed ? 1 : 0, m.read_at || '', m.text || '', m.card ? JSON.stringify(m.card) : '', m.created_at || '', m.mine ? 1 : 0].join('\u0001'));
        }
        return t + 'ok:' + out.join('\u0002');
    }

    function renderThread() {
        if (!root) return;
        if (state.mode !== 'thread' || !state.activeUserId) return;
        var msgsEl = built.msgsEl || root.querySelector('#sc-msgs');
        if (!msgsEl) return;
        var sig = messagesSignature();
        if (sig !== built.msgsSig) {
            var prevTop = msgsEl.scrollTop;
            var prevH = msgsEl.scrollHeight;
            var stick = state.stickBottom;
            var html;
            if (state.threadLoading && !state.threadLoaded) {
                html = '<div class="sc-state sc-thread-loading" role="status"><span class="sc-spinner" aria-hidden="true"></span><div class="sc-state-text">Загружаем сообщения…</div></div>';
            } else if (state.threadError && !state.threadLoaded) {
                html = '<div class="sc-state sc-state-error sc-thread-error" role="alert">' + iconCircle(ICONS.alert) +
                    '<div class="sc-state-title">Не удалось загрузить переписку</div>' +
                    '<div class="sc-state-text">' + esc(state.threadError) + '</div>' +
                    '<button type="button" class="sc-btn-primary" data-sc-action="retry-thread">Повторить</button>' +
                    '</div>';
            } else {
                html = buildMessagesHtml();
            }
            msgsEl.innerHTML = html;
            built.msgsSig = sig;
            if (stick) msgsEl.scrollTop = msgsEl.scrollHeight;
            else msgsEl.scrollTop = prevTop + Math.max(0, msgsEl.scrollHeight - prevH);
        }
        updateComposer();
    }

    function onMsgsScroll() {
        var el = built.msgsEl;
        if (!el) return;
        state.stickBottom = (el.scrollHeight - el.scrollTop - el.clientHeight) < 72;
    }

    function autosizeInput(el) {
        if (!el) return;
        el.style.height = 'auto';
        var sh = el.scrollHeight;
        if (!sh) { el.style.height = '44px'; return; }
        el.style.height = Math.max(44, Math.min(132, sh)) + 'px';
    }

    function updateComposer() {
        if (!root) return;
        var input = root.querySelector('#sc-compose-input');
        var btn = root.querySelector('#sc-send-btn');
        if (!input || !btn) return;
        var inThread = state.mode === 'thread';
        if (input.value !== state.draft) input.value = state.draft;
        input.disabled = !inThread || state.sending;
        var canSend = inThread && !state.sending && state.threadLoaded && state.draft.trim().length > 0;
        if (btn.disabled === canSend) btn.disabled = !canSend;
        var count = root.querySelector('#sc-count');
        if (count) count.textContent = state.draft.length + ' / ' + MAX_LEN;
        var err = root.querySelector('#sc-send-error');
        if (err) {
            if (state.sendError && inThread) {
                var fid = lastFailedId();
                err.hidden = false;
                err.innerHTML = '<span>' + esc(state.sendError) + '</span>' +
                    (fid ? '<button type="button" class="sc-btn-link" data-sc-action="retry-send" data-local-id="' + esc(fid) + '">Повторить</button>' : '') +
                    '<button type="button" class="sc-btn-link sc-btn-dismiss" data-sc-action="dismiss-send-error">Скрыть</button>';
            } else if (!err.hidden || err.innerHTML) {
                err.hidden = true;
                err.innerHTML = '';
            }
        }
        if (inThread) autosizeInput(input);
    }

    function render() {
        ensureShell();
        root.setAttribute('data-mode', state.mode);
        renderHeader();
        renderSub();
        renderList();
        if (state.mode === 'thread') renderThread();
        else built.msgsSig = '';
    }

    /* -------------------------------------------------------- события корня */

    function onRootClick(e) {
        var t = e.target;
        var btn = t && t.closest ? t.closest('[data-sc-action]') : null;
        if (!btn || !root || !root.contains(btn)) return;
        var action = btn.getAttribute('data-sc-action');
        switch (action) {
            case 'refresh': refresh(); break;
            case 'open-chat': openChat(btn.getAttribute('data-user-id'), btn.getAttribute('data-username') || ''); break;
            case 'back': close(); break;
            case 'open-profile': emitOpenProfile(); break;
            case 'retry-list': loadChats(); break;
            case 'retry-thread': if (state.activeUserId != null) fetchThread(state.activeUserId, { initial: true }); break;
            case 'retry-send': retryLocal(btn.getAttribute('data-local-id') || null); break;
            case 'dismiss-send-error': state.sendError = null; updateComposer(); break;
            case 'clear-search': clearSearch(); break;
            default: break;
        }
    }

    function onRootInput(e) {
        var t = e.target;
        if (!t || !t.id) return;
        if (t.id === 'sc-compose-input') {
            state.draft = t.value;
            updateComposer();
        } else if (t.id === 'sc-search-input') {
            state.search = t.value;
            renderSub();
            renderList();
        }
    }

    function onRootKeydown(e) {
        var t = e.target;
        if (!t || t.id !== 'sc-compose-input') return;
        if (e.key !== 'Enter' && e.keyCode !== 13) return;
        if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        sendFromInput();
    }

    function onRootSubmit(e) {
        var f = e.target;
        if (!f || f.id !== 'sc-compose-form') return;
        e.preventDefault();
        sendFromInput();
    }

    function onRootError(e) {
        var t = e.target;
        if (t && t.tagName === 'IMG' && t.classList && t.classList.contains('sc-av-img')) {
            if (t.parentNode) t.parentNode.removeChild(t);
        }
    }

    function bindRootEvents() {
        if (!root || boundRoot === root) return;
        boundRoot = root;
        root.addEventListener('click', onRootClick);
        root.addEventListener('input', onRootInput);
        root.addEventListener('keydown', onRootKeydown);
        root.addEventListener('submit', onRootSubmit);
        root.addEventListener('error', onRootError, true);
    }

    function clearSearch() {
        state.search = '';
        if (root) {
            var input = root.querySelector('#sc-search-input');
            if (input) { input.value = ''; try { input.focus(); } catch (e) { /* noop */ } }
        }
        renderSub();
        renderList();
    }

    /* ---------------------------------------------------------- API и вкладка */

    function isActiveView() {
        var sec = document.getElementById('view-chats');
        return !!(sec && sec.classList.contains('active'));
    }

    function manualActivate() {
        try {
            var views = document.querySelectorAll('.view');
            for (var i = 0; i < views.length; i++) views[i].classList.remove('active');
            if (section) section.classList.add('active');
            var btns = document.querySelectorAll('.dock-btn, .bottom-dock button');
            for (var j = 0; j < btns.length; j++) {
                var b = btns[j];
                var name = b.getAttribute('data-view') || b.getAttribute('data-section') || b.getAttribute('data-tab') || '';
                if (name === 'chats') b.classList.add('active');
                else if (name) b.classList.remove('active');
            }
            window.__currentView = 'chats';
        } catch (e) { /* noop */ }
    }

    function openChat(userId, username) {
        if (userId == null || userId === '') return;
        ensureHost();
        ensureShell();
        var uid = String(userId);
        var same = state.mode === 'thread' && state.activeUserId === uid;
        if (!same) {
            state.threadToken++;
            state.sendToken++;
            state.sending = false;
            state.draft = '';
            state.sendError = null;
            state.activeUserId = uid;
            var fromList = findChatByUid(uid);
            var seed = fromList ? fromList.user : null;
            state.activeUser = {
                telegram_id: seed ? seed.telegram_id : userId,
                username: cleanUsername((seed && seed.username) || username || ''),
                avatar_url: (seed && seed.avatar_url) || '',
                xp: seed ? seed.xp : null,
                streak: seed ? seed.streak : null
            };
            state.messages = [];
            state.threadLoaded = false;
            state.threadLoading = false;
            state.threadFetching = false;
            state.threadError = null;
            state.stickBottom = true;
            built.msgsSig = '';
            state.mode = 'thread';
        }
        if (!isActiveView() && typeof window.switchView === 'function') {
            try { window.switchView('chats'); } catch (e) { /* noop */ }
        }
        if (!isActiveView()) manualActivate();
        lastActive = null;
        syncViewState();
        render();
        if (state.mode === 'thread' && state.activeUserId === uid) {
            if (!state.threadLoaded && !state.threadLoading && !state.threadError) fetchThread(uid, { initial: true });
            else if (same && state.threadLoaded) fetchThread(uid, { initial: false, manual: true });
        }
    }

    function close() {
        state.threadToken++;
        state.sendToken++;
        state.sending = false;
        state.draft = '';
        state.sendError = null;
        state.mode = 'list';
        state.activeUserId = null;
        state.activeUser = null;
        state.messages = [];
        state.threadLoaded = false;
        state.threadLoading = false;
        state.threadFetching = false;
        state.threadError = null;
        state.stickBottom = true;
        built.msgsSig = '';
        render();
        if (isActiveView() && !state.listLoading) loadChats({ silent: true, background: true });
    }

    function refresh() {
        if (state.mode === 'thread' && state.activeUserId != null) {
            var uid = state.activeUserId;
            var initial = !state.threadLoaded;
            if (!initial && state.threadFetching) return Promise.resolve(null);
            var p = fetchThread(uid, { initial: initial, manual: true });
            loadChats({ silent: true, background: true });
            return p;
        }
        return loadChats();
    }

    function tick() {
        if (!isActiveView()) return;
        if (typeof document.hidden === 'boolean' && document.hidden) return;
        if (state.mode === 'thread' && state.activeUserId != null) fetchThread(state.activeUserId, { initial: false });
        else if (state.mode === 'list') loadChats({ silent: true, background: true });
    }

    function startPolling() {
        if (pollTimer) { state.pollTimer = pollTimer; return; }
        pollTimer = setInterval(tick, POLL_MS);
        state.pollTimer = pollTimer;
    }

    function stopPolling() {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; state.pollTimer = null; }
    }

    function onVisibility() {
        if (document.visibilityState === 'hidden' || document.hidden) return;
        tick();
    }

    function wrapSwitchView() {
        var orig = window.switchView;
        if (typeof orig !== 'function' || orig.__scWrapped) return;
        var wrapped = function () {
            var res = orig.apply(this, arguments);
            try { syncViewState(); } catch (e) { /* noop */ }
            return res;
        };
        wrapped.__scWrapped = true;
        try { window.switchView = wrapped; } catch (e) { /* noop */ }
    }

    function installObservers() {
        if (typeof MutationObserver !== 'function' || !section || !document.body) return;
        if (viewObserver) viewObserver.disconnect();
        viewObserver = new MutationObserver(function () { try { syncViewState(); } catch (e) { /* noop */ } });
        viewObserver.observe(section, { attributes: true, attributeFilter: ['class'] });
        if (bodyObserver) bodyObserver.disconnect();
        bodyObserver = new MutationObserver(function () {
            if (!document.body) return;
            if (isActiveView()) {
                if (!document.body.classList.contains('sc-chats-open')) { try { syncViewState(); } catch (e) { /* noop */ } }
            } else if (document.body.classList.contains('sc-chats-open')) {
                try { syncViewState(); } catch (e) { /* noop */ }
            }
        });
        bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }

    function syncViewState() {
        if (!document.body) return;
        ensureHost();
        var active = isActiveView();
        if (active) {
            if (!document.body.classList.contains('sc-chats-open')) document.body.classList.add('sc-chats-open');
            if (section && section.style.animation !== 'none') section.style.animation = 'none';
            ensureShell();
            startPolling();
            if (!lastActive) render();
            if (!state.chatsLoaded && !state.listLoading && !state.listError) loadChats();
            if (state.mode === 'thread' && state.activeUserId != null && !state.threadLoaded && !state.threadLoading && !state.threadError) {
                fetchThread(state.activeUserId, { initial: true });
            }
        } else {
            if (document.body.classList.contains('sc-chats-open')) document.body.classList.remove('sc-chats-open');
            stopPolling();
        }
        lastActive = active;
    }

    function onOpenChatEvent(e) {
        var d = e && e.detail;
        if (!d || d.userId == null || d.userId === '') return;
        openChat(d.userId, d.username);
    }

    /* --------------------------------------------------------------- запуск */

    function boot() {
        if (booted) return;
        if (!document.body) return;
        booted = true;
        ensureHost();
        ensureShell();
        bindRootEvents();
        wrapSwitchView();
        installObservers();
        render();
        syncViewState();
        window.setTimeout(function () {
            try { wrapSwitchView(); syncViewState(); } catch (e) { /* noop */ }
        }, 60);
    }

    window.addEventListener('synapse:open-chat', onOpenChatEvent);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('load', function () { try { wrapSwitchView(); } catch (e) { /* noop */ } });

    var api = {
        __ready: true,
        state: state,
        openChat: openChat,
        refresh: refresh,
        close: close,
        render: render,
        clearSearch: clearSearch
    };

    window.SynapseChats = api;
    window.chatsModule = api;
    window.__MODULES = window.__MODULES || {};
    window.__MODULES['chats'] = true;

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
