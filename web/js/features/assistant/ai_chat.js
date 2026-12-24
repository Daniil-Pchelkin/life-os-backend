/* =====================================================================
   SYNAPSE AI CHAT — ИИ-помощник на главной.
   =====================================================================
   Обычный (не модульный) скрипт: подключается ДО основного inline-скрипта
   index.html, чтобы window.SynapseAIChat существовал в момент вызова
   initAssistant(). Вся разметка сообщений собирается через createElement /
   textContent — ответы сервера и пользовательские строки не попадают в
   innerHTML.

   Контракт бэкенда:
     POST /api/ai/chat  { message, history: [{role, content}] }
        -> { reply, actions: [{type, summary, ...}], rejected, source, notice }
     POST /api/ai/apply { actions }
        -> { applied, skipped, items: [summary...], state, updated_at }
     GET  /api/ai/examples
        -> { examples, greeting, max_len, daily_limit }
     GET  /assistant/insights
        -> { ok, insights: [{ text, prompt, ... }] }  (до 3 наблюдений; может
            отсутствовать на старом сервере — тогда просто не показываем)

   Ничего не сохраняется в данные приложения без нажатия «СОХРАНИТЬ»:
   сервер возвращает только предложенные действия, а применяет их
   /api/ai/apply после явного согласия пользователя.
   ===================================================================== */
(function () {
    'use strict';

    var STORAGE_KEY = 'synapse_ai_chat_v1';
    var MAX_TEXT = 1200;
    var MAX_STORED = 40;
    var HISTORY_TURNS = 8;
    var REPLY_LIMIT = 2000;
    var MAX_ACTIONS = 12;
    var INSIGHTS_PATH = '/assistant/insights';
    var INSIGHTS_TIMEOUT_MS = 8000;
    var MAX_INSIGHTS = 3;
    var VOICE_KEY = 'synapse_ai_voice_v1';
    var TTS_PATH = '/api/ai/tts';
    var voiceAudio = null;
    var voiceUrl = null;
    var voiceSeq = 0;

    /* Быстрые действия всегда доступны, даже если наблюдения не загрузились. */
    var QUICK_ACTIONS = [
        { label: 'Разбор дня', prompt: 'Разбери мой сегодняшний день по моим записям: что получилось, что мешает и что стоит учесть завтра?' },
        { label: 'План на завтра', prompt: 'Составь план на завтра с учётом моих задач, сна, энергии и привычек: с чего начать и какие 2–3 шага важнее всего?' }
    ];

    var INSIGHTS_CSS = [
        '#assist-insights{display:flex;flex-direction:column;gap:6px;margin:8px 0 0;flex:0 0 auto}',
        '#assist-insights [hidden]{display:none!important}',
        '#assist-insight-list{display:flex;flex-direction:column;gap:5px;padding:9px 10px;border:1px solid var(--u2-line-2, rgba(44,40,34,.16));border-left:2px solid var(--u2-amber, #a63a24);border-radius:10px;background:rgba(166,58,36,.05)}',
        '.assist-insight-head{font-family:var(--u2-mono, "JetBrains Mono", monospace);font-size:10px;font-weight:600;line-height:1.3;letter-spacing:.08em;text-transform:uppercase;color:var(--u2-amber, #a63a24)}',
        '.assist-insight-chip{display:flex;align-items:baseline;justify-content:space-between;gap:8px;width:100%;padding:6px 8px;border:1px solid rgba(166,58,36,.18);border-radius:8px;background:rgba(28,26,22,.02);color:var(--u2-text, #2c2822);font-family:var(--u2-sans, "Segoe UI", system-ui, sans-serif);font-size:12.5px;font-weight:400;line-height:1.4;text-align:left;cursor:pointer;transition:border-color .15s ease, background .15s ease}',
        '.assist-insight-chip:hover,.assist-insight-chip:focus-visible{border-color:var(--u2-amber, #a63a24);background:rgba(166,58,36,.09);outline:none}',
        '.assist-insight-chip:disabled{opacity:.5;cursor:default}',
        '.assist-insight-text{min-width:0;overflow-wrap:anywhere}',
        '.assist-insight-arrow{flex:0 0 auto;font-family:var(--u2-mono, "JetBrains Mono", monospace);font-size:12px;color:var(--u2-amber, #a63a24)}',
        '.assist-quick{display:flex;flex-wrap:wrap;gap:6px}',
        '.assist-quick-chip{padding:6px 10px;border:1px solid rgba(166,58,36,.3);border-radius:8px;background:rgba(166,58,36,.05);color:var(--u2-amber, #a63a24);font-family:var(--u2-mono, "JetBrains Mono", monospace);font-size:10px;font-weight:500;line-height:1.3;letter-spacing:.03em;cursor:pointer;transition:background .15s ease, border-color .15s ease}',
        '.assist-quick-chip:hover,.assist-quick-chip:focus-visible{background:rgba(166,58,36,.14);border-color:var(--u2-amber, #a63a24);color:var(--u2-amber-hi, #a63a24);outline:none}',
        '.assist-quick-chip:disabled{opacity:.5;cursor:default}'
    ].join('\n');

    /* Приветствие без примеров-подсказок: раньше в нём были «попроси
       „добавь задачу…“, „запиши вес 78,5“…» — это тоже подсказки, убираем. */
    var DEFAULT_GREETING = 'Привет! Я Synapse — твой ИИ-помощник. Вижу твои записи в приложении: ' +
        'сон, настроение, энергию, питание, привычки, финансы, план и цели. Спрашивай что угодно ' +
        'о саморазвитии — отвечу по твоим данным.';

    /* Чистит приветствие от сервера от предложений-примеров и подсказок
       («А ещё могу записать: просто попроси „…“», «Например, спроси „…“»).
       Остальной текст приветствия не меняется. */
    function stripGreetingHints(raw) {
        if (typeof raw !== 'string') return '';
        var t = raw.replace(/\s+/g, ' ').trim();
        if (!t) return '';
        /* Прячем текст в «ёлочках»: точки и многоточия внутри примеров не должны
           рвать предложение и оставлять хвост подсказки вроде «попроси «…». */
        var quotes = [];
        var masked = t.replace(/«[^»]*»/g, function (m) {
            quotes.push(m);
            return '\u0001' + (quotes.length - 1) + '\u0002';
        });
        var sentences = masked.match(/[^.!?…]+(?:[.!?…]+|$)/g) || [masked];
        var kept = [];
        for (var i = 0; i < sentences.length; i++) {
            var s = sentences[i];
            var low = s.toLowerCase();
            var quotedExample = /\u0001\d+\u0002/.test(s) &&
                /(попроси|спроси|напиши|скажи|попробуй|например|запиши|добавь|отметь)/.test(low);
            var leadIn = /^\s*(а ещё|ещё я|например|попробуй|просто попроси|подсказк)/.test(low) &&
                /(записать|спросить|попроси|например|подсказк|попробуй)/.test(low);
            if (quotedExample || leadIn) continue;
            kept.push(s.replace(/\u0001(\d+)\u0002/g, function (_m, idx) {
                return quotes[Number(idx)] || '';
            }));
        }
        return kept.join(' ').replace(/\s+/g, ' ').trim();
    }

    var DEFAULT_EXAMPLES = [
        'Почему я не могу уснуть?',
        'Как у меня с энергией и настроением за неделю?',
        'Добавь задачу: английский 20 минут, в 19:00',
        'Запиши: настроение 7, выпил 2 литра воды',
        'Сколько я потратил за неделю и на что?',
        'Отметь привычку «Чтение» и запиши вес 78,5'
    ];

    var CHAT = {
        messages: [],
        pending: [],
        busy: false,
        busyLabel: 'ПЕЧАТАЕТ',
        examples: DEFAULT_EXAMPLES.slice(),
        examplesHidden: false,
        greeting: DEFAULT_GREETING,
        rec: null,
        bound: false,
        insights: [],
        insightsState: 'idle',
        insightsSeq: 0,
        insightsWasOpen: false,
        speakingKey: null
    };

    function el(id) {
        return document.getElementById(id);
    }

    function toast(text) {
        if (typeof window.showToast === 'function') {
            try { window.showToast(text); } catch (e) { /* ignore */ }
        }
    }

    /* ---------- маленькие утилиты ---------- */

    function cleanReply(text) {
        return String(text == null ? '' : text)
            .replace(/\r\n/g, '\n')
            .replace(/\*\*(.+?)\*\*/g, '$1')
            .replace(/__(.+?)__/g, '$1')
            .replace(/^#{1,6}\s+/gm, '')
            .replace(/^\s*[-*]\s+/gm, '• ')
            .replace(/\n{3,}/g, '\n\n')
            .trim()
            .slice(0, 4000);
    }

    function cleanExample(text) {
        return String(text == null ? '' : text)
            .replace(/^[\s«»"']+|[\s«»"']+$/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 160);
    }

    function validAction(a) {
        return !!(a && typeof a === 'object' && typeof a.type === 'string' && a.type &&
            typeof a.summary === 'string' && a.summary);
    }

    function cleanInsight(item) {
        if (!item || typeof item !== 'object') return null;
        var squash = function (s) {
            return String(s == null ? '' : s)
                .replace(/[\u0000-\u001f\u007f\s]+/g, ' ')
                .trim();
        };
        var text = squash(item.text).slice(0, 200);
        var prompt = typeof item.prompt === 'string' ? squash(item.prompt).slice(0, MAX_TEXT) : '';
        if (!text || !prompt) return null;
        return { text: text, prompt: prompt };
    }

    function errText(res) {
        var status = res && typeof res.status === 'number' ? res.status : 0;
        if (res && res.reason === 'timeout') return 'Synapse долго думал и не успел ответить. Попробуй ещё раз.';
        if (status === 0) return 'Нет связи с сервером. Попробуй ещё раз.';
        if (status === 401) return 'Telegram не передаёт подпись. Открой приложение через бота.';
        if (status === 402) return 'Пробный закончился — нужна подписка.';
        if (status === 413) return 'Слишком много данных для сохранения. Попробуй короче.';
        if (status === 429) return 'Слишком часто. Подожди немного и попробуй снова.';
        if (status === 503) return 'Сервер на паузе (просыпается). Повтори через минуту.';
        return 'Не получилось. Код ответа: ' + status + '.';
    }

    /* ---------- озвучка женским голосом (сервер edge-tts) ---------- */

    function voiceOn() {
        try { return localStorage.getItem(VOICE_KEY) !== '0'; } catch (e) { return true; }
    }

    function syncVoiceToggle() {
        var btn = el('assist-voice-toggle');
        if (!btn) return;
        var on = voiceOn();
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.title = on ? 'Озвучивать ответы голосом' : 'Озвучка выключена';
    }

    function markSpeakButtons() {
        var all = document.querySelectorAll('.assist-speak');
        for (var i = 0; i < all.length; i++) {
            var b = all[i];
            var playing = b.getAttribute('data-voice-key') === CHAT.speakingKey;
            b.classList.toggle('is-playing', playing);
            var label = b.querySelector('.assist-speak-label');
            if (label) label.textContent = playing ? 'Стоп' : 'Голос';
        }
    }

    function stopVoice() {
        voiceSeq += 1;
        var a = voiceAudio;
        voiceAudio = null;
        if (a) {
            try { a.onended = null; a.onerror = null; a.pause(); a.src = ''; } catch (e) { /* ignore */ }
        }
        if (voiceUrl) {
            try { URL.revokeObjectURL(voiceUrl); } catch (e) { /* ignore */ }
            voiceUrl = null;
        }
        CHAT.speakingKey = null;
        markSpeakButtons();
    }

    async function speak(text, key, auto) {
        if (!text) return;
        if (auto && !voiceOn()) return;
        var clean = String(text).replace(/\s+/g, ' ').trim().slice(0, 1500);
        if (!clean) return;
        stopVoice();
        var seq = ++voiceSeq;
        CHAT.speakingKey = key == null ? '' : String(key);
        markSpeakButtons();
        try {
            var base = (typeof window.API_BASE_URL === 'string') ? window.API_BASE_URL : '';
            var headers = { 'Content-Type': 'application/json' };
            if (typeof window.authHeaders === 'function') {
                var auth = window.authHeaders() || {};
                Object.keys(auth).forEach(function (k) { headers[k] = auth[k]; });
            }
            var res = await fetch(base + TTS_PATH, {
                method: 'POST',
                headers: headers,
                body: JSON.stringify({ text: clean })
            });
            if (!res || !res.ok) throw new Error('tts ' + (res ? res.status : 0));
            var blob = await res.blob();
            if (seq !== voiceSeq) return;
            var url = URL.createObjectURL(blob);
            voiceUrl = url;
            var audio = new Audio(url);
            voiceAudio = audio;
            audio.onended = function () { if (seq === voiceSeq) stopVoice(); };
            audio.onerror = function () {
                if (seq === voiceSeq) {
                    stopVoice();
                    if (!auto) toast('НЕ УДАЛОСЬ ОЗВУЧИТЬ');
                }
            };
            await audio.play();
        } catch (e) {
            if (seq === voiceSeq) {
                stopVoice();
                if (!auto) toast('НЕ УДАЛОСЬ ОЗВУЧИТЬ');
            }
        }
    }

    function autoSpeak(msg) {
        if (!msg || msg.error || !voiceOn()) return;
        var idx = CHAT.messages.indexOf(msg);
        speak(msg.text, idx >= 0 ? String(idx) : '', true);
    }

    /* ---------- локальная история ---------- */

    function trimMessages() {
        if (CHAT.messages.length > MAX_STORED) CHAT.messages = CHAT.messages.slice(-MAX_STORED);
    }

    function loadStored() {
        CHAT.messages = [];
        CHAT.pending = [];
        try {
            var raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return;
            var data = JSON.parse(raw);
            if (!data || typeof data !== 'object') return;
            var out = [];
            if (Array.isArray(data.messages)) {
                data.messages.forEach(function (m) {
                    if (!m || typeof m !== 'object') return;
                    if (m.role !== 'user' && m.role !== 'assistant') return;
                    if (typeof m.text !== 'string' || !m.text.trim()) return;
                    var msg = { role: m.role, text: m.text.slice(0, 4000), ts: Number(m.ts) || 0 };
                    if (m.role === 'assistant') {
                        if (m.error) msg.error = true;
                        if (Array.isArray(m.actions)) {
                            var acts = m.actions.filter(validAction).slice(0, MAX_ACTIONS);
                            if (acts.length) msg.actions = acts;
                        }
                        if (typeof m.notice === 'string' && m.notice) msg.notice = m.notice.slice(0, 300);
                        if (typeof m.source === 'string') msg.source = m.source;
                    }
                    out.push(msg);
                });
            }
            CHAT.messages = out.slice(-MAX_STORED);
            if (Array.isArray(data.pending)) {
                CHAT.pending = data.pending.filter(validAction).slice(0, MAX_ACTIONS);
            }
        } catch (e) {
            CHAT.messages = [];
            CHAT.pending = [];
        }
    }

    function persist() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                v: 1,
                messages: CHAT.messages.slice(-MAX_STORED),
                pending: CHAT.pending.slice(0, MAX_ACTIONS)
            }));
        } catch (e) { /* localStorage переполнен или недоступен — не критично */ }
    }

    /* ---------- отрисовка ---------- */

    function baseBubble(role, extraClass) {
        var wrap = document.createElement('div');
        wrap.className = 'assist-msg ' + (role === 'user' ? 'assist-msg-user' : 'assist-msg-ai') +
            (extraClass ? ' ' + extraClass : '');
        var who = document.createElement('div');
        who.className = 'assist-msg-who';
        who.textContent = role === 'user' ? 'ТЫ' : 'SYNAPSE';
        wrap.appendChild(who);
        return wrap;
    }

    function textBlock(text) {
        var body = document.createElement('div');
        body.className = 'assist-msg-text';
        body.textContent = text;
        return body;
    }

    function welcomeBubble() {
        var wrap = baseBubble('assistant', 'assist-msg-welcome');
        wrap.appendChild(textBlock(CHAT.greeting));
        return wrap;
    }

    function proposalCard(actions, isActive) {
        var card = document.createElement('div');
        card.className = 'assist-proposal' + (isActive ? '' : ' assist-proposal-stale');
        var title = document.createElement('div');
        title.className = 'assist-proposal-title';
        title.textContent = isActive ? 'ПРЕДЛАГАЮ ЗАПИСАТЬ' : 'ПРЕДЛОЖЕНИЕ НЕ АКТИВНО';
        card.appendChild(title);
        var ul = document.createElement('ul');
        ul.className = 'assist-proposal-list';
        actions.forEach(function (a) {
            if (!a || typeof a.summary !== 'string') return;
            var li = document.createElement('li');
            li.textContent = a.summary;
            ul.appendChild(li);
        });
        card.appendChild(ul);
        var hint = document.createElement('div');
        hint.className = 'assist-proposal-hint';
        hint.textContent = isActive
            ? 'Без твоего согласия данные не изменятся. Нажми «СОХРАНИТЬ» или «ОТМЕНА».'
            : 'Это предложение больше не ждёт подтверждения.';
        card.appendChild(hint);
        return card;
    }

    function messageBubble(m, isActive, idx) {
        var wrap = baseBubble(m.role, m.error ? 'assist-msg-error' : '');
        wrap.appendChild(textBlock(m.text));
        if (m.role === 'assistant' && !m.error) {
            var voiceKey = String(idx);
            var spk = document.createElement('button');
            spk.type = 'button';
            spk.className = 'assist-speak';
            spk.setAttribute('data-voice-key', voiceKey);
            spk.setAttribute('aria-label', 'Прослушать ответ');
            spk.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
                'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                '<path d="M4 9.5v5h3.2L12 18V6L7.2 9.5H4z"></path>' +
                '<path d="M15.5 9.2a4 4 0 0 1 0 5.6"></path><path d="M18.3 6.8a7.6 7.6 0 0 1 0 10.4"></path>' +
                '</svg><span class="assist-speak-label">Голос</span>';
            spk.onclick = function () {
                if (CHAT.speakingKey === voiceKey) stopVoice();
                else speak(m.text, voiceKey, false);
            };
            wrap.appendChild(spk);
        }
        if (m.role === 'assistant' && Array.isArray(m.actions) && m.actions.length) {
            wrap.appendChild(proposalCard(m.actions, isActive));
        }
        if (typeof m.notice === 'string' && m.notice) {
            var meta = document.createElement('div');
            meta.className = 'assist-msg-meta';
            meta.textContent = m.notice;
            wrap.appendChild(meta);
        }
        return wrap;
    }

    function typingBubble() {
        var wrap = document.createElement('div');
        wrap.className = 'assist-msg assist-msg-ai assist-msg-typing';
        var who = document.createElement('div');
        who.className = 'assist-msg-who';
        who.textContent = 'SYNAPSE';
        wrap.appendChild(who);
        var body = document.createElement('div');
        body.className = 'assist-msg-text';
        var dots = document.createElement('span');
        dots.className = 'assist-typing';
        dots.setAttribute('aria-hidden', 'true');
        for (var i = 0; i < 3; i++) {
            var d = document.createElement('span');
            d.className = 'assist-dot';
            dots.appendChild(d);
        }
        body.appendChild(dots);
        var label = document.createElement('span');
        label.className = 'assist-typing-label';
        label.textContent = CHAT.busyLabel === 'СОХРАНЯЮ' ? 'Сохраняю…' : 'Печатает…';
        body.appendChild(label);
        wrap.appendChild(body);
        return wrap;
    }

    function activeProposalIndex() {
        if (!CHAT.pending.length) return -1;
        for (var i = CHAT.messages.length - 1; i >= 0; i--) {
            var m = CHAT.messages[i];
            if (m.role === 'assistant' && Array.isArray(m.actions) && m.actions.length) return i;
        }
        return -1;
    }

    function render() {
        var log = el('assist-chat-log');
        if (log) {
            while (log.firstChild) log.removeChild(log.firstChild);
            if (CHAT.greeting) log.appendChild(welcomeBubble());
            var activeIdx = activeProposalIndex();
            CHAT.messages.forEach(function (m, idx) {
                log.appendChild(messageBubble(m, idx === activeIdx, idx));
            });
            if (CHAT.busy) log.appendChild(typingBubble());
            log.scrollTop = log.scrollHeight;
        }
        syncControls();
    }

    function syncControls() {
        var sendBtn = el('assist-understand');
        var saveBtn = el('assist-save');
        var cancelBtn = el('assist-cancel');
        var count = el('assist-count');
        if (sendBtn) sendBtn.disabled = !!CHAT.busy;
        var hasPending = CHAT.pending.length > 0 && !CHAT.busy;
        if (saveBtn) saveBtn.hidden = !hasPending;
        if (cancelBtn) cancelBtn.hidden = !hasPending;
        if (count) {
            count.textContent = CHAT.busy
                ? (CHAT.busyLabel === 'СОХРАНЯЮ' ? 'СОХРАНЯЮ…' : 'ПЕЧАТАЕТ…')
                : 'ИИ-ЧАТ';
        }
        syncSuggestionControls();
    }

    function renderExamples() {
        var list = el('assist-example-list');
        // Prompt hints / example chips are intentionally disabled (product request):
        // the assistant stays a clean chat with only the input and actions.
        if (list) {
            while (list.firstChild) list.removeChild(list.firstChild);
            list.hidden = true;
            list.setAttribute('aria-hidden', 'true');
            list.style.setProperty('display', 'none', 'important');
        }
        var toggle = el('assist-examples');
        if (toggle) {
            toggle.hidden = true;
            toggle.setAttribute('aria-hidden', 'true');
            toggle.style.setProperty('display', 'none', 'important');
        }
    }

    function resizeBox(box) {
        try {
            box.style.height = 'auto';
            box.style.height = Math.min(132, Math.max(46, box.scrollHeight || 46)) + 'px';
        } catch (e) { /* ignore */ }
    }

    /* ---------- наблюдения Synapse и быстрые действия ---------- */

    function injectInsightsCss() {
        if (el('assist-insights-style')) return;
        var style = document.createElement('style');
        style.id = 'assist-insights-style';
        style.textContent = INSIGHTS_CSS;
        (document.head || document.documentElement).appendChild(style);
    }

    function ensureInsightsUi(panel) {
        injectInsightsCss();
        var box = el('assist-insights');
        if (box) return box;
        box = document.createElement('div');
        box.id = 'assist-insights';
        box.className = 'assist-insights';
        var list = document.createElement('div');
        list.id = 'assist-insight-list';
        list.className = 'assist-insight-list';
        list.hidden = true;
        box.appendChild(list);
        var quick = document.createElement('div');
        quick.id = 'assist-quick';
        quick.className = 'assist-quick';
        quick.setAttribute('role', 'group');
        quick.setAttribute('aria-label', 'Быстрые действия Synapse');
        box.appendChild(quick);
        var row = panel.querySelector ? panel.querySelector('.assist-input-row') : null;
        if (row && row.parentNode === panel) panel.insertBefore(box, row);
        else panel.appendChild(box);
        return box;
    }

    function renderInsights() {
        var list = el('assist-insight-list');
        if (!list) return;
        while (list.firstChild) list.removeChild(list.firstChild);
        // "Synapse замечает" suggestion chips are prompt hints — disabled.
        list.hidden = true;
        list.setAttribute('aria-hidden', 'true');
        list.style.setProperty('display', 'none', 'important');
    }

    function renderQuickActions() {
        var wrap = el('assist-quick');
        if (!wrap) return;
        while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
        // Quick prompt chips are disabled; the input, mic, send and
        // save/cancel proposal flow are untouched.
        wrap.hidden = true;
        wrap.setAttribute('aria-hidden', 'true');
        wrap.style.setProperty('display', 'none', 'important');
    }

    function syncSuggestionControls() {
        var box = el('assist-insights');
        if (!box) return;
        var buttons = box.querySelectorAll('button');
        for (var i = 0; i < buttons.length; i++) buttons[i].disabled = !!CHAT.busy;
    }

    function chatIsOpen() {
        var panel = el('assistant-panel');
        return !!(panel && panel.classList && panel.classList.contains('u2-open'));
    }

    function ensureInsightsLoaded() {
        if (!chatIsOpen()) return;
        if (CHAT.insightsWasOpen) return;
        CHAT.insightsWasOpen = true;
        fetchInsights();
    }

    function watchChatOpen(panel) {
        if (!panel || typeof MutationObserver !== 'function') return;
        try {
            var observer = new MutationObserver(function () {
                if (chatIsOpen()) ensureInsightsLoaded();
                else CHAT.insightsWasOpen = false;
            });
            observer.observe(panel, { attributes: true, attributeFilter: ['class'] });
        } catch (e) { /* без наблюдателя попробуем по клику на кнопку */ }
        document.addEventListener('click', function (ev) {
            var t = ev && ev.target;
            var trigger = t && typeof t.closest === 'function'
                ? t.closest('#u2-assist-open, [aria-controls="assistant-panel"]')
                : null;
            if (!trigger) return;
            setTimeout(ensureInsightsLoaded, 60);
        }, true);
    }

    function fetchWithTimeout(path, ms) {
        return new Promise(function (resolve) {
            var settled = false;
            var timer = setTimeout(function () {
                if (settled) return;
                settled = true;
                resolve(null);
            }, ms);
            var call = null;
            try { call = window.apiFetch(path, { timeoutMs: ms }); } catch (e) { call = null; }
            if (!call || typeof call.then !== 'function') {
                clearTimeout(timer);
                if (!settled) { settled = true; resolve(null); }
                return;
            }
            call.then(function (value) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(value);
            }, function () {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(null);
            });
        });
    }

    async function fetchInsights() {
        CHAT.insightsState = 'loading';
        var seq = ++CHAT.insightsSeq;
        var res = await fetchWithTimeout(INSIGHTS_PATH, INSIGHTS_TIMEOUT_MS);
        if (seq !== CHAT.insightsSeq) return;
        if (!chatIsOpen()) { CHAT.insightsState = 'idle'; return; }
        var data = res && res.ok && res.data && typeof res.data === 'object' ? res.data : null;
        var raw = data && Array.isArray(data.insights) ? data.insights : null;
        if (!raw) {
            /* 404 старого сервера, таймаут или сеть: молча оставляем то, что уже есть. */
            CHAT.insightsState = 'error';
            renderInsights();
            return;
        }
        var cleaned = [];
        raw.forEach(function (item) {
            if (cleaned.length >= MAX_INSIGHTS) return;
            var c = cleanInsight(item);
            if (c) cleaned.push(c);
        });
        CHAT.insights = cleaned;
        CHAT.insightsState = 'ready';
        renderInsights();
        syncSuggestionControls();
    }

    /* ---------- сервер: подсказки ---------- */

    async function fetchExamples() {
        var res = null;
        try { res = await window.apiFetch('/api/ai/examples'); } catch (e) { res = null; }
        if (!res || !res.ok || !res.data || typeof res.data !== 'object') return;
        var d = res.data;
        if (Array.isArray(d.examples)) {
            var cleaned = [];
            d.examples.forEach(function (x) {
                if (typeof x !== 'string') return;
                var s = cleanExample(x);
                if (s && cleaned.indexOf(s) === -1) cleaned.push(s);
            });
            if (cleaned.length) CHAT.examples = cleaned.slice(0, 8);
        }
        if (typeof d.greeting === 'string' && d.greeting.trim()) {
            /* убираем примеры-подсказки из приветствия сервера; если после
               чистки ничего не осталось — оставляем прежнее приветствие */
            var cleanGreeting = stripGreetingHints(d.greeting.trim());
            if (cleanGreeting) CHAT.greeting = cleanGreeting.slice(0, 1500);
        }
        renderExamples();
        render();
    }

    /* ---------- сервер: чат ---------- */

    async function send(prefill) {
        if (CHAT.busy) return;
        var box = el('assist-text');
        var raw = (prefill !== undefined && prefill !== null) ? String(prefill) : (box ? box.value : '');
        var text = raw.replace(/\r\n/g, '\n').trim();
        if (!text) {
            toast('СКАЖИ ИЛИ НАПИШИ ВОПРОС');
            if (box) box.focus();
            return;
        }
        if (text.length > MAX_TEXT) {
            toast('СЛИШКОМ ДЛИННО — ДО ' + MAX_TEXT + ' ЗНАКОВ');
            return;
        }
        var history = [];
        CHAT.messages.slice(-HISTORY_TURNS * 2).forEach(function (m) {
            if (m.role !== 'user' && m.role !== 'assistant') return;
            if (typeof m.text !== 'string' || !m.text) return;
            history.push({ role: m.role, content: m.text.slice(0, REPLY_LIMIT) });
        });

        CHAT.messages.push({ role: 'user', text: text, ts: Date.now() });
        CHAT.pending = [];
        if (box) { box.value = ''; resizeBox(box); }
        stopVoice();
        CHAT.busy = true;
        CHAT.busyLabel = 'ПЕЧАТАЕТ';
        // Подсказки нужны в пустом чате; когда разговор пошёл — прячем, но кнопка «ПОДСКАЗКИ» вернёт их.
        if (!CHAT.examplesHidden) { CHAT.examplesHidden = true; renderExamples(); }
        trimMessages();
        render();
        persist();

        var res = null;
        try {
            res = await window.apiFetch('/api/ai/chat', {
                method: 'POST',
                body: { message: text, history: history }
            });
        } catch (e) { res = null; }
        CHAT.busy = false;

        var d = res && res.ok ? res.data : null;
        if (!d || typeof d.reply !== 'string' || !d.reply.trim()) {
            CHAT.messages.push({ role: 'assistant', text: errText(res), error: true, ts: Date.now() });
            trimMessages();
            render();
            persist();
            return;
        }

        var actions = Array.isArray(d.actions) ? d.actions.filter(validAction).slice(0, MAX_ACTIONS) : [];
        var msg = {
            role: 'assistant',
            text: cleanReply(d.reply) || 'Готово.',
            ts: Date.now(),
            source: d.source === 'llm' ? 'llm' : 'fallback'
        };
        if (actions.length) msg.actions = actions;
        if (typeof d.notice === 'string' && d.notice.trim()) msg.notice = d.notice.trim().slice(0, 300);
        CHAT.messages.push(msg);
        CHAT.pending = actions.slice();
        trimMessages();
        render();
        persist();
        autoSpeak(msg);
    }

    /* ---------- сервер: применение действий ---------- */

    function applyServerState(serverState) {
        if (!serverState || typeof serverState !== 'object') return false;
        try {
            var merged = mergeServerState(serverState);
            Object.keys(state).forEach(function (k) { delete state[k]; });
            Object.assign(state, merged);
            if (serverState.assistDay !== undefined) {
                var day = typeof sanitizeDate === 'function' ? sanitizeDate(serverState.assistDay) : '';
                if (day) state.assistDay = day;
            }
            if (serverState.assistCount !== undefined) {
                var count = typeof sanitizeNumber === 'function'
                    ? sanitizeNumber(serverState.assistCount, 0, 0, 100000)
                    : (Number(serverState.assistCount) || 0);
                state.assistCount = count;
            }
            if (typeof saveStateLocal === 'function') saveStateLocal();
            if (typeof SYNC !== 'undefined' && SYNC) {
                SYNC.lastSaved = new Date();
                if (SYNC.failed > 0) SYNC.failed = 0;
            }
            if (typeof updateSyncIndicator === 'function') updateSyncIndicator();
            if (typeof renderAll === 'function') renderAll();
            return true;
        } catch (e) {
            return false;
        }
    }

    async function apply() {
        if (CHAT.busy) return;
        if (!CHAT.pending.length) { toast('НЕЧЕГО СОХРАНЯТЬ'); return; }
        var actions = CHAT.pending.slice(0, MAX_ACTIONS);
        CHAT.busy = true;
        CHAT.busyLabel = 'СОХРАНЯЮ';
        render();

        var res = null;
        try {
            res = await window.apiFetch('/api/ai/apply', { method: 'POST', body: { actions: actions } });
        } catch (e) { res = null; }
        CHAT.busy = false;

        var d = res && res.ok ? res.data : null;
        if (!d) {
            CHAT.messages.push({
                role: 'assistant',
                text: 'Не получилось сохранить: ' + errText(res) + ' Предложение осталось активным — попробуй ещё раз.',
                error: true,
                ts: Date.now()
            });
            trimMessages();
            render();
            persist();
            return;
        }

        var items = Array.isArray(d.items)
            ? d.items.filter(function (x) { return typeof x === 'string' && x; })
            : [];
        var saved = applyServerState(d.state);
        var lines = [];
        if (items.length) {
            lines.push('Готово, записал:');
            items.forEach(function (x) { lines.push('• ' + x); });
        } else {
            lines.push('Ничего не изменил: не получилось применить действие. Данные остались прежними.');
        }
        if (Array.isArray(d.skipped) && d.skipped.length) {
            var skipped = d.skipped.map(function (s) {
                return s && typeof s.summary === 'string' && s.summary ? s.summary : 'действие';
            });
            lines.push('');
            lines.push('Не удалось: ' + skipped.join('; '));
        }
        if (items.length && !saved) lines.push('Но обновить экран не получилось — обнови страницу.');
        CHAT.messages.push({ role: 'assistant', text: lines.join('\n'), ts: Date.now(), source: 'local' });
        CHAT.pending = [];
        trimMessages();
        render();
        persist();
        autoSpeak(CHAT.messages[CHAT.messages.length - 1]);
        toast(items.length ? 'ЗАПИСАНО' : 'НЕ ЗАПИСАНО');
    }

    function cancel() {
        if (CHAT.busy) return;
        if (!CHAT.pending.length) return;
        stopVoice();
        CHAT.pending = [];
        render();
        persist();
        toast('ОТМЕНЕНО — НИЧЕГО НЕ ЗАПИСАЛ');
    }

    function clear() {
        if (CHAT.busy) return;
        stopVoice();
        CHAT.messages = [];
        CHAT.pending = [];
        try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
        render();
        toast('НОВЫЙ РАЗГОВОР');
        var box = el('assist-text');
        if (box) box.focus();
    }

    /* ---------- подсказки и голос ---------- */

    function toggleExamples() {
        CHAT.examplesHidden = !CHAT.examplesHidden;
        renderExamples();
    }

    function micSupported() {
        return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    }

    function listen() {
        if (CHAT.busy) return;
        stopVoice();
        var box = el('assist-text');
        var mic = el('assist-mic');
        if (!micSupported()) {
            toast('ГОЛОС НЕДОСТУПЕН. НАПИШИ ТЕКСТОМ');
            if (box) box.focus();
            return;
        }
        if (CHAT.rec) {
            try { CHAT.rec.stop(); } catch (e) { /* ignore */ }
            CHAT.rec = null;
            if (mic) mic.classList.remove('listening');
            return;
        }
        try {
            var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
            var rec = new SR();
            rec.lang = 'ru-RU';
            rec.interimResults = false;
            rec.maxAlternatives = 1;
            rec.continuous = false;
            rec.onresult = function (ev) {
                var said = '';
                try { said = ev.results[0][0].transcript || ''; } catch (e) { said = ''; }
                said = String(said).trim();
                if (said && box) {
                    box.value = said.slice(0, MAX_TEXT);
                    resizeBox(box);
                }
            };
            rec.onerror = function (ev) {
                var code = ev && ev.error ? ev.error : '';
                if (code === 'not-allowed' || code === 'service-not-allowed') toast('МИКРОФОН НЕДОСТУПЕН');
                else if (code !== 'aborted' && code !== 'no-speech') toast('НЕ РАССЛЫШАЛ — ПОПРОБУЙ ЕЩЁ РАЗ');
            };
            rec.onend = function () {
                CHAT.rec = null;
                if (mic) mic.classList.remove('listening');
                var said = box ? box.value.trim() : '';
                if (said && !CHAT.busy) send();
            };
            CHAT.rec = rec;
            if (mic) mic.classList.add('listening');
            rec.start();
        } catch (e) {
            CHAT.rec = null;
            if (mic) mic.classList.remove('listening');
            toast('ГОЛОС НЕДОСТУПЕН. НАПИШИ ТЕКСТОМ');
        }
    }

    /* ---------- инициализация ---------- */

    function init() {
        if (CHAT.bound) return;
        var panel = el('assistant-panel');
        if (!panel) return;
        CHAT.bound = true;
        try { panel.classList.add('assist-chat-panel'); } catch (e) { /* ignore */ }

        loadStored();

        ensureInsightsUi(panel);
        renderQuickActions();
        renderInsights();

        var box = el('assist-text');
        if (box) {
            box.addEventListener('input', function () { resizeBox(box); });
            box.addEventListener('keydown', function (ev) {
                if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
                    ev.preventDefault();
                    send();
                }
            });
        }

        var bSend = el('assist-understand');
        if (bSend) bSend.onclick = function () { send(); };
        var bSave = el('assist-save');
        if (bSave) bSave.onclick = function () { apply(); };
        var bCancel = el('assist-cancel');
        if (bCancel) bCancel.onclick = function () { cancel(); };
        var bClear = el('assist-clear');
        if (bClear) bClear.onclick = function () { clear(); };
        var bEx = el('assist-examples');
        if (bEx) bEx.onclick = function () { toggleExamples(); };
        var bVoice = el('assist-voice-toggle');
        if (bVoice) {
            syncVoiceToggle();
            bVoice.onclick = function () {
                var next = !voiceOn();
                try { localStorage.setItem(VOICE_KEY, next ? '1' : '0'); } catch (e) { /* ignore */ }
                syncVoiceToggle();
                if (!next) stopVoice();
                toast(next ? 'ГОЛОС ВКЛЮЧЁН' : 'ГОЛОС ВЫКЛЮЧЕН');
            };
        }
        var mic = el('assist-mic');
        if (mic) {
            /* Линейный значок микрофона вместо эмодзи — под бумажный журнал.
               Разметка index.html не меняется: подменяем только содержимое кнопки. */
            mic.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>';
            if (!micSupported()) mic.title = 'Голос здесь не работает. Напиши текстом';
            mic.onclick = function () { listen(); };
        }
        var legacy = el('assist-result');
        if (legacy) legacy.hidden = true;

        renderExamples();
        render();
        fetchExamples();
        CHAT.insightsWasOpen = chatIsOpen();
        watchChatOpen(panel);
        if (CHAT.insightsWasOpen) fetchInsights();
        consumeNativeAssistantShortcut();
    }

    /* A dynamic Android launcher shortcut stores its target in WidgetBridge.
       The UI v2 trigger is created by a later module, so wait briefly for it
       instead of coupling this assistant module to ui_home internals. */
    function consumeNativeAssistantShortcut() {
        var sync = window.WidgetSync;
        if (!sync || typeof sync.consumeOpenTab !== 'function') {
            // widget_sync.js is deferred; assistant init may run first.
            if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function') {
                setTimeout(consumeNativeAssistantShortcut, 120);
            }
            return;
        }
        try {
            sync.consumeOpenTab('assistant').then(function (tab) {
                if (tab !== 'assistant') return;
                var tries = 0;
                var open = function () {
                    var trigger = document.getElementById('u2-assist-open');
                    if (trigger) {
                        try { trigger.click(); } catch (e) {}
                        return;
                    }
                    tries += 1;
                    if (tries < 30) setTimeout(open, 100);
                };
                open();
            });
        } catch (e) { /* browser/non-native bridge: no-op */ }
    }

    window.SynapseAIChat = {
        init: init,
        send: send,
        apply: apply,
        cancel: cancel,
        clear: clear,
        examples: toggleExamples,
        listen: listen,
        speak: speak,
        stopVoice: stopVoice,
        state: CHAT,
        storageKey: STORAGE_KEY
    };
})();
