/* =====================================================================
   МОДУЛЬ fin_ui — ИКОНКИ И МИКРО-АНИМАЦИИ ДЛЯ ФИНАНСОВ.

   Зачем отдельный файл: одинаковые картинки понадобятся и обзору, и
   операциям, и калькуляторам, и советнику. Держать их в одном месте —
   значит править вид один раз, а не в четырёх.

   ПРАВИЛА:
   1. Только чистый SVG-контент строками: ни тега картинки, ни адресов,
      шрифтов и CDN (строгий CSP приложения).
   2. Цвета — через CSS-переменные темы (currentColor и var(--amber…)),
      поэтому иконки работают и в тёмной, и в светлой теме.
   3. Анимации — только CSS @keyframes: «рисование» линии через
      stroke-dasharray / stroke-dashoffset, мягкие opacity/transform.
      При prefers-reduced-motion: reduce всё движение отключается.
   4. Декоративные картинки всегда aria-hidden="true" focusable="false":
      скринридер не должен читать декор, текст рядом говорит всё сам.
   5. Ничего не падает, если window/document урезаны: все функции —
      чистые строки.

   ПУБЛИЧНЫЙ API (window.FinUI):
     icons            — { name: "<внутренний svg>" } (12 иконок)
     NAMES            — список имён иконок
     svg(name, cls)   — готовая <svg> для вставки в innerHTML
     icon(name, cls)  — синоним svg()
     has(name)        — есть ли иконка
     ring(pct, o)     — анимированное кольцо прогресса
     lamp(tone)       — светофор риска
     spark(values,o)  — маленький график-столбики для плитки
     css()            — тексты стилей (для проверок и для инлайна)
     injectCss()      — вставить стили один раз в <head>
     reducedMotion()  — true, если система просит меньше движения
   ===================================================================== */
(function () {
    "use strict";

    var VERSION = 1;
    /* id <style> тега: по нему injectCss() понимает, что стили уже есть. */
    var STYLE_ID = "finui-css";

    /* Внешний размер всех иконок. Координатная сетка общая, поэтому
       иконки в одной строке выравниваются без подгонки padding'ами. */
    var BOX = 24;

    /* -----------------------------------------------------------------
       Набор иконок. Внутри каждой — только графические элементы.
       Обёртку (<svg aria-hidden …>) добавляет svg().
       ----------------------------------------------------------------- */
    var A = 'stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"';

    var ICONS = {
        /* конверт-бюджет: по конвертам раньше раскладывали деньги на месяц */
        envelope:
            '<rect x="2.5" y="5" width="19" height="14" rx="1.5" ' + A + '/>' +
            '<path d="M2.5 8.2 12 13.4 21.5 8.2" ' + A + ' class="fu-draw"/>' +
            '<path d="M8 16.4h3" ' + A + '/>',

        /* банкнота: доход и сумма */
        banknote:
            '<rect x="2" y="6.5" width="20" height="11" rx="1.5" ' + A + '/>' +
            '<circle cx="12" cy="12" r="2.8" ' + A + '/>' +
            '<path d="M5.2 9.6v4.8M18.8 9.6v4.8" ' + A + '/>',

        /* карта: безнал, подписки */
        card:
            '<rect x="2.5" y="5.5" width="19" height="13" rx="2" ' + A + '/>' +
            '<path d="M2.5 10h19" ' + A + '/>' +
            '<path d="M6 14.6h4" ' + A + '/>',

        /* кошелёк: сколько осталось на руках */
        wallet:
            '<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h13A1.5 1.5 0 0 1 20 7v2" ' + A + '/>' +
            '<path d="M3.5 7.5V17a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-2.5" ' + A + '/>' +
            '<path d="M20.5 9.5H16a2.5 2.5 0 0 0 0 5h4.5z" ' + A + '/>',

        /* копилка-цель: накопления */
        piggy:
            '<path d="M4.5 13.5c0-3.6 3.3-6.3 7.5-6.3s7.5 2.7 7.5 6.3c0 2.2-1.2 4.1-3.2 5.3V21h-3v-1h-2.6v1h-3v-2.1c-2-.9-3.2-2.4-3.2-4.4z" ' + A + '/>' +
            '<path d="M4.5 12H2.8v3h1.7" ' + A + '/>' +
            '<circle cx="15.6" cy="12.4" r="1" fill="currentColor" stroke="none"/>' +
            '<path d="M9 7.4 8.2 5.2" ' + A + '/>',

        /* стрелка дохода: вверх и вправо */
        income:
            '<path d="M4 18 20 4" ' + A + ' class="fu-draw fu-draw-long"/>' +
            '<path d="M13.6 4H20v6.4" ' + A + ' class="fu-draw"/>',

        /* стрелка расхода: вниз и вправо */
        expense:
            '<path d="M4 6 20 20" ' + A + ' class="fu-draw fu-draw-long"/>' +
            '<path d="M20 13.6V20h-6.4" ' + A + ' class="fu-draw"/>',

        /* кольцо-прогресс: запасной вариант иконки рядом со сводкой */
        ring:
            '<circle cx="12" cy="12" r="8.4" ' + A + ' opacity="0.35"/>' +
            '<path d="M12 3.6a8.4 8.4 0 0 1 8.4 8.4" ' + A + ' class="fu-draw"/>',

        /* столбики: статистика по месяцам */
        bars:
            '<path d="M4 20V13M9.3 20V6.5M14.7 20v-9.5M20 20v-4.5" ' + A + ' class="fu-draw fu-draw-long"/>',

        /* календарь-зарплата */
        calendar:
            '<rect x="3" y="5.5" width="18" height="15" rx="1.8" ' + A + '/>' +
            '<path d="M3 10h18M8 3v5M16 3v5" ' + A + '/>' +
            '<circle cx="12" cy="15.6" r="2" ' + A + ' class="fu-pop"/>',

        /* щит-сбережения: защита накоплений */
        shield:
            '<path d="M12 2.8 20 6v6.2c0 4.2-3.2 7.3-8 9-4.8-1.7-8-4.8-8-9V6z" ' + A + ' class="fu-draw"/>' +
            '<path d="M8.6 12.2 11 14.6l4.6-4.8" ' + A + ' class="fu-draw"/>',

        /* светофор-риска: три фонаря в корпусе */
        traffic:
            '<rect x="7.5" y="2.5" width="9" height="19" rx="2" ' + A + '/>' +
            '<circle cx="12" cy="7" r="1.8" class="fu-light fu-light-bad"/>' +
            '<circle cx="12" cy="12" r="1.8" class="fu-light fu-light-mid"/>' +
            '<circle cx="12" cy="17" r="1.8" class="fu-light fu-light-good"/>'
    };

    var NAMES = ["envelope", "banknote", "card", "wallet", "piggy",
        "income", "expense", "ring", "bars", "calendar", "shield", "traffic"];

    /* Иконка по идентификатору категории траты/дохода: список операций
       должен читаться без подписи «где тут чехол от телефона». */
    var CAT_ICON = {
        food: "card",
        groceries: "envelope",
        transport: "card",
        housing: "calendar",
        health: "shield",
        sport: "traffic",
        study: "banknote",
        clothes: "card",
        tech: "card",
        fun: "banknote",
        subs: "card",
        comm: "card",
        gifts: "envelope",
        other: "wallet",
        salary: "income",
        side: "income",
        gift_in: "income",
        debt_back: "income",
        other_in: "income"
    };

    /* Иконка калькулятора: у каждого вопроса своя картинка. */
    var CALC_ICON = {
        runway: "calendar",
        goal: "piggy",
        loan: "banknote",
        habit: "wallet",
        inflation: "shield"
    };

    /* Уровень тревоги совета -> иконка. Тон берём из advice.level
       (danger/warn/ok/info), поэтому логика одна на весь экран. */
    var LEVEL_ICON = {
        danger: "traffic",
        warn: "traffic",
        ok: "shield",
        info: "banknote"
    };

    function has(name) {
        return typeof name === "string" && Object.prototype.hasOwnProperty.call(ICONS, name);
    }

    function normCls(cls) {
        var s = String(cls == null ? "" : cls).trim();
        /* классы — только из безопасного алфавита: это значение попадает
           в атрибут разметки, а атрибуты мы не экранируем второй раз */
        if (!/^[A-Za-z0-9_\-\s]*$/.test(s)) s = "";
        return s.replace(/\s+/g, " ").slice(0, 80);
    }

    /* Готовая иконка. Декоративна по умолчанию: подпись рядом всегда есть. */
    function svg(name, cls) {
        var key = has(name) ? name : "wallet";
        var c = normCls(cls);
        var label = String(name == null ? "" : name).replace(/[^A-Za-z0-9_\-]/g, "");
        if (!has(name)) label = "wallet";
        return '<svg class="fu-ic fu-ic-' + label + (c ? " " + c : "") + '" viewBox="0 0 ' + BOX + " " + BOX +
            '" width="' + BOX + '" height="' + BOX + '" aria-hidden="true" focusable="false" role="presentation">' +
            ICONS[key] + '</svg>';
    }

    function icon(name, cls) { return svg(name, cls); }

    function catIcon(catId, cls) {
        var k = String(catId == null ? "" : catId);
        return svg(CAT_ICON[k] || "other", cls);
    }

    function calcIcon(calcId, cls) {
        var k = String(calcId == null ? "" : calcId);
        return svg(CALC_ICON[k] || "envelope", cls);
    }

    function levelIcon(level, cls) {
        var k = String(level == null ? "" : level);
        return svg(LEVEL_ICON[k] || "banknote", cls);
    }

    function clampPct(v) {
        var n = Number(v);
        if (!isFinite(n)) return 0;
        if (n < 0) return 0;
        if (n > 100) return 100;
        return Math.round(n * 10) / 10;
    }

    /* ---------------------------------------------------------------
       Кольцо прогресса: «сколько бюджета израсходовано».

       Технически — три окружности: «дорожка», «заливка», риска у конца.
       Заливка «рисуется» через stroke-dashoffset (CSS @keyframes):
       transform:rotate(-90deg) переносит старт в 12 часов, а браузер
       анимирует числовой атрибут благодаря CSS-переменной --fu-len.

       Важно: текст в центре — обычный <text>, а не HTML поверх SVG:
       так он не съезжает при любом размере контейнера.
       --------------------------------------------------------------- */
    function ring(pct, opts) {
        var o = (opts && typeof opts === "object") ? opts : {};
        var p = o.clamp === false ? Number(pct) || 0 : clampPct(pct);
        var over = String(pct) !== "" && Number(pct) > 100;
        var size = Number(o.size);
        if (!isFinite(size) || size < 40) size = 120;
        if (size > 400) size = 400;
        var sw = Number(o.stroke);
        if (!isFinite(sw) || sw < 2) sw = 10;
        if (sw > size / 4) sw = size / 4;
        var r = (size - sw) / 2 - 1;
        var cx = size / 2;
        var C = 2 * Math.PI * r;
        var shown = Math.max(0, Math.min(100, p));
        var len = C * shown / 100;
        var gap = C - len;

        var tone = o.tone === "good" || o.tone === "mid" || o.tone === "bad" || o.tone === "na"
            ? o.tone : (over ? "bad" : "amber");
        var label = String(o.label == null ? "" : o.label).slice(0, 40);
        var sub = String(o.sub == null ? "" : o.sub).slice(0, 60);
        var pctTxt = String(o.pctText == null ? (Math.round(p) + "%") : o.pctText).slice(0, 12);

        var big = Math.max(11, Math.round(size * 0.17));
        var small = Math.max(7, Math.round(size * 0.075));

        var out = '<svg class="fu-ring fu-ring-' + tone + '" viewBox="0 0 ' + size + " " + size +
            '" width="' + size + '" height="' + size + '" role="img" aria-label="' +
            (pctTxt + (label ? ", " + label : "")).replace(/["&<>]/g, "") + '">';

        out += '<circle class="fu-ring-track" cx="' + cx + '" cy="' + cx + '" r="' +
            (Math.round(r * 100) / 100) + '" fill="none" stroke-width="' + sw + '"/>';
        out += '<circle class="fu-ring-arc" cx="' + cx + '" cy="' + cx + '" r="' +
            (Math.round(r * 100) / 100) + '" fill="none" stroke-width="' + sw +
            '" stroke-linecap="butt" stroke-dasharray="' + len.toFixed(2) + " " + gap.toFixed(2) +
            '" stroke-dashoffset="' + (o.animate === false ? "0" : len.toFixed(2)) + '"' +
            ' transform="rotate(-90 ' + cx + " " + cx + ')"' +
            ' style="--fu-len:' + len.toFixed(2) + ';--fu-per:0"></circle>';

        if (pctTxt) {
            out += '<text class="fu-ring-t" x="' + cx + '" y="' + (sub ? cx - 1 : cx + big * 0.34) +
                '" text-anchor="middle" dominant-baseline="middle" style="font-size:' + big + 'px">' +
                pctTxt.replace(/[<>&"]/g, "") + '</text>';
        }
        if (label) {
            out += '<text class="fu-ring-k" x="' + cx + '" y="' + (cx + big * (sub ? 0.95 : 1.6)) +
                '" text-anchor="middle" dominant-baseline="middle" style="font-size:' + small + 'px">' +
                label.replace(/[<>&"]/g, "") + '</text>';
        }
        if (sub) {
            out += '<text class="fu-ring-s" x="' + cx + '" y="' + (cx + big * 1.55) +
                '" text-anchor="middle" dominant-baseline="middle" style="font-size:' + small + 'px">' +
                sub.replace(/[<>&"]/g, "") + '</text>';
        }
        out += '</svg>';
        return out;
    }

    /* ---------------------------------------------------------------
       Светофор уровня тревоги.
       tone:  good  — всё под контролем (зелёный)
              mid   — потихоньку напрягает (жёлтый)
              bad   — уже проблема (красный)
              na    — сравнивать не с чем (серый)
       Буквенный код пишется текстом рядом (в CSS он же выводится через
       ::after), сам светофор — SVG: он не «прыгает» от смены шрифта.
       --------------------------------------------------------------- */
    function lamp(tone, cls) {
        var t = (tone === "good" || tone === "mid" || tone === "bad") ? tone : "na";
        var c = normCls(cls);
        var on = { good: 2, mid: 1, bad: 0, na: -1 }[t];
        var out = '<span class="fu-lamp fu-lamp-' + t + (c ? " " + c : "") + '">';
        out += '<svg viewBox="0 0 12 26" width="12" height="26" aria-hidden="true" focusable="false" role="presentation">';
        out += '<rect x="0.6" y="0.6" width="10.8" height="24.8" rx="3" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.6"/>';
        var ys = [6.5, 13, 19.5];
        for (var i = 0; i < 3; i++) {
            out += '<circle cx="6" cy="' + ys[i] + '" r="3" class="fu-lamp-dot' + (i === on ? " on" : "") + '"' +
                ' style="--fu-i:' + i + '"></circle>';
        }
        out += '</svg></span>';
        return out;
    }

    /* ---------------------------------------------------------------
       Мини-график для плитки: наклон/серия без подписей.
       Значения нормализуются к максимуму; пустые — честная плоская линия.
       --------------------------------------------------------------- */
    function spark(values, opts) {
        var o = (opts && typeof opts === "object") ? opts : {};
        var list = Array.isArray(values) ? values : [];
        var W = Number(o.w) > 20 ? Number(o.w) : 72;
        var H = Number(o.h) > 10 ? Number(o.h) : 20;
        var nums = [];
        for (var i = 0; i < list.length && i < 24; i++) {
            var n = Number(list[i]);
            nums.push(isFinite(n) && n > 0 ? n : 0);
        }
        if (!nums.length) nums = [0, 0, 0];
        var max = 0;
        for (i = 0; i < nums.length; i++) if (nums[i] > max) max = nums[i];
        var slot = W / nums.length;
        var bw = Math.max(1.2, slot * 0.62);
        var out = '<svg class="fu-spark" viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H +
            '" preserveAspectRatio="none" aria-hidden="true" focusable="false" role="presentation">';
        for (i = 0; i < nums.length; i++) {
            var h = max > 0 ? Math.max(1, (H - 2) * (nums[i] / max)) : 1;
            var x = i * slot + (slot - bw) / 2;
            out += '<rect x="' + x.toFixed(2) + '" y="' + (H - h).toFixed(2) + '" width="' + bw.toFixed(2) +
                '" height="' + h.toFixed(2) + '" style="--fu-i:' + i + '"' +
                (i === nums.length - 1 ? ' class="last"' : "") + '></rect>';
        }
        out += '</svg>';
        return out;
    }

    /* ---------------------------------------------------------------
       СТИЛИ. Один <style id="finui-css"> на всё приложение.
       Классы начинаются с fu- — чужие модули их не задевают.
       --------------------------------------------------------------- */
    var CSS = [
        /* общий каркас иконки */
        '.fu-ic { display:inline-block; vertical-align:middle; flex:none; width:1.35em; height:1.35em; color:inherit; overflow:visible; }',
        '.fu-ic-xs { width:12px; height:12px; }',
        '.fu-ic-sm { width:16px; height:16px; }',
        '.fu-ic-md { width:22px; height:22px; }',
        '.fu-ic-lg { width:30px; height:30px; opacity:0.9; }',
        '.fu-ic-amber { color:var(--amber); }',
        '.fu-ic-dim { color:var(--ash); }',

        /* рисуем линию: пунктир = длине пути, offset уводит её за край,
           keyframes возвращает offset в 0 — линия «прочерчивается» */
        '.fu-draw { stroke-dasharray:40; stroke-dashoffset:40; animation:fuDraw 0.9s ease-out forwards; }',
        '.fu-draw-long { stroke-dasharray:30; stroke-dashoffset:30; animation-delay:0.12s; }',
        '.fu-pop { transform-origin:center; transform-box:fill-box; animation:fuPop 0.45s cubic-bezier(0.22,1,0.36,1) 0.35s backwards; }',
        '@keyframes fuDraw { to { stroke-dashoffset:0; } }',
        '@keyframes fuPop { from { opacity:0; transform:scale(0.5); } to { opacity:1; transform:scale(1); } }',

        /* светофор: горят по очереди — заметно, но не мигает */
        '.fu-lamp { display:inline-flex; align-items:center; color:var(--line-bright); }',
        '.fu-lamp-dot { fill:rgba(255,255,255,0.07); stroke:var(--line-bright); stroke-width:0.8; transition:fill 0.3s ease; }',
        '.fu-lamp-good .fu-lamp-dot.on { fill:#5ed685; stroke:#5ed685; }',
        '.fu-lamp-mid .fu-lamp-dot.on { fill:var(--amber-bright); stroke:var(--amber-bright); }',
        '.fu-lamp-bad .fu-lamp-dot.on { fill:var(--danger); stroke:var(--danger); }',
        '.fu-lamp-na .fu-lamp-dot.on { fill:var(--ash-dark); stroke:var(--ash); }',
        '.fu-lamp-good, .fu-lamp-mid, .fu-lamp-bad { animation:fuLampIn 0.5s ease-out backwards; }',
        '@keyframes fuLampIn { from { opacity:0; transform:translateY(-2px); } to { opacity:1; transform:none; } }',

        /* кольцо прогресса */
        '.fu-ring { display:block; max-width:100%; height:auto; }',
        '.fu-ring-track { stroke:rgba(255,255,255,0.07); }',
        '.fu-ring-arc { stroke:var(--amber-bright); animation:fuRing 1.1s cubic-bezier(0.22,1,0.36,1) forwards; }',
        '.fu-ring-good .fu-ring-arc { stroke:#5ed685; }',
        '.fu-ring-mid .fu-ring-arc { stroke:var(--amber-bright); }',
        '.fu-ring-bad .fu-ring-arc { stroke:var(--danger); }',
        '.fu-ring-na .fu-ring-arc { stroke:var(--ash-dark); }',
        '.fu-ring-t { fill:var(--amber-bright); font-weight:700; font-family:inherit; }',
        '.fu-ring-good .fu-ring-t { fill:#8fe6b0; }',
        '.fu-ring-bad .fu-ring-t { fill:var(--danger); }',
        '.fu-ring-na .fu-ring-t { fill:var(--ash); }',
        '.fu-ring-k, .fu-ring-s { fill:var(--ash); letter-spacing:0.06em; font-family:inherit; }',
        '@keyframes fuRing { from { stroke-dashoffset:var(--fu-len,0); } to { stroke-dashoffset:var(--fu-per,0); } }',

        /* мини-график */
        '.fu-spark { display:block; }',
        '.fu-spark rect { fill:var(--amber-dim); opacity:0.55; animation:fuSpark 0.5s ease-out backwards; animation-delay:calc(var(--fu-i,0) * 35ms); }',
        '.fu-spark rect.last { fill:var(--amber-bright); opacity:0.9; }',
        '@keyframes fuSpark { from { opacity:0; transform:scaleY(0.2); transform-origin:bottom; } to { opacity:1; } }',

        /* мягкое появление карточек, которые помечены data-fu-in */
        '[data-fu-in] { animation:fuIn 0.35s ease-out backwards; }',
        '@keyframes fuIn { from { opacity:0; transform:translateY(3px); } to { opacity:1; transform:none; } }',

        /* система просит меньше движения — остаются только «конечные» состояния */
        '@media (prefers-reduced-motion: reduce) {',
        '  .fu-draw, .fu-draw-long, .fu-pop, .fu-ring-arc, .fu-spark rect, .fu-lamp-good, .fu-lamp-mid, .fu-lamp-bad, [data-fu-in] { animation:none !important; }',
        '  .fu-draw, .fu-draw-long { stroke-dashoffset:0; }',
        '  .fu-ring-arc { stroke-dashoffset:0; }',
        '  .fu-pop { opacity:1; transform:none; }',
        '  .fu-spark rect { opacity:1; }',
        '}'
    ].join("\n");

    function css() { return CSS; }

    function injectCss() {
        try {
            if (typeof document === "undefined" || !document || typeof document.createElement !== "function") return false;
            var head = document.head || document.documentElement || document.body;
            if (!head || typeof head.appendChild !== "function") return false;
            var have = null;
            try {
                if (typeof document.getElementById === "function") have = document.getElementById(STYLE_ID);
            } catch (e) { have = null; }
            if (have && have.parentNode) return true;
            if (DOM.style && DOM.style.parentNode) return true;
            var el = document.createElement("style");
            el.id = STYLE_ID;
            try { el.textContent = CSS; } catch (e2) { el.innerHTML = CSS; }
            head.appendChild(el);
            DOM.style = el;
            return true;
        } catch (e) { return false; }
    }

    var DOM = { style: null };

    /* Система просит экономить движение (для анимаций, которые делаются
       не в CSS, а в JS — например, в коуче). */
    function reducedMotion() {
        try {
            if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
            var mq = window.matchMedia("(prefers-reduced-motion: reduce)");
            return !!(mq && mq.matches);
        } catch (e) { return false; }
    }

    window.FinUI = {
        version: VERSION,
        BOX: BOX,
        icons: ICONS,
        NAMES: NAMES,
        CAT_ICON: CAT_ICON,
        CALC_ICON: CALC_ICON,
        LEVEL_ICON: LEVEL_ICON,
        svg: svg,
        icon: icon,
        has: has,
        catIcon: catIcon,
        calcIcon: calcIcon,
        levelIcon: levelIcon,
        ring: ring,
        lamp: lamp,
        spark: spark,
        css: css,
        injectCss: injectCss,
        reducedMotion: reducedMotion
    };

    /* Стили нужны даже если модуль загрузился, но рендер ещё не звали. */
    try { injectCss(); } catch (e) { /* без стилей иконки останутся, просто без движения */ }

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["fin_ui"] = true;
})();
