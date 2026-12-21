/* ============================================================================
   SYNAPSE · HUD-BAR — панель с кнопками уровней в САМОМ ВЕРХУ главной
   ============================================================================
   Подключается загрузчиком APP_MODULES из index.html и создаёт панель
   <div id="hudbar-panel" class="hudbar"> ПЕРВЫМ ребёнком #view-home.

   ЧТО НА ПАНЕЛИ (горизонтальная лента крупных кнопок-плиток):
     1. пять сфер: РАЗУМ / ТЕЛО / ДУХ / КАРЬЕРА / СВЯЗИ — на плитке SVG-иконка,
        название и текущий уровень LVL N;
     2. ПОМОЩНИК — иконка микрофона: прокручивает к #assistant-panel и
        ставит курсор в #assist-text;
     3. УРОВЕНЬ — иконка шеврона: общий уровень по сумме XP всех сфер.

   «УЗНАТЬ УРОВЕНЬ»: клик по любой плитке раскрывает карточку ПОД лентой —
   LVL N, сколько XP, «ДО СЛЕДУЮЩЕГО LVL: N XP», SVG-полоска-прогресс
   (стилизованное кольцо + шкала). Повторный клик складывает карточку.

   ДАННЫЕ: state.stats.{mind,body,inner_state,career,connections}.xp.
   Ничего не выдумываем: нет числа — 0 XP и честная подпись «нет данных».

   ГЛАВНЫЕ ПРАВИЛА (как в остальных модулях проекта):
     * render() не бросает ни на каком state: null, {}, "мусор",
       {stats:null}, {stats:{mind:"x"}} и т.п.;
     * в innerHTML — только собственные строки или пользовательские через esc();
     * цвета — ТОЛЬКО переменные темы (var(--amber), var(--line), ...) с
       запасным значением для тёмной темы: никаких зашитых гексов без var();
     * анимации — в CSS (@keyframes), отключаются при prefers-reduced-motion;
     * клики — делегирование одним addEventListener("click") на панели;
     * никаких внешних URL, eval, new Function, document.write, setInterval.
   ========================================================================== */
(function () {
    "use strict";

    if (typeof window === "undefined" || typeof document === "undefined") return;

    var PANEL_ID = "hudbar-panel";
    var STYLE_ID = "hudbar-css";
    var BODY_ID = "hudbar-body";
    var CARD_ID = "hudbar-card";
    var HOST_ID = "view-home";
    var ASSISTANT_ID = "assistant-panel";
    var ASSIST_INPUT_ID = "assist-text";

    /* =================================================================
       1. ТАБЛИЦА УРОВНЕЙ
       =================================================================
       Уровень N требует суммарно XP_THRESHOLD(N) = 100 * N * (N+1) / 2.
       Порог — то, что нужно НАБРАТЬ, чтобы иметь уровень N+1;
       XP внутри уровня: xp - XP_THRESHOLD(level-1) из
       XP_THRESHOLD(level) - XP_THRESHOLD(level-1).
       Отсюда шаг следующего уровня растёт на 100 XP (1→2: 100 XP,
       2→3: ещё 200, 3→4: ещё 300, 4→5: ещё 400, ...).
       Разница между соседними уровнями: 100, 200, 300, 400 ... XP.
       Последний уровень MAX_LEVEL — потолок, дальше «максимум». */
    var XP_STEP = 100;
    var MAX_LEVEL = 99;

    function thresholdOf(level) {
        /* XP, который нужно суммарно набрать, чтобы иметь уровни 1..level
           (для level <= 1 порога нет). */
        var n = Math.max(0, Math.floor(level)) - 1;      // сколько шагов пройдено
        if (n <= 0) return 0;
        return XP_STEP * n * (n + 1) / 2;
    }

    /* Явная таблица первых уровней — для чтения и для проверок.
       levels[i] = {level, need} где need — суммарный порог этого уровня. */
    var LEVELS = [];
    (function () {
        for (var lv = 1; lv <= MAX_LEVEL; lv++) {
            LEVELS.push({ level: lv, need: thresholdOf(lv) });
        }
    })();

    /* Для сферы: уровень по её XP. */
    function levelOf(xp) {
        var x = numXp(xp);
        var lv = 1;
        for (var i = 0; i < LEVELS.length; i++) {
            if (x >= LEVELS[i].need) lv = LEVELS[i].level;
            else break;
        }
        return lv;
    }

    /* =================================================================
       2. ХЕЛПЕРЫ
       ================================================================= */

    /* Экранирование: escHtml() из index.html, иначе свой вариант. */
    function esc(s) {
        if (typeof escHtml === "function") {
            try { return escHtml(s); } catch (e) { /* падаем на свой вариант */ }
        }
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;")
            .replace(/`/g, "&#96;");
    }

    /* Целое из мусора: число() или строка-число; всё прочее → 0. */
    function numXp(v) {
        var n;
        if (typeof v === "number") n = v;
        else if (typeof v === "string" && v.trim() !== "") n = Number(v);
        else n = NaN;
        if (!isFinite(n)) return 0;
        if (n < 0) n = 0;
        if (n > 1e9) n = 1e9;
        return Math.round(n);
    }

    function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }

    /* Безопасно достаём state: он объявлен в index.html через let —
       это не свойство window, поэтому пробуем и window.state. */
    function readState() {
        try {
            if (typeof state !== "undefined" && state) return state;
        } catch (e) { /* state ещё не объявлен */ }
        try {
            if (window.state) return window.state;
        } catch (e2) { /* тихо */ }
        return null;
    }

    /* Пять сфер в порядке ленты. label — как на плитке, ru — как в карточке. */
    var PILLARS = [
        { id: "mind",        label: "РАЗУМ",   ru: "Разум" },
        { id: "body",        label: "ТЕЛО",    ru: "Тело" },
        { id: "inner_state", label: "ДУХ",     ru: "Дух" },
        { id: "career",      label: "КАРЬЕРА", ru: "Карьера" },
        { id: "connections", label: "СВЯЗИ",   ru: "Связи" }
    ];

    /* Снимок данных: {pillars:[{id,label,ru,xp,has,lv}], total, totalHas} */
    function snapshot() {
        var st = readState();
        var stats = isObj(st) ? st.stats : null;
        var out = { pillars: [], total: 0, totalHas: false };
        for (var i = 0; i < PILLARS.length; i++) {
            var p = PILLARS[i];
            var cell = isObj(stats) ? stats[p.id] : null;
            var raw = isObj(cell) ? cell.xp : null;
            var has = raw !== null && raw !== undefined && raw !== ""
                && isFinite(typeof raw === "number" ? raw : (typeof raw === "string" ? Number(raw) : NaN));
            var xp = has ? numXp(raw) : 0;
            if (has) out.totalHas = true;
            out.total += xp;
            out.pillars.push({ id: p.id, label: p.label, ru: p.ru, xp: xp, has: has });
        }
        out.total = Math.round(out.total);
        return out;
    }

    /* Общий уровень = уровень по сумме XP. */
    function totalLevel(st) {
        var s = st === undefined ? snapshot() : snapshotOf(st);
        return levelOf(s.total);
    }

    /* Тот же снимок, но из переданного значения (для totalLevel(state)). */
    function snapshotOf(raw) {
        /* Вместо подмены глобали — считаем по переданному объекту. */
        var stats = isObj(raw) ? raw.stats : null;
        var out = { pillars: [], total: 0, totalHas: false };
        for (var i = 0; i < PILLARS.length; i++) {
            var p = PILLARS[i];
            var cell = isObj(stats) ? stats[p.id] : null;
            var xpv = isObj(cell) ? cell.xp : null;
            var has = xpv !== null && xpv !== undefined && xpv !== ""
                && isFinite(typeof xpv === "number" ? xpv : (typeof xpv === "string" ? Number(xpv) : NaN));
            var xp = has ? numXp(xpv) : 0;
            if (has) out.totalHas = true;
            out.total += xp;
            out.pillars.push({ id: p.id, label: p.label, ru: p.ru, xp: xp, has: has });
        }
        out.total = Math.round(out.total);
        return out;
    }

    /* Прогресс для набора XP: {level, inLevel, need, left, pct, max}. */
    function progressOf(xp) {
        var x = numXp(xp);
        var lv = levelOf(x);
        if (lv >= MAX_LEVEL) {
            return { level: MAX_LEVEL, inLevel: x - thresholdOf(MAX_LEVEL), need: 0, left: 0, pct: 100, max: true };
        }
        var base = thresholdOf(lv);
        var next = thresholdOf(lv + 1);
        var inLevel = x - base;
        var need = next - base;
        var pct = need > 0 ? Math.round(inLevel * 100 / need) : 0;
        if (pct < 0) pct = 0;
        if (pct > 100) pct = 100;
        return { level: lv, inLevel: inLevel, need: need, left: Math.max(0, need - inLevel), pct: pct, max: false };
    }

    /* =================================================================
       3. ИКОНКИ (рисуем сами, stroke currentColor, 24x24)
       ================================================================= */
    function icon(kind) {
        var open = '<svg class="hb-ico hb-ico-' + kind + '" viewBox="0 0 24 24" width="24" height="24" '
            + 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" '
            + 'stroke-linejoin="round" aria-hidden="true" focusable="false">';
        var body;
        switch (kind) {
            case "mind": /* мозг: половинки + извилины */
                body = '<path d="M12 4.5a3 3 0 0 0-5.4 1.8A3 3 0 0 0 4.5 12a3 3 0 0 0 2.1 5.1A3 3 0 0 0 12 19.5Z"/>'
                    + '<path d="M12 4.5a3 3 0 0 1 5.4 1.8A3 3 0 0 1 19.5 12a3 3 0 0 1-2.1 5.1A3 3 0 0 1 12 19.5Z"/>'
                    + '<path d="M12 4.5v15"/><path d="M8 9.5c1.4 0 2.2.9 2.2 2.2"/><path d="M16 9.5c-1.4 0-2.2.9-2.2 2.2"/>'
                    + '<path d="M7.5 14.5c1.2 0 1.9.7 1.9 1.8"/><path d="M16.5 14.5c-1.2 0-1.9.7-1.9 1.8"/>';
                break;
            case "body": /* тело: голова + корпус + руки */
                body = '<circle cx="12" cy="5.2" r="2.2"/><path d="M12 7.6v7.2"/>'
                    + '<path d="M7.5 10.2 12 9l4.5 1.2"/><path d="M12 14.8l-2.6 5"/><path d="M12 14.8l2.6 5"/>';
                break;
            case "inner_state": /* дух: пламя */
                body = '<path d="M12 3.2c2.6 3 5.4 5.4 5.4 9a5.4 5.4 0 0 1-10.8 0c0-2 1-3.4 2.2-4.8.4 1.4 1.1 2 1.9 2.3.3-2.3.7-4.3 1.3-6.5Z"/>'
                    + '<path d="M12 12.4c1 1.2 1.7 1.9 1.7 3a1.7 1.7 0 0 1-3.4 0c0-1 .7-1.8 1.7-3Z"/>';
                break;
            case "career": /* карьера: стрелка вверх по ступеням */
                body = '<path d="M4 20h16"/><path d="M6 20v-4h3v4"/><path d="M11 20v-7h3v7"/>'
                    + '<path d="M16 20v-5h3v5"/><path d="M12 3.5l4 4"/><path d="M16 3.5v4h-4"/>';
                break;
            case "connections": /* связи: три узла */
                body = '<circle cx="7" cy="17" r="2.2"/><circle cx="17" cy="17" r="2.2"/><circle cx="12" cy="6" r="2.2"/>'
                    + '<path d="M12 8.2 7 15"/><path d="M12 8.2 17 15"/><path d="M9.2 17h5.6"/>';
                break;
            case "pair": /* пара: два сердца */
                body = '<path d="M9.4 19.2S4.6 16.2 4.6 12.6A2.9 2.9 0 0 1 9.4 10.9a2.9 2.9 0 0 1 4.8 1.7c0 3.6-4.8 6.6-4.8 6.6Z"/>'
                    + '<path d="M15.6 12.9c0-1.2.7-2.1 1.9-2.3"/>'
                    + '<path d="M16.4 9.2c.5-.6 1.4-.6 1.9 0 .6.7.3 1.6-.2 2.1"/>';
                break;
            case "assist": /* помощник: микрофон */
                body = '<rect x="9" y="3" width="6" height="10" rx="3"/>'
                    + '<path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/><path d="M8.5 21h7"/>';
                break;
            case "level": /* уровень: щит с шевроном */
            default:
                body = '<path d="M12 3 5 5.6v5.2c0 4.3 2.9 7.6 7 9.2 4.1-1.6 7-4.9 7-9.2V5.6Z"/>'
                    + '<path d="M9 11.6l2.1 2.1 4-4.2"/>';
                break;
        }
        return open + body + "</svg>";
    }

    /* =================================================================
       4. РАЗМЕТКА
       ================================================================= */

    /* Скелетон ленты: показывается, пока не пришли данные (сразу заменяется
       первым render()). Лента рисуется в том же ритме, что и кнопки. */
    function skeletonHtml() {
        var cells = "";
        for (var i = 0; i < 7; i++) cells += '<span class="hb-sk-tile"></span>';
        return '<div class="hb-sk" role="status" aria-label="Считаю уровни">'
            + '<span class="hb-sk-line"></span>'
            + '<div class="hb-sk-row">' + cells + '</div>'
            + '</div>';
    }

    function headerHtml(s) {
        return '<div class="hb-head">'
            + '<span class="hb-brand">УРОВНИ // СФЕРЫ</span>'
            + '<span class="hb-head-r">' + (s && s.totalHas ? "ВСЕГО " + s.total + " XP" : "ПОКА ПУСТО") + '</span>'
            + '</div>';
    }

    /* Огненный ореол сферы: языки пламени и искры вокруг орба.
       Только декор (aria-hidden); форма, цвета и анимации — в ui_home.js
       (стиль #u2-home-gold-css). Узлы живут внутри кнопки, поэтому штатный
       перерендер полосы (paint() пересобирает innerHTML) их не теряет. */
    function fireHtml() {
        return '<span class="hb-fire" aria-hidden="true">'
            + '<i class="hb-flame f5"></i><i class="hb-flame f4"></i><i class="hb-flame f1"></i>'
            + '<i class="hb-flame f2"></i><i class="hb-flame f3"></i>'
            + '<i class="hb-ember e1"></i><i class="hb-ember e2"></i><i class="hb-ember e3"></i>'
            + '<i class="hb-ember e4"></i><i class="hb-ember e5"></i><i class="hb-ember e6"></i>'
            + '</span>';
    }

    function stripHtml(s, active) {
        var html = '<div class="hb-strip" role="group" aria-label="Сферы и общий уровень">';
        for (var i = 0; i < s.pillars.length; i++) {
            var p = s.pillars[i];
            var lv = levelOf(p.xp);
            var cls = active === p.id ? " hb-p-" + p.id : "";
            html += '<button type="button" class="hb-tile' + cls + (active === p.id ? " on" : "")
                + '" data-act="pillar" data-pillar="' + p.id + '" aria-pressed="' + (active === p.id ? "true" : "false")
                + '" aria-label="' + esc("Уровень: " + p.ru) + '">' + fireHtml()
                + '<span class="hb-tile-ico">' + icon(p.id) + '</span>'
                + '<span class="hb-tile-lbl">' + esc(p.label) + '</span>'
                + '<span class="hb-tile-lv">LVL ' + lv + '</span>'
                + '</button>';
        }
        html += '<button type="button" class="hb-tile hb-tile-pair' + (active === "pair" ? " on" : "")
            + '" data-act="relationship" aria-label="Открыть сферу Отношения">' + fireHtml()
            + '<span class="hb-tile-ico">' + icon("pair") + '</span>'
            + '<span class="hb-tile-lbl">ПАРА</span>'
            + '<span class="hb-tile-lv">ВМЕСТЕ</span>'
            + '</button>';
        html += '<button type="button" class="hb-tile hb-tile-assist' + (active === "assist" ? " on" : "")
            + '" data-act="assist" aria-label="Открыть помощника">' + fireHtml()
            + '<span class="hb-tile-ico">' + icon("assist") + '</span>'
            + '<span class="hb-tile-lbl">ПОМОЩНИК</span>'
            + '<span class="hb-tile-lv">ГОЛОС</span>'
            + '</button>';
        html += '<button type="button" class="hb-tile hb-tile-level' + (active === "level" ? " on" : "")
            + '" data-act="level" aria-label="Общий уровень">' + fireHtml()
            + '<span class="hb-tile-ico">' + icon("level") + '</span>'
            + '<span class="hb-tile-lbl">УРОВЕНЬ</span>'
            + '<span class="hb-tile-lv">LVL ' + levelOf(s.total) + '</span>'
            + '</button>';
        html += '</div>';
        return html;
    }

    /* SVG-полоска прогресса: кольцо + дуга заполнения + шкала.
       pct — 0..100. Радиус 26 → длина окружности 163.36. */
    var RING_R = 26;
    var RING_C = 2 * Math.PI * RING_R;

    function ringHtml(pr) {
        var dash = RING_C;
        var off = Math.round(dash * (100 - pr.pct)) / 100;
        return '<div class="hb-ring" role="img" aria-label="' + esc("Пройдено " + pr.pct + "%") + '">'
            + '<svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" focusable="false">'
            + '<circle class="hb-ring-bg" cx="32" cy="32" r="' + RING_R + '"/>'
            + '<circle class="hb-ring-fill" cx="32" cy="32" r="' + RING_R + '" '
            + 'stroke-dasharray="' + Math.round(dash) + '" stroke-dashoffset="' + off + '"/>'
            + '</svg>'
            + '<span class="hb-ring-n">' + pr.pct + '%</span>'
            + '</div>';
    }

    function barHtml(pr) {
        return '<div class="hb-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" '
            + 'aria-valuenow="' + pr.pct + '">'
            + '<svg viewBox="0 0 100 6" preserveAspectRatio="none" width="100%" height="6" aria-hidden="true" focusable="false">'
            + '<rect class="hb-bar-bg" x="0" y="0" width="100" height="6" rx="3"/>'
            + '<rect class="hb-bar-fill" x="0" y="0" width="' + pr.pct + '" height="6" rx="3"/>'
            + '</svg>'
            + '</div>';
    }

    /* Карточка «узнать уровень». mode: {kind:"pillar", id} | {kind:"level"}. */
    function cardHtml(s, mode) {
        var title, xp, has, pr;
        if (!mode || mode.kind === "level") {
            title = "ОБЩИЙ УРОВЕНЬ";
            xp = s.total;
            has = s.totalHas;
            pr = progressOf(xp);
        } else {
            var found = null;
            for (var i = 0; i < s.pillars.length; i++) if (s.pillars[i].id === mode.id) found = s.pillars[i];
            if (!found) return "";
            title = found.ru.toUpperCase();
            xp = found.xp;
            has = found.has;
            pr = progressOf(xp);
        }
        var leftText = pr.max
            ? "МАКСИМАЛЬНЫЙ УРОВЕНЬ"
            : "ДО СЛЕДУЮЩЕГО LVL: " + pr.left + " XP";
        var nextText = pr.max ? "" : "LVL " + (pr.level + 1) + " · НУЖНО " + pr.need + " XP";
        var rangeText = pr.max ? "" : pr.inLevel + " / " + pr.need + " XP";
        var body = ''
            + '<div class="hb-card-h">'
            + '<span class="hb-card-t">' + esc(title) + '</span>'
            + '<button type="button" class="hb-card-x" data-act="close" aria-label="Свернуть">✕</button>'
            + '</div>'
            + '<div class="hb-card-main">'
            + ringHtml(pr)
            + '<div class="hb-card-info">'
            + '<div class="hb-card-lvl">LVL <b>' + pr.level + '</b></div>'
            + '<div class="hb-card-xp">' + (has ? xp + " XP" : "ПОКА НЕТ XP") + '</div>'
            + '<div class="hb-card-range">' + esc(rangeText) + '</div>'
            + '</div>'
            + '</div>'
            + barHtml(pr)
            + '<div class="hb-card-foot">'
            + '<span class="hb-card-left">' + esc(leftText) + '</span>'
            + '<span class="hb-card-next">' + esc(nextText) + '</span>'
            + '</div>';
        return '<div class="hb-card hb-card-' + (mode && mode.kind === "pillar" ? "pillar" : "level") + '" id="' + CARD_ID + '">'
            + body + '</div>';
    }

    function bodyHtml(s, active) {
        var html = headerHtml(s) + stripHtml(s, active);
        /* Карточка: mode — "level" (общий уровень) или id сферы. */
        var mode = null;
        if (active === "level") mode = { kind: "level" };
        else if (active && typeof active === "string") mode = { kind: "pillar", id: active };
        if (mode) {
            html += '<div class="hb-card-wrap">' + cardHtml(s, mode) + '</div>';
        }
        return html;
    }

    /* =================================================================
       5. CSS (один <style id="hudbar-css">)
       ================================================================= */
    function css() {
        var P = "#" + PANEL_ID;
        return [
            /* ---- контейнер: самый верх главной ---- */
            P + '{display:block;margin:0 0 12px;padding:0;font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;color:var(--text)}',
            P + ' *{box-sizing:border-box}',
            P + ' .hb-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;'
                + 'font-size:9px;letter-spacing:.14em;color:var(--ash);margin:0 0 6px}',
            P + ' .hb-brand{color:var(--amber-dim,#7d6945)}',
            P + ' .hb-head-r{color:var(--ash-dim,#5b564d);white-space:nowrap}',

            /* ---- лента плиток ---- */
            P + ' .hb-strip{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;'
                + 'overflow-x:auto;padding:1px 0 2px;scrollbar-width:none}',
            P + ' .hb-strip::-webkit-scrollbar{display:none}',
            '@media (max-width:430px){' + P + ' .hb-strip{grid-template-columns:repeat(7,64px);}}',

            /* ---- крупная кнопка-плитка ---- */
            P + ' .hb-tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;'
                + 'min-height:74px;min-width:0;padding:7px 3px 6px;border:1px solid var(--line);border-radius:10px;'
                + 'background:var(--bg-panel);color:var(--ash);font-family:inherit;font-size:inherit;'
                + 'cursor:pointer;-webkit-tap-highlight-color:transparent;'
                + 'transition:border-color .18s ease,background .18s ease,color .18s ease,transform .12s ease}',
            P + ' .hb-tile:hover{border-color:var(--amber-dim,#7d6945);color:var(--text)}',
            P + ' .hb-tile:active{transform:scale(.96)}',
            P + ' .hb-tile:focus-visible{outline:2px solid var(--amber);outline-offset:1px}',
            P + ' .hb-tile.on{border-color:var(--amber);color:var(--amber-bright,#f5dfb0);background:rgba(226,190,125,.10)}',
            P + ' .hb-tile-ico{display:flex;align-items:center;justify-content:center;'
                + 'width:36px;height:36px;border-radius:50%;border:1px solid var(--line);'
                + 'background:var(--bg-panel-2,var(--bg-panel));color:var(--amber)}',
            P + ' .hb-tile.on .hb-tile-ico{border-color:var(--amber)}',
            P + ' .hb-tile-lbl{font-size:8.5px;letter-spacing:.08em;line-height:1.1;text-transform:uppercase;'
                + 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;color:inherit}',
            P + ' .hb-tile-lv{font-size:8px;letter-spacing:.06em;color:var(--ash-dim,#5b564d);white-space:nowrap}',
            P + ' .hb-tile.on .hb-tile-lv{color:var(--amber-dim,#7d6945)}',
            P + ' .hb-ico{display:block;width:22px;height:22px}',
            /* микрофон: плавное «дыхание» у кнопки помощника */
            P + ' .hb-ico-assist{animation:hbMic 3.2s ease-in-out infinite;transform-origin:12px 12px}',
            /* сферы: очень мягкая пульсация иконок */
            P + ' .hb-ico-inner_state{animation:hbFlame 3.6s ease-in-out infinite;transform-origin:50% 80%}',
            P + ' .hb-ico-career{animation:hbRise 4s ease-in-out infinite}',

            /* ---- карточка «узнать уровень» ---- */
            P + ' .hb-card-wrap{margin-top:8px;animation:hbOpen .22s ease-out}',
            P + ' .hb-card{border:1px solid var(--line-bright,#464035);border-radius:10px;'
                + 'padding:9px 10px 8px;background:var(--bg-panel)}',
            P + ' .hb-card-h{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}',
            P + ' .hb-card-t{font-size:10px;letter-spacing:.16em;color:var(--amber)}',
            P + ' .hb-card-x{border:none;background:transparent;color:var(--ash);font:inherit;font-size:12px;'
                + 'cursor:pointer;padding:0 2px;line-height:1}',
            P + ' .hb-card-x:hover{color:var(--text)}',
            P + ' .hb-card-main{display:flex;align-items:center;gap:12px}',
            P + ' .hb-card-info{display:flex;flex-direction:column;gap:2px;min-width:0}',
            P + ' .hb-card-lvl{font-size:20px;letter-spacing:.06em;line-height:1.05;color:var(--amber-bright,#f5dfb0)}',
            P + ' .hb-card-lvl b{font-size:26px;font-weight:700}',
            P + ' .hb-card-xp{font-size:11px;color:var(--text)}',
            P + ' .hb-card-range{font-size:9px;letter-spacing:.06em;color:var(--ash-dim,#5b564d)}',
            P + ' .hb-card-foot{display:flex;justify-content:space-between;gap:8px;margin-top:5px;'
                + 'font-size:9px;letter-spacing:.06em}',
            P + ' .hb-card-left{color:var(--amber-bright,#f5dfb0)}',
            P + ' .hb-card-next{color:var(--ash-dim,#5b564d);white-space:nowrap}',

            /* ---- SVG-кольцо прогресса ---- */
            P + ' .hb-ring{position:relative;flex:0 0 auto;width:64px;height:64px}',
            P + ' .hb-ring svg{display:block;transform:rotate(-90deg)}',
            P + ' .hb-ring-bg{fill:none;stroke:var(--line);stroke-width:6}',
            P + ' .hb-ring-fill{fill:none;stroke:var(--amber);stroke-width:6;stroke-linecap:round;'
                + 'animation:hbRing .9s ease-out both}',
            P + ' .hb-ring-n{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;'
                + 'font-size:11px;color:var(--amber-bright,#f5dfb0)}',

            /* ---- SVG-полоска ---- */
            P + ' .hb-bar{margin-top:7px;width:100%}',
            P + ' .hb-bar svg{display:block;width:100%;height:6px}',
            P + ' .hb-bar-bg{fill:var(--line)}',
            P + ' .hb-bar-fill{fill:var(--amber);transform-origin:0 50%;animation:hbBar .9s ease-out both}',

            /* ---- скелетон ---- */
            P + ' .hb-sk{display:flex;flex-direction:column;gap:6px}',
            P + ' .hb-sk-row{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}',
            P + ' .hb-sk-tile{height:74px;border-radius:10px;border:1px solid var(--line);'
                + 'background:linear-gradient(100deg,var(--line) 20%,var(--bg-panel) 45%,var(--line) 70%);'
                + 'background-size:200% 100%;animation:hbShimmer 1.4s ease-in-out infinite}',
            P + ' .hb-sk-line{height:8px;width:38%;border-radius:4px;'
                + 'background:linear-gradient(100deg,var(--line) 20%,var(--bg-panel) 45%,var(--line) 70%);'
                + 'background-size:200% 100%;animation:hbShimmer 1.4s ease-in-out infinite}',

            /* ---- анимации ---- */
            '@keyframes hbMic{0%,100%{opacity:.7;transform:scale(1)}50%{opacity:1;transform:scale(1.07)}}',
            '@keyframes hbFlame{0%,100%{transform:scaleY(1)}50%{transform:scaleY(1.06) translateY(-.5px)}}',
            '@keyframes hbRise{0%,100%{transform:translateY(1px);opacity:.85}50%{transform:translateY(-1px);opacity:1}}',
            '@keyframes hbOpen{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}',
            '@keyframes hbShimmer{from{background-position:200% 0}to{background-position:-100% 0}}',
            '@keyframes hbRing{from{stroke-dashoffset:163}to{stroke-dashoffset:var(--hb-off,0)}}',
            '@keyframes hbBar{from{transform:scaleX(0)}to{transform:scaleX(1)}}',

            /* ---- уважение к reduced-motion ---- */
            '@media (prefers-reduced-motion:reduce){'
                + P + ' .hb-ico-assist,' + P + ' .hb-ico-inner_state,' + P + ' .hb-ico-career,'
                + P + ' .hb-card-wrap,' + P + ' .hb-ring-fill,' + P + ' .hb-bar-fill,'
                + P + ' .hb-sk-tile,' + P + ' .hb-sk-line{animation:none !important;transition:none !important}'
                + '}'
        ].join("\n");
    }

    function injectCss() {
        try {
            if (!document.head || typeof document.createElement !== "function") return false;
            if (document.getElementById(STYLE_ID)) return true;
            var s = document.createElement("style");
            s.id = STYLE_ID;
            s.textContent = css();
            document.head.appendChild(s);
            return true;
        } catch (e) { return false; }
    }

    /* =================================================================
       6. ПАНЕЛЬ: поиск / вставка / обработчики
       ================================================================= */

    function panelEl() {
        try { return document.getElementById(PANEL_ID); } catch (e) { return null; }
    }

    function hostEl() {
        try { return document.getElementById(HOST_ID); } catch (e) { return null; }
    }

    /* Панель ставится ПЕРВЫМ ребёнком #view-home. Если панель уже есть —
       просто убеждаемся, что она на первом месте (повторный вызов/двойная
       загрузка модуля второй панели не плодит). */
    function ensurePanel() {
        try {
            if (!document || typeof document.createElement !== "function") return false;
            var host = hostEl();
            var p = panelEl();
            if (p) {
                if (host && p.parentNode !== host && typeof host.insertBefore === "function") {
                    try { host.insertBefore(p, host.firstChild || null); } catch (e1) { /* тихо */ }
                }
                bind(p);
                return true;
            }
            if (!host) return false;
            p = document.createElement("div");
            p.id = PANEL_ID;
            p.className = "hudbar";
            /* Скелетон вставляется первым — на время загрузки данных. */
            p.innerHTML = skeletonHtml();
            if (typeof host.insertBefore === "function") {
                host.insertBefore(p, host.firstChild || null);
            } else if (typeof host.appendChild === "function") {
                host.appendChild(p);
            } else {
                return false;
            }
            bind(p);
            return true;
        } catch (e) { return false; }
    }

    /* Делегирование кликов: one listener, обход до 6 родителей. */
    function bind(p) {
        try {
            if (!p || typeof p.addEventListener !== "function") return;
            if (p.__hbBound) return;
            p.__hbBound = true;
            p.addEventListener("click", function (ev) {
                try {
                    var t = ev && ev.target;
                    var guard = 0;
                    while (t && guard < 6) {
                        var act = t.getAttribute ? t.getAttribute("data-act") : null;
                        if (act) {
                            if (act === "pillar") onTile(t.getAttribute("data-pillar") || "");
                            else if (act === "level") onTile("level");
                            else if (act === "assist") onAssist();
                            else if (act === "relationship") {
                                try { if (typeof window.switchView === "function") window.switchView("relationship"); } catch (e2) { }
                            }
                            else if (act === "close") onClose();
                            return;
                        }
                        t = t.parentNode;
                        guard++;
                    }
                } catch (e) { /* клик не должен ломать экран */ }
            });
        } catch (e) { /* тихо */ }
    }

    var OPEN = null;   /* null | "level" | {kind:"pillar", id} */

    function onTile(which) {
        var s = snapshot();
        if (which === "level") {
            OPEN = "level";
        } else {
            var known = false;
            for (var i = 0; i < PILLARS.length; i++) if (PILLARS[i].id === which) known = true;
            if (!known) return;
            /* повторный клик по открытой сфере — свернуть карточку */
            if (OPEN && typeof OPEN === "object" && OPEN.id === which) {
                OPEN = null;
                paint(s);
                return;
            }
            OPEN = { kind: "pillar", id: which };
        }
        paint(s);
        try { if (typeof playSoftClick === "function") playSoftClick(660); } catch (e) { /* тихо */ }
    }

    function onClose() {
        OPEN = null;
        try { paint(snapshot()); } catch (e) { /* тихо */ }
    }

    /* ПОМОЩНИК: прокрутить к #assistant-panel и поставить курсор в #assist-text.
       Панели может не быть — молча ничего не делаем. */
    function onAssist() {
        var panel = null, input = null;
        try { panel = document.getElementById(ASSISTANT_ID); } catch (e) { panel = null; }
        try { input = document.getElementById(ASSIST_INPUT_ID); } catch (e2) { input = null; }
        try {
            if (panel && typeof panel.scrollIntoView === "function") {
                panel.scrollIntoView({ behavior: "smooth", block: "start" });
            } else if (input && typeof input.scrollIntoView === "function") {
                input.scrollIntoView({ behavior: "smooth", block: "center" });
            }
        } catch (e3) { /* старый браузер без opts — тихо */ }
        try {
            if (input && typeof input.focus === "function") input.focus();
        } catch (e4) { /* тихо */ }
        try { if (typeof playSoftClick === "function") playSoftClick(660); } catch (e5) { /* тихо */ }
        return !!(panel || input);
    }

    /* Нарисовать тело панели (одна точка отрисовки). */
    function paint(s) {
        var p = panelEl();
        if (!p) return false;
        var active = null;
        if (OPEN === "level") active = "level";
        else if (OPEN && typeof OPEN === "object") active = OPEN.id;
        var html = bodyHtml(s, active);
        if (p.__hbHtml !== html) {
            p.__hbHtml = html;
            p.innerHTML = html;
        }
        return true;
    }

    /* Единственная точка отрисовки. Не бросает исключение никогда. */
    function render() {
        var ok = false;
        try {
            injectCss();
            if (!ensurePanel()) return false;
            var s;
            try { s = snapshot(); } catch (e0) { return false; }
            ok = paint(s);
            /* если открытая карточка больше не существует (мусорный state) —
               на всякий случай оставляем на экране «общий уровень» */
            if (!ok) {
                try {
                    var p = panelEl();
                    if (p) p.innerHTML = headerHtml(s) + stripHtml(s, null);
                    ok = true;
                } catch (e1) { ok = false; }
            }
        } catch (e) {
            ok = false;
            try { if (window.console && console.warn) console.warn("[hudbar] render:", e && e.message); } catch (e2) {}
        }
        return ok;
    }

    /* Вызывается при входе на главную (nav.js / index.html) — перерисовка. */
    function onEnter() {
        try { OPEN = null; } catch (e) { /* тихо */ }
        return render();
    }

    /* =================================================================
       7. ПУБЛИЧНЫЙ API И ИНИЦИАЛИЗАЦИЯ
       ================================================================= */
    window.HudBarModule = {
        render: render,
        onEnter: onEnter,
        ensurePanel: ensurePanel,
        levelOf: levelOf,
        totalLevel: function (st) {
            try { return levelOf(snapshotOf(st).total); } catch (e) { return 1; }
        },
        levels: LEVELS,
        progressOf: progressOf,
        pillars: PILLARS,
        css: css,
        icons: icon,
        snapshot: function () { try { return snapshot(); } catch (e) { return null; } },
        /* диагностика для проверок */
        _ui: {
            PANEL_ID: PANEL_ID,
            STYLE_ID: STYLE_ID,
            CARD_ID: CARD_ID,
            XP_STEP: XP_STEP,
            MAX_LEVEL: MAX_LEVEL,
            thresholdOf: thresholdOf,
            openCard: function () { return OPEN; },
            onAssist: onAssist,
            icon: icon,
            skeletonHtml: skeletonHtml
        }
    };

    function init() {
        try {
            injectCss();
            ensurePanel();
            render();
        } catch (e) {
            try { if (window.console && console.warn) console.warn("[hudbar] init:", e && e.message); } catch (e2) {}
        }
        window.__MODULES = window.__MODULES || {};
        window.__MODULES["hudbar"] = true;
    }

    if (typeof document !== "undefined" && document.readyState === "loading") {
        try { document.addEventListener("DOMContentLoaded", init); }
        catch (e) { init(); }
    } else {
        init();
    }

    /* Флаг не должен зависеть от DOM — как в home.js. */
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["hudbar"] = true;
})();
