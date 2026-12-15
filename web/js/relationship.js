/* ============================================================================
   СФЕРА «ОТНОШЕНИЯ» — режим для пар
   ----------------------------------------------------------------------------
   Один самодостаточный модуль: шапка пары, привязка по коду, «отправить
   тепло», настроение в один тап, банка тёплых записок, совместные задания и
   колода «Разговор без масок».

   Данные: remote-first через window.apiFetch (/relationships/...). Если
   бэкенда нет (404/сеть/нет токена) — экран не падает: включается соло-режим,
   записки, задания и колода работают локально (localStorage).

   Контент: window.RELATIONSHIP_CONTENT (делает отдельный агент). Читается
   лениво при каждом рендере, поэтому порядок загрузки скриптов не важен;
   отсутствующие массивы заменяются пустыми, базовые категории и статусы
   настроения имеют безопасный фолбэк.

   Вёрстка: css/relationship.css, классы с префиксом rel-, токены приложения.
   Чужие селекторы, разметку index.html и state приложения не меняем.
   ========================================================================== */
(function () {
    "use strict";

    if (window.__RELATIONSHIP_INIT) return;
    window.__RELATIONSHIP_INIT = true;
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["relationship"] = true;

    var LS_KEY = "so939_relationship_v1";
    var LEVEL_XP = 300;          /* XP пары на один уровень */
    /* Резервные значения на случай старого бэкенда без xp_rewards.
       Основной источник наград — /relationships/state (xp_rewards). */
    var XP_REWARDS_FALLBACK = {
        pair_connected: 10,
        invite_created: 2,
        note_created: 10,
        note_drawn: 5,
        impulse: 2,
        mood: 1,
        task_done: 80,
        question_asked: 3,
        question_answered: 5,
        care: 2,
        date_added: 2
    };
    var IMPULSE_COOLDOWN = 900;  /* 15 минут — как в контракте */
    var STALE_MS = 120000;       /* состояние старше 2 минут перечитываем */

    /* Пять статусов настроения из контракта. Контент-агент может переопределить
       подписи и подсказки, но id и количество — часть API. */
    var MOODS_FALLBACK = [
        {
            id: "miss", label: "Скучаю по тебе",
            hint: "Напиши первым без повода — просто «я тут подумал(а) о тебе».",
            partner_hint: "Скучает по тебе. Одно сообщение сейчас стоит десяти «потом»."
        },
        {
            id: "hug", label: "Хочу обнимашек",
            hint: "Предложи 20 секунд объятий без телефона в руке.",
            partner_hint: "Хочет объятий. Обними крепко и не отпускай хотя бы 20 секунд."
        },
        {
            id: "drained", label: "Выжат(а)",
            hint: "Сегодня ничего не решай. Чай, тишина и плечо рядом.",
            partner_hint: "Выжат(а). Не советуй — сними с плеч одно дело и просто будь рядом."
        },
        {
            id: "fire", label: "Настроение огонь",
            hint: "Поймай волну: предложи то, что давно откладывали.",
            partner_hint: "На подъёме. Скажи «да» идее, даже если она внезапная."
        },
        {
            id: "food", label: "Хочу вкусно поесть",
            hint: "Закажи или приготовь то, что он(а) любит больше всего.",
            partner_hint: "Хочет вкусно поесть. Предложи конкретное блюдо или место, а не «куда хочешь»."
        }
    ];

    var CATS_FALLBACK = [
        { id: "cute", title: "Милые жесты" },
        { id: "talk", title: "Глубокий разговор" },
        { id: "time", title: "Время вдвоём" },
        { id: "team", title: "Команда и дисциплина" },
        { id: "care", title: "Внимание и действие" }
    ];

    /* V2-контент: статусы, милости, категории и вопросы. Сгенерирован из
       life-os-backend/relationships.py (EXTRA_MOODS / CARES /
       QUESTION_CATEGORIES / EXTRA_QUESTIONS), чтобы соло-режим и веб-превью
       видели то же, что сервер. */
    var V2 = {"moods":[{"id":"calm","emoji":"😌","label":"Спокойно и тихо","hint":"Хороший вечер, чтобы просто побыть рядом без спешки.","partner_hint":"Спокойно и хорошо. Побудь рядом, не торопи и не грузи планами."},{"id":"sad","emoji":"🥺","label":"Мне грустно","hint":"Скажи, нужна ли поддержка или просто тишина рядом.","partner_hint":"Грустно. Не решай за него/неё — спроси, чем помочь."},{"id":"anxious","emoji":"😟","label":"Тревожно","hint":"Подыши и напиши одним предложением, что тревожит.","partner_hint":"Тревожно. Говори спокойно и без советов, просто будь рядом."},{"id":"tired","emoji":"😴","label":"Устал(а)","hint":"Сегодня можно меньше. Скажи, что снять с себя.","partner_hint":"Устал(а). Возьми на себя одно дело и дай отдохнуть."},{"id":"playful","emoji":"😜","label":"Хочется веселья","hint":"Предложи что-то смешное или спонтанное.","partner_hint":"Хочет веселья. Поддержи шалость — лучший момент для глупостей."},{"id":"romantic","emoji":"💞","label":"Хочется романтики","hint":"Придумай маленький романтический момент на сегодня.","partner_hint":"Хочется романтики. Свечи, музыка или объятия — сделай что-то одно."},{"id":"sick","emoji":"🤒","label":"Приболел(а)","hint":"Скажи, что нужно: лекарства, еда, тишина.","partner_hint":"Приболел(а). Забота конкретная: чай, таблетки, тишина."},{"id":"proud","emoji":"🌟","label":"Горжусь тобой","hint":"Скажи, за что именно ты гордишься партнёром.","partner_hint":"Он(а) гордится тобой. Ответь взаимным тёплым словом."},{"id":"grateful","emoji":"🙏","label":"Благодарен(на)","hint":"Назови одну вещь, за которую ты благодарен(на) сегодня.","partner_hint":"Благодарен(на). Скажи спасибо в ответ — за что-то конкретное."}],"cares":[{"id":"hug","emoji":"🤗","title":"Обнимашки","desc":"20 секунд объятий без телефона"},{"id":"breakfast","emoji":"🍳","title":"Завтрак в постель","desc":"Простой завтрак с кофе — без спешки"},{"id":"massage","emoji":"💆","title":"Массаж","desc":"10 минут плеч или спины"},{"id":"compliment","emoji":"🌹","title":"Комплимент","desc":"Конкретное тёплое слово вслух или в чат"},{"id":"walk","emoji":"🚶","title":"Прогулка","desc":"15 минут вместе, телефоны в кармане"},{"id":"date","emoji":"🍷","title":"Свидание","desc":"Организуй маленькое свидание на этой неделе"},{"id":"help","emoji":"🧹","title":"Помощь с делами","desc":"Сделай одно дело партнёра без напоминания"},{"id":"nearby","emoji":"🫶","title":"Просто рядом","desc":"Посидите вместе без дел и экранов"},{"id":"coffee","emoji":"☕","title":"Кофе или чай","desc":"Принеси любимый напиток без просьбы"},{"id":"note","emoji":"✉️","title":"Записка","desc":"Тёплая записка в кармане или на зеркале"},{"id":"snack","emoji":"🍫","title":"Вкусняшка","desc":"Любимая шоколадка или фрукт без повода"},{"id":"call","emoji":"📞","title":"Позвонить","desc":"Позвони просто услышать голос"},{"id":"cook","emoji":"🍲","title":"Ужин вдвоём","desc":"Приготовь любимое блюдо"},{"id":"praise","emoji":"💫","title":"Спасибо","desc":"Поблагодари за то, что обычно незаметно"},{"id":"movie","emoji":"🎬","title":"Фильм без телефонов","desc":"Один фильм или серия — только вы двое"},{"id":"surprise","emoji":"🎁","title":"Сюрприз","desc":"Маленький неожиданный подарок или жест"},{"id":"plan","emoji":"🗺️","title":"План на выходные","desc":"Придумай, куда сходить вдвоём"},{"id":"rest","emoji":"🌙","title":"Дать отдохнуть","desc":"Возьми на себя дела, чтобы партнёр выспался"}],"categories":[{"id":"deep","title":"Глубокий разговор"},{"id":"closeness","title":"Близость"},{"id":"future","title":"Будущее"},{"id":"money","title":"Деньги"},{"id":"tenderness","title":"Нежность"},{"id":"conflicts","title":"Конфликты"},{"id":"childhood","title":"Детство"},{"id":"values","title":"Ценности"},{"id":"travel","title":"Путешествия"},{"id":"everyday","title":"Повседневность"},{"id":"hobbies","title":"Увлечения"},{"id":"gratitude","title":"Благодарность"},{"id":"dreams","title":"Мечты"},{"id":"boundaries","title":"Границы"}],"questions":[{"id":"q35","category":"closeness","text":"Когда ты чувствуешь меня ближе всего — в каком моменте, слове или прикосновении?"},{"id":"q36","category":"closeness","text":"Что делает близость с тобой безопаснее?"},{"id":"q37","category":"closeness","text":"Что ты хочешь, чтобы я знал(а) о твоих потребностях в близости?"},{"id":"q38","category":"closeness","text":"Когда ты в последний раз почувствовал(а), что мы — одна команда?"},{"id":"q39","category":"closeness","text":"Что для тебя значит «быть по-настоящему увиденным» мной?"},{"id":"q40","category":"future","text":"Где ты видишь нас через год — и что для этого нужно уже сейчас?"},{"id":"q41","category":"future","text":"Что ты хочешь, чтобы мы попробовали вместе в ближайшие полгода?"},{"id":"q42","category":"future","text":"Какие планы ты боишься строить и почему?"},{"id":"q43","category":"future","text":"Что должно измениться в нашей жизни, чтобы ты чувствовал(а) себя ещё счастливее?"},{"id":"q44","category":"future","text":"Какой наш общий шаг ты ждёшь от меня?"},{"id":"q45","category":"money","text":"Что для тебя значит «разумно тратить деньги»?"},{"id":"q46","category":"money","text":"Как ты хочешь делить общие расходы — сейчас и в будущем?"},{"id":"q47","category":"money","text":"Какая финансовая цель у тебя есть, о которой я не знаю?"},{"id":"q48","category":"money","text":"Что ты чувствуешь, когда я трачу деньги иначе, чем ты?"},{"id":"q49","category":"money","text":"Как мы можем говорить о деньгах без стыда и упрёков?"},{"id":"q50","category":"tenderness","text":"Какие прикосновения тебе нравятся больше всего?"},{"id":"q51","category":"tenderness","text":"Что для тебя — «нежность»? Приведи конкретный пример."},{"id":"q52","category":"tenderness","text":"Когда тебе хочется, чтобы я был(а) более ласковым(ой)?"},{"id":"q53","category":"tenderness","text":"Что из романтического ты давно не получал(а), но хотел(а) бы?"},{"id":"q54","category":"tenderness","text":"Как ты хочешь, чтобы я проявлял(а) интерес к тебе, когда мы устали?"},{"id":"q55","category":"conflicts","text":"Как ты понимаешь, что нам пора остановиться в споре?"},{"id":"q56","category":"conflicts","text":"Что помогает тебе остыть после ссоры?"},{"id":"q57","category":"conflicts","text":"Какая фраза в ссоре ранит тебя сильнее всего?"},{"id":"q58","category":"conflicts","text":"Что для тебя значит «помириться по-настоящему»?"},{"id":"q59","category":"conflicts","text":"В каком споре последнего времени тебе было важно, чтобы я просто выслушал(а)?"},{"id":"q60","category":"childhood","text":"Какое воспоминание из детства ты считаешь самым тёплым?"},{"id":"q61","category":"childhood","text":"Чему тебя научили родители в отношениях — хорошему и не очень?"},{"id":"q62","category":"childhood","text":"Что ты делал(а) ребёнком, когда тебе было грустно?"},{"id":"q63","category":"childhood","text":"Какой семейный праздник ты хотел(а) бы повторить для нас?"},{"id":"q64","category":"childhood","text":"Кем ты мечтал(а) стать в детстве и что из той мечты осталось?"},{"id":"q65","category":"values","text":"Какие три вещи для тебя неприкосновенны?"},{"id":"q66","category":"values","text":"Какая ценность у тебя выросла за последние годы?"},{"id":"q67","category":"values","text":"За что ты готов(а) отстоять свою позицию, даже если это неудобно?"},{"id":"q68","category":"values","text":"Что для тебя важнее в людях: честность или доброта? Почему?"},{"id":"q69","category":"values","text":"Какой поступок человека сразу говорит тебе: «это мой человек»?"},{"id":"q70","category":"travel","text":"Какое место ты хочешь показать мне в первую очередь?"},{"id":"q71","category":"travel","text":"Какой отдых тебе нужен, чтобы реально восстановиться?"},{"id":"q72","category":"travel","text":"Если бы у нас был один спонтанный отпуск завтра — куда?"},{"id":"q73","category":"travel","text":"Что для тебя важнее в путешествии: план или свобода?"},{"id":"q74","category":"travel","text":"Какое путешествие изменило тебя?"},{"id":"q75","category":"everyday","text":"Какой твой идеальный обычный вечер без особых событий?"},{"id":"q76","category":"everyday","text":"Что в домашних делах тебя раздражает и что успокаивает?"},{"id":"q77","category":"everyday","text":"Какой маленький ритуал мог бы сделать твои будни лучше?"},{"id":"q78","category":"everyday","text":"Что ты делаешь, когда устал(а), но не хочешь это говорить?"},{"id":"q79","category":"everyday","text":"Какой мой бытовой поступок ты замечаешь и ценишь, даже если не говоришь?"},{"id":"q80","category":"hobbies","text":"Какое хобби ты хотел(а) бы попробовать вместе?"},{"id":"q81","category":"hobbies","text":"Какое увлечение у тебя есть, о котором я знаю мало?"},{"id":"q82","category":"hobbies","text":"Что из моих увлечений тебе интересно понять получше?"},{"id":"q83","category":"hobbies","text":"Что ты любишь делать в одиночестве такого, что не хочешь делить?"},{"id":"q84","category":"hobbies","text":"Какие два увлечения могли бы стать нашими общими?"},{"id":"q85","category":"gratitude","text":"За что ты чаще всего благодарен(на) мне?"},{"id":"q86","category":"gratitude","text":"Кому ещё в своей жизни ты хочешь сказать спасибо?"},{"id":"q87","category":"gratitude","text":"Какой маленький поступок человека стоит для тебя больше слов?"},{"id":"q88","category":"gratitude","text":"Что хорошего случилось с тобой за эту неделю?"},{"id":"q89","category":"gratitude","text":"Кого ты давно не благодарил(а), но хочешь?"},{"id":"q90","category":"dreams","text":"Какая мечта у тебя есть, о которой ты редко говоришь?"},{"id":"q91","category":"dreams","text":"Что бы ты сделал(а), если бы точно не мог(ла) провалиться?"},{"id":"q92","category":"dreams","text":"Какая наша общая мечта кажется тебе самой реальной?"},{"id":"q93","category":"dreams","text":"Какой сон ты видишь чаще: про будущее или про прошлое?"},{"id":"q94","category":"dreams","text":"Чему ты хочешь научиться в этом году?"},{"id":"q95","category":"boundaries","text":"Какое личное пространство тебе необходимо, чтобы чувствовать себя хорошо?"},{"id":"q96","category":"boundaries","text":"Как ты хочешь, чтобы я спрашивал(а), если сомневаюсь в твоих границах?"},{"id":"q97","category":"boundaries","text":"Что для тебя — пересечение границы даже в шутку?"},{"id":"q98","category":"boundaries","text":"Какую просьбу тебе трудно отказать, даже когда хочется?"},{"id":"q99","category":"boundaries","text":"О каких своих границах ты хочешь, чтобы я знал(а) с самого начала?"}]};

    var STATUS_LABEL = {
        new: "СВОБОДНО",
        picked: "В РАБОТЕ",
        pending_confirm: "ЖДЁТ ПОДТВЕРЖДЕНИЯ",
        done: "ВЫПОЛНЕНО"
    };

    /* ------------------------------------------------------------- helpers -- */

    function $(id) { return document.getElementById(id); }

    function esc(v) {
        var s = String(v == null ? "" : v);
        if (typeof window.escHtml === "function") {
            try { return window.escHtml(s); } catch (e) { }
        }
        if (typeof escHtml === "function") {
            try { return escHtml(s); } catch (e2) { }
        }
        return s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;").replace(/`/g, "&#96;");
    }

    function toast(msg) {
        try {
            if (typeof window.showToast === "function") { window.showToast(msg); return; }
            if (typeof showToast === "function") { showToast(msg); return; }
        } catch (e) { }
    }

    function num(v, d) {
        var n = Number(v);
        return isFinite(n) ? n : (d == null ? 0 : d);
    }

    function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    function reducedMotion() {
        try {
            return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
        } catch (e) { return false; }
    }

    function dayKey(d) {
        var x = d || new Date();
        return x.getFullYear() + "-" + pad2(x.getMonth() + 1) + "-" + pad2(x.getDate());
    }

    function parseDate(v) {
        if (!v) return null;
        var s = String(v).slice(0, 10);
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (!m) return null;
        var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        return isNaN(d.getTime()) ? null : d;
    }

    function startOfToday() {
        var n = new Date();
        return new Date(n.getFullYear(), n.getMonth(), n.getDate());
    }

    var MONTHS = ["ЯНВ", "ФЕВ", "МАР", "АПР", "МАЯ", "ИЮН", "ИЮЛ", "АВГ", "СЕН", "ОКТ", "НОЯ", "ДЕК"];

    function fmtShort(v) {
        var d = parseDate(v) || (v ? new Date(v) : null);
        if (!d || isNaN(d.getTime())) return "";
        return d.getDate() + " " + MONTHS[d.getMonth()];
    }

    function fmtWhen(v) {
        if (!v) return "";
        var d;
        try { d = new Date(v); } catch (e) { d = null; }
        if (!d || isNaN(d.getTime())) return fmtShort(v);
        var today = dayKey();
        if (dayKey(d) === today) return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
        return fmtShort(d);
    }

    function daysUntil(dateStr) {
        var target = parseDate(dateStr);
        if (!target) return null;
        var today = startOfToday();
        var next = new Date(target.getFullYear(), target.getMonth(), target.getDate());
        /* Дата в прошлом — переносим на будущий год (годовщина повторяется). */
        var guard = 0;
        while (next < today && guard < 20) {
            next = new Date(next.getFullYear() + 1, target.getMonth(), target.getDate());
            guard++;
        }
        return Math.round((next - today) / 86400000);
    }

    function initial(name) {
        var s = String(name == null ? "" : name).trim();
        if (!s) return "?";
        var parts = s.split(/\s+/);
        var a = (parts[0] || "").charAt(0);
        var b = parts.length > 1 ? (parts[1] || "").charAt(0) : "";
        return (a + b).toUpperCase() || "?";
    }

    function plural(n, one, few, many) {
        var x = Math.abs(n) % 100;
        var y = x % 10;
        if (x > 10 && x < 20) return many;
        if (y > 1 && y < 5) return few;
        if (y === 1) return one;
        return many;
    }

    function fmtCool(sec) {
        var s = Math.max(0, Math.floor(sec));
        var m = Math.floor(s / 60);
        var r = s % 60;
        return m > 0 ? (m + ":" + pad2(r)) : ("0:" + pad2(r));
    }

    /* ------------------------------------------------------------- content -- */

    function content() {
        var c = window.RELATIONSHIP_CONTENT;
        return (c && typeof c === "object") ? c : {};
    }

    function contentList(key) {
        var c = content();
        return Array.isArray(c[key]) ? c[key] : [];
    }

    function moods() {
        var base = contentList("moods");
        if (!base.length) base = MOODS_FALLBACK;
        return mergeCatalog(base, V2.moods || []);
    }

    function mergeCatalog(base, extra) {
        var out = [];
        var seen = {};
        var i, item, id;
        for (i = 0; i < base.length; i++) {
            item = base[i] || {};
            id = String(item.id || "");
            if (!id || seen[id]) continue;
            seen[id] = true;
            out.push(item);
        }
        for (i = 0; i < extra.length; i++) {
            item = extra[i] || {};
            id = String(item.id || "");
            if (!id || seen[id]) continue;
            seen[id] = true;
            out.push(item);
        }
        return out;
    }

    function moodById(id) {
        if (!id) return null;
        var list = moods();
        for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
        for (var j = 0; j < MOODS_FALLBACK.length; j++) if (MOODS_FALLBACK[j].id === id) return MOODS_FALLBACK[j];
        return null;
    }

    function moodLabel(id) {
        var m = moodById(id);
        return m ? String(m.label || id) : "";
    }

    function categories() {
        var list = contentList("categories");
        if (!list.length) list = CATS_FALLBACK;
        return list;
    }

    function catTitle(id) {
        var list = categories();
        for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return String(list[i].title || id);
        return String(id || "ЗАДАНИЕ");
    }

    function cares() {
        var list = contentList("cares");
        return mergeCatalog(list.length ? list : (V2.cares || []), V2.cares || []);
    }

    function careById(id) {
        var list = cares();
        for (var i = 0; i < list.length; i++) if (list[i] && String(list[i].id) === String(id)) return list[i];
        return null;
    }

    function questionCategories() {
        var base = [{ id: "deep", title: "Глубокие" }];
        return mergeCatalog(base, V2.categories || []);
    }

    /* Каталог заданий, когда сервер недоступен: «жесты» — милые и быстрые,
       «tasks» — глубокие. Плюс всё, что пользователь создал сам. */
    function offlineCatalog() {
        var out = [];
        var g = contentList("gestures");
        var t = contentList("tasks");
        var i;
        for (i = 0; i < g.length; i++) {
            var ge = g[i] || {};
            out.push({
                id: String(ge.id || ("g" + i)),
                title: String(ge.title || ""),
                desc: String(ge.desc || ""),
                category: String(ge.category || "cute"),
                kind: "cute"
            });
        }
        for (i = 0; i < t.length; i++) {
            var te = t[i] || {};
            out.push({
                id: String(te.id || ("t" + i)),
                title: String(te.title || ""),
                desc: String(te.desc || ""),
                category: String(te.category || "talk"),
                kind: "common"
            });
        }
        return out.filter(function (x) { return x.title; });
    }

    function contentQuestions() {
        var q = contentList("questions");
        var out = [];
        for (var i = 0; i < q.length; i++) {
            var item = q[i] || {};
            var text = String(item.text || item.title || "");
            if (text) out.push({ id: String(item.id || ("q" + i)), text: text, category: String(item.category || "deep") });
        }
        var extra = V2.questions || [];
        var seen = {};
        for (var k = 0; k < out.length; k++) seen[out[k].id] = true;
        for (var j = 0; j < extra.length; j++) {
            var ex = extra[j] || {};
            var tid = String(ex.id || "");
            if (tid && ex.text && !seen[tid]) {
                seen[tid] = true;
                out.push({ id: tid, text: String(ex.text), category: String(ex.category || "deep") });
            }
        }
        return out;
    }

    /* --------------------------------------------------------------- state -- */

    function freshLocal() {
        return {
            notes: [],
            drawnNotes: [],
            mood: null,
            impulses: 0,
            impulseDay: "",
            deck: 0,
            tasks: {},
            start: "",
            custom: [],
            cares: 0,
            careDay: "",
            dates: [],
            customQuestions: []
        };
    }

    function readLocal() {
        var base = freshLocal();
        try {
            var raw = window.localStorage ? localStorage.getItem(LS_KEY) : null;
            if (!raw) return base;
            var o = JSON.parse(raw);
            if (!o || typeof o !== "object") return base;
            base.notes = Array.isArray(o.notes) ? o.notes.slice(0, 200) : [];
            base.drawnNotes = Array.isArray(o.drawnNotes) ? o.drawnNotes.slice(0, 200) : [];
            base.mood = o.mood || null;
            base.impulses = num(o.impulses, 0);
            base.impulseDay = String(o.impulseDay || "");
            base.deck = num(o.deck, 0);
            base.tasks = (o.tasks && typeof o.tasks === "object") ? o.tasks : {};
            base.start = String(o.start || "");
            base.custom = Array.isArray(o.custom) ? o.custom.slice(0, 60) : [];
            base.cares = num(o.cares, 0);
            base.careDay = String(o.careDay || "");
            base.dates = Array.isArray(o.dates) ? o.dates.slice(0, 30) : [];
            base.customQuestions = Array.isArray(o.customQuestions) ? o.customQuestions.slice(0, 60) : [];
            return base;
        } catch (e) {
            return base;
        }
    }

    function writeLocal() {
        try {
            if (window.localStorage) localStorage.setItem(LS_KEY, JSON.stringify(S.local));
        } catch (e) { }
    }

    var S = {
        mounted: false,
        loading: false,
        loadedOnce: false,
        loadedAt: 0,
        offline: false,
        authFail: false,
        busy: false,
        busyTask: {},
        server: null,
        notes: [],
        drawnNotes: [],
        notesSource: "local",
        tasks: [],
        categories: [],
        taskFilter: "all",
        questions: [],
        qCategories: [],
        qCatFilter: "all",
        customQuestions: [],
        cards: { inbox: [], outgoing: [], answered: [] },
        answerDrafts: {},
        qAskText: "",
        qAskCat: "closeness",
        careStats: null,
        careBusy: {},
        qIdx: 0,
        savedQuestions: {},
        draftNote: "",
        evening: false,
        code: "",
        invite: null,
        customTitle: "",
        customForPartner: false,
        dateTitle: "",
        dateValue: "",
        dateRepeat: false,
        dates: [],
        datesSource: "local",
        confirmUnlink: false,
        coolUntil: 0,
        drawing: false,
        lastDrawId: null,
        lastDraw: null,
        local: readLocal()
    };

    if (S.local.impulseDay !== dayKey()) {
        S.local.impulses = 0;
        S.local.impulseDay = dayKey();
        writeLocal();
    }

    function currentPair() {
        return (S.server && S.server.pair) ? S.server.pair : null;
    }

    function selfInfo() {
        return (S.server && S.server.self) ? S.server.self : null;
    }

    function isPaired() { return !!currentPair(); }

    function myName() {
        var me = selfInfo();
        if (me && me.name) return String(me.name);
        if (me && me.username) return String(me.username);
        return "ТЫ";
    }

    function partnerName() {
        var p = currentPair();
        var who = p && p.partner;
        if (who && who.name) return String(who.name);
        if (who && who.username) return String(who.username);
        return "ПАРТНЁР";
    }

    function myId() {
        var me = selfInfo();
        return me && me.telegram_id != null ? String(me.telegram_id) : "";
    }

    function isMine(v) {
        if (v == null) return false;
        var s = String(v);
        if (s === "self" || s === "me") return true;
        if (!myId()) return false;
        return s === myId();
    }

    function noteAuthor(n) {
        if (!n) return "";
        if (n.author_name) return String(n.author_name);
        if (isMine(n.author)) return "Ты";
        if (String(n.author) === "partner") return partnerName();
        var p = currentPair();
        if (p && p.partner && n.author != null && String(n.author) === String(p.partner.telegram_id)) {
            return partnerName();
        }
        return n.author != null && String(n.author) ? String(n.author) : partnerName();
    }

    function pairXp() {
        var p = currentPair();
        return p ? num(p.pair_xp, 0) : 0;
    }

    /* Уровень и прогресс: считает бэкенд, JS только отображает.
       Старые ответы без pair_level/xp_* считаем по той же формуле. */
    function xpInfo() {
        var p = currentPair();
        if (!p) {
            return { paired: false, xp: 0, per: LEVEL_XP, lvl: 1, into: 0, toNext: LEVEL_XP, pct: 0 };
        }
        var xp = Math.max(0, num(p.pair_xp, 0));
        var per = num(p.xp_per_level, LEVEL_XP);
        if (!(per > 0)) per = LEVEL_XP;
        var lvl = p.pair_level != null ? Math.max(1, num(p.pair_level, 1)) : (Math.floor(xp / per) + 1);
        var into = p.xp_into_level != null
            ? clamp(num(p.xp_into_level, xp % per), 0, per)
            : (xp % per);
        var toNext = p.xp_to_next != null ? Math.max(0, num(p.xp_to_next, per - into)) : (per - into);
        return {
            paired: true,
            xp: xp,
            per: per,
            lvl: lvl,
            into: into,
            toNext: toNext,
            pct: per ? Math.round(into / per * 100) : 0
        };
    }

    function pairLevel() {
        return xpInfo().lvl;
    }

    function xpRewards() {
        var out = {};
        var k;
        for (k in XP_REWARDS_FALLBACK) {
            if (Object.prototype.hasOwnProperty.call(XP_REWARDS_FALLBACK, k)) out[k] = XP_REWARDS_FALLBACK[k];
        }
        var srv = (S.server && S.server.xp_rewards) || {};
        for (k in srv) {
            if (Object.prototype.hasOwnProperty.call(srv, k) && isFinite(Number(srv[k]))) {
                out[k] = Number(srv[k]);
            }
        }
        return out;
    }

    /* Применяет XP/уровень из ответа любого действия к паре в state
       и сразу перерисовывает шапку — прогресс виден без перезагрузки. */
    function applyPairXp(d) {
        if (!d || !S.server || !S.server.pair) return;
        var p = S.server.pair;
        if (d.pair_xp != null) p.pair_xp = Math.max(0, num(d.pair_xp, num(p.pair_xp, 0)));
        if (d.pair_level != null) p.pair_level = Math.max(1, num(d.pair_level, 1));
        if (d.xp_into_level != null) p.xp_into_level = num(d.xp_into_level, 0);
        if (d.xp_to_next != null) p.xp_to_next = num(d.xp_to_next, 0);
        if (d.xp_per_level != null) p.xp_per_level = num(d.xp_per_level, LEVEL_XP);
        if (d.pair_xp != null && d.pair_level == null) {
            var per = num(p.xp_per_level, LEVEL_XP);
            if (!(per > 0)) per = LEVEL_XP;
            p.pair_level = Math.floor(p.pair_xp / per) + 1;
            p.xp_into_level = p.pair_xp % per;
            p.xp_to_next = per - p.xp_into_level;
            p.xp_per_level = per;
        }
        renderHead();
    }

    function addDrawnNote(note) {
        if (!note) return;
        var id = note.id != null ? String(note.id) : "";
        var list = S.drawnNotes || [];
        S.drawnNotes = list.filter(function (n) {
            return !id || String((n && n.id) != null ? n.id : "") !== id;
        });
        S.drawnNotes.unshift(note);
        if (S.drawnNotes.length > 200) S.drawnNotes.length = 200;
    }

    function togetherDays() {
        var p = currentPair();
        if (!p) return 0;
        if (p.together_days != null) return Math.max(0, num(p.together_days, 0));
        var start = parseDate(p.relationship_start_date) || parseDate(S.local.start);
        if (!start) return 0;
        return Math.max(0, Math.round((startOfToday() - start) / 86400000));
    }

    function nextDateInfo() {
        var p = currentPair();
        var nd = S.server && S.server.next_date;
        var label, date;
        if (nd && (nd.date || nd.label)) {
            label = String(nd.label || "БЛИЖАЙШАЯ ДАТА");
            date = nd.date || null;
        } else if (p && p.relationship_start_date) {
            label = "ГОДОВЩИНА";
            date = p.relationship_start_date;
        } else if (S.local.start) {
            label = "ГОДОВЩИНА";
            date = S.local.start;
        } else {
            return null;
        }
        var left = daysUntil(date);
        return { label: label, date: date, left: left };
    }

    function impulseCount() {
        var p = currentPair();
        if (p) return Math.max(0, num(p.impulse_today, 0));
        return Math.max(0, num(S.local.impulses, 0));
    }

    function warmCounterText() {
        if (isPaired()) return String(impulseCount());
        return String(num(S.local.impulses, 0));
    }

    /* ------------------------------------------------------------------ api -- */

    function api(path, opts) {
        if (typeof window.apiFetch !== "function") {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "no_api" });
        }
        var call;
        try {
            call = window.apiFetch(path, opts || {});
        } catch (e) {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "exception" });
        }
        if (!call || typeof call.then !== "function") {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "no_promise" });
        }
        return call.then(function (r) {
            if (!r || typeof r !== "object") return { ok: false, status: 0, data: null, reason: "bad_response" };
            return r;
        }, function () {
            return { ok: false, status: 0, data: null, reason: "network" };
        });
    }

    function errText(r, fallback) {
        if (r && r.status === 401) return "НУЖЕН ВХОД ЧЕРЕЗ TELEGRAM";
        if (r && r.status === 403) return "НЕТ ДОСТУПА";
        if (r && r.status === 404) return "НЕ НАЙДЕНО";
        if (r && r.status === 429) return "СЛИШКОМ ЧАСТО — ЧУТЬ ПОЗЖЕ";
        return fallback || "СИНХРОНИЗАЦИЯ НЕДОСТУПНА";
    }

    function normalizeState(d) {
        return {
            self: d.self || null,
            pair: d.pair || null,
            next_date: d.next_date || null,
            notes: (d.notes && typeof d.notes === "object") ? d.notes : {},
            drawn_notes: Array.isArray(d.drawn_notes) ? d.drawn_notes : [],
            xp_rewards: (d.xp_rewards && typeof d.xp_rewards === "object") ? d.xp_rewards : {},
            notifications_on: d.notifications_on !== false
        };
    }

    function load(opts) {
        if (S.loading) return Promise.resolve();
        var force = !!(opts && opts.force);
        if (!force && S.loadedOnce && (Date.now() - S.loadedAt) < 15000) {
            renderAll();
            return Promise.resolve();
        }
        S.loading = true;
        renderStatus();
        return api("/relationships/state").then(function (r) {
            if (r.ok && r.data && r.data.self) {
                S.server = normalizeState(r.data);
                S.offline = false;
                S.authFail = false;
            } else {
                S.server = null;
                S.offline = true;
                S.authFail = (r.status === 401 || r.status === 403);
            }
            return Promise.all([loadNotes(), loadTaskCatalog(), loadQuestions(), loadCares(), loadDates()]);
        }).then(function () {
            S.loading = false;
            S.loadedOnce = true;
            S.loadedAt = Date.now();
            renderAll();
        }, function () {
            S.loading = false;
            S.offline = true;
            S.server = null;
            S.notes = S.local.notes.slice();
            S.drawnNotes = (S.local.drawnNotes || []).slice();
            S.notesSource = "local";
            S.questions = contentQuestions();
            S.qCategories = questionCategories();
            S.customQuestions = (S.local.customQuestions || []).slice();
            S.cards = { inbox: [], outgoing: [], answered: [] };
            S.careStats = null;
            S.dates = (S.local.dates || []).slice();
            S.tasks = offlineCatalog().concat(S.local.custom || []);
            S.categories = categories();
            renderAll();
        });
    }

    function loadNotes() {
        if (!isPaired() || S.offline) {
            S.notes = S.local.notes.slice();
            S.drawnNotes = (S.local.drawnNotes || []).slice();
            S.notesSource = "local";
            return Promise.resolve();
        }
        return api("/relationships/notes?unlocked=1").then(function (r) {
            if (r.ok && r.data && Array.isArray(r.data.notes)) {
                S.notes = r.data.notes;
                S.drawnNotes = Array.isArray(r.data.drawn_notes) ? r.data.drawn_notes : [];
                if (S.server) S.server.drawn_notes = S.drawnNotes;
                S.notesSource = "server";
            } else {
                S.notes = S.local.notes.slice();
                S.drawnNotes = (S.local.drawnNotes || []).slice();
                S.notesSource = "local";
            }
        });
    }

    function loadTaskCatalog() {
        if (!isPaired() || S.offline) {
            S.tasks = offlineCatalog().concat(S.local.custom || []);
            S.categories = categories();
            return Promise.resolve();
        }
        return api("/relationships/tasks").then(function (r) {
            if (r.ok && r.data) {
                if (Array.isArray(r.data.tasks) && r.data.tasks.length) {
                    S.tasks = r.data.tasks;
                } else {
                    S.tasks = offlineCatalog();
                }
                S.categories = Array.isArray(r.data.categories) && r.data.categories.length
                    ? r.data.categories : categories();
            } else {
                S.tasks = offlineCatalog().concat(S.local.custom || []);
                S.categories = categories();
            }
        });
    }

    function loadQuestions() {
        if (S.offline || !isPaired()) {
            S.questions = contentQuestions();
            S.qCategories = questionCategories();
            S.customQuestions = (S.local.customQuestions || []).slice();
            S.cards = { inbox: [], outgoing: [], answered: [] };
            S.qIdx = clamp(S.local.deck, 0, Math.max(0, S.questions.length - 1));
            return Promise.resolve();
        }
        return api("/relationships/questions").then(function (r) {
            if (r.ok && r.data && Array.isArray(r.data.questions) && r.data.questions.length) {
                S.questions = r.data.questions.map(function (q, i) {
                    return {
                        id: String((q && q.id) || ("q" + i)),
                        text: String((q && q.text) || ""),
                        category: String((q && q.category) || "deep")
                    };
                }).filter(function (q) { return q.text; });
                S.qCategories = Array.isArray(r.data.categories) && r.data.categories.length
                    ? r.data.categories : questionCategories();
                S.customQuestions = Array.isArray(r.data.custom) ? r.data.custom : [];
                S.cards = normalizeCards(r.data.cards);
            } else {
                S.questions = contentQuestions();
                S.qCategories = questionCategories();
                S.customQuestions = (S.local.customQuestions || []).slice();
                S.cards = { inbox: [], outgoing: [], answered: [] };
            }
            S.qIdx = clamp(S.local.deck, 0, Math.max(0, S.questions.length - 1));
        });
    }

    function normalizeCards(c) {
        var src = (c && typeof c === "object") ? c : {};
        return {
            inbox: Array.isArray(src.inbox) ? src.inbox : [],
            outgoing: Array.isArray(src.outgoing) ? src.outgoing : [],
            answered: Array.isArray(src.answered) ? src.answered : []
        };
    }

    /* Сервер отдаёт статистику милостей; в соло-режиме считаем локально. */
    function loadCares() {
        if (S.offline || !isPaired()) {
            S.careStats = {
                today: (S.local.careDay === dayKey()) ? num(S.local.cares, 0) : 0,
                my_today: (S.local.careDay === dayKey()) ? num(S.local.cares, 0) : 0,
                partner_today: 0,
                total: num(S.local.cares, 0)
            };
            return Promise.resolve();
        }
        return api("/relationships/cares").then(function (r) {
            if (r.ok && r.data && r.data.stats) S.careStats = r.data.stats;
            else S.careStats = { today: 0, my_today: 0, partner_today: 0, total: 0 };
        });
    }

    function loadDates() {
        if (S.offline || !isPaired()) {
            S.dates = (S.local.dates || []).slice();
            S.datesSource = "local";
            return Promise.resolve();
        }
        return api("/relationships/dates").then(function (r) {
            if (r.ok && r.data && Array.isArray(r.data.dates)) {
                S.dates = r.data.dates;
                S.datesSource = "server";
            } else {
                S.dates = (S.local.dates || []).slice();
                S.datesSource = "local";
            }
        });
    }

    /* ------------------------------------------------------------- haptics -- */

    function tgHaptic(kind) {
        try {
            var tg = window.Telegram && window.Telegram.WebApp;
            var h = tg && tg.HapticFeedback;
            if (!h) return;
            if (kind === "success" && typeof h.notificationOccurred === "function") {
                h.notificationOccurred("success");
            } else if (typeof h.impactOccurred === "function") {
                h.impactOccurred(kind === "soft" ? "light" : "medium");
            }
        } catch (e) { }
    }

    function vibrate(kind) {
        try {
            if (!navigator || typeof navigator.vibrate !== "function") return;
            if (kind === "pulse") navigator.vibrate([60, 80, 100]);
            else if (kind === "success") navigator.vibrate([30, 40, 30]);
            else navigator.vibrate(18);
        } catch (e) { }
    }

    function haptic(kind) {
        tgHaptic(kind);
        vibrate(kind);
    }

    /* ---------------------------------------------------------- interaction -- */

    function spawnWaves() {
        /* Волны живут на body: внутри .rel-screen их мог бы обрезать overflow. */
        var box = document.getElementById("rel-waves-layer");
        if (!box) {
            box = document.createElement("div");
            box.id = "rel-waves-layer";
            box.className = "rel-waves";
            box.setAttribute("aria-hidden", "true");
            (document.body || document.documentElement).appendChild(box);
        }
        if (!box || reducedMotion()) return;
        var sphere = document.querySelector(".rel-sphere");
        var cx = window.innerWidth / 2;
        var cy = window.innerHeight / 2;
        if (sphere) {
            var rect = sphere.getBoundingClientRect();
            cx = rect.left + rect.width / 2;
            cy = rect.top + rect.height / 2;
        }
        for (var i = 0; i < 3; i++) {
            var w = document.createElement("span");
            w.className = "rel-wave";
            w.style.left = cx + "px";
            w.style.top = cy + "px";
            w.style.animationDelay = (i * 110) + "ms";
            box.appendChild(w);
            (function (node) {
                setTimeout(function () {
                    try { if (node.parentNode) node.parentNode.removeChild(node); } catch (e) { }
                }, 1900 + i * 110);
            })(w);
        }
    }

    /* ------------------------------------------------------------- эффекты -- */

    function rectOf(node) {
        if (!node || !node.getBoundingClientRect) return null;
        var r = node.getBoundingClientRect();
        if (!r || !r.width) return null;
        return r;
    }

    function sparkFan(from, to, count) {
        if (reducedMotion()) return;
        var a = rectOf(from) || { left: window.innerWidth / 2, top: window.innerHeight * .55, width: 0, height: 0 };
        var b = rectOf(to);
        var sx = a.left + a.width / 2;
        var sy = a.top + a.height / 2;
        var tx = b ? b.left + b.width / 2 : window.innerWidth / 2;
        var ty = b ? b.top + b.height / 2 : 8;
        var n = count || 12;
        for (var i = 0; i < n; i++) {
            var s = document.createElement("span");
            s.className = "rel-burst";
            s.style.left = sx + "px";
            s.style.top = sy + "px";
            var spread = (Math.random() - .5) * 120;
            var lift = -40 - Math.random() * 90;
            s.style.setProperty("--dx", (tx - sx + spread).toFixed(0) + "px");
            s.style.setProperty("--dy", (ty - sy + lift).toFixed(0) + "px");
            s.style.setProperty("--dur", (0.95 + Math.random() * .6).toFixed(2) + "s");
            document.body.appendChild(s);
            (function (node) {
                setTimeout(function () {
                    try { if (node.parentNode) node.parentNode.removeChild(node); } catch (e) { }
                }, 1700);
            })(s);
        }
    }

    function bindOrb() {
        var orb = document.querySelector("#view-relationship .rel-orb");
        if (!orb || orb.getAttribute("data-orb") === "1") return;
        orb.setAttribute("data-orb", "1");
        var press = function () { orb.classList.add("is-hold"); };
        var release = function () { orb.classList.remove("is-hold"); };
        orb.addEventListener("pointerdown", press);
        orb.addEventListener("pointerup", release);
        orb.addEventListener("pointercancel", release);
        orb.addEventListener("pointerleave", release);
        orb.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
    }

    function resonanceReady() {
        if (!isPaired()) return false;
        var left = Math.ceil(((S.coolUntil || 0) - Date.now()) / 1000);
        if (left <= 0) return false;
        var mine = num(S.lastSelfImpulseAt, 0);
        return !mine || (Date.now() - mine) > 15000;
    }

    function resonanceScene() {
        if (reducedMotion()) return;
        var layer = ensureWaveLayer();
        var flash = document.createElement("div");
        flash.className = "rel-flash";
        document.body.appendChild(flash);
        setTimeout(function () { try { flash.remove(); } catch (e) { } }, 900);

        ["left", "right"].forEach(function (side) {
            var w = document.createElement("span");
            w.className = "rel-resonance-wave " + side;
            w.style.setProperty("--dx", (window.innerWidth * .46 * (side === "left" ? 1 : -1)).toFixed(0) + "px");
            layer.appendChild(w);
            setTimeout(function () { try { w.remove(); } catch (e) { } }, 1300);
        });

        var plate = document.createElement("div");
        plate.className = "rel-res-plate";
        plate.textContent = "Вы думаете друг о друге прямо сейчас";
        document.body.appendChild(plate);
        setTimeout(function () { plate.classList.add("show"); }, 40);
        setTimeout(function () {
            plate.classList.remove("show");
            setTimeout(function () { try { plate.remove(); } catch (e) { } }, 400);
        }, 2600);
    }

    function ensureWaveLayer() {
        var box = document.getElementById("rel-waves-layer");
        if (!box) {
            box = document.createElement("div");
            box.id = "rel-waves-layer";
            box.className = "rel-waves";
            box.setAttribute("aria-hidden", "true");
            (document.body || document.documentElement).appendChild(box);
        }
        return box;
    }

    function taskStamp(card, text) {
        if (!card || reducedMotion()) return;
        var old = card.querySelector(".rel-stamp");
        if (old) old.remove();
        var st = document.createElement("div");
        st.className = "rel-stamp";
        st.textContent = text || "ВЫПОЛНЕНО ВДВОЁМ";
        card.appendChild(st);
        requestAnimationFrame(function () { st.classList.add("on"); });
        setTimeout(function () { try { st.remove(); } catch (e) { } }, 2400);
    }

    function taskCelebrate(id) {
        var card = document.querySelector('[data-task-card="' + String(id) + '"]');
        if (!card) return;
        taskStamp(card, "ВЫПОЛНЕНО ВДВОЁМ");
        sparkFan(card, document.querySelector("#view-relationship .rel-xpbar"), 14);
    }

    function jarShake() {
        var jar = document.querySelector("#view-relationship .rel-jar-svg");
        if (!jar || reducedMotion()) return;
        jar.classList.remove("is-shake");
        void jar.offsetWidth;
        jar.classList.add("is-shake");
        setTimeout(function () { jar.classList.remove("is-shake"); }, 700);
    }

    function starfall() {
        if (reducedMotion()) return;
        var box = document.createElement("div");
        box.className = "rel-starfall";
        box.setAttribute("aria-hidden", "true");
        for (var i = 0; i < 30; i++) {
            var s = document.createElement("span");
            s.className = "rel-star";
            s.style.left = (Math.random() * 100).toFixed(1) + "vw";
            s.style.setProperty("--sdur", (2 + Math.random() * 1.8).toFixed(2) + "s");
            s.style.animationDelay = (Math.random() * 1.2).toFixed(2) + "s";
            box.appendChild(s);
        }
        document.body.appendChild(box);
        setTimeout(function () { try { box.remove(); } catch (e) { } }, 4200);
    }

    function anniversaryCard(days, label) {
        var card = document.createElement("div");
        card.className = "rel-ann-card";
        card.innerHTML =
            '<div class="rel-ann-eyebrow">' + esc(label || 'КРУГЛАЯ ДАТА') + '</div>' +
            '<div class="rel-ann-num">' + days + '</div>' +
            '<div class="rel-ann-text">' + esc(plural(days, 'день', 'дня', 'дней')) + ' вместе. ' +
                'Это не просто цифра — это ваша история.</div>' +
            '<button type="button" class="t-btn t-btn-amber rel-ann-close">ПРОДОЛЖИТЬ</button>';
        document.body.appendChild(card);
        requestAnimationFrame(function () { card.classList.add("show"); });
        var close = function () {
            card.classList.remove("show");
            setTimeout(function () { try { card.remove(); } catch (e) { } }, 400);
        };
        card.querySelector(".rel-ann-close").addEventListener("click", close);
        setTimeout(close, 9000);
    }

    function celebrate() {
        if (!isPaired()) return;
        var days = togetherDays();
        if (!days) return;
        var nd = nextDateInfo();
        var isAnniversary = !!(nd && nd.left === 0);
        var isRound = days % 50 === 0;
        if (!isAnniversary && !isRound) return;
        var key = "rel_celebrated_" + new Date().toISOString().slice(0, 10) + "_" + days;
        try {
            if (sessionStorage.getItem(key)) return;
            sessionStorage.setItem(key, "1");
        } catch (e) { }
        starfall();
        setTimeout(function () {
            anniversaryCard(days, isAnniversary ? (nd && nd.label) || 'ГОДОВЩИНА' : 'КРУГЛАЯ ДАТА');
        }, 500);
    }

    function sphereKick() {
        var sphere = document.querySelector(".rel-sphere");
        if (!sphere) return;
        sphere.classList.remove("rel-hit");
        /* reflow, чтобы анимация перезапускалась при быстрых нажатиях */
        void sphere.offsetWidth;
        sphere.classList.add("rel-hit");
        setTimeout(function () { sphere.classList.remove("rel-hit"); }, 620);
    }

    function copyText(text) {
        var value = String(text == null ? "" : text);
        if (!value) return Promise.resolve(false);
        if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
            return navigator.clipboard.writeText(value).then(function () { return true; }, function () {
                return legacyCopy(value);
            });
        }
        return Promise.resolve(legacyCopy(value));
    }

    function legacyCopy(value) {
        try {
            var ta = document.createElement("textarea");
            ta.value = value;
            ta.setAttribute("readonly", "readonly");
            ta.style.position = "fixed";
            ta.style.left = "-9999px";
            ta.style.top = "0";
            document.body.appendChild(ta);
            ta.select();
            var ok = false;
            try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
            document.body.removeChild(ta);
            return ok;
        } catch (e) { return false; }
    }

    function safeDeepLink(url) {
        var s = String(url == null ? "" : url).trim();
        if (!s) return "";
        if (/^https:\/\/t\.me\/[A-Za-z0-9_/?=&%+.-]+$/.test(s)) return s;
        return "";
    }

    /* --------------------------------------------------------------- actions -- */

    function doInvite() {
        if (S.busy) return;
        S.busy = true;
        renderPair();
        api("/relationships/invite", { method: "POST" }).then(function (r) {
            S.busy = false;
            if (r.ok && r.data && r.data.code) {
                S.invite = {
                    code: String(r.data.code).toUpperCase().slice(0, 12),
                    link: safeDeepLink(r.data.deep_link)
                };
                toast("КОД ГОТОВ — ОТПРАВЬ ПАРТНЁРУ");
            } else {
                S.invite = null;
                toast(errText(r, "ПРИГЛАШЕНИЕ НЕ СОЗДАЛОСЬ"));
            }
            renderPair();
        });
    }

    function acceptCode() {
        if (S.busy) return;
        var code = String(S.code || "").replace(/\s+/g, "").toUpperCase();
        if (!/^[A-Z0-9]{4,12}$/.test(code)) {
            toast("ВВЕДИ КОД ИЗ 6 ЗНАКОВ");
            return;
        }
        S.busy = true;
        renderPair();
        api("/relationships/pair/accept", { method: "POST", body: { code: code } }).then(function (r) {
            S.busy = false;
            if (r.ok && r.data && r.data.pair) {
                if (!S.server) S.server = normalizeState({ self: null });
                S.server.pair = r.data.pair;
                S.offline = false;
                S.code = "";
                toast("ВЫ ВМЕСТЕ ♥");
                haptic("success");
                S.loadedOnce = false;
                load({ force: true });
            } else if (r.status === 404) {
                toast("КОД НЕ НАЙДЕН ИЛИ УСТАРЕЛ");
                renderPair();
            } else {
                toast(errText(r, "НЕ ПОЛУЧИЛОСЬ ПРИНЯТЬ КОД"));
                renderPair();
            }
        });
    }

    function sendWarm() {
        sphereKick();
        S.lastSelfImpulseAt = Date.now();
        haptic("pulse");
        spawnWaves();
        sparkFan(document.querySelector("#view-relationship .rel-orb"), document.querySelector("#view-relationship .rel-warm-count"), 12);
        if (resonanceReady()) resonanceScene();
        var left = Math.ceil(((S.coolUntil || 0) - Date.now()) / 1000);
        if (left > 0) {
            toast("УЖЕ ТЕПЛО — ЧУТЬ ПОЗЖЕ");
            return;
        }
        if (!isPaired() || S.offline) {
            S.local.impulses = num(S.local.impulses, 0) + 1;
            writeLocal();
            toast(isPaired() ? "СИНХРОНИЗАЦИЯ НЕДОСТУПНА — ТЕПЛО В КОПИЛКЕ"
                : "ПОКА БЕЗ ПАРЫ — ТЕПЛО В КОПИЛКЕ");
            renderToday();
            return;
        }
        api("/relationships/impulse", { method: "POST" }).then(function (r) {
            if (r.ok && r.data) {
                var p = currentPair();
                if (p) p.impulse_today = num(r.data.impulse_today, num(p.impulse_today, 0) + 1);
                var cd = num(r.data.cooldown_sec, IMPULSE_COOLDOWN);
                if (cd > 0) S.coolUntil = Date.now() + cd * 1000;
                applyPairXp(r.data);
                haptic("success");
                toast("ТЕПЛО УЛЕТЕЛО ПАРТНЁРУ");
            } else if (r.status === 429) {
                var p2 = currentPair();
                if (p2 && r.data && r.data.impulse_today != null) {
                    p2.impulse_today = num(r.data.impulse_today, p2.impulse_today);
                }
                var cd2 = num(r.data && r.data.cooldown_sec, IMPULSE_COOLDOWN);
                S.coolUntil = Date.now() + (cd2 > 0 ? cd2 : 60) * 1000;
                toast("УЖЕ ТЕПЛО — ЧУТЬ ПОЗЖЕ");
            } else {
                S.local.impulses = num(S.local.impulses, 0) + 1;
                writeLocal();
                toast(errText(r, "ТЕПЛО ОСТАЛОСЬ В КОПИЛКЕ"));
            }
            renderToday();
        });
    }

    function setMood(id) {
        if (!id || !moodById(id)) return;
        haptic("soft");
        if (isPaired()) {
            if (!S.server.pair.moods || typeof S.server.pair.moods !== "object") S.server.pair.moods = {};
            S.server.pair.moods.self = id;
        }
        S.local.mood = id;
        writeLocal();
        renderToday();
        renderPair();
        burstSparks(window.innerWidth / 2, window.innerHeight * 0.38, 12);
        haptic("soft");
        if (!isPaired() || S.offline) {
            toast("НАСТРОЕНИЕ СОХРАНЕНО ЛОКАЛЬНО");
            return;
        }
        api("/relationships/mood", { method: "POST", body: { mood: id } }).then(function (r) {
            if (r.ok) {
                applyPairXp(r.data);
                toast("СТАТУС: " + moodLabel(id).toUpperCase());
            } else if (r.status !== 429) {
                toast(errText(r, "СТАТУС НЕ УЛЕТЕЛ"));
            }
        });
    }

    /* Счётчики в банке растут сразу после успешного добавления, не дожидаясь
       следующего опроса сервера: без этого счётчик и светлячки отставали. */
    function bumpServerNotes(note) {
        if (!S.server || !S.server.notes) return;
        var srv = S.server.notes;
        srv.total = num(srv.total, 0) + 1;
        if (note && note.unlock_evening && !note.unlocked) {
            srv.secret_pending = num(srv.secret_pending, 0) + 1;
        } else {
            srv.available = num(srv.available, 0) + 1;
        }
    }

    /* Свёрнутость блока «Совместные задания»: храним на устройстве, чтобы
       выбор переживал перезагрузку. */
    var TASKS_COLLAPSE_KEY = "synapse_rel_tasks_collapsed_v1";

    function tasksCollapsed() {
        try { return localStorage.getItem(TASKS_COLLAPSE_KEY) === "1"; } catch (e) { return false; }
    }

    function setTasksCollapsed(on) {
        try { localStorage.setItem(TASKS_COLLAPSE_KEY, on ? "1" : "0"); } catch (e) { }
    }

    function toggleTasks() {
        var on = !tasksCollapsed();
        setTasksCollapsed(on);
        renderTasks();
        haptic("soft");
    }

    function noteAdded(note, opts) {
        /* Записка уже в S.notes (и в S.local.notes для соло-режима) —
           перерисовываем банку немедленно и подсвечиваем новый огонёк. */
        renderJar({ drop: !!(opts && opts.drop) });
        toast((note && note.unlock_evening && !note.unlocked) ? "ОТКРОЕТСЯ ВЕЧЕРОМ" : "ЗАПИСКА В БАНКЕ");
        haptic("success");
    }

    function addNote() {
        var text = String(S.draftNote || "").trim();
        if (!text) { toast("НАПИШИ ХОТЬ ОДНУ СТРОКУ"); return; }
        if (text.length > 500) text = text.slice(0, 500);
        var evening = !!S.evening;
        if (isPaired() && !S.offline) {
            api("/relationships/notes", {
                method: "POST",
                body: { text: text, unlock_evening: evening }
            }).then(function (r) {
                if (r.ok && r.data && r.data.note) {
                    var note = r.data.note;
                    S.notes.unshift(note);
                    if (r.data.notes && typeof r.data.notes === "object") {
                        S.server.notes = r.data.notes;
                    } else {
                        bumpServerNotes(note);
                    }
                    S.draftNote = "";
                    S.evening = false;
                    applyPairXp(r.data);
                    noteAdded(note, { drop: true });
                } else {
                    toast(errText(r, "ЗАПИСКА НЕ СОХРАНИЛАСЬ"));
                }
            });
            return;
        }
        var localNote = {
            id: "loc-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
            text: text,
            author: "self",
            created_at: new Date().toISOString(),
            unlock_evening: evening,
            unlocked: !evening,
            local: true
        };
        S.local.notes.unshift(localNote);
        /* S.notes — отдельная копия для рендера: без синхронизации здесь
           счётчик «X В БАНКЕ» и число огоньков отставали на одну записку. */
        S.notes.unshift(localNote);
        S.notesSource = "local";
        S.draftNote = "";
        S.evening = false;
        writeLocal();
        noteAdded(localNote, { drop: true });
    }

    function drawNote() {
        if (S.drawing) return;
        S.drawing = true;
        jarShake();
        haptic("soft");
        if (isPaired() && !S.offline) {
            api("/relationships/notes/draw", { method: "POST" }).then(function (r) {
                S.drawing = false;
                if (r.ok && r.data && r.data.note) {
                    var drawn = r.data.note;
                    drawn.drawn = true;
                    if (!drawn.drawn_at) drawn.drawn_at = new Date().toISOString();
                    if (drawn.drawn_by == null) drawn.drawn_by = myId() || "self";
                    if (!drawn.drawn_by_name) drawn.drawn_by_name = myName();
                    if (r.data.notes && typeof r.data.notes === "object") {
                        S.server.notes = r.data.notes;
                    }
                    /* Вынутая записка ушла из банки, но остаётся в истории:
                       держим её текст в S.drawnNotes и локальном кэше. */
                    S.notes = S.notes.filter(function (n) { return String(n && n.id) !== String(drawn.id); });
                    addDrawnNote(drawn);
                    S.lastDraw = drawn;
                    applyPairXp(r.data);
                    showDraw(drawn);
                    renderJar();
                    renderHead();
                    haptic("success");
                    toast("ЗАПИСКА ОТКРЫТА // +" + num(xpRewards().note_drawn, 5) + " XP ПАРЕ");
                } else if (r.status === 404) {
                    showDrawEmpty("ДОСТАТЬ МОЖНО ТОЛЬКО ЗАПИСКУ ПАРТНЁРА — СВОИ ЛЕЖАТ ДЛЯ НЕГО");
                    if (S.server && S.server.notes && !num(S.server.notes.available, 0)) {
                        toast("СЕЙЧАС НЕЧЕГО ДОСТАВАТЬ");
                    }
                } else if (r.status === 0) {
                    /* Сервер недоступен — пробуем локальную копилку, чтобы
                       вытащенная записка не потерялась вместе с текстом. */
                    var localDrawn = drawLocalNote();
                    if (localDrawn) {
                        renderAll();
                        haptic("success");
                        toast("СИНХРОНИЗАЦИЯ НЕДОСТУПНА — ЗАПИСКА ОТКРЫТА ЛОКАЛЬНО");
                    } else {
                        toast(errText(r, "НЕ УДАЛОСЬ ДОСТАТЬ ЗАПИСКУ"));
                    }
                } else {
                    toast(errText(r, "НЕ УДАЛОСЬ ДОСТАТЬ ЗАПИСКУ"));
                }
            });
            return;
        }
        S.drawing = false;
        var localOnly = drawLocalNote();
        if (localOnly) {
            renderAll();
            haptic("success");
            toast("ЗАПИСКА ОТКРЫТА // ЛОКАЛЬНАЯ КОПИЛКА");
        } else {
            showDrawEmpty(isPaired()
                ? "ДОСТАТЬ МОЖНО ТОЛЬКО ЗАПИСКУ ПАРТНЁРА — СВОИ ЛЕЖАТ ДЛЯ НЕГО"
                : "ПОКА НЕЧЕГО ДОСТАВАТЬ — ПОЛОЖИ ПЕРВУЮ ЗАПИСКУ");
            toast(isPaired()
                ? "ЗАПИСКИ ПАРТНЁРА ПОЯВЯТСЯ, КОГДА СИНХРОНИЗАЦИЯ ВЕРНЁТСЯ"
                : "ПОЛОЖИ ЗАПИСКУ В БАНКУ — ЕЁ МОЖНО БУДЕТ ДОСТАТЬ");
        }
    }

    /* Локальное «достать»: сервер недоступен или соло-режим. Записка
       помечается drawn_at и переносится в local.drawnNotes, а не теряется. */
    function drawLocalNote() {
        var local = S.local || {};
        if (!Array.isArray(local.notes)) local.notes = [];
        if (!Array.isArray(local.drawnNotes)) local.drawnNotes = [];
        var solo = !isPaired();
        var pool = [];
        for (var i = 0; i < local.notes.length; i++) {
            var note = local.notes[i] || {};
            if (note.drawn) continue;
            if (!solo && isMine(note.author)) continue;
            if (note.unlock_evening && !note.unlocked) continue;
            pool.push(note);
        }
        if (!pool.length) return null;
        var picked = pool[Math.floor(Math.random() * pool.length)];
        picked.drawn = true;
        picked.drawn_at = new Date().toISOString();
        picked.drawn_by = myId() || "self";
        picked.drawn_by_name = myName();
        local.notes = local.notes.filter(function (n) { return n !== picked; });
        local.drawnNotes = local.drawnNotes.filter(function (n) {
            return String((n && n.id) != null ? n.id : "") !== String(picked.id);
        });
        local.drawnNotes.unshift(picked);
        if (local.drawnNotes.length > 200) local.drawnNotes.length = 200;
        writeLocal();
        S.notes = local.notes.slice();
        S.drawnNotes = local.drawnNotes.slice();
        S.notesSource = "local";
        S.lastDraw = picked;
        S.lastDrawId = picked.id != null ? String(picked.id) : null;
        showDraw(picked);
        return picked;
    }

    function showDrawEmpty(msg) {
        var slot = $("rel-draw-slot");
        if (!slot) return;
        slot.className = "rel-draw";
        slot.innerHTML = '<span class="rel-draw-empty">' + esc(msg) + '</span>';
    }

    function showDraw(note) {
        var slot = $("rel-draw-slot");
        if (!slot || !note) return;
        S.lastDrawId = note.id != null ? String(note.id) : null;
        /* Убираем ту же записку из списка, чтобы не было дубля под карточкой. */
        try {
            var rows = document.querySelectorAll("#rel-jar .rel-note[data-note]");
            for (var i = 0; i < rows.length; i++) {
                if (rows[i].getAttribute("data-note") === S.lastDrawId) {
                    rows[i].parentNode.removeChild(rows[i]);
                    break;
                }
            }
        } catch (e) { }
        var body = String(note.text || "");
        var who = noteAuthor(note) || "ТЁПЛАЯ ЗАПИСКА";
        var when = fmtWhen(note.created_at);
        slot.className = "rel-draw has-card";
        slot.innerHTML =
            '<div class="rel-draw-card' + (reducedMotion() ? "" : " rel-pull") + '">' +
                '<div class="rel-note-top"><span>' + esc(who) + '</span><span>' + esc(when) + '</span></div>' +
                '<div class="rel-draw-text">' + esc(body) + '</div>' +
                '<div class="rel-draw-tag">ИЗ БАНКИ ТЁПЛЫХ МОМЕНТОВ</div>' +
            '</div>';
    }

    function mergeTask(id, patch) {
        var list = S.tasks || [];
        for (var i = 0; i < list.length; i++) {
            if (list[i] && String(list[i].id) === String(id)) {
                for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) list[i][k] = patch[k];
                return;
            }
        }
        S.tasks.push(patch);
    }

    function taskStatus(id) {
        var cached = S.local.tasks[String(id)];
        if (cached) return cached;
        var list = S.tasks || [];
        for (var i = 0; i < list.length; i++) {
            if (list[i] && String(list[i].id) === String(id)) {
                var st = String(list[i].status || "new");
                /* Бэкенд может отдавать available/open, локально — new. */
                if (st === "available" || st === "open") return "new";
                if (st === "in_progress" || st === "active") return "picked";
                if (st === "pending") return "pending_confirm";
                return st;
            }
        }
        return "new";
    }

    function setTaskStatus(id, status) {
        S.local.tasks[String(id)] = status;
        writeLocal();
        mergeTask(id, { status: status });
    }

    function taskAction(id, action) {
        if (!id) return;
        var key = String(id);
        if (S.busyTask[key]) return;
        S.busyTask[key] = true;
        renderTasks();
        if (!isPaired() || S.offline) {
            localTaskAction(id, action);
            return;
        }
        api("/relationships/tasks/" + action, { method: "POST", body: { task_id: id } }).then(function (r) {
            delete S.busyTask[key];
            if (r.ok && r.data && r.data.task) {
                var status = r.data.task.status ? String(r.data.task.status) : "";
                if (status) setTaskStatus(id, status);
                applyPairXp(r.data);
                if (action === "confirm") taskCelebrate(id);
                haptic("success");
                toast(action === "confirm" ? "ПОДТВЕРЖДЕНО // +80 XP ПАРЕ"
                    : action === "complete" ? "ОТПРАВЛЕНО ПАРТНЁРУ НА ПОДТВЕРЖДЕНИЕ"
                    : "ЗАДАНИЕ ВЫБРАНО");
            } else if (r.status === 0) {
                localTaskAction(id, action);
                return;
            } else {
                toast(errText(r, "ЗАДАНИЕ НЕ ОБНОВИЛОСЬ"));
            }
            renderTasks();
            renderHead();
        });
    }

    function localTaskAction(id, action) {
        var key = String(id);
        var cur = taskStatus(id);
        if (action === "pick") {
            setTaskStatus(id, "picked");
            toast("ЗАДАНИЕ ВЫБРАНО");
        } else if (action === "complete") {
            setTaskStatus(id, isPaired() ? "pending_confirm" : "done");
            toast(isPaired() ? "ОТМЕЧЕНО — ЖДЁТ ПОДТВЕРЖДЕНИЯ" : "ВЫПОЛНЕНО");
        } else if (action === "confirm") {
            setTaskStatus(id, "done");
            taskCelebrate(id);
            toast("ПОДТВЕРЖДЕНО // +80 XP ПАРЕ");
        } else {
            toast("НЕИЗВЕСТНОЕ ДЕЙСТВИЕ");
        }
        if (action !== "pick") haptic("success");
        delete S.busyTask[key];
        renderTasks();
        renderHead();
    }

    function addCustomTask() {
        var title = String(S.customTitle || "").trim();
        if (title.length < 3) { toast("НАЗОВИ ЗАДАНИЕ ХОТЯ БЫ ТРЕМЯ СЛОВАМИ"); return; }
        if (title.length > 140) title = title.slice(0, 140);
        var forPartner = !!S.customForPartner;
        if (isPaired() && !S.offline) {
            api("/relationships/tasks/custom", {
                method: "POST",
                body: { title: title, for_partner: forPartner }
            }).then(function (r) {
                if (r.ok && r.data && r.data.task) {
                    S.tasks.unshift(r.data.task);
                    toast("СВОЁ ЗАДАНИЕ ДОБАВЛЕНО");
                    S.customTitle = "";
                    S.customForPartner = false;
                    renderTasks();
                } else {
                    toast(errText(r, "ЗАДАНИЕ НЕ СОЗДАЛОСЬ"));
                }
            });
            return;
        }
        var task = {
            id: "loc-" + Date.now(),
            title: title,
            desc: forPartner ? "Своё задание для партнёра" : "Своё задание",
            category: "care",
            kind: "custom",
            custom: true
        };
        S.local.custom.push(task);
        S.local.tasks[task.id] = "new";
        S.tasks.unshift(task);
        writeLocal();
        S.customTitle = "";
        S.customForPartner = false;
        toast("СВОЁ ЗАДАНИЕ ДОБАВЛЕНО");
        renderTasks();
    }

    function saveSettings() {
        var dateEl = $("rel-start");
        var notifyEl = $("rel-notify");
        var date = dateEl ? String(dateEl.value || "") : "";
        if (date && !parseDate(date)) date = "";
        var notify = notifyEl ? !!notifyEl.checked : true;
        if (!isPaired() || S.offline) {
            S.local.start = date;
            writeLocal();
            toast("ДАТА СОХРАНЕНА ЛОКАЛЬНО");
            renderAll();
            return;
        }
        api("/relationships/settings", {
            method: "POST",
            body: { relationship_start_date: date || null, notifications_on: notify }
        }).then(function (r) {
            if (r.ok) {
                if (S.server) {
                    if (S.server.pair && date) S.server.pair.relationship_start_date = date;
                    S.server.notifications_on = notify;
                }
                toast("НАСТРОЙКИ ПАРЫ СОХРАНЕНЫ");
                S.loadedOnce = false;
                load({ force: true });
            } else {
                toast(errText(r, "НАСТРОЙКИ НЕ СОХРАНИЛИСЬ"));
            }
        });
    }

    function unlinkPair() {
        if (!S.confirmUnlink) {
            S.confirmUnlink = true;
            renderHead();
            setTimeout(function () {
                if (!S.confirmUnlink) return;
                S.confirmUnlink = false;
                renderHead();
            }, 5000);
            return;
        }
        S.confirmUnlink = false;
        api("/relationships/pair/unlink", { method: "POST" }).then(function (r) {
            if (!r.ok) { toast(errText(r, "НЕ УДАЛОСЬ ОТВЯЗАТЬ")); return; }
            if (S.server) {
                S.server.pair = null;
                S.server.next_date = null;
            }
            S.notes = S.local.notes.slice();
            S.drawnNotes = (S.local.drawnNotes || []).slice();
            S.lastDraw = null;
            S.lastDrawId = null;
            S.notesSource = "local";
            S.tasks = offlineCatalog().concat(S.local.custom || []);
            toast("ПАРА ОТВЯЗАНА — ТЫ В СОЛО");
            renderAll();
        });
    }

    function saveQuestion() {
        var q = deckList()[S.qIdx];
        if (!q || !q.text) return;
        var text = q.text;
        var uid = "rel-q-" + String(q.id || Date.now());
        S.savedQuestions[String(q.id || "")] = true;
        var state = window.state;
        if (state && Array.isArray(state.notes)) {
            try {
                state.notes.push({ text: text, title: "Разговор без масок", created_at: new Date().toISOString() });
                if (typeof window.saveState === "function") { try { window.saveState(); } catch (e) { } }
                toast("ВОПРОС В ЗАМЕТКАХ");
                renderDeck();
                return;
            } catch (e) { }
        }
        haptic("soft");
        api("/graph/notes", {
            method: "POST",
            body: {
                uid: uid,
                title: "Разговор без масок",
                body: text,
                tags: ["отношения", "вопрос"]
            }
        }).then(function (r) {
            if (r.ok) {
                toast("ВОПРОС В ЗАМЕТКАХ");
                renderDeck();
                return;
            }
            copyText(text).then(function (ok) {
                toast(ok ? "СКОПИРОВАНО — ВСТАВЬ В ЗАМЕТКИ" : "СКОПИРУЙ ТЕКСТ ВРУЧНУЮ");
                if (!ok) showQuestionText(text);
            });
        });
    }

    function showQuestionText(text) {
        var slot = $("rel-draw-slot");
        if (!slot) return;
        slot.className = "rel-draw has-card";
        slot.innerHTML = '<div class="rel-draw-card"><div class="rel-draw-text">' + esc(text) + '</div></div>';
    }

    function nextQuestion(dir) {
        var all = deckList();
        if (!all.length) return;
        var step = dir < 0 ? -1 : 1;
        var len = all.length;
        var card = $("rel-deck-card");
        var advance = function () {
            S.qIdx = (S.qIdx + step + len) % len;
            S.local.deck = S.qIdx;
            writeLocal();
            haptic("soft");
            renderDeck();
        };
        if (card && !reducedMotion()) {
            card.classList.add(step > 0 ? "rel-card-out-l" : "rel-card-out-r");
            setTimeout(advance, 240);
        } else {
            advance();
        }
    }

    function retry() {
        S.loadedOnce = false;
        S.offline = false;
        load({ force: true });
    }

    /* -------------------------------------------------------------- render -- */

    var host = null;
    var root = null;
    var wired = false;

    function skeleton() {
        return '' +
            '<div class="rel-screen" id="rel-screen">' +
                '<div class="rel-status" id="rel-status"></div>' +
                '<div id="rel-head"></div>' +
                '<div id="rel-pair"></div>' +
                '<div id="rel-today"></div>' +
                '<div id="rel-deck"></div>' +
                '<div id="rel-jar"></div>' +
                '<div id="rel-tasks"></div>' +
                '<div id="rel-dates"></div>' +
                '<div id="rel-story"></div>' +
                '<div class="rel-waves" id="rel-waves" aria-hidden="true"></div>' +
            '</div>';
    }

    function renderAll() {
        if (!root) return;
        renderStatus();
        renderHead();
        renderPair();
        renderToday();
        renderDeck();
        renderJar();
        renderTasks();
        renderDates();
        renderStory();
        bindDeckDrag();
        bindOrb();
        celebrate();
    }

    function renderStatus() {
        var el = $("rel-status");
        if (!el) return;
        if (S.loading && !S.loadedOnce) {
            el.className = "rel-status is-loading";
            el.innerHTML = '<div class="rel-banner rel-banner-load"><span>СОБИРАЮ ПАРУ И ТЕПЛО…</span></div>';
            return;
        }
        if (!S.offline) {
            el.className = "rel-status";
            el.innerHTML = "";
            return;
        }
        el.className = "rel-status";
        var msg = S.authFail
            ? "ВОЙДИ ЧЕРЕЗ TELEGRAM — И СИНХРОНИЗАЦИЯ ВЕРНЁТСЯ"
            : "СИНХРОНИЗАЦИЯ НЕДОСТУПНА // СОЛО-РЕЖИМ";
        el.innerHTML =
            '<div class="rel-banner' + (S.authFail ? " rel-banner-warn" : "") + '">' +
                '<span>' + esc(msg) + '</span>' +
                '<button type="button" class="t-btn rel-mini" data-act="retry">ПОВТОРИТЬ</button>' +
            '</div>';
    }

    /* ------------------------------------------------------------ аватарки -- */

    /* id аватарки из галереи: state.profile.avatarId (контракт AvatarKit),
       с запасным чтением исторического state.avatarId. */
    function selfAvatarId() {
        try {
            var st = window.state;
            if (!st) return "";
            if (st.profile && typeof st.profile.avatarId === "string") return st.profile.avatarId;
            if (typeof st.avatarId === "string") return st.avatarId;
        } catch (e) { }
        return "";
    }

    function partnerAvatarId() {
        try {
            var pair = currentPair();
            var who = pair && pair.partner;
            if (!who) return "";
            if (typeof who.avatar_id === "string") return who.avatar_id;
            if (typeof who.avatarId === "string") return who.avatarId;
            if (who.profile && typeof who.profile.avatarId === "string") return who.profile.avatarId;
        } catch (e) { }
        return "";
    }

    function avatarKitReady() {
        return !!(window.AvatarKit && typeof window.AvatarKit.html === "function");
    }

    /* Фото из Telegram: своё — из initDataUnsafe.user.photo_url, партнёрское —
       avatar_url из /relationships/state (бэкенд кэширует через Bot API). */
    function safePhoto(url) {
        var s = String(url || "").trim();
        if (!s) return "";
        if (/^https?:\/\//i.test(s) || /^data:image\//i.test(s)) return s;
        return "";
    }

    function selfPhotoUrl() {
        try {
            var tg = window.Telegram && window.Telegram.WebApp;
            var user = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
            var own = user && (user.photo_url || user.photoUrl);
            if (own) return safePhoto(own);
            var me = selfInfo();
            if (me && me.avatar_url) return safePhoto(me.avatar_url);
        } catch (e) { }
        return "";
    }

    function partnerPhotoUrl() {
        try {
            var pair = currentPair();
            var who = pair && pair.partner;
            if (who) {
                if (who.avatar_url) return safePhoto(who.avatar_url);
                if (who.photo_url) return safePhoto(who.photo_url);
            }
            var p = S.server && S.server.pair && S.server.pair.partner;
            if (p && p.avatar_url) return safePhoto(p.avatar_url);
        } catch (e) { }
        return "";
    }

    /* Без AvatarKit и без выбранного id — прежняя буква, без падений. */
    function avatarHtml(name, cls, id, photo) {
        var kit = window.AvatarKit;
        var img = safePhoto(photo);
        var fallback = "";
        if (id && avatarKitReady()) {
            /* Если галерея умеет проверять id — не рисуем пустышку для чужого id. */
            var known = typeof kit.get === "function" ? kit.get(id) : true;
            if (known) {
                fallback = kit.html(id, "rel-av-kit");
            }
        }
        if (!fallback) fallback = '<span>' + esc(initial(name)) + '</span>';
        if (img) {
            return '<div class="rel-avatar has-photo ' + (cls || "") + '" aria-hidden="true">' +
                fallback +
                '<img class="rel-avatar-img" src="' + esc(img) + '" alt="" loading="lazy" ' +
                'onerror="this.style.display=\'none\'">' +
                '</div>';
        }
        return '<div class="rel-avatar' + (fallback.indexOf("avatar-kit") >= 0 ? " is-kit" : "") + ' ' +
            (cls || "") + '" aria-hidden="true">' + fallback + '</div>';
    }

    function renderHead() {
        var el = $("rel-head");
        if (!el) return;
        var pair = currentPair();
        var info = xpInfo();
        var xp = info.xp;
        var lvl = info.lvl;
        var into = info.into;
        var per = info.per;
        var pct = info.pct;
        var toNext = info.toNext;
        var rw = xpRewards();
        var legend = "XP РАСТЁТ ВМЕСТЕ: ЗАПИСКА +" + rw.note_created +
            " · ВЫТАЩИТЬ +" + rw.note_drawn +
            " · ТЕПЛО +" + rw.impulse +
            " · НАСТРОЕНИЕ +" + rw.mood +
            " · ЗАДАНИЕ +" + rw.task_done +
            " · ВОПРОС +" + rw.question_answered +
            " · МИЛОСТЬ +" + rw.care;
        var days = togetherDays();
        var streak = pair ? num(pair.pair_streak, 0) : 0;
        var nd = nextDateInfo();
        var startVal = "";
        if (pair && pair.relationship_start_date) startVal = String(pair.relationship_start_date).slice(0, 10);
        else if (S.local.start) startVal = S.local.start;
        var notify = S.server ? S.server.notifications_on !== false : true;

        var partner = pair && pair.partner;
        var pairLine = pair
            ? '<span class="rel-badge-live">ПАРА В СЕТИ</span>'
            : '<span class="rel-badge-solo">СОЛО-РЕЖИМ</span>';

        var annPill;
        if (nd && nd.left != null) {
            annPill = nd.left === 0
                ? '<span class="rel-pill rel-pill-ann"><b>СЕГОДНЯ</b> ' + esc(nd.label) + '</span>'
                : '<span class="rel-pill rel-pill-ann"><b>' + nd.left + '</b> ' +
                    plural(nd.left, 'ДЕНЬ', 'ДНЯ', 'ДНЕЙ') + ' ДО ' + esc(nd.label) + '</span>';
        } else {
            annPill = '<span class="rel-pill rel-pill-ann">УКАЖИ ДАТУ НАЧАЛА</span>';
        }

        var daysText = plural(days, 'ДЕНЬ', 'ДНЯ', 'ДНЕЙ');
        var streakText = plural(streak, 'ДЕНЬ', 'ДНЯ', 'ДНЕЙ');

        el.innerHTML =
            '<section class="t-panel rel-panel rel-hero">' +
                '<div class="micro-row"><span>СФЕРА // ОТНОШЕНИЯ</span>' + pairLine + '</div>' +
                '<div class="rel-couple">' +
                    avatarHtml(myName(), "rel-avatar-self", selfAvatarId(), selfPhotoUrl()) +
                    '<div class="rel-thread" aria-hidden="true">' +
                        '<svg viewBox="0 0 74 40" preserveAspectRatio="none">' +
                            '<path class="rel-thread-base" d="M2 20 C 22 8, 52 32, 72 20"/>' +
                            '<path class="rel-thread-spark" d="M2 20 C 22 8, 52 32, 72 20"/>' +
                        '</svg>' +
                    '</div>' +
                    (partner
                        ? avatarHtml(partner.name || partner.username, "rel-avatar-partner", partnerAvatarId(), partnerPhotoUrl())
                        : '<div class="rel-avatar rel-avatar-ghost" aria-hidden="true"><span>+</span></div>') +
                '</div>' +
                '<div class="rel-names">' +
                    '<div class="rel-name-self">' + esc(myName()) + '</div>' +
                    '<div class="rel-name-partner">' + (partner ? esc(partner.name || partner.username || "ПАРТНЁР") : "ЖДЁМ ПАРТНЁРА") + '</div>' +
                '</div>' +
                '<div class="rel-together">' +
                    '<div class="rel-together-label">' + (pair ? 'ВМЕСТЕ' : 'ЗНАКОМСТВО') + '</div>' +
                    '<div class="rel-together-num">' + (pair ? days : '—') + '<small>' + (pair ? daysText : 'ДАТА НЕ ЗАДАНА') + '</small></div>' +
                '</div>' +
                '<div class="rel-levelrow">' +
                    '<div class="rel-level"><b>' + (pair ? lvl : "—") + '</b><span>УР. ПАРЫ</span></div>' +
                    '<div class="rel-xpwrap">' +
                        '<div class="rel-xp-top"><span>XP ПАРЫ</span><span>' + xp + ' XP</span></div>' +
                        '<div class="rel-xpbar"><i style="width:' + (pair ? pct : 0) + '%"></i></div>' +
                        '<div class="rel-xp-sub">' + (pair
                            ? 'УРОВЕНЬ ' + lvl + ' · ' + into + ' / ' + per + ' XP · ДО СЛЕДУЮЩЕГО ' + toNext + ' XP'
                            : 'XP РАСТЁТ, КОГДА ВЫ ВМЕСТЕ') + '</div>' +
                    '</div>' +
                '</div>' +
                '<div class="rel-xp-legend">' + esc(legend) + '</div>' +
                '<div class="rel-pills">' +
                    '<span class="rel-pill"><b>' + (pair ? streak : "—") + '</b> СТРИК ' + streakText + '</span>' +
                    annPill +
                '</div>' +
                '<details class="rel-settings">' +
                    '<summary>НАСТРОЙКИ ПАРЫ</summary>' +
                    '<div class="rel-field"><span>ДАТА НАЧАЛА ОТНОШЕНИЙ</span>' +
                        '<input type="date" id="rel-start" value="' + esc(startVal) + '"></div>' +
                    '<label class="rel-check"><input type="checkbox" id="rel-notify"' + (notify ? " checked" : "") + '>' +
                        '<span>УВЕДОМЛЕНИЯ О ТЕПЛЕ</span></label>' +
                    '<div class="rel-row">' +
                        '<button type="button" class="t-btn t-btn-amber" data-act="save-settings">СОХРАНИТЬ</button>' +
                        (pair ? '<button type="button" class="t-btn rel-danger" data-act="unlink">' +
                            (S.confirmUnlink ? 'ТОЧНО ОТВЯЗАТЬ?' : 'ОТВЯЗАТЬ ПАРУ') + '</button>' : '') +
                    '</div>' +
                    (S.local.start && !pair ? '<div class="rel-dim rel-note-small">Дата хранится на этом устройстве, пока нет пары.</div>' : '') +
                '</details>' +
            '</section>';
    }

    function renderPair() {
        var el = $("rel-pair");
        if (!el) return;
        if (isPaired()) {
            var pair = currentPair();
            var partner = pair.partner || {};
            var moodsObj = pair.moods || {};
            var pid = moodsObj.partner || null;
            var mood = moodById(pid);
            el.innerHTML =
                '<section class="t-panel rel-panel rel-partner-panel">' +
                    '<div class="micro-row"><span>ПАРТНЁР // ' + esc(partnerName().toUpperCase()) + '</span>' +
                        '<span>' + (partner.username ? '@' + esc(partner.username) : 'РЯДОМ') + '</span></div>' +
                    '<div class="rel-partner-top">' +
                        avatarHtml(partnerName(), "rel-avatar-partner rel-avatar-sm", partnerAvatarId(), partnerPhotoUrl()) +
                        '<div class="rel-partner-meta">' +
                            '<div class="rel-partner-name">' + esc(partnerName()) + '</div>' +
                            '<div class="rel-partner-status">' +
                                '<i class="rel-mood-dot' + (mood ? ' on' : '') + '"></i>' +
                                esc(mood ? mood.label : 'Статус пока не выбран') +
                            '</div>' +
                        '</div>' +
                    '</div>' +
                    '<div class="rel-hint">' +
                        esc(mood ? (mood.partner_hint || mood.hint || '') :
                            'Одно тёплое сообщение без повода — уже достаточно. Начни с него.') +
                    '</div>' +
                    '<div class="rel-row rel-row-tight">' +
                        '<button type="button" class="t-btn rel-mini" data-act="warm">ОТПРАВИТЬ ТЕПЛО</button>' +
                        '<span class="rel-dim rel-note-small">Импульсов сегодня: ' + impulseCount() + '</span>' +
                    '</div>' +
                '</section>';
            return;
        }

        var inviteBlock = "";
        if (S.invite && S.invite.code) {
            var code = S.invite.code;
            var spaced = code.split("").join(" ");
            inviteBlock =
                '<div class="rel-code-box">' +
                    '<div class="rel-code">' + esc(spaced) + '</div>' +
                    '<div class="rel-code-actions">' +
                        '<button type="button" class="t-btn t-btn-amber rel-mini" data-act="copy-code">КОПИРОВАТЬ КОД</button>' +
                        (S.invite.link
                            ? '<a class="t-btn rel-mini" data-act="copy-link" href="' + esc(S.invite.link) +
                                '" target="_blank" rel="noopener noreferrer">ОТКРЫТЬ В TELEGRAM</a>'
                            : '') +
                    '</div>' +
                    '<div class="rel-dim rel-note-small">Код одноразовый: партнёр вводит его ниже или открывает ссылку.</div>' +
                '</div>';
        } else {
            inviteBlock = '<div class="rel-dim rel-note-small rel-invite-note">Приглашение создаст 6-значный код и ссылку. ' +
                'Партнёр откроет её в Telegram — и вы станете парой.</div>';
        }

        el.innerHTML =
            '<section class="t-panel rel-panel rel-link-panel">' +
                '<div class="micro-row"><span>ПРИВЯЗКА ПАРТНЁРА</span><span>' +
                    (S.busy ? 'СОЗДАЮ КОД…' : '6 ЗНАКОВ') + '</span></div>' +
                '<div class="rel-solo-note">Пока вы не вместе: задания, записки и колода работают в одиночку. ' +
                    'Ничего не потеряется — просто копится до привязки.</div>' +
                '<button type="button" class="t-btn t-btn-amber rel-wide" data-act="invite"' +
                    (S.busy ? ' disabled' : '') + '>ПРИГЛАСИТЬ ПАРТНЁРА</button>' +
                inviteBlock +
                '<div class="rel-sep"><span>ИЛИ ВВЕСТИ КОД ПАРТНЁРА</span></div>' +
                '<div class="rel-code-input-row">' +
                    '<input id="rel-code-input" class="rel-code-input" type="text" inputmode="text" ' +
                        'autocomplete="off" spellcheck="false" maxlength="12" placeholder="КОД" ' +
                        'value="' + esc(S.code) + '" aria-label="Код приглашения">' +
                    '<button type="button" class="t-btn" data-act="accept">ПРИНЯТЬ</button>' +
                '</div>' +
            '</section>';
    }

    function careStats() {
        if (S.careStats) return S.careStats;
        var today = S.local.careDay === dayKey() ? num(S.local.cares, 0) : 0;
        return { today: today, my_today: today, partner_today: 0, total: num(S.local.cares, 0) };
    }

    /* «Наши действия сегодня»: тёплый импульс, настроение и милости — три
       тихих блока в одной тёплой карточке, чтобы экран не рассыпался. */
    function renderToday() {
        var el = $("rel-today");
        if (!el) return;
        var left = Math.ceil(((S.coolUntil || 0) - Date.now()) / 1000);
        var coolText = left > 0 ? ("ЧЕРЕЗ " + fmtCool(left)) : "ГОТОВО";
        var pair = currentPair();
        var current = null;
        if (pair && pair.moods) current = pair.moods.self || null;
        if (!current) current = S.local.mood || null;

        var list = moods();
        var chips = "";
        for (var i = 0; i < list.length; i++) {
            var m = list[i] || {};
            var id = String(m.id || "");
            if (!id) continue;
            chips += '<button type="button" class="rel-mood' + (id === current ? ' is-on' : '') +
                '" data-act="mood" data-id="' + esc(id) + '" aria-pressed="' + (id === current ? 'true' : 'false') + '">' +
                '<span class="rel-mood-emoji" aria-hidden="true">' + esc(m.emoji || "○") + '</span>' +
                '<span class="rel-mood-label">' + esc(m.label || MOODS_FALLBACK[0].label) + '</span>' +
                '</button>';
        }
        var hint = current ? (moodById(current) || {}).hint : "";

        var careList = cares();
        var careHtml = "";
        for (var c = 0; c < careList.length; c++) {
            var care = careList[c] || {};
            var cid = String(care.id || "");
            if (!cid) continue;
            careHtml += '<button type="button" class="rel-care' + (S.careBusy[cid] ? ' is-busy' : '') +
                '" data-act="care" data-id="' + esc(cid) + '" title="' + esc(care.desc || care.title || "") + '">' +
                '<span class="rel-care-emoji" aria-hidden="true">' + esc(care.emoji || "♡") + '</span>' +
                '<span class="rel-care-title">' + esc(care.title || cid) + '</span>' +
                '</button>';
        }
        var st = careStats();
        var careLine = "СЕГОДНЯ " + num(st.today, 0) + " · ВСЕГО " + num(st.total, 0);
        if (isPaired() && !S.offline) {
            careLine = "ТЫ: " + num(st.my_today, 0) + " · ПАРТНЁР: " + num(st.partner_today, 0) +
                " · ВСЕГО: " + num(st.total, 0);
        }

        el.innerHTML =
            '<section class="t-panel rel-panel rel-today">' +
                '<div class="micro-row"><span>НАШИ ДЕЙСТВИЯ СЕГОДНЯ</span>' +
                    '<span>ТЕПЛО · НАСТРОЕНИЕ · МИЛОСТИ</span></div>' +

                '<div class="rel-today-warm">' +
                    '<div class="rel-warm-stage">' +
                        '<button type="button" class="rel-orb" data-act="warm" aria-label="Отправить тепло партнёру">' +
                            '<span class="rel-orb-ring r1" aria-hidden="true"></span>' +
                            '<span class="rel-orb-ring r2" aria-hidden="true"></span>' +
                            '<span class="rel-orb-ring r3" aria-hidden="true"></span>' +
                            '<span class="rel-orb-rel" aria-hidden="true"></span>' +
                            '<span class="rel-orb-core">' +
                                '<svg class="rel-orb-heart" viewBox="0 0 24 24" aria-hidden="true">' +
                                    '<path d="M12 21s-7.5-4.7-9.5-9.1C1 8.3 3 5 6.6 5c2 0 3.5 1 4.4 2.4C11.9 6 13.4 5 15.4 5 19 5 21 8.3 19.5 11.9 17.5 16.3 12 21 12 21z"/>' +
                                '</svg>' +
                            '</span>' +
                        '</button>' +
                    '</div>' +
                    '<div class="rel-today-warm-meta">' +
                        '<div class="rel-warm-count"><b>' + esc(warmCounterText()) + '</b> импульсов тепла сегодня</div>' +
                        '<div class="rel-cool-line">Следующий импульс: ' +
                            '<span id="rel-cool" data-cool="' + Math.max(0, left) + '">' + esc(coolText) + '</span></div>' +
                        '<div class="rel-warm-hint">' +
                            esc(isPaired()
                                ? 'Нажми или удержи — тёплая волна уйдёт партнёру.'
                                : 'Пока нет пары — тепло копится в копилке.') +
                        '</div>' +
                    '</div>' +
                '</div>' +

                '<div class="rel-today-sub"><span>НАСТРОЕНИЕ</span>' +
                    '<span>' + (current ? esc(moodLabel(current).toUpperCase()) : 'НЕ ВЫБРАНО') + '</span></div>' +
                '<div class="rel-moods">' + chips + '</div>' +
                '<div class="rel-mood-hint">' +
                    esc(hint || 'Отметь, как ты сейчас. Партнёр увидит статус и поймёт, как подойти.') +
                '</div>' +

                '<div class="rel-today-sub"><span>МИЛОСТИ</span><span class="rel-care-line">' + esc(careLine) + '</span></div>' +
                '<div class="rel-cares">' + careHtml + '</div>' +
            '</section>';
        bindOrb();
    }

    function noteCounts() {
        var srv = (S.server && S.server.notes) ? S.server.notes : {};
        var total = num(srv.total, S.notes.length);
        var available = num(srv.available, S.notes.length);
        var pending = num(srv.secret_pending, 0);
        /* Соло, офлайн и локальный список считаем по тому, что реально видно:
           так свежедобавленная записка сразу попадает в счётчик. */
        if (!isPaired() || S.offline || S.notesSource === "local") {
            total = S.notes.filter(function (n) { return n && !n.drawn; }).length;
            /* В паре вытянуть можно только чужую; в соло-режиме партнёра нет,
               поэтому доступны собственные записи из локальной копилки. */
            available = S.notes.filter(function (n) {
                if (!n || n.drawn) return false;
                if (n.unlock_evening && !n.unlocked) return false;
                return isPaired() ? !isMine(n.author) : true;
            }).length;
            pending = S.notes.filter(function (n) { return n.unlock_evening && !n.unlocked; }).length;
        }
        return { total: total, available: available, pending: pending };
    }

    function jarSvg(total, drop) {
        var n = Math.max(0, Math.min(24, num(total, 0)));
        var flies = "";
        var palette = ["#f5d08a", "#f0bd77", "#f4a28c", "#ffd9a0"];
        for (var i = 0; i < n; i++) {
            /* Детерминированно «случайные» точки внутри банки: стая
               распределяется по всему стеклу, а не выстраивается в столбик. */
            var x = 30 + ((i * 37 + 13) % 52);
            var y = 92 - ((i * 23 + 7) % 44);
            var r = 1.6 + (i % 3) * 0.55;
            var cls = "rel-firefly";
            /* Второй рисунок полёта: огоньки не двигаются синхронной стаей. */
            if (i % 3 === 2) cls += " is-drift";
            /* Новый огонёк (индекс последнего) «падает» из-под крышки. */
            if (drop && i === n - 1) cls += " is-new";
            flies += '<circle class="' + cls + '" cx="' + x + '" cy="' + y + '" r="' + r.toFixed(1) + '" ' +
                'fill="' + palette[i % palette.length] + '" ' +
                'style="--fdur:' + (5.4 + (i % 5) * 0.9).toFixed(1) + 's;--fdelay:-' + (i * 0.7).toFixed(1) + 's"></circle>';
        }
        return '<svg class="rel-jar-svg" viewBox="0 0 120 150" aria-hidden="true">' +
            '<defs>' +
            '<linearGradient id="rel-glass" x1="0" y1="0" x2="1" y2="1">' +
            '<stop offset="0" stop-color="rgba(255,236,208,.16)"/>' +
            '<stop offset=".45" stop-color="rgba(255,236,208,.04)"/>' +
            '<stop offset="1" stop-color="rgba(244,162,140,.08)"/>' +
            '</linearGradient>' +
            '<linearGradient id="rel-lid" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0" stop-color="#f7d99a"/>' +
            '<stop offset=".55" stop-color="#dfae62"/>' +
            '<stop offset="1" stop-color="#a8753100"/>' +
            '</linearGradient>' +
            '<radialGradient id="rel-glow" cx=".5" cy=".55" r=".55">' +
            '<stop offset="0" stop-color="rgba(244,162,140,.30)"/>' +
            '<stop offset="1" stop-color="rgba(244,162,140,0)"/>' +
            '</radialGradient>' +
            '<filter id="rel-firefly-glow" x="-200%" y="-200%" width="500%" height="500%">' +
            '<feGaussianBlur stdDeviation="2.2" result="b"/>' +
            '<feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>' +
            '</filter>' +
            '</defs>' +
            '<ellipse cx="60" cy="142" rx="38" ry="4.5" fill="rgba(0,0,0,.5)"/>' +
            '<rect x="33" y="9" width="54" height="12" rx="6" fill="#d8a659"/>' +
            '<rect x="36" y="11" width="48" height="3.2" rx="1.6" fill="rgba(255,244,220,.7)"/>' +
            '<rect x="33" y="18" width="54" height="3" rx="1.5" fill="rgba(120,78,34,.8)"/>' +
            '<rect x="38" y="21" width="44" height="5" rx="2.5" fill="rgba(40,22,12,.75)"/>' +
            '<path d="M30 31 h60 a12 12 0 0 1 12 12 v69 a28 28 0 0 1 -28 28 h-28 a28 28 0 0 1 -28 -28 v-69 a12 12 0 0 1 12 -12 z" ' +
            'fill="rgba(22,18,19,.62)" stroke="rgba(255,226,190,.30)" stroke-width="1.2"/>' +
            '<path d="M30 31 h60 a12 12 0 0 1 12 12 v69 a28 28 0 0 1 -28 28 h-28 a28 28 0 0 1 -28 -28 v-69 a12 12 0 0 1 12 -12 z" ' +
            'fill="url(#rel-glass)"/>' +
            '<ellipse cx="60" cy="112" rx="34" ry="30" fill="url(#rel-glow)"/>' +
            '<path d="M26 102 q34 10 68 0 v10 a28 28 0 0 1 -28 28 h-12 a28 28 0 0 1 -28 -28 z" fill="rgba(244,162,140,.09)"/>' +
            '<path d="M44 44 v50" stroke="rgba(255,246,228,.26)" stroke-width="2.4" stroke-linecap="round"/>' +
            '<path d="M49 47 v28" stroke="rgba(255,246,228,.13)" stroke-width="1.1" stroke-linecap="round"/>' +
            '<path d="M79 54 v38" stroke="rgba(244,162,140,.16)" stroke-width="1.6" stroke-linecap="round"/>' +
            flies +
            '<text class="rel-jar-count" x="60" y="126" text-anchor="middle">' + n + '</text>' +
            '</svg>';
    }

    function renderJar(opts) {
        var el = $("rel-jar");
        if (!el) return;
        var drop = !!(opts && opts.drop) && !reducedMotion();
        var counts = noteCounts();
        var list = S.notes.slice(0, 40);
        var rows = "";
        for (var i = 0; i < list.length; i++) {
            var n = list[i] || {};
            /* Только что вытянутая записка уже показана крупно — не дублируем. */
            if (S.lastDrawId != null && String(n.id) === String(S.lastDrawId)) continue;
            var locked = n.unlock_evening && !n.unlocked;
            rows += '<div class="rel-note' + (locked ? ' is-locked' : '') + '" data-note="' + esc(String(n.id != null ? n.id : "")) + '">' +
                '<div class="rel-note-top"><span>' + esc(noteAuthor(n)) + '</span>' +
                    '<span>' + esc(fmtWhen(n.created_at)) + '</span></div>' +
                '<div class="rel-note-text">' + esc(n.text) + '</div>' +
                (locked ? '<div class="rel-note-lock">ОТКРОЕТСЯ ВЕЧЕРОМ</div>' : '') +
                (n.local ? '<div class="rel-note-tag">ЛОКАЛЬНО</div>' : '') +
            '</div>';
        }
        if (!rows) rows = '<div class="rel-empty">Пока пусто. Первая записка — самая тёплая.</div>';

        var drawnList = (S.drawnNotes || []).slice();
        var drawnRows = "";
        for (var di = 0; di < drawnList.length; di++) {
            var dn = drawnList[di] || {};
            var dWhen = fmtWhen(dn.drawn_at);
            drawnRows += '<div class="rel-note rel-drawn-note" data-drawn="' +
                    esc(String(dn.id != null ? dn.id : "")) + '">' +
                '<div class="rel-note-top"><span>' + esc(noteAuthor(dn)) + ' · ' +
                    esc(fmtWhen(dn.created_at)) + '</span><span>' +
                    (dWhen ? 'ОТКРЫТА ' + esc(dWhen) : 'ОТКРЫТА') + '</span></div>' +
                '<div class="rel-note-text">' + esc(dn.text) + '</div>' +
                (dn.drawn_by_name ? '<div class="rel-note-tag">ОТКРЫЛ(А): ' + esc(dn.drawn_by_name) + '</div>' : '') +
            '</div>';
        }
        var drawnBlock = drawnRows
            ? '<div class="rel-drawn-block">' +
                '<div class="rel-today-sub"><span>ВЫТАЩЕННЫЕ ЗАПИСКИ</span><span>' + drawnList.length + '</span></div>' +
                '<div class="rel-drawn-list">' + drawnRows + '</div>' +
            '</div>'
            : '';

        var capsule = counts.pending
            ? '<div class="rel-capsule">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V8a5 5 0 0 1 10 0v2h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h1zm2 0h6V8a3 3 0 0 0-6 0v2z"/></svg>' +
                counts.pending + ' ' + plural(counts.pending, 'ЗАПИСКА', 'ЗАПИСКИ', 'ЗАПИСОК') + ' ЖДЁТ ВЕЧЕРА</div>'
            : '';

        el.innerHTML =
            '<section class="t-panel rel-panel rel-jar-panel">' +
                '<div class="micro-row"><span>БАНКА ТЁПЛЫХ МОМЕНТОВ</span>' +
                    '<span>' + counts.total + ' В БАНКЕ</span></div>' +
                '<div class="rel-jar-wrap">' +
                    jarSvg(counts.total, drop) +
                    capsule +
                    '<div class="rel-jar-hint">' + (counts.total ? 'КАЖДЫЙ ОГОНЁК — ТЁПЛАЯ ЗАПИСКА' : 'ПЕРВЫЙ ОГОНЁК ЗАЖЖЁТ ПЕРВАЯ ЗАПИСКА') + '</div>' +
                '</div>' +
                '<div class="rel-field"><span>НОВАЯ ЗАПИСКА</span>' +
                    '<textarea id="rel-note-text" class="rel-textarea" data-field="draftNote" rows="3" ' +
                        'maxlength="500" placeholder="Что тёплого случилось сегодня…">' + esc(S.draftNote) + '</textarea></div>' +
                '<label class="rel-check"><input type="checkbox" id="rel-evening" data-field="evening"' +
                    (S.evening ? ' checked' : '') + '><span>ОТКРЫТЬ ТОЛЬКО ВЕЧЕРОМ</span></label>' +
                '<div class="rel-row">' +
                    '<button type="button" class="t-btn t-btn-amber" data-act="add-note">ПОЛОЖИТЬ В БАНКУ</button>' +
                    '<button type="button" class="t-btn" data-act="draw-note">ДОСТАТЬ ТЁПЛУЮ ЗАПИСКУ</button>' +
                '</div>' +
                '<div class="rel-draw" id="rel-draw-slot"><span class="rel-draw-empty">ЗДЕСЬ ПОЯВИТСЯ ЗАПИСКА</span></div>' +
                drawnBlock +
                '<div class="rel-note-list">' + rows + '</div>' +
                '<div class="rel-dim rel-note-small">' +
                    'Доступно сейчас: ' + counts.available + '. ' +
                    (S.notesSource === 'local' ? 'Список хранится на устройстве.' : '') +
                '</div>' +
            '</section>';
        if (S.lastDraw) {
            showDraw(S.lastDraw);
        } else if (S.lastDrawId) {
            var pool = (S.drawnNotes || []).concat(S.notes || []);
            for (var j = 0; j < pool.length; j++) {
                if (String((pool[j] && pool[j].id) != null ? pool[j].id : "") === String(S.lastDrawId)) {
                    showDraw(pool[j]);
                    break;
                }
            }
        }
    }

    function taskActionLabel(id, status, task) {
        var initiator = task && task.initiator_id != null ? String(task.initiator_id) : "";
        var mine = initiator ? isMine(initiator) : true;
        if (status === "new") {
            return '<button type="button" class="t-btn rel-task-btn" data-act="task" data-task="' + esc(id) + '" data-step="pick">ВЫБРАТЬ</button>';
        }
        if (status === "picked") {
            return '<button type="button" class="t-btn t-btn-amber rel-task-btn" data-act="task" data-task="' + esc(id) + '" data-step="complete">ВЫПОЛНЕНО</button>';
        }
        if (status === "pending_confirm") {
            if (mine) {
                return '<span class="rel-task-wait">ЖДЁМ ПОДТВЕРЖДЕНИЯ ПАРТНЁРА</span>';
            }
            return '<button type="button" class="t-btn t-btn-amber rel-task-btn" data-act="task" data-task="' + esc(id) + '" data-step="confirm">ПОДТВЕРДИТЬ</button>';
        }
        if (status === "done") {
            return '<span class="rel-task-done">ГОТОВО // +80 XP ПАРЕ</span>';
        }
        return '';
    }

    function renderTasks() {
        var el = $("rel-tasks");
        if (!el) return;
        var cats = (S.categories && S.categories.length) ? S.categories : categories();
        var filter = S.taskFilter || "all";
        var chips = '<button type="button" class="rel-chip' + (filter === 'all' ? ' is-on' : '') +
            '" data-act="filter" data-id="all">ВСЕ</button>';
        for (var i = 0; i < cats.length; i++) {
            var c = cats[i] || {};
            var cid = String(c.id || "");
            if (!cid) continue;
            chips += '<button type="button" class="rel-chip' + (filter === cid ? ' is-on' : '') +
                '" data-act="filter" data-id="' + esc(cid) + '">' + esc(String(c.title || cid).toUpperCase()) + '</button>';
        }

        var list = S.tasks || [];
        var shown = 0;
        var doneCount = 0;
        var cards = "";
        for (var j = 0; j < list.length; j++) {
            var t = list[j] || {};
            var id = String(t.id || "");
            if (!id) continue;
            var st = taskStatus(id);
            if (st === "done") doneCount++;
            if (filter !== "all" && String(t.category || "") !== filter) continue;
            shown++;
            var busy = !!S.busyTask[id];
            cards += '<div class="rel-task' + (st === 'done' ? ' is-done' : '') +
                (st === 'pending_confirm' ? ' is-pending' : '') + '" data-task-card="' + esc(id) + '">' +
                '<div class="rel-task-top">' +
                    '<span class="rel-task-cat">' + esc(catTitle(t.category).toUpperCase()) + '</span>' +
                    '<span class="rel-task-status is-' + esc(st) + '">' + esc(STATUS_LABEL[st] || st) + '</span>' +
                '</div>' +
                '<div class="rel-task-title">' + esc(t.title) + '</div>' +
                (t.desc ? '<div class="rel-task-desc">' + esc(t.desc) + '</div>' : '') +
                '<div class="rel-task-foot">' + (busy ? '<span class="rel-dim rel-note-small">ОТПРАВЛЯЮ…</span>' : taskActionLabel(id, st, t)) + '</div>' +
            '</div>';
        }
        if (!shown) {
            cards = '<div class="rel-empty">' +
                (filter === 'all'
                    ? (S.offline ? 'Каталог заданий не загрузился. Проверь связь и нажми «Повторить».' : 'Задания появятся, когда контент подгрузится.')
                    : 'В этой категории пока пусто.') +
                '</div>';
        }

        el.innerHTML =
            '<section class="t-panel rel-panel rel-tasks-panel' + (tasksCollapsed() ? ' is-collapsed' : '') + '">' +
                '<div class="micro-row"><span>СОВМЕСТНЫЕ ЗАДАНИЯ</span>' +
                    '<span class="rel-tasks-head"><span>' + doneCount + ' ГОТОВО // +80 XP ПАРЕ</span>' +
                    '<button type="button" class="rel-collapse" data-act="toggle-tasks" ' +
                        'aria-expanded="' + (tasksCollapsed() ? 'false' : 'true') + '" ' +
                        'aria-label="' + (tasksCollapsed() ? 'Развернуть задания' : 'Свернуть задания') + '">' +
                        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
                    '</button></span></div>' +
                '<div class="rel-tasks-body">' +
                '<div class="rel-chips">' + chips + '</div>' +
                '<div class="rel-task-list">' + cards + '</div>' +
                '<div class="rel-sep"><span>СВОЁ ЗАДАНИЕ ДЛЯ ПАРТНЁРА</span></div>' +
                '<input id="rel-custom-title" class="rel-input" type="text" maxlength="140" ' +
                    'data-field="customTitle" placeholder="Например: приготовить завтрак без телефона" ' +
                    'value="' + esc(S.customTitle) + '">' +
                '<label class="rel-check"><input type="checkbox" id="rel-custom-for" data-field="customForPartner"' +
                    (S.customForPartner ? ' checked' : '') + '><span>ЭТО ЗАДАНИЕ — ПАРТНЁРУ</span></label>' +
                '<button type="button" class="t-btn rel-wide" data-act="custom-task">ДОБАВИТЬ СВОЁ ЗАДАНИЕ</button>' +
                '<div class="rel-dim rel-note-small">' +
                    (isPaired() ? 'Партнёр подтвердит выполнение — вы получите по +40 XP, а пара +80 XP.' : 'В соло-режиме задание засчитается сразу.') +
                '</div>' +
                '</div>' +
            '</section>';
    }

    function renderDeck() {
        var el = $("rel-deck");
        if (!el) return;
        var cats = (S.qCategories && S.qCategories.length) ? S.qCategories : questionCategories();
        var cards = S.cards || { inbox: [], outgoing: [], answered: [] };
        var all = deckList();
        var len = all.length;
        var idx = len ? clamp(S.qIdx, 0, len - 1) : 0;
        var q = len ? all[idx] : null;
        var saved = q && S.savedQuestions[String(q.id || "")];

        var catOpts = "";
        for (var ci = 0; ci < cats.length; ci++) {
            var cc = cats[ci] || {};
            catOpts += '<option value="' + esc(String(cc.id || "")) + '"' +
                (String(cc.id) === String(S.qAskCat) ? ' selected' : '') + '>' +
                esc(String(cc.title || cc.id || "Категория")) + '</option>';
        }
        if (S.qAskCat && !cats.some(function (x) { return String(x && x.id) === String(S.qAskCat); })) {
            catOpts = '<option value="' + esc(S.qAskCat) + '" selected>' + esc(S.qAskCat) + '</option>' + catOpts;
        }

        var filterChips = '<button type="button" class="rel-chip' + (S.qCatFilter === "all" ? " is-on" : "") +
            '" data-act="qfilter" data-id="all">ВСЕ</button>';
        for (var fi = 0; fi < cats.length; fi++) {
            var fc = cats[fi] || {};
            var fid = String(fc.id || "");
            if (!fid) continue;
            filterChips += '<button type="button" class="rel-chip' + (S.qCatFilter === fid ? " is-on" : "") +
                '" data-act="qfilter" data-id="' + esc(fid) + '">' +
                esc(String(fc.title || fid).toUpperCase()) + '</button>';
        }

        var inbox = "";
        for (var ii = 0; ii < cards.inbox.length; ii++) {
            var inc = cards.inbox[ii] || {};
            var cid = String(inc.id || "");
            inbox += '<div class="rel-qcard rel-qcard-in" data-card="' + esc(cid) + '">' +
                '<div class="rel-qcard-top"><span class="rel-qcard-cat">' + esc(catTitleQ(inc.category, cats)) + '</span>' +
                    '<span class="rel-qcard-from">ОТ ' + esc(inc.author_name || inc.author || "ПАРТНЁРА") + '</span></div>' +
                '<div class="rel-qcard-text">' + esc(inc.question_text || inc.text || "") + '</div>' +
                '<textarea class="rel-qcard-input" rows="2" maxlength="500" data-field="answer" data-card="' + esc(cid) +
                    '" placeholder="Твой ответ…">' + esc(S.answerDrafts[cid] || "") + '</textarea>' +
                '<div class="rel-qcard-actions">' +
                    '<button type="button" class="t-btn t-btn-amber rel-mini" data-act="answer" data-card="' + esc(cid) + '">ОТВЕТИТЬ</button>' +
                '</div>' +
            '</div>';
        }
        if (!inbox) {
            inbox = '<div class="rel-empty rel-empty-sm">Входящих вопросов нет. Выбери карточку ниже и задай её партнёру.</div>';
        }

        var outgoing = "";
        for (var oi = 0; oi < cards.outgoing.length; oi++) {
            var out = cards.outgoing[oi] || {};
            outgoing += '<div class="rel-qcard rel-qcard-out">' +
                '<div class="rel-qcard-top"><span class="rel-qcard-cat">' + esc(catTitleQ(out.category, cats)) + '</span>' +
                    '<span class="rel-qcard-status">ЖДУ ОТВЕТА</span></div>' +
                '<div class="rel-qcard-text">' + esc(out.question_text || out.text || "") + '</div>' +
            '</div>';
        }
        if (!outgoing) {
            outgoing = '<div class="rel-dim rel-note-small">Ты пока не задавал(а) вопросов партнёру.</div>';
        }

        var answered = "";
        for (var ai = 0; ai < cards.answered.length; ai++) {
            var an = cards.answered[ai] || {};
            answered += '<div class="rel-qcard rel-qcard-done">' +
                '<div class="rel-qcard-top"><span class="rel-qcard-cat">' + esc(catTitleQ(an.category, cats)) + '</span>' +
                    '<span class="rel-qcard-status">ОТВЕЧЕНО</span></div>' +
                '<div class="rel-qcard-text">' + esc(an.question_text || an.text || "") + '</div>' +
                '<div class="rel-qcard-answer"><span>ОТВЕТ' +
                    (an.answered_by_name || an.answered_by ? ' · ' + esc(an.answered_by_name || an.answered_by) : '') +
                    ':</span> ' + esc(an.answer || "") + '</div>' +
            '</div>';
        }
        if (!answered) answered = '<div class="rel-dim rel-note-small">Здесь появятся ответы на ваши вопросы.</div>';

        var body;
        if (!q) {
            body = '<div class="rel-deck-empty">Колода пуста — вопросы подгрузятся вместе с контентом. ' +
                'Можно вернуться позже.</div>' +
                '<button type="button" class="t-btn rel-wide" data-act="retry">ОБНОВИТЬ</button>';
        } else {
            var next = len > 1 ? all[(idx + 1) % len] : null;
            var after = len > 2 ? all[(idx + 2) % len] : null;
            body =
                '<div class="rel-deck-stage" id="rel-deck-stage">' +
                    (after ? '<div class="rel-deck-shadow rel-deck-shadow-2"></div>' : '') +
                    (next ? '<div class="rel-deck-shadow rel-deck-shadow-1"></div>' : '') +
                    '<div class="rel-deck-card" id="rel-deck-card" data-qidx="' + idx + '">' +
                        '<div class="rel-deck-top"><span>' + esc(catTitleQ(q.category, cats).toUpperCase()) + '</span>' +
                            '<span>ВОПРОС ' + (idx + 1) + ' / ' + len + '</span></div>' +
                        '<div class="rel-deck-text">' + esc(q.text) + '</div>' +
                        '<div class="rel-deck-foot">' + (q.custom ? 'ТВОЙ ВОПРОС · ' : '') + 'СВАЙП ВЛЕВО ИЛИ ВПРАВО</div>' +
                    '</div>' +
                '</div>' +
                '<div class="rel-deck-actions">' +
                    '<button type="button" class="t-btn rel-mini" data-act="qprev" aria-label="Предыдущий вопрос">←</button>' +
                    '<button type="button" class="t-btn t-btn-amber rel-deck-next" data-act="qnext">ДАЛЬШЕ</button>' +
                    '<button type="button" class="t-btn rel-mini" data-act="ask" data-id="' + esc(String(q.id || "")) + '"' +
                        (isPaired() && !S.offline ? '' : ' disabled') + '>ЗАДАТЬ ПАРТНЁРУ</button>' +
                    '<button type="button" class="t-btn rel-mini" data-act="qsave">' +
                        (saved ? 'СОХРАНЕНО' : 'В ЗАМЕТКИ') + '</button>' +
                '</div>';
        }

        var customForm =
            '<details class="rel-qcustom">' +
                '<summary>СВОЙ ВОПРОС</summary>' +
                '<div class="rel-field"><span>ВОПРОС</span>' +
                    '<input type="text" id="rel-q-text" maxlength="280" placeholder="О чём хочется спросить?" ' +
                        'data-field="qAskText" value="' + esc(S.qAskText) + '"></div>' +
                '<div class="rel-field"><span>КАТЕГОРИЯ</span>' +
                    '<select id="rel-q-cat" data-field="qAskCat">' + catOpts + '</select></div>' +
                '<div class="rel-row">' +
                    '<button type="button" class="t-btn rel-mini" data-act="custom-q">В КОЛОДУ</button>' +
                    '<button type="button" class="t-btn t-btn-amber rel-mini" data-act="custom-q-ask"' +
                        (isPaired() && !S.offline ? '' : ' disabled') + '>СОЗДАТЬ И ЗАДАТЬ</button>' +
                '</div>' +
                (isPaired() && !S.offline ? '' :
                    '<div class="rel-dim rel-note-small">Вопросы партнёру доступны, когда вы в паре.</div>') +
            '</details>';

        el.innerHTML =
            '<section class="t-panel rel-panel rel-deck-panel">' +
                '<div class="micro-row"><span>ВОПРОСЫ ДРУГ ДРУГУ</span>' +
                    '<span>' + (len ? (idx + 1) + ' / ' + len : 'ПУСТО') + '</span></div>' +

                '<div class="rel-qblock">' +
                    '<div class="rel-today-sub"><span>ВХОДЯЩИЕ</span>' +
                        '<span>' + (cards.inbox.length ? cards.inbox.length + ' ЖДУТ ОТВЕТА' : 'ПУСТО') + '</span></div>' +
                    inbox +
                '</div>' +

                (cards.outgoing.length
                    ? '<div class="rel-qblock"><div class="rel-today-sub"><span>ЖДУТ ОТВЕТА</span>' +
                        '<span>' + cards.outgoing.length + '</span></div>' + outgoing + '</div>'
                    : '') +

                '<div class="rel-qblock">' +
                    '<div class="rel-today-sub"><span>КОЛОДА // РАЗГОВОР БЕЗ МАСОК</span><span>ВЫБЕРИ ВОПРОС</span></div>' +
                    '<div class="rel-chips rel-qchips">' + filterChips + '</div>' +
                    body +
                '</div>' +

                customForm +

                '<div class="rel-qblock">' +
                    '<div class="rel-today-sub"><span>ОТВЕЧЕНО</span><span>' + cards.answered.length + '</span></div>' +
                    answered +
                '</div>' +
            '</section>';
        if (q) bindDeckDrag();
    }

    function catTitleQ(id, cats) {
        var list = cats || S.qCategories || questionCategories();
        for (var i = 0; i < list.length; i++) if (list[i] && String(list[i].id) === String(id)) return String(list[i].title || id);
        return String(id || "ВОПРОС");
    }

    /* Полная колода: серверные/контентные вопросы + свои, с фильтром категории. */
    function deckList() {
        var out = [];
        var i, item, q, id;
        var custom = (S.customQuestions || []).slice();
        var seen = {};
        for (i = 0; i < custom.length; i++) {
            item = custom[i] || {};
            id = String(item.id || "");
            if (!id || seen[id] || !item.text) continue;
            seen[id] = true;
            out.push({ id: id, text: String(item.text), category: String(item.category || "deep"), custom: true });
        }
        for (i = 0; i < S.questions.length; i++) {
            q = S.questions[i] || {};
            id = String(q.id || "");
            if (!id || seen[id] || !q.text) continue;
            seen[id] = true;
            out.push({ id: id, text: String(q.text), category: String(q.category || "deep"), custom: !!q.custom });
        }
        if (S.qCatFilter && S.qCatFilter !== "all") {
            out = out.filter(function (x) { return String(x.category) === String(S.qCatFilter); });
        }
        return out;
    }

    function bindDeckDrag() {
        var card = $("rel-deck-card");
        if (!card || card.getAttribute("data-drag") === "1") return;
        card.setAttribute("data-drag", "1");
        var startX = 0, startY = 0, dx = 0, dy = 0, active = false, moved = false;

        function reset(animated) {
            card.classList.remove("rel-dragging");
            if (animated) card.classList.add("rel-return");
            card.style.transform = "";
            card.style.opacity = "";
            setTimeout(function () { card.classList.remove("rel-return"); }, 480);
        }

        card.addEventListener("pointerdown", function (ev) {
            if (ev.button != null && ev.button !== 0) return;
            active = true;
            moved = false;
            startX = ev.clientX;
            startY = ev.clientY;
            dx = 0;
            dy = 0;
            try { card.setPointerCapture(ev.pointerId); } catch (e) { }
            card.classList.remove("rel-return");
            card.classList.add("rel-dragging");
        });

        card.addEventListener("pointermove", function (ev) {
            if (!active) return;
            dx = ev.clientX - startX;
            dy = ev.clientY - startY;
            if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
            if (Math.abs(dy) > Math.abs(dx) + 40) return;
            var rot = clamp(dx / 16, -16, 16);
            card.style.transform = "translate(" + dx + "px," + (dy * 0.18) + "px) rotate(" + rot + "deg)";
        });

        function finish() {
            if (!active) return;
            active = false;
            card.classList.remove("rel-dragging");
            var threshold = 82;
            if (dx <= -threshold || dx >= threshold) {
                var dir = dx < 0 ? -1 : 1;
                card.classList.add("rel-fly");
                card.style.transform = "translate(" + (dir * (window.innerWidth + 90)) + "px," + (dy * 0.2) + "px) rotate(" + (dir * 22) + "deg)";
                card.style.opacity = "0";
                haptic("soft");
                setTimeout(function () {
                    nextQuestion(dx < 0 ? 1 : -1);
                }, 190);
            } else {
                reset(true);
            }
            dx = 0;
            dy = 0;
            moved = false;
        }

        card.addEventListener("pointerup", finish);
        card.addEventListener("pointercancel", finish);
        card.addEventListener("pointerleave", function (ev) {
            if (active && ev.buttons === 0) finish();
        });

        card.addEventListener("click", function (ev) {
            if (moved) { ev.preventDefault(); ev.stopPropagation(); }
        }, true);
    }

    /* --------------------------------------------------------------- events -- */

    /* ------------------------------------------------------- v2: искры/милости -- */

    /* Небольшой праздничный всплеск искр в точке экрана. */
    function burstSparks(x, y, count) {
        if (reducedMotion()) return;
        var box = document.getElementById("rel-waves-layer");
        if (!box) {
            box = document.createElement("div");
            box.id = "rel-waves-layer";
            box.className = "rel-waves";
            box.setAttribute("aria-hidden", "true");
            document.body.appendChild(box);
        }
        var colors = ["#f4a28c", "#ffcbb8", "#f5d08a", "#ffd9a0", "#e8a35c"];
        var n = Math.max(4, Math.min(28, num(count, 12)));
        for (var i = 0; i < n; i++) {
            var s = document.createElement("span");
            s.className = "rel-spark";
            var ang = Math.random() * Math.PI * 2;
            var dist = 34 + Math.random() * 74;
            s.style.left = x + "px";
            s.style.top = y + "px";
            s.style.setProperty("--dx", (Math.cos(ang) * dist).toFixed(1) + "px");
            s.style.setProperty("--dy", (Math.sin(ang) * dist - 18).toFixed(1) + "px");
            s.style.setProperty("--rot", (Math.random() * 360).toFixed(0) + "deg");
            s.style.background = colors[i % colors.length];
            s.style.animationDelay = (Math.random() * 0.08).toFixed(2) + "s";
            box.appendChild(s);
            (function (node) {
                setTimeout(function () { try { node.remove(); } catch (e) { } }, 1000);
            })(s);
        }
    }

    function rippleAt(x, y) {
        if (reducedMotion()) return;
        var box = document.getElementById("rel-waves-layer");
        if (!box) return;
        var r = document.createElement("span");
        r.className = "rel-ripple";
        r.style.left = x + "px";
        r.style.top = y + "px";
        box.appendChild(r);
        setTimeout(function () { try { r.remove(); } catch (e) { } }, 720);
    }

    function addCare(id, ev) {
        if (!id) return;
        var care = careById(id);
        if (!care) return;
        var px = ev && ev.clientX ? ev.clientX : window.innerWidth / 2;
        var py = ev && ev.clientY ? ev.clientY : window.innerHeight * 0.4;
        haptic("soft");
        rippleAt(px, py);
        var title = String(care.title || care.emoji || "Милость");
        if (S.offline || !isPaired()) {
            if (S.local.careDay !== dayKey()) {
                S.local.careDay = dayKey();
                S.local.cares = 0;
            }
            S.local.cares = num(S.local.cares, 0) + 1;
            writeLocal();
            S.careStats = {
                today: S.local.cares,
                my_today: S.local.cares,
                partner_today: 0,
                total: S.local.cares
            };
            toast((care.emoji || "♡") + " " + title.toUpperCase() + " — ЗАПИСАНО");
            burstSparks(px, py, 10);
            renderToday();
            return;
        }
        if (S.careBusy[id]) return;
        S.careBusy[id] = true;
        api("/relationships/cares", { method: "POST", body: { care_id: id } }).then(function (r) {
            delete S.careBusy[id];
            if (r.ok && r.data) {
                if (r.data.stats) S.careStats = r.data.stats;
                applyPairXp(r.data);
                haptic("success");
                toast((care.emoji || "♡") + " " + title.toUpperCase() + " — ПАРТНЁРУ");
                burstSparks(px, py, 14);
            } else {
                toast(errText(r, "МИЛОСТЬ НЕ УШЛА — ПОПРОБУЙ ЕЩЁ"));
            }
            renderToday();
        });
    }

    function reloadQuestions() {
        return loadQuestions().then(function () {
            renderDeck();
            bindDeckDrag();
        });
    }

    function askQuestion(questionId) {
        if (!questionId) return;
        if (!isPaired() || S.offline) {
            toast("ВОПРОС ПАРТНЁРУ ДОСТУПЕН В ПАРЕ");
            return;
        }
        haptic("soft");
        api("/relationships/questions/ask", { method: "POST", body: { question_id: String(questionId) } }).then(function (r) {
            if (r.ok && r.data) {
                applyPairXp(r.data);
                haptic("success");
                toast(r.data.idempotent ? "ВОПРОС УЖЕ ЖДЁТ ОТВЕТА" : "ВОПРОС УЛЕТЕЛ ПАРТНЁРУ");
                burstSparks(window.innerWidth / 2, window.innerHeight * 0.35, 12);
                reloadQuestions();
            } else {
                toast(r.status === 409 ? "ТАКОЙ ВОПРОС УЖЕ ЖДЁТ ОТВЕТА" : errText(r, "ВОПРОС НЕ УШЁЛ"));
            }
        });
    }

    function answerCard(cardId, btn) {
        if (!cardId) return;
        var text = String(S.answerDrafts[String(cardId)] || "").trim();
        if (text.length < 1) {
            toast("НАПИШИ ОТВЕТ");
            return;
        }
        var body = { card_id: cardId, answer: text };
        if (/^\d+$/.test(String(cardId))) body.card_id = Number(cardId);
        haptic("soft");
        api("/relationships/questions/answer", { method: "POST", body: body }).then(function (r) {
            if (r.ok && r.data) {
                delete S.answerDrafts[String(cardId)];
                applyPairXp(r.data);
                haptic("success");
                toast("ОТВЕТ ОТПРАВЛЕН");
                burstSparks(window.innerWidth / 2, window.innerHeight * 0.4, 14);
                reloadQuestions();
            } else {
                toast(errText(r, "ОТВЕТ НЕ УШЁЛ"));
            }
        });
    }

    function addCustomQuestion(askPartner) {
        var text = String(S.qAskText || "").trim();
        if (text.length < 3) {
            toast("НАПИШИ ВОПРОС");
            return;
        }
        if (text.length > 280) {
            toast("СЛИШКОМ ДЛИННЫЙ ВОПРОС");
            return;
        }
        var category = String(S.qAskCat || "deep");
        if (!isPaired() || S.offline) {
            var localQ = {
                id: "local_" + Date.now(),
                text: text,
                category: category
            };
            S.local.customQuestions = (S.local.customQuestions || []).slice(0, 59);
            S.local.customQuestions.push(localQ);
            writeLocal();
            S.customQuestions = S.local.customQuestions.slice();
            S.qAskText = "";
            S.qCatFilter = "all";
            toast("ВОПРОС ДОБАВЛЕН В КОЛОДУ");
            renderDeck();
            bindDeckDrag();
            return;
        }
        if (askPartner && !S.qAskText) return;
        haptic("soft");
        api("/relationships/questions/custom", {
            method: "POST",
            body: { text: text, category: category, ask_partner: !!askPartner }
        }).then(function (r) {
            if (r.ok && r.data) {
                S.qAskText = "";
                applyPairXp(r.data);
                haptic("success");
                toast(askPartner ? "ВОПРОС ЗАДАН ПАРТНЁРУ" : "ВОПРОС ДОБАВЛЕН В КОЛОДУ");
                if (askPartner) burstSparks(window.innerWidth / 2, window.innerHeight * 0.35, 12);
                reloadQuestions();
            } else {
                toast(errText(r, "ВОПРОС НЕ СОХРАНЁН"));
            }
        });
    }

    function addDate() {
        var title = String(S.dateTitle || "").trim();
        var value = String(S.dateValue || "").trim();
        if (title.length < 1) { toast("НАЗОВИ ДАТУ"); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) { toast("ВЫБЕРИ ДАТУ"); return; }
        if (S.offline || !isPaired()) {
            var list = (S.local.dates || []).slice(0, 29);
            list.push({
                id: "local_" + Date.now(),
                title: title,
                date: value,
                repeat_yearly: !!S.dateRepeat,
                days_left: daysUntil(value)
            });
            S.local.dates = list;
            writeLocal();
            S.dates = list.slice();
            S.datesSource = "local";
            S.dateTitle = "";
            S.dateValue = "";
            S.dateRepeat = false;
            toast("ДАТА СОХРАНЕНА");
            renderDates();
            return;
        }
        haptic("soft");
        api("/relationships/dates", {
            method: "POST",
            body: { title: title, date: value, repeat_yearly: !!S.dateRepeat }
        }).then(function (r) {
            if (r.ok && r.data) {
                if (Array.isArray(r.data.dates)) {
                    S.dates = r.data.dates;
                    S.datesSource = "server";
                }
                applyPairXp(r.data);
                S.dateTitle = "";
                S.dateValue = "";
                S.dateRepeat = false;
                haptic("success");
                toast("ДАТА СОХРАНЕНА");
                renderDates();
            } else {
                toast(errText(r, "ДАТА НЕ СОХРАНЕНА"));
            }
        });
    }

    function deleteDate(id) {
        if (!id) return;
        if (S.offline || !isPaired() || S.datesSource === "local" && !/^\d+$/.test(String(id))) {
            S.local.dates = (S.local.dates || []).filter(function (d) { return String(d.id) !== String(id); });
            writeLocal();
            S.dates = S.local.dates.slice();
            toast("ДАТА УДАЛЕНА");
            renderDates();
            return;
        }
        var body = { id: id };
        if (/^\d+$/.test(String(id))) body.id = Number(id);
        api("/relationships/dates/delete", { method: "POST", body: body }).then(function (r) {
            if (r.ok && r.data) {
                if (Array.isArray(r.data.dates)) S.dates = r.data.dates;
                else S.dates = S.dates.filter(function (d) { return String(d.id) !== String(id); });
                toast("ДАТА УДАЛЕНА");
                renderDates();
            } else {
                toast(errText(r, "НЕ УДАЛОСЬ УДАЛИТЬ"));
            }
        });
    }

    function dateInfo(d) {
        var item = d || {};
        var next = item.next_date || item.date || "";
        var left = item.days_left;
        if (left == null && /^\d{4}-\d{2}-\d{2}/.test(String(next))) left = daysUntil(String(next).slice(0, 10));
        return { next: String(next).slice(0, 10), left: left };
    }

    function renderDates() {
        var el = $("rel-dates");
        if (!el) return;
        var list = Array.isArray(S.dates) ? S.dates : [];
        var rows = "";
        for (var i = 0; i < list.length; i++) {
            var d = list[i] || {};
            var info = dateInfo(d);
            var left = info.left;
            var when = left == null
                ? '—'
                : (left === 0 ? 'СЕГОДНЯ' : (left > 0 ? left + ' ' + plural(left, 'ДЕНЬ', 'ДНЯ', 'ДНЕЙ') : 'ПРОШЛО'));
            rows += '<div class="rel-date-row' + (left === 0 ? ' is-today' : '') + '">' +
                '<div class="rel-date-when"><b>' + esc(when) + '</b><small>' + esc(info.next || '') +
                    (d.repeat_yearly ? ' · ЕЖЕГОДНО' : '') + '</small></div>' +
                '<div class="rel-date-title">' + esc(d.title || "Дата") + '</div>' +
                '<button type="button" class="rel-date-del" data-act="date-del" data-id="' + esc(String(d.id || "")) +
                    '" aria-label="Удалить дату">×</button>' +
            '</div>';
        }
        if (!rows) {
            rows = '<div class="rel-empty rel-empty-sm">Пока нет дат. Добавьте первую — годовщину, свидание или традицию.</div>';
        }
        el.innerHTML =
            '<section class="t-panel rel-panel rel-dates-panel">' +
                '<div class="micro-row"><span>НАШИ ДАТЫ И ТРАДИЦИИ</span>' +
                    '<span>' + list.length + '</span></div>' +
                '<div class="rel-date-list">' + rows + '</div>' +
                '<div class="rel-date-form">' +
                    '<input type="text" id="rel-date-title" maxlength="80" placeholder="Например: наше свидание" ' +
                        'data-field="dateTitle" value="' + esc(S.dateTitle) + '" aria-label="Название даты">' +
                    '<div class="rel-date-row2">' +
                        '<input type="date" id="rel-date-input" data-field="dateValue" value="' + esc(S.dateValue) +
                            '" aria-label="Дата">' +
                        '<button type="button" class="t-btn t-btn-amber rel-mini" data-act="add-date">ДОБАВИТЬ</button>' +
                    '</div>' +
                    '<label class="rel-check rel-check-inline"><input type="checkbox" data-field="dateRepeat"' +
                        (S.dateRepeat ? ' checked' : '') + '><span>ПОВТОРЯТЬ КАЖДЫЙ ГОД</span></label>' +
                '</div>' +
            '</section>';
    }

    function renderStory() {
        var el = $("rel-story");
        if (!el) return;
        var cards = S.cards || { answered: [] };
        var st = careStats();
        var days = isPaired() ? togetherDays() : 0;
        var notes = noteCounts();
        var answered = (cards.answered && cards.answered.length) ? cards.answered.length : 0;
        var items = [
            { n: isPaired() ? days : "—", l: "дней вместе" },
            { n: num(notes.total, 0), l: "тёплых записок" },
            { n: num(st.total, 0), l: "милостей" },
            { n: answered, l: "ответов на вопросы" }
        ];
        var grid = "";
        for (var i = 0; i < items.length; i++) {
            grid += '<div class="rel-story-item"><b>' + esc(String(items[i].n)) + '</b><span>' + esc(items[i].l) + '</span></div>';
        }
        el.innerHTML =
            '<section class="t-panel rel-panel rel-story-panel">' +
                '<div class="micro-row"><span>НАША ИСТОРИЯ</span>' +
                    '<span>' + (isPaired() ? 'ВМЕСТЕ' : 'ТОЛЬКО НАЧИНАЕТСЯ') + '</span></div>' +
                '<div class="rel-story-grid">' + grid + '</div>' +
                '<div class="rel-dim rel-note-small">' +
                    (isPaired()
                        ? 'Каждая записка, ответ и милость остаются в этой истории. Маленькие шаги — и есть отношения.'
                        : 'Свяжитесь с партнёром — и здесь появится ваша общая история.') +
                '</div>' +
            '</section>';
    }

    function wire() {
        if (wired || !root) return;
        wired = true;

        root.addEventListener("click", function (ev) {
            var target = ev.target;
            var node = target && target.closest ? target.closest("[data-act]") : null;
            if (!node) return;
            var act = node.getAttribute("data-act");
            if (!act) return;

            if (act === "retry") { retry(); return; }
    if (act === "toggle-tasks") { toggleTasks(); return; }
            if (act === "invite") { doInvite(); return; }
            if (act === "accept") { acceptCode(); return; }
            if (act === "copy-code") {
                if (!S.invite) return;
                copyText(S.invite.code).then(function (ok) { toast(ok ? "КОД СКОПИРОВАН" : "НЕ ВЫШЛО — ПЕРЕПИШИ КОД"); });
                return;
            }
            if (act === "copy-link") {
                ev.preventDefault();
                if (!S.invite) return;
                copyText(S.invite.link).then(function (ok) {
                    toast(ok ? "ССЫЛКА СКОПИРОВАНА" : "ОТКРОЙ ССЫЛКУ ВРУЧНУЮ");
                });
                return;
            }
            if (act === "warm") { sendWarm(); return; }
            if (act === "mood") { setMood(node.getAttribute("data-id")); return; }
            if (act === "add-note") { addNote(); return; }
            if (act === "draw-note") { drawNote(); return; }
            if (act === "filter") {
                S.taskFilter = node.getAttribute("data-id") || "all";
                renderTasks();
                return;
            }
            if (act === "task") {
                taskAction(node.getAttribute("data-task"), node.getAttribute("data-step"));
                return;
            }
            if (act === "custom-task") { addCustomTask(); return; }
            if (act === "save-settings") { saveSettings(); return; }
            if (act === "unlink") { unlinkPair(); return; }
            if (act === "qnext") { nextQuestion(1); return; }
            if (act === "qprev") { nextQuestion(-1); return; }
            if (act === "qsave") { saveQuestion(); return; }
            if (act === "qfilter") {
                S.qCatFilter = node.getAttribute("data-id") || "all";
                S.qIdx = 0;
                renderDeck();
                bindDeckDrag();
                return;
            }
            if (act === "ask") { askQuestion(node.getAttribute("data-id")); return; }
            if (act === "answer") { answerCard(node.getAttribute("data-card"), node); return; }
            if (act === "custom-q") { addCustomQuestion(false); return; }
            if (act === "custom-q-ask") { addCustomQuestion(true); return; }
            if (act === "care") { addCare(node.getAttribute("data-id"), ev); return; }
            if (act === "add-date") { addDate(); return; }
            if (act === "date-del") { deleteDate(node.getAttribute("data-id")); return; }
        });

        root.addEventListener("input", function (ev) {
            var t = ev.target;
            if (!t || !t.getAttribute) return;
            var field = t.getAttribute("data-field");
            if (field === "draftNote") { S.draftNote = t.value; return; }
            if (field === "customTitle") { S.customTitle = t.value; return; }
            if (field === "qAskText") { S.qAskText = t.value; return; }
            if (field === "dateTitle") { S.dateTitle = t.value; return; }
            if (field === "dateValue") { S.dateValue = t.value; return; }
            if (field === "answer") {
                S.answerDrafts[String(t.getAttribute("data-card") || "")] = t.value;
                return;
            }
            if (t.id === "rel-code-input") { S.code = t.value.toUpperCase(); return; }
        });

        root.addEventListener("change", function (ev) {
            var t = ev.target;
            if (!t || !t.getAttribute) return;
            var field = t.getAttribute("data-field");
            if (field === "evening") S.evening = !!t.checked;
            if (field === "customForPartner") S.customForPartner = !!t.checked;
            if (field === "qAskCat") S.qAskCat = t.value || "deep";
            if (field === "dateRepeat") S.dateRepeat = !!t.checked;
        });

        root.addEventListener("keydown", function (ev) {
            if (!ev || ev.key !== "Enter") return;
            var t = ev.target;
            if (!t || t.tagName !== "INPUT") return;
            if (t.id === "rel-code-input") {
                ev.preventDefault();
                acceptCode();
            } else if (t.id === "rel-custom-title") {
                ev.preventDefault();
                addCustomTask();
            } else if (t.id === "rel-q-text") {
                ev.preventDefault();
                addCustomQuestion(false);
            } else if (t.id === "rel-date-title") {
                ev.preventDefault();
                addDate();
            }
        });

        window.addEventListener("resize", function () {
            /* карточка колоды тянется по ширине контейнера — ничего не храним,
               но пересобираем тени, если ширина изменилась заметно */
            if (!root) return;
            if (Math.abs((S._lastW || 0) - window.innerWidth) > 24) {
                S._lastW = window.innerWidth;
            }
        });
    }

    var coolTimer = null;

    function tickCooldown() {
        if (!root) return;
        var el = $("rel-cool");
        if (!el) return;
        var left = Math.ceil(((S.coolUntil || 0) - Date.now()) / 1000);
        if (left > 0) {
            el.textContent = "СЛЕДУЮЩЕЕ ЧЕРЕЗ " + fmtCool(left);
        } else if (el.getAttribute("data-cool") !== "0") {
            el.setAttribute("data-cool", "0");
            el.textContent = "ГОТОВО";
        }
    }

    function startTimers() {
        if (coolTimer) return;
        coolTimer = setInterval(tickCooldown, 1000);
    }

    /* ------------------------------------------------------------------ css -- */

    function ensureStyles() {
        try {
            var links = document.querySelectorAll('link[rel="stylesheet"]');
            for (var i = 0; i < links.length; i++) {
                var href = links[i].getAttribute("href") || "";
                if (href.indexOf("relationship.css") >= 0) return;
            }
            var link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = "css/relationship.css";
            (document.head || document.documentElement).appendChild(link);
        } catch (e) { }
    }

    /* ------------------------------------------------------------- mounting -- */

    function mount(container) {
        if (!container || !container.nodeType) return;
        ensureStyles();
        host = container;
        var fresh = false;
        if (!container.querySelector("#rel-screen")) {
            container.innerHTML = skeleton();
            fresh = true;
        }
        root = container.querySelector("#rel-screen");
        wire();
        startTimers();
        if (fresh) animateEntrance();
        if (!S.mounted) {
            S.mounted = true;
            load();
        } else {
            renderAll();
        }
    }

    /* Секции softly всплывают при открытии сферы (stagger — в CSS). */
    var bornAt = 0;
    function animateEntrance() {
        if (!root || reducedMotion()) return;
        var now = Date.now();
        if (now - bornAt < 1200) return;
        bornAt = now;
        root.classList.add("is-born");
        setTimeout(function () {
            if (root) root.classList.remove("is-born");
        }, 1500);
    }

    function ensureSection() {
        var sec = document.getElementById("view-relationship");
        if (sec) return sec;
        sec = document.createElement("section");
        sec.id = "view-relationship";
        sec.className = "view";
        var anchor = document.getElementById("view-home");
        var parent = anchor && anchor.parentNode ? anchor.parentNode : null;
        if (parent) parent.insertBefore(sec, anchor.nextSibling);
        else document.body.appendChild(sec);
        return sec;
    }

    function showManually(sec) {
        var views = document.querySelectorAll(".view");
        for (var i = 0; i < views.length; i++) views[i].classList.remove("active");
        sec.classList.add("active");
        try { window.scrollTo(0, 0); } catch (e) { }
    }

    function open() {
        var sec = ensureSection();
        if (!sec.querySelector("#rel-screen")) mount(sec);
        else if (!root) mount(sec);
        if (window.__NAV && typeof window.__NAV.switchView === "function") {
            try { window.__NAV.switchView("relationship"); } catch (e) { showManually(sec); }
        } else if (typeof window.switchView === "function") {
            try { window.switchView("relationship"); } catch (e2) { showManually(sec); }
        } else {
            showManually(sec);
        }
        if (S.loadedOnce && (Date.now() - S.loadedAt) > STALE_MS) load({ force: true });
        else if (root) renderAll();
        animateEntrance();
    }

    function hookSwitch() {
        if (typeof window.switchView !== "function" || window.switchView.__relWrapped) return false;
        var orig = window.switchView;
        var wrapped = function () {
            var r;
            try {
                r = orig.apply(this, arguments);
                if (arguments[0] === "relationship") {
                    var sec = document.getElementById("view-relationship");
                    if (sec) {
                        if (!sec.querySelector("#rel-screen")) mount(sec);
                        else if (!S.mounted) mount(sec);
                        else if ((Date.now() - S.loadedAt) > STALE_MS) load({ force: true });
                        else renderAll();
                    }
                }
            } catch (e) {
                try { console.warn("[relationship] switch", e); } catch (e2) { }
            }
            return r;
        };
        wrapped.__relWrapped = true;
        window.switchView = wrapped;
        return true;
    }

    function boot() {
        ensureStyles();
        hookSwitch();
        /* Единый опрос /api/sync/state: как только у пары изменился
           pair_updated_at (партнёр что-то сделал), тихо обновляем сферу —
           но только если она открыта. Своего setInterval у модуля нет. */
        try {
            if (window.SynapseSync && typeof window.SynapseSync.subscribe === "function") {
                var lastPairAt = null;
                window.SynapseSync.subscribe(function (snap) {
                    if (!snap || typeof snap !== "object") return;
                    var at = snap.pair_updated_at || null;
                    if (!at || at === lastPairAt) return;
                    lastPairAt = at;
                    var sec = document.getElementById("view-relationship");
                    if (!sec || !sec.classList || !sec.classList.contains("active")) return;
                    if (!S.mounted || S.loading) return;
                    load({ force: true }).catch(function () { });
                });
            }
        } catch (e) { }
        var sec = document.getElementById("view-relationship");
        if (sec && sec.classList.contains("active") && !sec.querySelector("#rel-screen")) {
            mount(sec);
        }
        /* switchView объявляется в inline-скрипте index.html; модуль может
           загрузиться раньше — пробуем навеситься ещё пару раз. */
        setTimeout(hookSwitch, 300);
        setTimeout(hookSwitch, 1200);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }

    window.RelationshipView = {
        mount: mount,
        open: open,
        render: function () {
            var sec = document.getElementById("view-relationship");
            if (sec && sec.classList.contains("active")) mount(sec);
        },
        refresh: function () { return load({ force: true }); },
        state: S
    };
})();
