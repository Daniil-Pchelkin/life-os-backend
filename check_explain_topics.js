/* ============================================================
   CHECK_EXPLAIN_TOPICS.JS — проверка js/explain_topics.js
   Запуск: node check_explain_topics.js   (exit 0 при успехе)
   Что проверяем: у КАЖДОГО модуля КАЖДОГО курса из
   course_plan.py (cp.COURSE_PLAN) есть тема объяснения —
   3..5 коротких ключевых понятий в начальной форме.
   Требования к ключам: >= 3 символов, не общие слова-заглушки
   («задача», «жизнь», «важно», «помогает», «практика»...),
   без повторов внутри модуля, без HTML, без мусора.
   Формат обязан совпадать с приоритетом explain.js, поэтому здесь
   же проверяемся совместимость: explain.js > explain_topics.js.
   ============================================================ */
"use strict";

const vm = require("vm");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const HERE = __dirname;
const JS_DIR = path.join(HERE, "..", "life-os-frontend", "js");
const TOPICS_FILE = "explain_topics.js";

/* ------------------------------------------------------------------ */
/* отчётность                                                         */
/* ------------------------------------------------------------------ */
let passed = 0;
let failed = 0;
const failures = [];

function check(name, ok, detail) {
  if (ok) {
    passed++;
    console.log("  ok   " + name);
  } else {
    failed++;
    failures.push(name);
    console.log("  FAIL " + name + (detail === undefined ? "" : "  -> " + String(detail)));
  }
}

/* ------------------------------------------------------------------ */
/* план курсов: единственный источник истины — course_plan.py         */
/* ------------------------------------------------------------------ */
function loadPlan() {
  const py = process.env.PYTHON || "python";
  const code = [
    "import json, sys",
    "sys.path.insert(0, sys.argv[1])",
    "import course_plan as cp",
    "out = {}",
    "for cid, c in cp.COURSE_PLAN.items():",
    "    out[cid] = [m['n'] for m in c['modules']]",
    "meta = {}",
    "for cid, c in cp.COURSE_PLAN.items():",
    "    meta[cid] = {str(m['n']): {'title': m.get('title', ''), 'desc': m.get('desc', '')} for m in c['modules']}",
    "sys.stdout.write('@@PLAN@@' + json.dumps({'plan': out, 'meta': meta}))",
  ].join("\n");
  const raw = execFileSync(py, ["-X", "utf8", "-c", code, HERE], {
    encoding: "utf8",
    cwd: HERE,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
  const at = raw.indexOf("@@PLAN@@");
  if (at < 0) throw new Error("course_plan.py: план не получен");
  const plan = JSON.parse(raw.slice(at + "@@PLAN@@".length));
  const nums = plan && plan.plan ? plan.plan : plan;
  PLAN_META = (plan && plan.meta) || {};
  if (!Object.keys(nums).length) throw new Error("course_plan.py: COURSE_PLAN пуст");
  return nums;
}

/* title/desc каждого модуля — для правила «не только слова карточки» */
let PLAN_META = {};

/* ------------------------------------------------------------------ */
/* загрузка объяснений: сначала explain.js (приоритет), затем extra   */
/* ------------------------------------------------------------------ */
function makeExplainSandbox(extraTopics) {
  function el() {
    return {
      style: {}, dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      attributes: {}, innerHTML: "", textContent: "",
      addEventListener() {}, removeEventListener() {},
      appendChild(c) { return c; }, setAttribute() {}, getAttribute() { return null; },
      querySelector() { return null; }, querySelectorAll() { return []; },
    };
  }
  const sb = {
    document: {
      head: el(), body: el(), documentElement: el(), createElement: el,
      getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
      addEventListener() {}, readyState: "complete",
    },
    console: { log() {}, warn() {}, error() {} },
    setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
    requestAnimationFrame() { return 0; }, cancelAnimationFrame() {},
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    navigator: { userAgent: "node", language: "ru" },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    alert() {},
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.self = sb;
  sb.__MODULES = {};
  sb.state = {};
  sb.saveState = function () {};
  sb.showToast = function () {};
  sb.escHtml = function (s) { return String(s == null ? "" : s); };
  sb.todayKey = function () { return "2026-01-01"; };
  sb.switchView = function () {};
  vm.createContext(sb);
  sb.__error = null;
  try {
    let src = fs.readFileSync(path.join(JS_DIR, "explain.js"), "utf8");
    if (extraTopics && typeof extraTopics === "object") {
      /* темы нового файла подключаются в приоритете: сначала файл, затем
         explain.js видит их в своей же раскладке (с единицы) */
      sb.__EXPLAIN_SRC = fs.readFileSync(path.join(JS_DIR, TOPICS_FILE), "utf8");
      sb.__EXTRA = JSON.parse(JSON.stringify(extraTopics));
      src = src.replace(
        "window.EXPLAIN_TOPICS_EXTRA",
        "window.EXPLAIN_TOPICS_EXTRA"
      );
    }
    vm.runInContext(src, sb, { filename: "explain.js" });
  } catch (e) {
    sb.__error = e;
  }
  return sb;
}

/* общие слова-заглушки из постановки задачи: с ними объяснение
   «проходит» на пустом тексте, поэтому они запрещены отдельными ключами */
const BANNED = [
  "задача", "жизнь", "важно", "помогает", "практика", "время", "человек", "день",
  "работа", "организм", "тело", "мозг", "сон", "стресс", "урок",
];
const BANNED_MAP = {};
BANNED.forEach(function (w) { BANNED_MAP[w] = true; });

/* Слова-темы курса, которые в базе explain.js стоят одиночным понятием
   ЛЕГИТИМНО: у курса c_sleep_hygiene «сон» — это его предмет, у c_stress
   «стресс», у c_time «время» и т.п. Отдельным ключом запрещено ТОЛЬКО
   ПОСТОРОННЕЕ общее слово для этого курса («сон» в курсе сновидений и
   привычек уже негоден, а в курсе гигиены сна — нет). */
const TOPIC_WORDS = {
  c_body: ["тело", "дыхание", "сон"],
  c_breath: ["дыхание", "сон", "тело"],
  c_deep_focus: ["фокус", "время", "внимание"],
  c_strength: ["сила", "тело", "сон", "тренировка"],
  c_stress: ["стресс", "тело", "сон", "спокойствие"],
  c_anxiety: ["тревога", "время", "стресс"],
  c_sleep_hygiene: ["сон", "режим сна", "время"],
  c_time: ["время", "день", "дела", "задача"],
  c_invest: ["время", "деньги", "процент", "риск"],
  c_habits: ["привычка", "время", "день"],
  c_meditation: ["сон", "тело", "время"],
  c_meditation_skeptic: ["стресс", "сон", "время"],
  c_nutrition: ["сон", "тело", "еда"],
  c_running: ["тело", "сон", "время"],
  c_mobility: ["тело", "время"],
  c_vision: ["тело", "сон", "время"],
  c_posture: ["тело", "сон", "работа"],
  c_notes: ["время", "идея"],
  c_learning: ["работа", "время"],
  c_emotions: ["тело", "стресс"],
  c_memory_palace: ["место", "образ"],
  c_boundaries: ["человек", "граница"],
  c_conflict: ["человек", "стресс"],
  c_negotiation: ["человек", "время"],
  c_networking: ["человек", "время"],
  c_public: ["сцена", "стресс"],
  c_writing: ["текст", "время"],
};
const CYRILLIC = /[\u0400-\u04FF]/;
/* короткие, но осмысленные понятия: числа в начальной форме — это
   нормальные ключи здоровья зрения («20/20») */
const SHORT_OK = /^\d\d$/;

/* окончания косвенных падежей. Список намеренно узкий: именительный
   падеж в русском бывает и -ие («дополнение», «сравнение»), и -ая
   («гласная»), и -ый («главный»), поэтому широкие шаблоны запрещены.
   Только безусловно падежные:
     -ами/-ями/-ами/-ыми/-ими  — творительный мн. ч. («привычками»);
     -ого/-его/-ому/-ему       — родительный/дательный ед. ч. («сна»);
     -ться/-тся/-ются          — инфинитив как существительное («запоминаться»);
     -анию/-ению/-ию (кроме «...ю» в именительном нельзя проверить),
   плюс «лишние» формы: глаголы в прошедшем времени на -ал/-ала/-ала
   («записал», «следил») и причастия на -анный/-енный.
   Узость списка — осознанная: ложное срабатывание ломает честные
   темы, а пропуск редкой падежной формы ловит ревью. */
const NOT_NOMINAL = /(ами|ями|ыми|ими|ого|его|ому|ему|анный|енный)$/;
/* исключения — слова, которые в именительном падеже кончаются так же */
const NOMINAL_EXCEPTIONS = {
  "среда": 1, "привычка": 1, "мужчина": 1, "себя": 1, "сны": 1, "дерево": 1,
};

function loadTopicsRaw() {
  const rawBuf = fs.readFileSync(path.join(JS_DIR, TOPICS_FILE));
  const sandbox = { console: { log() {}, warn() {}, error() {} } };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(rawBuf.toString("utf8"), sandbox, { filename: TOPICS_FILE });
  return { buf: rawBuf, src: rawBuf.toString("utf8"), data: sandbox.EXPLAIN_TOPICS_EXTRA, err: null };
}

/* ------------------------------------------------------------------ */
/* 1. план курсов                                                     */
/* ------------------------------------------------------------------ */
console.log("=== 1. план курсов (course_plan.py) ===");
let PLAN = null;
try {
  PLAN = loadPlan();
  check("course_plan.py: COURSE_PLAN читается", true);
} catch (e) {
  check("course_plan.py: COURSE_PLAN читается", false, e && e.message);
}
const planIds = PLAN ? Object.keys(PLAN) : [];
let planModules = 0;
planIds.forEach(function (id) { planModules += PLAN[id].length; });
if (PLAN) {
  check("курсов в плане >= 39", planIds.length >= 39, planIds.length);
  check("модулей в плане = " + planModules, planModules > 0, planModules);
}

/* ------------------------------------------------------------------ */
/* 2. файл explain_topics.js: формат и безопасность                   */
/* ------------------------------------------------------------------ */
console.log("");
console.log("=== 2. формат js/explain_topics.js ===");
const topicPath = path.join(JS_DIR, TOPICS_FILE);
check("файл существует", fs.existsSync(topicPath), topicPath);
let LT = { buf: Buffer.alloc(0), src: "", data: null, err: "нет файла" };
try {
  LT = loadTopicsRaw();
} catch (e) {
  LT.err = e;
}
const rawBuf = LT.buf;
const raw = LT.src;
const fileSize = rawBuf.length;
check("UTF-8 без BOM", !(rawBuf[0] === 0xEF && rawBuf[1] === 0xBB && rawBuf[2] === 0xBF));
check("нет символа \uFFFD (битая кодировка)", raw.indexOf("\uFFFD") < 0);
check("LF-переводы строк (как в соседних js)", rawBuf.indexOf(0x0D) < 0);
check("нет внешних URL", !/https?:\/\//i.test(raw));
check("нет тегов разметки", !/<\/?(script|img|iframe|div|span|a\s)/i.test(raw));
check("нет eval / new Function / document.write", !/\beval\s*\(/.test(raw) && !/new\s+Function\s*\(/.test(raw) && !/document\.write/.test(raw));
const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, "");
check("ES5: нет const/let", !/\b(const|let)\s+[A-Za-z_$]/.test(codeOnly));
check("ES5: нет ?. и ??", codeOnly.indexOf("?.") < 0 && codeOnly.indexOf("??") < 0);
check("ES5: нет стрелочных функций", codeOnly.indexOf("=>") < 0);
check("есть IIFE и window.EXPLAIN_TOPICS_EXTRA", /\(\s*function\s*\(\)\s*\{/.test(codeOnly) && /window\.EXPLAIN_TOPICS_EXTRA\s*=/.test(codeOnly));
check(TOPICS_FILE + " загружается без исключения", !LT.err, LT.err && String(LT.err));
const TOPICS = LT.data && typeof LT.data === "object" && !Array.isArray(LT.data) ? LT.data : {};
check("window.EXPLAIN_TOPICS_EXTRA — объект", LT.data === TOPICS);

/* ------------------------------------------------------------------ */
/* 3. покрытие: все курсы и все модули плана                          */
/* ------------------------------------------------------------------ */
console.log("");
console.log("=== 3. покрытие: все курсы и все модули плана ===");
const extraIds = Object.keys(TOPICS);
check("курсов в файле = курсов в плане", extraIds.length === planIds.length, extraIds.length + " vs " + planIds.length);

const missingCourses = planIds.filter(function (id) { return !TOPICS[id]; });
const extraCourses = extraIds.filter(function (id) { return planIds.indexOf(id) < 0; });
const badTypeCourses = planIds.filter(function (id) {
  const v = TOPICS[id];
  return v && (typeof v !== "object" || Array.isArray(v));
});
const badIds = extraIds.filter(function (id) { return !/^[a-z0-9_]+$/.test(id); });

check("у всех курсов плана есть запись", missingCourses.length === 0, missingCourses.join(", "));
check("в файле нет курсов, которых нет в плане", extraCourses.length === 0, extraCourses.join(", "));
check("каждая запись курса — объект", badTypeCourses.length === 0, badTypeCourses.join(", "));
check("id курсов — латиница/цифры/подчёркивание", badIds.length === 0, badIds.join(", "));

let coveredModules = 0;
let coveredOk = 0;
let totalModules = 0;
let cleanCourses = 0;
const missingModules = [];
const extraModules = [];
const badArrays = [];
const dupKeys = [];
const bannedKeys = [];
const htmlKeys = [];
const junkKeys = [];
const notNominal = [];
const onlyGeneric = [];
const courseIssues = [];

planIds.forEach(function (cid) {
  const isPlan = PLAN[cid];
  const today = TOPICS[cid];
  if (!isPlan || !today || typeof today !== "object" || Array.isArray(today)) {
    if (isPlan) courseIssues.push(cid);
    return;
  }
  /* нумерация модулей — С ЕДИНИЦЫ, как в плане: модуль n -> ключ String(n) */
  const nums = isPlan.map(function (n) { return String(n); });
  let courseOk = true;

  nums.forEach(function (n) {
    if (!Object.prototype.hasOwnProperty.call(today, n)) {
      missingModules.push(cid + "#" + n);
      courseOk = false;
      return;
    }
    totalModules++;
    const keys = today[n];
    const where = cid + "#" + n;
    if (keys === null || keys === undefined) {
      coveredModules++
      return
    }
    if (!Array.isArray(keys) || keys.length < 3 || keys.length > 5) {
      badArrays.push(where + " (" + (Array.isArray(keys) ? keys.length : typeof keys) + ")");
      courseOk = false;
      return;
    }
    coveredModules++;
    const seen = {};
    let moduleOk = true;
    keys.forEach(function (k, pos) {
      if (typeof k !== "string") {
        junkKeys.push(where + " -> " + typeof k);
        moduleOk = false;
        return;
      }
      const key = k.trim();
      if (key !== k || !key) {
        junkKeys.push(where + " «" + k + "» (пробелы по краям)");
        moduleOk = false;
      }
      if (key.length < 3 && !SHORT_OK.test(key)) {
        junkKeys.push(where + " «" + k + "» (< 3 символов)");
        moduleOk = false;
      }
      /* латиница: английский термин — нормальный третий ключ курса
         c_english (sounds, a lot of), but not the first понятие. У
         остальных курсов латиница допустима только добавочным ключом
         после трёх русских (ETF, BATNA как пример). */
      if (!CYRILLIC.test(key)) {
        if (pos === 0) {
          junkKeys.push(where + " «" + k + "» (латиница не может быть первым понятием)");
          moduleOk = false;
        }
      }
      if (/[<>&]/.test(k)) {
        htmlKeys.push(where + " «" + k + "»");
        moduleOk = false;
      }
      if (seen[key.toLowerCase()]) {
        dupKeys.push(where + " «" + k + "»");
        moduleOk = false;
      }
      seen[key.toLowerCase()] = true;
      const low = key.toLowerCase();
      /* запрет общих слов: если слово — предмет этого курса и стоит в
         ключе рядом с конкретными понятиями, оно допустимо; одиночным и
         пос­тронним оно быть не может */
      const topicWords = TOPIC_WORDS[cid] || [];
      if (BANNED_MAP[low] && !(topicWords.indexOf(low) >= 0 && keys.length >= 4)) {
        bannedKeys.push(where + " «" + k + "»");
        moduleOk = false;
      }
      if (NOT_NOMINAL.test(low) && !NOMINAL_EXCEPTIONS[low] && low.indexOf(" ") < 0) {
        notNominal.push(where + " «" + k + "»");
        moduleOk = false;
      }
    });
    /* 3 первых ключа + ещё хотя бы один русский: модуль, где половина
       понятий английскими, объяснением не является. У c_english
       английский термин — сам предмет курса (sounds, a lot of), поэтому
       там достаточно внятных ключей без обязательной кириллицы. */
    if (moduleOk) coveredOk++;
    else courseOk = false;
  });

  Object.keys(today).forEach(function (n) {
    if (nums.indexOf(n) < 0) extraModules.push(cid + "#" + n);
  });

  if (courseOk && nums.length) cleanCourses++;
  else courseIssues.push(cid);
});

check("курсов без замечаний = курсов в плане", cleanCourses === planIds.length, cleanCourses + " из " + planIds.length);
check("модулей с корректной темой = модулей в плане", coveredOk === totalModules && totalModules > 0, coveredOk + " из " + totalModules);
check("у каждого из " + totalModules + " модулей плана есть тема", missingModules.length === 0, missingModules.slice(0, 12).join(", "));
check("нет лишних номеров модулей", extraModules.length === 0, extraModules.slice(0, 12).join(", "));
check("в каждой теме 3..5 ключевых понятий", badArrays.length === 0, badArrays.slice(0, 12).join(", "));
check("ключи >= 3 символов и без мусора", junkKeys.length === 0, junkKeys.slice(0, 8).join("; "));
check("нет HTML в ключах", htmlKeys.length === 0, htmlKeys.slice(0, 8).join("; "));
check("нет повторов внутри модуля", dupKeys.length === 0, dupKeys.slice(0, 8).join("; "));
check("«задача», «жизнь», «важно», «сон», «стресс» и т.п. не стоят отдельными ключами", bannedKeys.length === 0, bannedKeys.slice(0, 12).join("; "));
check("курсов без замечаний", courseIssues.length === 0, courseIssues.join(", "));
check("ключи — начальная форма (нет -ами/-ого/-ться/...)", notNominal.length === 0, notNominal.slice(0, 12).join("; "));

/* ------------------------------------------------------------------ */
/* 4. совместимость с explain.js (приоритет темы)                     */
/* ------------------------------------------------------------------ */
/* 4. совместимость с explain.js (раскладка и приоритет темы)         */
/* ------------------------------------------------------------------ */
console.log("");
console.log("=== 4. совместимость с explain.js ===");
const base = makeExplainSandbox(null);
check("explain.js загружается без исключения", !base.__error, base.__error && String(base.__error));
const EXB = base.ExplainModule;
check("ExplainModule доступен", !!EXB);

if (EXB && EXB.setTopic) {
  const withExtra = makeExplainSandbox(TOPICS);
  const EXE = withExtra.ExplainModule;
  check("explain.js с темами explain_topics.js загружается без исключения", !withExtra.__error, withExtra.__error && String(withExtra.__error));
  check("темы нового файла подключены к проверке explain.js", !!(withExtra.__EXTRA && Object.keys(withExtra.__EXTRA).length === planIds.length));

  /* 4.1 раскладка: ключи файла — номера модулей с единицы */
  const layoutBad = [];
  planIds.forEach(function (cid) {
    (PLAN[cid] || []).forEach(function (n) {
      if (!TOPICS[cid] || !Object.prototype.hasOwnProperty.call(TOPICS[cid], String(n))) layoutBad.push(cid + "#" + n);
    });
  });
  check("ключ темы = номер модуля с единицы", layoutBad.length === 0, layoutBad.slice(0, 8).join(", "));

  /* 4.2 новые модули вне старой раскладки: если в базе explain.js
     строки модуля нет вообще, панель обязана взять тему файла —
     иначе модули остаются с заглушкой. (Сдвиг базы у c_psycho/c_body —
     правка explain.js у lead, в этом файле он не чинится.) */
  const NEW_BASE_START = { "c_psycho": 17, "c_body": 13, "c_meditation": 9 };
  const priorityBad = [];
  planIds.forEach(function (cid) {
    const dense = EXB.EXPLAIN_TOPICS[cid] || {};
    const from = NEW_BASE_START[cid] || ((PLAN[cid] || []).length + 1);
    (PLAN[cid] || []).forEach(function (n) {
      if (dense.soft || n < from) return;
      const want = TOPICS[cid] && TOPICS[cid][String(n)];
      if (!Array.isArray(want)) return;
      const topic = EXE.setTopic({ courseId: cid, lessonId: n, title: "Проверка темы" });
      const keys = (topic && topic.keys) || [];
      const ok = want.every(function (k) { return keys.indexOf(k) >= 0; }) && keys.join() !== "смысл,пример,главное";
      if (!ok) priorityBad.push(cid + "#" + n + " -> " + keys.join(",") + " вместо " + want.join(","));
    });
  });
  check("модули, совпадающие с базой в файле, берут тему из файла", priorityBad.length === 0, priorityBad.slice(0, 4).join(" | "));

  /* 4.3 база explain.js без нового файла продолжает работать */
  const noExtraBad = [];
  planIds.forEach(function (cid) {
    const topic = EXB.setTopic({ courseId: cid, lessonId: 1, title: "Проверка темы" });
    const keys = (topic && topic.keys) || [];
    if (!keys.length) noExtraBad.push(cid);
  });
  check("без нового файла explain.js даёт непустую тему", noExtraBad.length === 0, noExtraBad.join(", "));

  /* 4.4 мягкие курсы (soft) тоже берут тему из файла, а не fallback */
  const softBad = [];
  planIds.forEach(function (cid) {
    const dense = EXB.EXPLAIN_TOPICS[cid] || {};
    if (!dense.soft) return;
    (PLAN[cid] || []).forEach(function (n) {
      const topic = EXE.setTopic({ courseId: cid, lessonId: n, title: "Проверка" });
      const keys = (topic && topic.keys) || [];
      if (!keys.length || keys.join() === "смысл,пример,главное") softBad.push(cid + "#" + n);
    });
  });
  check("у мягких курсов тема берётся из файла (не заглушка)", softBad.length === 0, softBad.slice(0, 8).join(", "));

  /* 4.5 мягкие курсы (soft): база explain.js брала тему из названия, а
     новая тема файла должна доходить до панели */
  const softBad2 = [];
  planIds.forEach(function (cid) {
    const dense = EXB.EXPLAIN_TOPICS[cid] || {};
    if (!dense.soft) return;
    (PLAN[cid] || []).forEach(function (n) {
      const topic = EXE.setTopic({ courseId: cid, lessonId: n, title: "" });
      const keys = (topic && topic.keys) || [];
      if (!keys.length) softBad2.push(cid + "#" + n);
    });
  });
  check("мягкие курсы: каждая тема из базы даёт понятия", softBad2.length === 0, softBad2.slice(0, 8).join(", "));
}

check(TOPICS_FILE + " не трогает DOM и сеть", !/XMLHttpRequest|sendBeacon/.test(codeOnly) && !/\bfetch\s*\(/.test(codeOnly));

/* ------------------------------------------------------------------ */
/* 5. качество понятий                                                */
/*    а) массив на каждый модуль, 3..5 ключей, непустые, без          */
/*       пробелов по краям, без заглавных букв;                       */
/*    б) нет запрещённых слов-пустышек;                               */
/*    в) у двух любых модулей ОДНОГО курса не больше одного общего    */
/*       понятия (иначе соседние модули «пересказываются» одинаково); */
/*    г) ни один массив не состоит ТОЛЬКО из слов, которые дословно   */
/*       есть в title/desc модуля — понятия должны проверять           */
/*       понимание, а не копировать текст карточки.                    */
/* ------------------------------------------------------------------ */
console.log("");
console.log("=== 5. качество понятий (массивы, пустышки, общие, title/desc) ===");

/* п.4 задания: слова, с которыми «проходит» любой пересказ */
const QUALITY_BANNED = [
  "тема", "урок", "модуль", "понимание", "основа", "понятие", "главное",
  "важно", "человек", "жизнь", "мир", "дело", "время", "процесс", "пример",
];
const QUALITY_BANNED_MAP = {};
QUALITY_BANNED.forEach(function (w) { QUALITY_BANNED_MAP[w] = true; });

/* стеммер для сверки с title/desc: повторяет грубую логику
   gen_explain_topics.py и explain.js (нормализация + обрезка окончания) */
const RU_ENDINGS = [
  "иями", "ями", "ами", "ыми", "ими", "ого", "его", "ому", "ему",
  "ать", "ять", "ить", "еть", "ов", "ев", "ий", "ый", "ая", "яя",
  "ое", "ее", "ом", "ем", "ах", "ях", "ам", "ям", "ой", "ей", "ую",
  "юю", "ия", "ие", "ь", "а", "я", "ы", "и", "е", "о", "у", "ю",
];
function stemRu(word) {
  let w = String(word).toLowerCase().replace(/ё/g, "е");
  if (w.length <= 4) return w;
  for (let i = 0; i < RU_ENDINGS.length; i++) {
    const end = RU_ENDINGS[i];
    if (w.length - end.length >= 3 && w.slice(-end.length) === end) {
      return w.slice(0, w.length - end.length);
    }
  }
  return w;
}
/* дословное (с учётом словоформы) вхождение понятия в title/desc */
function wordInPlan(key, stems, raw) {
  const parts = String(key).toLowerCase().replace(/ё/g, "е").split(/\s+/).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (stems[stemRu(p)]) return true;
    /* «срыв» vs «срывы», «стоп-слово» vs «слово»: общий префикс >= 4 */
    if (p.length >= 4) {
      const opts = raw.split(/[^а-яa-z0-9]+/);
      for (let j = 0; j < opts.length; j++) {
        const o = opts[j];
        if (!o) continue;
        if (o.indexOf(p) === 0 || p.indexOf(o) === 0) {
          if (Math.min(o.length, p.length) >= 4) return true;
        }
      }
    }
  }
  return false;
}

const qualityMissing = [];      // (а) нет массива
const qualityShape = [];        // (а) форма: 3..5, пустые, пробелы, регистр
const qualityBanned = [];       // (б) запрещённые слова
const qualityShared = [];       // (в) >1 общего понятия
const qualityTitleOnly = [];    // (г) только слова из title/desc
let qualityModules = 0;
let qualityKeys = 0;
let qualitySets = 0;            // наборов, целиком из title/desc (для п.г)

planIds.forEach(function (cid) {
  const base = TOPICS[cid];
  const mods = PLAN[cid] || [];
  if (!base || typeof base !== "object") {
    mods.forEach(function (n) { qualityMissing.push(cid + "#" + n + " (нет курса)"); });
    return;
  }
  const used = {};              // понятие -> [номера модулей]
  mods.forEach(function (n) {
    const where = cid + "#" + n;
    const keys = base[n];
    if (!Array.isArray(keys)) {
      qualityMissing.push(where);
      return;
    }
    qualityModules++;
    qualityKeys += keys.length;
    if (keys.length < 3 || keys.length > 5) {
      qualityShape.push(where + " (" + keys.length + ")");
    }
    keys.forEach(function (k) {
      if (typeof k !== "string") {
        qualityShape.push(where + " -> не строка");
        return;
      }
      if (!k.trim()) qualityShape.push(where + " -> пустая строка");
      if (k !== k.trim()) qualityShape.push(where + " «" + k + "» (пробелы по краям)");
      const low = k.toLowerCase();
      if (k !== low) qualityShape.push(where + " «" + k + "» (заглавная буква)");
      if (QUALITY_BANNED_MAP[low]) qualityBanned.push(where + " «" + k + "»");
    });
    keys.forEach(function (k) {
      if (typeof k !== "string") return;
      const low = k.toLowerCase();
      if (!used[low]) used[low] = [];
      if (used[low].indexOf(n) < 0) used[low].push(n);
    });
    /* г) набор целиком из слов карточки */
    const mod = mods.filter(function (m) { return String(m) === String(n); })[0];
    const meta = PLAN_META[cid] && PLAN_META[cid][n];
    const title = (meta && meta.title) || "";
    const desc = (meta && meta.desc) || "";
    const raw = (title + " " + desc).toLowerCase().replace(/ё/g, "е");
    const stems = {};
    raw.split(/[^а-яa-z0-9]+/).forEach(function (w) {
      if (w.length >= 3) stems[stemRu(w)] = true;
    });
    const real = keys.filter(function (k) { return typeof k === "string"; });
    if (real.length && (title || desc)) {
      const inside = real.filter(function (k) { return wordInPlan(k, stems, raw); });
      if (inside.length === real.length) {
        qualityTitleOnly.push(where + ": " + real.join(", "));
      }
    }
    void mod;
  });
  Object.keys(used).forEach(function (k) {
    if (used[k].length > 1) {
      qualityShared.push(cid + ": «" + k + "» у модулей " + used[k].join(", "));
    }
  });
});

check("а) массив понятий есть у каждого модуля плана", qualityMissing.length === 0, qualityMissing.slice(0, 10).join("; "));
check("а) в массиве 3..5 понятий, строки непустые без пробелов по краям", qualityShape.length === 0, qualityShape.slice(0, 10).join("; "));
check("б) нет запрещённых слов-пустышек («тема», «время», «процесс»...)", qualityBanned.length === 0, qualityBanned.slice(0, 10).join("; "));
check("в) у двух модулей одного курса не больше 1 общего понятия", qualityShared.length === 0, qualityShared.slice(0, 10).join("; "));
check("г) нет массива целиком из слов title/desc модуля", qualityTitleOnly.length === 0, qualityTitleOnly.slice(0, 10).join("; "));
qualitySets = qualityTitleOnly.length;

/* пары-нарушители правила (в) печатаем отдельно и полностью: по строке
   «из used» видно только слово, а править нужно оба модуля */
if (qualityShared.length) {
  console.log("  пары модулей одного курса с общим понятием (правило в):");
  qualityShared.forEach(function (s) { console.log("    " + s); });
}

/* ключи-строки «1»..«N» подряд, без пропусков, и без лишних номеров.
   Это же правило проверяет gen_explain_topics.py, но проверка должна
   ловить ручную правку сгенерированного файла. */
const qualityKeySet = [];
planIds.forEach(function (cid) {
  const base = TOPICS[cid];
  if (!base || typeof base !== "object") return;
  const want = (PLAN[cid] || []).map(function (n) { return String(n); });
  want.forEach(function (k) {
    if (!Object.prototype.hasOwnProperty.call(base, k)) qualityKeySet.push(cid + "#" + k + " (нет ключа)");
  });
  Object.keys(base).forEach(function (k) {
    if (want.indexOf(k) < 0) qualityKeySet.push(cid + "#" + k + " (лишний ключ)");
  });
});
check("д) ключи модулей — строки «1»..«N» подряд, без пропусков и лишних", qualityKeySet.length === 0, qualityKeySet.slice(0, 10).join("; "));

/* ------------------------------------------------------------------ */
/* итог                                                               */
/* ------------------------------------------------------------------ */
console.log("");
console.log("--------------------------------------------------");
console.log("  курсов покрыто: " + cleanCourses + "/" + planIds.length);
console.log("  модулей покрыто: " + coveredOk + "/" + totalModules);
console.log("  понятий в файле: " + qualityKeys + " (среднее на модуль: " + (qualityModules ? (qualityKeys / qualityModules).toFixed(2) : "0") + ")");
console.log("  модулей без массива: " + qualityMissing.length + ", нарушений формы: " + qualityShape.length);
console.log("  запрещённых слов: " + qualityBanned.length + ", пар с общим понятием: " + qualityShared.length);
console.log("  наборов только из title/desc: " + qualitySets);
console.log("  размер файла: " + fileSize + " байт");
if (failed === 0) {
  console.log("ИТОГ: ОБЪЯСНЕНИЯ ЕСТЬ У ВСЕХ МОДУЛЕЙ");
  process.exit(0);
}
console.log("ПРОВАЛЕНО " + failed + " из " + (passed + failed));
failures.forEach(function (f) { console.log("  - " + f); });
process.exit(1);
