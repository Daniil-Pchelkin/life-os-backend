/* ============================================================
   STREAK.JS — единая серия дней (SYNAPSE)
   Считает подряд идущие дни, в которые было ХОТЬ ОДНО действие.
   Имя модуля в state: "streak". Внешних запросов нет, всё локально.
   ============================================================ */
(function () {
    "use strict";

    var MOD = "streak";
    var UI = { target: null, lastHtml: "", lastKey: "" };

    function sb() { return (typeof window !== "undefined" && window) ? window : (typeof self !== "undefined" ? self : {}); }

    var S = (function () {
        var w = sb();
        return {
            add: function (a, b) { return a + b; },
            now: function () { return new Date(); },
            pad: function (n) { return (n < 10 ? "0" : "") + n; },
            esc: function (v) {
                try { if (typeof w.escHtml === "function") return w.escHtml(v); } catch (e) {}
                return String(v == null ? "" : v)
                    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
                    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
            }
        };
    })();

    function toDate(v) {
        if (!v) return null;
        if (v instanceof Date) return isNaN(v.getTime()) ? null : new Date(v.getFullYear(), v.getMonth(), v.getDate());
        var s = String(v).trim();
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
        if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s);
        if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
        var t = NaN;
        if (/^\d{10}$/.test(s)) t = Number(s) * 1000;
        else if (/^\d{13}$/.test(s)) t = Number(s);
        else if (isArabicDate(s)) t = Date.parse(s);
        if (isNaN(t)) return null;
        var d = new Date(t);
        return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }

    /* Строки с буквами и цифрами («3 декабря 2026») — только они идут в Date.parse */
    function isArabicDate(s) {
        return /[A-Za-zА-Яа-яЁё]/.test(s) && /\d/.test(s);
    }

    /* Единый форматтер: YYYY-MM-DD без двойного приведения нуля */
    function isoFmt(y, m, d) {
        var yy = Number(y), mm = Number(m), dd = Number(d);
        if (!(yy > 1900 && yy < 2200) || !(mm >= 1 && mm <= 12) || !(dd >= 1 && dd <= 31)) return "";
        return yy + "-" + (mm < 10 ? "0" : "") + mm + "-" + (dd < 10 ? "0" : "") + dd;
    }
    function nowText() {
        var d = S.now();
        return { d: d, key: isoFmt(d.getFullYear(), d.getMonth() + 1, d.getDate()) };
    }

    /* Приводит что угодно к строке YYYY-MM-DD (записи в приложении разного формата) */
    function isoFromStamp(t) {
        var d = new Date(t);
        if (isNaN(d.getTime())) return "";
        return isoFmt(d.getFullYear(), d.getMonth() + 1, d.getDate());
    }

    function isoOf(v) {
        if (v == null || v === "") return "";
        if (typeof v === "number") {
            return v > 1000000000 && v < 100000000000 ? isoFromStamp(v) : "";
        }
        var s = String(v).trim();
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
        if (m) return m[1] + "-" + m[2] + "-" + m[3];
        m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s);
        if (m) { var isoD = isoFmt(m[3], m[2], m[1]); if (isoD) return isoD; }
        var d = toDate(s);
        if (!d) return "";
        return isoFmt(d.getFullYear(), d.getMonth() + 1, d.getDate());
    }

    function stamp(iso, hh, mm) {
        var p = iso.split("-");
        var a = Number(p[0]) || 1970, b = Number(p[1]) || 1, c = Number(p[2]) || 1;
        return new Date(a, b - 1, c, Number(hh) || 0, Number(mm) || 0, 0, 0).getTime();
    }

    function dayKey(iso) { return String(iso || "").replace(/-/g, ""); }

    function ensureState(st) {
        var s = st && typeof st === "object" ? st : {};
        if (!s.modules || typeof s.modules !== "object") s.modules = {};
        var m = s.modules[MOD];
        if (!m || typeof m !== "object" || Array.isArray(m)) m = s.modules[MOD] = {};
        if (!Array.isArray(m.days)) m.days = [];
        m.days = m.days.filter(function (x) { return typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x); });
        var t0 = nowText().key;
        var lo = shiftIso(t0, -520);
        m.days = m.days.filter(function (x) { return x >= lo && x <= t0; });
        m.days.sort();
        if (m.days.length > 400) m.days = m.days.slice(m.days.length - 400);
        if (typeof m.firstSeen !== "string") m.firstSeen = nowText().key;
        if (typeof m.best !== "number") m.best = 0;
        return m;
    }

    function saveIt() {
        try {
            var w = sb();
            if (typeof w.saveState === "function") w.saveState();
            return true;
        } catch (e) { return false; }
    }

    function pushArr(out, arr, take) {
        if (!Array.isArray(arr)) return;
        for (var i = 0; i < arr.length; i++) {
            var it = arr[i];
            if (it == null) continue;
            if (typeof it === "string" || typeof it === "number") {
                var one = isoOf(it);
                if (one) out.push(one);
                continue;
            }
            var d = take(it);
            if (d) out.push(d);
        }
    }

    function generic(r) { return isoOf(r.date || r.d || r.day || r.iso || r.at || r.ts); }
    function withDate(r) { return isoOf(r.date); }
    function withDay(r) { return isoOf(r.day || r.d || r.date); }

    function keysOf(o, prefix) {
        var out = [];
        if (!o || typeof o !== "object") return out;
        Object.keys(o).forEach(function (k) {
            var iso = "";
            var m = /(\d{4})-(\d{2})-(\d{2})/.exec(k);
            if (m) iso = m[1] + "-" + m[2] + "-" + m[3];
            else {
                m = /(\d{4})(\d{2})(\d{2})/.exec(k);
                if (m) iso = m[1] + "-" + m[2] + "-" + m[3];
            }
            if (iso) {
                var v = o[k];
                var meaningful = v === true || v === 1 || (typeof v === "object" && v !== null) || (typeof v === "string" && v !== "" && v !== "0" && v !== "false");
                if (meaningful && prefix) {
                    /* по умолчанию берём только осмысленные отметки */
                }
                if (meaningful || typeof v === "number") out.push(iso);
            }
        });
        return out;
    }

    function modOf(st, name) {
        var m = st && st.modules && typeof st.modules === "object" ? st.modules[name] : null;
        return m && typeof m === "object" ? m : null;
    }

    /* Все дни с активностью: отметка привычки, настроение, дневник, тренировка,
       сон, татра, урок, арена, энергия. Один день = одна строка YYYY-MM-DD. */
    function activityDays(st) {
        var s = st && typeof st === "object" ? st : {};
        var out = [];
        var mods = s.modules && typeof s.modules === "object" ? s.modules : {};

        pushArr(out, s.habitLog, generic);
        pushArr(out, mods.habits && mods.habits.log, generic);
        pushArr(out, mods.habits && mods.habits.history, generic);
        pushArr(out, s.moodLog, generic);
        pushArr(out, mods.mood && mods.mood.log, generic);
        pushArr(out, mods.mood && mods.mood.entries, generic);
        pushArr(out, s.diary, generic);
        pushArr(out, mods.diary && mods.diary.entries, generic);
        pushArr(out, mods.diary && mods.diary.log, generic);
        pushArr(out, s.trainings, withDate);
        pushArr(out, s.workouts, withDate);
        pushArr(out, mods.arena && mods.arena.history, generic);
        pushArr(out, mods.arena && mods.arena.log, generic);
        pushArr(out, s.arenaLog, generic);
        pushArr(out, s.sleepLog, withDate);
        pushArr(out, s.bpLog, withDate);
        pushArr(out, s.records, generic);
        pushArr(out, s.recordHistory, generic);
        pushArr(out, s.expenses, withDate);
        pushArr(out, s.spends, withDate);
        pushArr(out, mods.finance && mods.finance.entries, generic);
        pushArr(out, mods.finance && mods.finance.spends, generic);
        pushArr(out, mods.finance && mods.finance.ops, generic);
        pushArr(out, mods.finance && mods.finance.days, withDay);
        pushArr(out, s.meals, withDate);
        pushArr(out, mods.calories && mods.calories.meals, generic);
        pushArr(out, mods.calories && mods.calories.entries, generic);
        pushArr(out, mods.calories && mods.calories.days, withDay);
        pushArr(out, mods.energy && mods.energy.points, withDay);
        pushArr(out, s.watchedVideos, null);
        Array.prototype.push.apply(out, keysOf(s.watchedVideos, true));
        Array.prototype.push.apply(out, keysOf(mods.courseProgress, true));

        /* задания дня: день активен, если хоть одно задание отмечено */
        var q = s.quests;
        if (q && typeof q === "object" && !Array.isArray(q)) {
            var qd = isoOf(q.date);
            var doneList = Array.isArray(q.done) ? q.done : null;
            var anyDone = false;
            if (doneList) {
                for (var i = 0; i < doneList.length; i++) {
                    if (doneList[i] === true || doneList[i] === 1 || (typeof doneList[i] === "string" && doneList[i] !== "" && doneList[i] !== "0")) { anyDone = true; break; }
                }
            }
            if (qd && anyDone) out.push(qd);
        }

        var seen = {};
        var uniq = [];
        out.forEach(function (iso) {
            if (!iso || seen[iso]) return;
            seen[iso] = true;
            uniq.push(iso);
        });
        uniq.sort();
        return uniq;
    }

    /* Строит метку времени по ISO-дню (для сравнения «вчера/сегодня») */
    function shiftIso(iso, delta) {
        var t = stamp(iso, 12, 0) + delta * 86400000;
        var d = new Date(t);
        return isoFmt(d.getFullYear(), d.getMonth() + 1, d.getDate());
    }

    function bestRun(list) {
        var best = 0;
        var run = 0;
        var prev = null;
        for (var i = 0; i < list.length; i++) {
            if (prev && shiftIso(prev, 1) === list[i]) run += 1;
            else run = 1;
            prev = list[i];
            if (run > best) best = run;
        }
        return best;
    }

    /* compute(state) -> { current, best, activeDays, lastDate, isToday, today } */
    function compute(state) {
        var st = state && typeof state === "object" ? state : (sb().state || {});
        var days = activityDays(st);
        var todayKey = nowText().key;
        var saved = [];
        ensureState(st).days.forEach(function (x) { if (x >= days[0] || !days.length) saved.push(x); });
        var n = nowText();
        var today = n.key;
        var m = ensureState(st);
        if (saved.length) {
            var merged = days.slice();
            saved.forEach(function (x) { if (merged.indexOf(x) === -1) merged.push(x); });
            merged.sort();
            days = merged;
        }
        var set = {};
        days.forEach(function (d) { set[d] = true; });
        if (set[today]) {
            if (m.days.indexOf(today) === -1) m.days.push(today);
            m.days.sort();
        }
        var all = days.slice();
        var isToday = !!set[today];
        var lastDate = days.length ? days[days.length - 1] : "";
        var current = 0;
        if (days.length) {
            var cur = lastDate;
            var ok = (cur === today) || (shiftIso(today, -1) === cur);
            if (ok) {
                current = 1;
                for (; ;) {
                    var prev = shiftIso(cur, -1);
                    if (set[prev]) { current += 1; cur = prev; } else break;
                }
            }
        }
        var best = bestRun(all);
        if (current > best) best = current;
        if (typeof st.streak === "number" && st.streak > best && !all.length) best = st.streak;
        if (m.best > best) best = m.best;
        m.best = best;
        return {
            current: current,
            best: best,
            activeDays: all.length,
            lastDate: lastDate,
            isToday: isToday,
            today: today,
            days: all
        };
    }

    function plural(n, one, few, many) {
        var a = Math.abs(n) % 100, b = a % 10;
        if (a > 10 && a < 20) return many;
        if (b > 1 && b < 5) return few;
        if (b === 1) return one;
        return many;
    }

    function label(n, isToday) {
        var v = typeof n === "object" && n ? Number(n.current) || 0 : Number(n) || 0;
        if (!v) return isToday === false ? "серия прервалась" : "начни серию";
        var word = plural(v, "день", "дня", "дней");
        return v + " " + word + " подряд";
    }

    function fmtDate(iso) {
        var d = toDate(iso);
        if (!d) return "нет";
        var months = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
        return d.getDate() + " " + months[d.getMonth()];
    }

    /* Компактный SVG-чип для шапки. Возвращает СТРОКУ (не элемент). */
    function badge(n) {
        var v = 0;
        if (typeof n === "object" && n && n.current != null) v = Number(n.current) || 0;
        else if (typeof n === "number" && isFinite(n)) v = Math.max(0, Math.floor(n));
        else {
            try { v = compute(sb().state).current; } catch (e) { v = 0; }
        }
        var num = v > 999 ? "999+" : String(v);
        var w = v > 99 ? 62 : (v > 9 ? 54 : 46);
        var title = S.esc(label(v) + " · общая серия");
        var h = [];
        h.push('<span class="streak-chip" style="display:inline-flex; align-items:center; gap:4px; margin-left:6px; vertical-align:middle;" title="' + title + '">');
        h.push('<svg class="streak-flame" width="' + w + '" height="18" viewBox="0 0 54 18" role="img" aria-label="Серия: ' + S.esc(String(v)) + '">');
        h.push('<path d="M9 16 C3 13 3 8 7 5 C8 8 10 8 10 6 C10 3 13 1 14 0 C15 4 19 6 19 11 C19 14 16 16 13 16 Z" fill="var(--amber)" opacity="0.95"></path>');
        h.push('<path d="M13 16 C10 15 9 12 11 10 C11.6 11.6 12.8 11.6 12.8 10.4 C12.8 9 14.4 8.4 15 7 C15.8 9.4 17 10.2 17 12.4 C17 14.4 15.4 16 13 16 Z" fill="#fff6d5" opacity="0.85"></path>');
        h.push('<text x="22" y="13" font-size="11" font-weight="700" fill="var(--amber-bright)" font-family="inherit">' + S.esc(num) + '</text>');
        h.push('</svg></span>');
        return h.join("");
    }

    function css() {
        return [
            ".sk-box{display:flex; flex-direction:column; gap:8px;}",
            ".sk-row{display:flex; align-items:center; gap:10px;}",
            ".sk-num{font-size:26px; font-weight:800; color:var(--amber-bright); letter-spacing:-0.02em;}",
            ".sk-word{font-size:11px; color:var(--ash);}",
            ".sk-fire{width:34px; height:34px; flex:0 0 34px;}",
            ".sk-fire .sk-flame{transform-origin:50% 90%; animation:skPulse 2.4s ease-in-out infinite;}",
            ".sk-grid{display:grid; grid-template-columns:1fr 1fr; gap:6px;}",
            ".sk-cell{border:1px solid var(--line); border-radius:8px; padding:6px 8px; background:var(--bg-panel-2);}",
            ".sk-cell b{display:block; font-size:14px; color:var(--text);}",
            ".sk-cell i{font-style:normal; font-size:9px; color:var(--ash-dark); letter-spacing:0.06em;}",
            ".sk-hint{font-size:10px; color:var(--ash); line-height:1.5;}",
            ".sk-streak-chip svg{display:inline-block; vertical-align:middle;}",
            "@keyframes skPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.08)}}",
            "@media (prefers-reduced-motion:reduce){.sk-fire .sk-flame{animation:none}}",
            "@media (min-width:480px){.sk-grid{grid-template-columns:repeat(4,1fr);}}"
        ].join("\n");
    }

    function injectCss() {
        try {
            var d = sb().document;
            if (!d || !d.head) return;
            if (d.getElementById && d.getElementById("streak-css")) return;
            var st = d.createElement("style");
            st.id = "streak-css";
            st.innerHTML = css();
            d.head.appendChild(st);
        } catch (e) {}
    }

    function html() {
        var st = sb().state || {};
        var r;
        try { r = compute(st); } catch (e) { r = { current: 0, best: 0, activeDays: 0, lastDate: "", isToday: false }; }
        var hint;
        if (!r.current && r.best) hint = "Сделай сегодня хоть одно действие. Серия пойдёт заново.";
        else if (!r.current) hint = "Отметь привычку, настроение или дневник. С этого серия и начнётся.";
        else if (r.isToday) hint = "Сегодня уже отмечено. Главное не забыть завтра.";
        else hint = "Сегодня пока пусто. До конца дня серия ещё жива.";
        return [
            '<div class="sk-box">',
            '  <div class="sk-row">',
            '    <svg class="sk-fire" viewBox="0 0 34 34" role="img" aria-label="Серия дней">',
            '      <path class="sk-flame" d="M17 31 C9 26 8 19 13 13 C14.4 17.4 17.4 17.4 17.4 13.4 C17.4 8.6 20.8 5.6 22 2.6 C23.4 9 29 11.6 29 20 C29 26.4 24 30.4 17 31 Z" fill="var(--amber)" opacity="0.9"></path>',
            '      <path d="M17 28 C12.4 25.4 12 21.4 14.8 18 C15.6 20.6 17.4 20.6 17.4 18.2 C17.4 15.4 19.2 14 20 12 C20.8 16.6 23.4 18 23.4 21.6 C23.4 25.4 21 28 17 28 Z" fill="var(--amber-bright)" opacity="0.9"></path>',
            '    </svg>',
            '    <div>',
            '      <div class="sk-num">' + S.esc(String(r.current)) + '</div>',
            '      <div class="sk-word">' + S.esc(label(r.current, r.isToday)) + '</div>',
            '    </div>',
            '  </div>',
            '  <div class="sk-grid">',
            '    <div class="sk-cell"><b>' + S.esc(String(r.current)) + '</b><i>СЕЙЧАС</i></div>',
            '    <div class="sk-cell"><b>' + S.esc(String(r.best)) + '</b><i>РЕКОРД</i></div>',
            '    <div class="sk-cell"><b>' + S.esc(String(r.activeDays)) + '</b><i>АКТИВНЫХ ДНЕЙ</i></div>',
            '    <div class="sk-cell"><b>' + S.esc(r.lastDate ? fmtDate(r.lastDate) : "нет") + '</b><i>ПОСЛЕДНИЙ</i></div>',
            '  </div>',
            '  <div class="sk-hint">' + S.esc(hint) + '</div>',
            '</div>',
            '<span class="sk-streak-chip" style="display:none"></span>'
        ].join("");
    }

    function render(target) {
        try {
            injectCss();
            var h = html();
            var el = target || null;
            if (!el && sb().document && sb().document.getElementById) {
                el = sb().document.getElementById("streak-panel") || sb().document.getElementById("streak-live");
            }
            if (el && typeof el === "object") {
                UI.target = el;
                if (el.__html !== h || el.innerHTML !== h) { el.innerHTML = h; el.__html = h; }
                return h;
            }
            return h;
        } catch (e) { return ""; }
    }

    /* Заводит в state все дни активности (вызывается когда человек что-то отмечает) */
    function mark(isoDay) {
        try {
            var w = sb();
            var iso = isoOf(isoDay) || nowText().key;
            var m = ensureState(w.state || {});
            if (m.days.indexOf(iso) === -1) {
                m.days.push(iso);
                m.days.sort();
                saveIt();
            }
            return iso;
        } catch (e) { return ""; }
    }

    function normalizeState(v) {
        return ensureState(v && typeof v === "object" ? v : (sb().state || {}));
    }

    function refreshHeader() {
        try {
            var d = sb().document;
            if (!d || !d.getElementById) return false;
            var host = d.getElementById("ui-streak-badge");
            if (!host) return false;
            var b = badge();
            if (typeof b === "string" && b !== host.__html) { host.innerHTML = b; host.__html = b; }
            return true;
        } catch (e) { return false; }
    }

    var api = {
        compute: compute,
        label: label,
        render: render,
        badge: badge,
        normalizeState: normalizeState,
        activityDays: activityDays,
        mark: mark,
        refreshHeader: refreshHeader,
        isoOf: isoOf,
        css: css,
        _ui: UI
    };

    sb().StreakModule = api;
    if (sb().__MODULES && typeof sb().__MODULES === "object") sb().__MODULES["streak"] = true;
})();
