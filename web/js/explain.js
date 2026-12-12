/* ============================================================
   EXPLAIN.JS — «объясни как ребёнку» (SYNAPSE)
   После урока человек пишет 2-3 предложения своими словами.
   Система сравнивает их с ключевыми понятиями урока (без ИИ:
   нормализация, основы слов, усечение окончаний) и честно говорит,
   каких понятий не хватило. Внешних запросов нет.
   ============================================================ */
(function () {
    "use strict";

    var MOD = "explain";
    var MIN_LEN = 15;
    var MAX_TEXT = 600;
    var TH_LOW = 30;
    var TH_GOOD = 70;
    var UI = { text: "", last: null, topic: null, showSample: false, msg: "" };

    /* ---------- темы по реальным курсам index.html ---------- */
    var EXPLAIN_TOPICS = {
        "c_english": { "soft": 1, "1": ["алфавит", "звук", "буква"], "2": ["гласная", "дифтонг", "звук"], "7": ["привычка", "регулярно", "время"], "10": ["сейчас", "процесс", "момент"], "16": ["прошедшее", "окончание", "правильный глагол"], "17": ["неправильный глагол", "форма", "запомнить"] },
        "c_meditation": { "soft": 1,
            "1": ["фокус", "внимание", "мысль"],
            "2": ["симпатика", "парасимпатика", "стресс"],
            "3": ["дыхание", "квадрат", "ровный"],
            "4": ["дыхание", "выдох", "сон"],
            "5": ["дыхание", "энергия", "тело"],
            "6": ["тело", "ощущение", "внимание"],
            "7": ["внимание", "возврат", "привычка"],
            "8": ["привычка", "минута", "регулярно"],
            "9": ["кортизол", "гормон", "стресс"],
            "10": ["осознанность", "момент", "внимание"],
            "11": ["тревога", "мысль", "тело"],
            "12": ["мысль", "чувство", "поведение"],
            "13": ["парадокс", "страх", "отпустить"],
            "14": ["выгорание", "энергия", "восстановление"],
            "15": ["сон", "мозг", "восстановление"],
            "16": ["эмоция", "назвать", "чувство"],
            "17": ["внимание", "телефон", "экран"],
            "18": ["движение", "стресс", "тело"],
            "19": ["граница", "стресс", "нет"],
            "20": ["система", "привычка", "план"]
        },
        "c_psycho": {
            "1": ["защита", "психика", "механизм"],
            "2": ["проекция", "чувство", "другой"],
            "3": ["рационализация", "отрицание", "оправдание"],
            "4": ["искажение", "мысль", "ловушка"],
            "5": ["граница", "потребность", "нет"],
            "6": ["я-сообщение", "чувство", "просьба"],
            "7": ["слушать", "эмпатия", "внимание"],
            "8": ["привязанность", "близость", "доверие"],
            "9": ["фрейд", "бессознательное", "эго"],
            "10": ["перенос", "чувство", "отношения"],
            "11": ["тревога", "избегание", "страх"],
            "12": ["выгорание", "усталость", "отдых"],
            "13": ["конфликт", "разговор", "договор"],
            "14": ["манипуляция", "давление", "защита"],
            "15": ["самооценка", "ценность", "устойчивость"],
            "16": ["зависимость", "привычка", "награда"],
            "17": ["стыд", "вина", "я"],
            "18": ["прошлое", "опыт", "паттерн"],
            "19": ["забота", "вина", "себя"],
            "20": ["система", "отношения", "договор"]
        },
        "c_body": {
            "1": ["ритм", "свет", "сон"],
            "2": ["кофеин", "экран", "режим"],
            "3": ["мелатонин", "кортизол", "температура"],
            "4": ["нагрузка", "прогресс", "восстановление"],
            "5": ["мобильность", "сустав", "движение"],
            "6": ["белок", "вода", "питание"],
            "7": ["восстановление", "усталость", "отдых"],
            "8": ["утро", "энергия", "ритуал"],
            "9": ["осанка", "сидение", "спина"],
            "10": ["сила", "техника", "нагрузка"],
            "11": ["сердце", "пульс", "кардио"],
            "12": ["стресс", "тело", "напряжение"],
            "13": ["вода", "пить", "соль"],
            "14": ["отдых", "восстановление", "сон"],
            "15": ["свет", "день", "режим"],
            "16": ["сон", "качество", "цикл"],
            "17": ["отдых", "природа", "прогулка"],
            "18": ["травма", "разминка", "техника"],
            "19": ["дофамин", "мотивация", "награда"],
            "20": ["система", "здоровье", "привычка"]
        },
        "c_habits": { "soft": 1, "1": ["сигнал", "действие", "награда"], "2": ["минимальный шаг", "маленький", "начать"], "3": ["срыв", "вернуться", "продолжать"], "4": ["среда", "просто", "легче"] },
        "c_deep_focus": { "1": ["переключение", "внимание", "цена"], "2": ["блок", "ритуал", "время"], "3": ["одна задача", "внимание", "фокус"], "4": ["отдых", "внимание", "восстановление"] },
        "c_logic": { "1": ["искажение", "теория", "ошибка"], "2": ["аргумент", "посылка", "вывод"], "3": ["уловка", "обман", "спор"], "4": ["факт", "проверка", "источник"] },
        "c_learning": { "1": ["припоминание", "активно", "память"], "2": ["интервал", "повторение", "видеть"], "3": ["чередование", "тем", "интерливинг"], "4": ["план", "цель", "расписание"] },
        "c_finance": { "1": ["учет", "трата", "видеть"], "2": ["подушка", "резерв", "запас"], "3": ["долг", "процент", "план"], "4": ["автоматизация", "правило", "откладывать"] },
        "c_invest": { "1": ["сложный процент", "время", "рост"], "2": ["диверсификация", "риск", "распределение"], "3": ["индекс", "фонд", "etf"], "4": ["пирамида", "риск", "флаг"] },
        "c_negotiation": { "1": ["интерес", "позиция", "потребность"], "2": ["batna", "план б", "отказ"], "3": ["пауза", "вопрос", "слушать"], "4": ["отношения", "мост", "итог"] },
        "c_time": { "1": ["важное", "срочное", "квадрант"], "2": ["главное", "задача", "день"], "3": ["обзор", "неделя", "план"], "4": ["буфер", "отказ", "запас"] },
        "c_conflict": { "1": ["проблема", "человек", "отдельно"], "2": ["я-сообщение", "чувство", "факт"], "3": ["деэскалация", "тон", "успокоиться"], "4": ["договор", "итог", "отношения"] },
        "c_boundaries": { "1": ["граница", "себя", "чувство"], "2": ["нарушение", "сигнал", "дискомфорт"], "3": ["отказ", "нет", "вежливо"], "4": ["держать", "повтор", "последствие"] },
        "c_anxiety": { "1": ["тревога", "страх", "разница"], "2": ["катастрофизация", "худшее", "мысль"], "3": ["время", "беспокойство", "отложить"], "4": ["шаг", "избегание", "действие"] },
        "c_emotions": { "1": ["сигнал", "эмоция", "потребность"], "2": ["назвать", "слово", "снизить"], "3": ["факт", "эмоция", "мысль"], "4": ["регуляция", "подавление", "проживать"] },
        "c_sleep_hygiene": { "1": ["фаза", "сон", "цикл"], "2": ["свет", "мелатонин", "ритм"], "3": ["ритуал", "час", "сон"], "4": ["кофеин", "алкоголь", "сон"] },
        "c_stress": { "1": ["стресс", "кортизол", "реакция"], "2": ["дыхание", "минута", "тело"], "3": ["нагрузка", "граница", "выгорание"], "4": ["восстановление", "отдых", "сон"] },
        "c_mnemonics": { "1": ["память", "забывание", "внимание"], "2": ["ассоциация", "цепочка", "образ"], "3": ["акроним", "первая буква", "список"], "4": ["код", "цифра", "буква"] },
        "c_memory_palace": { "1": ["место", "маршрут", "образ"], "2": ["маршрут", "комната", "точка"], "3": ["образ", "место", "яркий"], "4": ["список", "дворец", "повторение"] },
        "c_reading": { "1": ["привычка", "проговаривание", "скорость"], "2": ["проговаривание", "звук", "быстро"], "3": ["поле зрения", "глаз", "обзор"], "4": ["блок", "вопрос", "смысл"] },
        "c_posture": { "1": ["спина", "сидение", "нагрузка"], "2": ["ядро", "мышца", "держать"], "3": ["стол", "экран", "высота"], "4": ["минимум", "минута", "регулярно"] },
        "c_strength": { "1": ["присед", "жим", "тяга"], "2": ["прогресс", "повторение", "сложнее"], "3": ["восстановление", "сон", "белок"], "4": ["план", "неделя", "тренировка"] },
        "c_mobility": { "1": ["движение", "амплитуда", "растяжка"], "2": ["таз", "грудь", "отдел"], "3": ["разминка", "динамика", "сустав"], "4": ["увертюра", "минута", "комплекс"] },
        "c_running": { "1": ["темп", "терпение", "начало"], "2": ["пульс", "зона", "аэробный"], "3": ["план", "неделя", "постепенно"], "4": ["техника", "шаг", "обувь"] },
        "c_nutrition": { "1": ["белок", "клетчатка", "сытость"], "2": ["тарелка", "части", "объем"], "3": ["режим", "голод", "сытость"], "4": ["диета", "срыв", "ограничение"] },
        "c_breath": { "1": ["диафрагма", "живот", "дыхание"], "2": ["квадрат", "счет", "ровность"], "3": ["выдох", "сон", "расслабление"], "4": ["стресс", "тревога", "спокойствие"] },
        "c_meditation_skeptic": { "soft": 1, "1": ["фокус", "внимание", "наблюдение"], "2": ["дыхание", "якорь", "внимание"], "3": ["тело", "сканирование", "ощущение"], "4": ["мысль", "маркировка", "наблюдать"] },
        "c_vision": { "1": ["глаз", "усталость", "экран"], "2": ["20", "секунда", "даль"], "3": ["свет", "экран", "яркость"], "4": ["врач", "боль", "зрение"] },
        "c_writing": { "1": ["тема", "понятно", "получатель"], "2": ["суть", "первая строка", "коротко"], "3": ["просьба", "одна", "понятно"], "4": ["тон", "вежливость", "официально"] },
        "c_career_growth": { "1": ["результат", "достижение", "цифра"], "2": ["резюме", "вакансия", "требования"], "3": ["сеть", "знакомство", "контакты"], "4": ["бюджет", "аргумент", "разговор"] },
        "c_personal_brand": { "1": ["для кого", "польза", "отличие"], "2": ["маленький шаг", "публикация", "регулярно"], "3": ["кейс", "работа", "показать"], "4": ["репутация", "рекомендация", "доверие"] },
        "c_smalltalk": { "1": ["контакт", "легкость", "разговор"], "2": ["вопрос", "открытый", "подробно"], "3": ["наблюдение", "место", "начать"], "4": ["выход", "закончить", "вежливо"] },
        "c_listening": { "1": ["слушать", "перебить", "внимание"], "2": ["пересказ", "понять", "проверить"], "3": ["вопрос", "уточнить", "смысл"], "4": ["чувство", "эмпатия", "без совета"] },
        "c_networking": { "1": ["помощь", "получить", "отдать"], "2": ["слабая связь", "знакомый", "мост"], "3": ["кратко", "о себе", "польза"], "4": ["встреча", "связь", "поддерживать"] },
        "c_public": { "1": ["начало", "середина", "конец"], "2": ["волнение", "энергия", "голос"], "3": ["вслух", "репетиция", "тайминг"], "4": ["запас", "вопрос", "спокойствие"] },
        "c_requests": { "1": ["просьба", "конкретно", "время"], "2": ["отказ", "уважение", "без давления"], "3": ["вина", "отказ", "спокойно"], "4": ["настойчивость", "повтор", "спокойно"] },
        "c_trust": { "1": ["предсказуемость", "слово", "дело"], "2": ["уязвимость", "постепенно", "доверие"], "3": ["взаимность", "баланс", "отдача"], "4": ["извинение", "разговор", "восстановление"] },
        "c_notes": { "1": ["мысль", "заметка", "одна"], "2": ["связь", "связка", "idea"], "3": ["сбор", "ежедневно", "входящие"], "4": ["обзор", "неделя", "делать"] }
    };

    /* Вопросы для самопроверки (по 3 к каждому курсу) */
    var QUESTIONS = {
        "c_meditation": "Объясни своими словами, что такое медитация и зачем возвращать внимание к дыханию.",
        "c_psycho": "Объясни, что такое защитные механизмы психики и приведи один пример.",
        "c_body": "Объясни, как связаны свет, мелатонин и сон человека.",
        "c_habits": "Объясни, из каких частей состоит привычка и почему важен минимальный шаг.",
        "c_deep_focus": "Объясни, почему переключение внимания дорого обходится и как это исправить.",
        "c_logic": "Объясни, что такое аргумент и чем посылка отличается от вывода.",
        "c_learning": "Объясни, почему активное припоминание работает лучше перечитывания.",
        "c_english": "Объясни своим словами, чем Present Simple отличается от Present Continuous.",
        "c_finance": "Объясни, зачем нужна финансовая подушка и сколько её собирать.",
        "c_boundaries": "Объясни, что такое личная граница и почему она не про других людей.",
        "c_anxiety": "Объясни, чем тревога отличается от страха.",
        "c_emotions": "Объясни, почему назвать эмоцию словами — уже половина работы.",
        "c_conflict": "Объясни, что такое «я-сообщение» и зачем оно нужно.",
        "c_memory_palace": "Объясни, как устроен дворец памяти.",
        "c_sleep_hygiene": "Объясни, почему свет — главный регулятор сна."
    };

    function sb() { return (typeof window !== "undefined" && window) ? window : ((typeof self !== "undefined" && self) ? self : {}); }

    function esc(v) {
        try { if (typeof sb().escHtml === "function") return sb().escHtml(v); } catch (e) {}
        return String(v == null ? "" : v)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function low(v) {
        return String(v == null ? "" : v).toLowerCase().replace(/\u0451/g, "\u0435");
    }

    function norm(v) {
        var s = low(v).replace(/\u00a0/g, " ");
        s = s.replace(/[^a-z\u0430-\u044f0-9]+/g, " ").replace(/^\s+|\s+$/g, "");
        return s ? s.split(/\s+/) : [];
    }

    /* Усечение окончаний: основа без последних 1-3 букв */
    /* Усечение окончаний: -а, -я, -ы, -и, -е, -й, -ом, -ем, -ой, -ей, -ыми, -ими */
    function stem(w) {
        var s = low(w).replace(/[^a-z\u0430-\u044f0-9]/g, "");
        if (s.length <= 4) return s;
        var ends = ["ыми", "ими", "ать", "ять", "ить", "еть", "ого", "его", "ому", "ему", "ами", "ями", "ов", "ев", "ий", "ый", "ая", "яя", "ое", "ее", "ом", "ем", "ах", "ях", "ам", "ям", "ой", "ей", "ую", "юю", "ии", "ь", "а", "я", "ы", "и", "е", "о", "у", "ю", "й"];
        for (var i = 0; i < ends.length; i++) {
            var e = ends[i];
            if (s.length - e.length >= 4 && s.slice(s.length - e.length) === e) return s.slice(0, s.length - e.length);
        }
        return s;
    }

    function words(t) {
        return norm(t);
    }

    /* Найдено ли понятие в тексте (по основе слова) */
    function found(textWords, key) {
        function hitWord(w) {
            if (!w) return false;
            var st = stem(w);
            if (!st) return false;
            var exact = low(w);
            for (var i = 0; i < textWords.length; i++) {
                var tw = textWords[i];
                if (tw.indexOf(st) === 0) return true;
                if (st.length === 3 && tw.indexOf(exact) === 0) return true;
                if (st.length >= 4 && tw.indexOf(st) >= 0 && Math.abs(tw.length - st.length) <= 6) return true;
            }
            return false;
        }
        var parts = String(key || "").split(/\s+/);
        if (!parts.length || !parts[0]) return false;
        for (var p2 = 0; p2 < parts.length; p2++) if (parts[p2] && !hitWord(parts[p2])) return false;
        return true;
    }

    /* слова, которые не несут смысла в названии урока */
    var STOPS = ["это", "как", "для", "что", "без", "чем", "при", "про", "над", "или", "его", "она", "они", "наш", "свой", "всех", "всё", "такой", "такая", "себе", "себя", "чужие", "первый", "день", "дня", "дней", "урок", "модуль", "часть", "между", "против", "понимание", "основы", "основа", "база"];

    function topicOf(topic) {
        var t = (topic && typeof topic === "object") ? topic : {};
        var course = String(t.courseId || t.course || "");
        var lesson = "";
        if (t.lessonId != null) lesson = t.lessonId;
        else if (t.lesson != null) lesson = t.lesson;
        else if (t.moduleId != null) lesson = t.moduleId;
        if (!course) {
            var g = guessTopic();
            course = g.courseId;
            if (!lesson && g.lessonId) lesson = g.lessonId;
        }
        var ls = String(lesson == null ? "" : lesson).replace(/^\s+|\s+$/g, "");
        var keys = [];
        var idx = /(\d+)/.exec(ls);
        var n = idx ? String(Number(idx[1]) - 1) : ls;
        var byCourse = EXPLAIN_TOPICS[course];
        var byOk = !!(byCourse && typeof byCourse === "object");
        var soft = !!(byOk && byCourse.soft);
        var keys = byOk && byCourse[n] && byCourse[n].length ? byCourse[n].slice() : [];
        if (byOk && byCourse[ls] && byCourse[ls].length) keys = byCourse[ls].slice();
        if (t.title) {
            if (!keys.length || soft) {
                var fromTitle = titleWords(t.title);
                for (var i2 = 0; i2 < fromTitle.length && keys.length < 3; i2++) if (keys.indexOf(fromTitle[i2]) < 0) keys.push(fromTitle[i2]);
            }
        }
        /* Темы модулей нового плана (6..18 модулей на курс) приходят
           отдельным файлом explain_topics.js: ключ курса и номер модуля
           С ЕДИНИЦЫ. Они главнее старой базы, иначе у модулей 9+ не было
           бы понятий, а у новых модулей брались бы понятия соседей. */
        try {
            var xall = window.EXPLAIN_TOPICS_EXTRA;
            var xc = xall && typeof xall === "object" ? xall[course] : null;
            var mn = idx ? String(Number(idx[1])) : "";
            var xk = xc && mn && xc[mn] && xc[mn].length ? xc[mn] : null;
            if (xk) keys = xk.slice();
        } catch (e) { }
        if (!keys.length && byCourse && byCourse["0"] && byCourse["0"].length) keys = byCourse["0"].slice();
        if (!keys.length) keys = ["смысл", "пример", "главное"];
        if (keys.length > 4) keys = keys.slice(0, 4);
        /* Вопрос — ПРО ЭТОТ МОДУЛЬ: его название и его понятия. Раньше брался
           один вопрос на весь курс, и в каждом модуле было одно и то же. */
        var q = "";
        if (t.title) {
            q = "Объясни своими словами: «" + String(t.title).replace(/^\s+|\s+$/g, "") + "». " +
                "Зацепи в ответе понятия: " + keys.join(", ") + ".";
        } else {
            q = "Объясни своими словами понятия этого модуля: " + keys.join(", ") + ", и зачем они нужны.";
        }
        return { courseId: course, lessonId: ls, title: t.title ? String(t.title) : "", keys: keys, question: q };
    }

    /* слова из названия урока в качестве понятий (если тема не покрыта) */
    function titleWords(title) {
        var out = [];
        var ws = norm(title);
        for (var i = 0; i < ws.length; i++) {
            var w = ws[i];
            if (w.length < 4) continue;
            if (STOPS.indexOf(w) >= 0) continue;
            if (out.indexOf(w) < 0) out.push(w);
        }
        return out.slice(0, 4);
    }


    function verdict(pct) {
        if (pct > TH_GOOD) return { id: "good", word: "Толково", tone: "good" };
        if (pct >= TH_LOW) return { id: "part", word: "Наполовину", tone: "part" };
        return { id: "low", word: "Слабо", tone: "low" };
    }

    function sampleFor(topic, keys) {
        var t = topicOf(topic);
        return "Вот как это звучит: «Главное здесь: " + keys.join(", ") + ". Проще говоря, " + keys.join(" и ") + " держатся вместе, и это видно в обычной жизни.»";
    }

    /* check(text, topic) -> { pct, verdict, tone, found, missing, keys, question, hint, sample, ok, words } */
    function check(text, topic) {
        var t = topicOf(topic);
        var raw = String(text == null ? "" : text);
        var body = raw.length > MAX_TEXT ? raw.slice(0, MAX_TEXT) : raw;
        var ws = words(body);
        var keys = t.keys;
        var hit = [], miss = [];
        keys.forEach(function (k) { (found(ws, k) ? hit : miss).push(k); });
        var pct = keys.length ? Math.round((hit.length / keys.length) * 100) : 0;
        var ok = ws.length >= 3 && raw.trim().length >= MIN_LEN;
        if (!ok) pct = 0;
        var v = verdict(pct);
        var hint;
        if (!raw.trim()) hint = "Напиши пару предложений своими словами, сверю с понятиями урока.";
        else if (!ok) hint = "Маловато. Дай хотя бы " + MIN_LEN + " символов и три слова.";
        else if (v.id === "good") hint = "Главные понятия на месте. Сможешь повторить это другу без подсказки?";
        else if (v.id === "part") hint = "Часть понятий есть. Допиши: " + (miss.join(", ") || "пример из жизни") + ".";
        else hint = "Главные понятия не прозвучали. Начни с: " + (miss.slice(0, 2).join(" / ") || "главной мысли");
        var praise = v.id === "good" ? "Отлично: главные понятия ты передал своими словами." : "";
        return {
            pct: pct,
            verdict: v.word,
            tone: v.tone,
            keys: keys.slice(),
            found: hit,
            missing: miss,
            question: t.question,
            hint: hint,
            praise: praise,
            sample: sampleFor(topic, keys),
            ok: ok,
            words: ws.length,
            courseId: t.courseId,
            lessonId: t.lessonId
        };
    }

    function ringSvg(pct) {
        var size = 76, r = 30, c = 2 * Math.PI * r;
        var off = c * (1 - Math.max(0, Math.min(100, pct)) / 100);
        return '<svg class="ex-ring" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="Покрытие понятий: ' + pct + '%">' +
            '<circle cx="38" cy="38" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="6"/>' +
            '<circle class="ex-ring-arc" cx="38" cy="38" r="' + r + '" fill="none" stroke="var(--amber)" stroke-width="6" stroke-linecap="round" ' +
            'stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 38 38)"/>' +
            '<text x="38" y="43" text-anchor="middle" fill="var(--amber-bright)" font-size="16" font-weight="700">' + pct + '%</text></svg>';
    }

    function css() {
        return [
            ".ex-card{border:1px solid var(--line);border-radius:10px;background:var(--bg-panel);padding:10px 12px;margin-bottom:8px}",
            ".ex-h{font-size:11px;letter-spacing:.14em;color:var(--amber);margin-bottom:6px}",
            ".ex-subj{font-size:13px;line-height:1.35;color:#f2d08a;letter-spacing:.04em;margin:2px 0 6px;padding:6px 8px;border-left:2px solid rgba(242,208,138,.55);background:rgba(242,208,138,.07)}",
            ".ex-q{font-size:12px;color:var(--text);line-height:1.5;margin-bottom:8px}",
            ".ex-in{width:100%;min-height:74px;resize:vertical;background:var(--bg-panel-2);border:1px solid var(--line);border-radius:8px;color:var(--text);font:12px/1.5 inherit;padding:8px}",
            ".ex-btn{border:1px solid var(--amber-dim);border-radius:8px;background:var(--bg-panel-2);color:var(--amber);font:600 11px/1 inherit;padding:9px 12px;cursor:pointer;margin-top:6px;margin-right:6px}",
            ".ex-res{display:flex;gap:10px;align-items:center;margin-top:8px}",
            ".ex-pct{font-size:24px;font-weight:700;color:var(--amber-bright)}",
            ".ex-word{font-size:12px;color:var(--text)}",
            ".ex-pill{display:inline-block;border-radius:999px;padding:2px 8px;font-size:9px;letter-spacing:.08em;border:1px solid var(--line);margin:2px 4px 2px 0}",
            ".ex-pill.on{color:#8ce0a8;border-color:rgba(94,214,133,.6);background:rgba(94,214,133,.08)}",
            ".ex-pill.off{color:var(--ash);border-color:var(--line)}",
            ".ex-tip{font-size:10px;color:var(--ash);line-height:1.55;margin-top:6px}",
            ".ex-sample{font-size:10px;color:var(--ash-dark);line-height:1.55;border-left:2px solid var(--amber-dim);padding-left:8px;margin-top:6px}",
            ".ex-ring-arc{stroke-dashoffset:188.5;animation:exRing 1.2s ease forwards}",
            "@keyframes exRing{to{stroke-dashoffset:var(--ex-off,60)}}",
            "@media (prefers-reduced-motion:reduce){.ex-ring-arc{animation:none}}",
            ".ex-one{display:block}"
        ].join("\n");
    }

    function injectCss() {
        try {
            var d = sb().document;
            if (!d || !d.head) return;
            if (d.getElementById && d.getElementById("explain-css")) return;
            var st = d.createElement("style");
            st.id = "explain-css";
            st.innerHTML = css();
            d.head.appendChild(st);
        } catch (e) {}
    }

    function bestOf(res) {
        try {
            var m = normalizeState(sb().state || {});
            var key = (res.courseId || "?") + "#" + res.lessonId;
            var b = m.bestBy[key] || 0;
            return b > res.pct ? b : res.pct;
        } catch (e) { return res.pct; }
    }

    function resultHtml(res) {
        if (!res) return "";
        var h = [];
        h.push('<div class="ex-card ex-result"><div class="ex-h">ЧЕК: ОБЪЯСНИ ПРОСТЫМИ СЛОВАМИ</div>');
        h.push('<div class="ex-res">' + ringSvg(res.pct) + '<div><div class="ex-pct">' + res.pct + '%</div><div class="ex-word">' + esc(res.verdict) + '</div></div></div>');
        h.push('<div class="ex-tip">' + esc(res.hint) + "</div>");
        h.push('<div style="margin-top:6px">');
        res.found.forEach(function (k) { h.push('<span class="ex-pill on">' + esc(k) + "</span>"); });
        res.missing.forEach(function (k) { h.push('<span class="ex-pill off">' + esc(k) + "</span>"); });
        h.push("</div>");
        if (res.missing.length) h.push('<div class="ex-tip">Не прозвучало: ' + esc(res.missing.join(", ")) + ". Без этого картина неполная.</div>");
        else h.push('<div class="ex-tip">Все ключевые понятия на месте.</div>');
        h.push('<div class="ex-sample">Как это может звучать: ' + esc(res.sample) + "</div>");
        h.push('<div class="ex-tip">Курс: ' + esc(res.courseId || "без курса") + ', урок: ' + esc(String(Number(res.lessonId || 0) + 1)) + ". Лучший результат за этот урок: " + bestOf(res) + "%.</div>");
        h.push('<div class="ex-tip">Проверка формальная: система ищет основы слов из понятий урока. Знания она не измеряет.</div>');
        h.push("</div>");
        return h.join("");
    }

    /* стили модуля идут в разметку: так работает и в приложении, и в проверке */
    function styleTag() {
        return '<style>' + css() + '</style>';
    }

    function buildHtml() {
        var t = topicOf(UI.topic);
        if (!UI.topic) UI.topic = { courseId: t.courseId, lessonId: t.lessonId };
        var h = [];
        h.push(styleTag());
        h.push('<div class="ex-card"><div class="ex-h">ОБЪЯСНИ ПРОСТЫМИ СЛОВАМИ</div>');
        h.push('<div class="ex-count">ПОНЯТИЙ: ' + t.keys.length + ': СВЕРКА ПО СЛОВАМ, БЕЗ ИИ</div>');
        h.push(ringSvg(0));
        h.push('<div class="ex-q">' + esc(t.question) + "</div>");
        h.push('<textarea class="ex-in" data-exin="text" maxlength="' + MAX_TEXT + '" placeholder="Своими словами, 2-3 предложения...">' + esc(UI.text) + "</textarea>");
        h.push('<button type="button" class="ex-btn" data-exact="check">ПРОВЕРИТЬ</button>');
        h.push('<button type="button" class="ex-btn" data-exact="clear">ОЧИСТИТЬ</button>');
        if (t.title) h.push('<div class="ex-subj">МОДУЛЬ: ' + esc(t.title) + "</div>");
        h.push('<div class="ex-tip">Понятия модуля: ' + esc(t.keys.join(", ")) + "</div>");
        if (UI.msg) h.push('<div class="ex-tip" style="color:var(--amber)">' + esc(UI.msg) + "</div>");
        h.push("</div>");
        h.push(resultHtml(UI.last));
        return h.join("");
    }

    function hostOf(target) {
        if (target && typeof target === "object") return target;
        try {
            var d = sb().document;
            if (!d || !d.getElementById) return null;
            /* Слот в модалке урока (#explain-slot) имеет приоритет: после
               закрытия курса он исчезает и модуль молча ничего не рисует. */
            var slot = d.getElementById("explain-slot");
            if (slot) return slot;
            return d.getElementById(typeof target === "string" && target ? target : "explain-panel") || null;
        } catch (e) { return null; }
    }

    function bind(host) {
        if (!host || typeof host.addEventListener !== "function" || host.__exBound) return;
        host.__exBound = true;
        host.addEventListener("input", function (ev) {
            var t = ev && ev.target;
            if (!t || (t.getAttribute && t.getAttribute("data-exin") !== "text")) return;
            UI.text = String(t.value || "").slice(0, MAX_TEXT);
        });
        host.addEventListener("click", function (ev) {
            var t = ev && ev.target;
            if (!t || !t.getAttribute) return;
            var act = t.getAttribute("data-exact");
            if (act === "check") { runCheck(host); }
            else if (act === "clear") { UI.text = ""; UI.last = null; UI.msg = ""; render(host); }
        });
    }

    function saveBest(res) {
        try {
            var st = sb().state;
            if (!st) return;
            var m = normalizeState(st);
            var key = (res.courseId || "?") + "#" + res.lessonId;
            var prev = m.bestBy[key] || 0;
            if (res.pct > prev) m.bestBy[key] = res.pct;
            if (res.pct > m.best) m.best = res.pct;
            if (res.courseId) m.courseId = res.courseId;
            if (res.lessonId != null && res.lessonId !== "") m.lessonId = res.lessonId;
            if (typeof sb().saveState === "function") sb().saveState();
        } catch (e) {}
    }

    function runCheck(host) {
        var res = check(UI.text, UI.topic);
        UI.last = res;
        if (res.ok) saveBest(res);
        UI.msg = res.ok ? "" : "Маловато для проверки.";
        render(host);
        return res;
    }

    function render(target) {
        injectCss();
        var html = buildHtml();
        var host = hostOf(target);
        if (host) {
            host.innerHTML = html;
            bind(host);
        }
        return html;
    }

    function onEnter(target) {
        UI.msg = "";
        return render(target);
    }

    /* Курс и урок, открытые в приложении прямо сейчас */
    function guessTopic() {
        var w = sb();
        var out = { courseId: "", lessonId: "" };
        try {
            var ac = w.activeCourse;
            if (ac && typeof ac === "object" && ac.id) out.courseId = String(ac.id);
            if (!out.courseId) {
                var el = w.document && w.document.body && w.document.body.getAttribute ? w.document.body.getAttribute("data-course") : "";
                if (el) out.courseId = String(el);
            }
        } catch (e) {}
        try {
            var st = w.state || {};
            var prog = st && st.modules && st.modules.explain ? st.modules.explain : null;
            if (prog && prog.courseId) out.courseId = String(prog.courseId);
            if (prog && prog.lessonId != null && prog.lessonId !== "") out.lessonId = String(prog.lessonId);
        } catch (e) {}
        return out;
    }

    function setTopic(topic) {
        UI.topic = topic && typeof topic === "object" ? topic : null;
        UI.last = null;
        UI.text = "";
        return topicOf(UI.topic);
    }

    function normalizeState(v) {
        var s = v && typeof v === "object" && !Array.isArray(v) ? v : (sb().state || {});
        if (!s || typeof s !== "object" || Array.isArray(s)) s = {};
        if (!s.modules || typeof s.modules !== "object") s.modules = {};
        var m = s.modules[MOD];
        if (!m || typeof m !== "object" || Array.isArray(m)) m = s.modules[MOD] = {};
        if (typeof m.best !== "number") m.best = 0;
        if (!m.bestBy || typeof m.bestBy !== "object") m.bestBy = {};
        return m;
    }

    sb().ExplainModule = {
        render: render,
        onEnter: onEnter,
        check: check,
        normalizeState: normalizeState,
        setTopic: setTopic,
        guessTopic: guessTopic,
        QUESTIONS: QUESTIONS,
        EXPLAIN_TOPICS: EXPLAIN_TOPICS,
        THRESHOLDS: { low: TH_LOW, good: TH_GOOD },
        stem: stem,
        _verdict: verdict,
        norm: norm,
        css: css,
        _ui: UI
    };
    try { if (sb().__MODULES && typeof sb().__MODULES === "object") sb().__MODULES["explain"] = true; } catch (e) {}
})();
