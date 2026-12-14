/* ==========================================================================
   Synapse Motion — плавные переходы экранов и каскад карточек
   --------------------------------------------------------------------------
   Глобальный объект: window.SynapseMotion

   Что делает:
     • Следит за классом .active у .view (MutationObserver на class) — логика
       switchView() в index.html не меняется.
     • При активации экрана:
         – общий вход: fade + translateY(8px), 240 мс (для #view-home и
           fixed-экранов вроде графа — только мягкий fade, без transform);
         – каскад прямых дочерних карточек: stagger 50 мс, максимум 8 штук,
           fade + translateY(8px), 280 мс.
       #view-home из каскада исключён: главную анимирует js/ui_home.js,
       двойной анимации нет.
     • Абсолютные/fixed/sticky-слои, элементы с собственной transform/opacity
       и панели с fixed-потомками не трогаем transform'ом (док навигации и
       FAB остаются на месте).
     • prefers-reduced-motion: классы анимаций не добавляются; при смене
       настройки на лету всё текущее движение снимается.
     • Класс motion-ready на <html> ставится только после инициализации JS:
       без скрипта контент виден и ничего не спрятано.

   API:
     play(viewOrId, opts?) — вручную проиграть вход экрана (отладка/интеграция)
     init()                — идемпотентная инициализация (вызывается сама)
     refresh()             — пересканировать .view (если появились новые)
     isReduced()           — активен ли prefers-reduced-motion
     cleanup(view)         — снять motion-классы с экрана
     constants / classes   — тайминги, лимиты и имена классов

   Классы, которые выставляет модуль (только на время жизни активного экрана):
     .motion-view-enter        — на .view: fade + translateY(8px)
     .motion-view-enter-fade   — на .view: только fade (главная/fixed)
     .motion-cascade           — на .view: включён каскад
     .motion-stagger           — на прямых детях: карточка с задержкой
     --motion-i                — индекс карточки в каскаде (0..7)
     .motion-measure           — короткий служебный класс на время замера
                                 (на один кадр, до отрисовки)
   ========================================================================== */
(function () {
  "use strict";

  if (typeof window === "undefined" || typeof document === "undefined") return;

  var NS = "SynapseMotion";
  var VERSION = "1.0.0";

  try {
    var existing = window[NS];
    if (existing && existing.__installed) return;
  } catch (e0) {}

  /* ------------------------------- константы ------------------------------ */

  var VIEW_CLASS = "motion-view-enter";
  var FADE_CLASS = "motion-view-enter-fade";
  var CASCADE_CLASS = "motion-cascade";
  var STAGGER_CLASS = "motion-stagger";
  var MEASURE_CLASS = "motion-measure";
  var STAGGER_VAR = "--motion-i";
  var READY_CLASS = "motion-ready";
  var REDUCED_CLASS = "motion-reduced";
  var HOME_ID = "view-home";
  /* Полноэкранный «Граф мыслей»: его CSS (position:fixed) подключается модулем
     графа лениво, при первом открытии, поэтому на первом входе computed-стиль
     ещё static — определяем fixed-экран по id, чтобы не ставить transform. */
  var GRAPH_ID = "view-graph";

  var CASCADE_MAX = 8;          /* максимум карточек в каскаде */
  var STAGGER_MS = 50;          /* шаг каскада 40–60 мс */
  var VIEW_MS = 240;            /* общий вход экрана */
  var FADE_MS = 200;            /* fade для главной/fixed-экранов */
  var CARD_MS = 280;            /* вход карточки */
  var REPLAY_GUARD_MS = 180;    /* защита от повторного запуска на свои же мутации */

  var SKIP_TAGS = {
    SCRIPT: 1, STYLE: 1, LINK: 1, TEMPLATE: 1, BR: 1, HR: 1, META: 1, NOSCRIPT: 1
  };

  /* ------------------------------- состояние ------------------------------ */

  var started = false;
  var observer = null;
  var reduced = false;
  var reduceMq = null;
  var lastPlayedView = null;
  var lastPlayedAt = -10000;
  var observedCount = 0;

  /* -------------------------------- утилиты ------------------------------- */

  function nowMs() {
    try {
      if (window.performance && typeof window.performance.now === "function") {
        return window.performance.now();
      }
    } catch (e) {}
    return new Date().getTime();
  }

  function computed(el) {
    try {
      if (el && typeof window.getComputedStyle === "function") {
        return window.getComputedStyle(el);
      }
    } catch (e) {}
    return null;
  }

  function readReduced() {
    try {
      if (!reduceMq && typeof window.matchMedia === "function") {
        reduceMq = window.matchMedia("(prefers-reduced-motion: reduce)");
      }
      reduced = !!(reduceMq && reduceMq.matches);
    } catch (e) {
      reduced = false;
    }
    return reduced;
  }

  function setReducedClass(on) {
    try {
      var root = document.documentElement;
      if (!root || !root.classList) return;
      if (on) root.classList.add(REDUCED_CLASS);
      else root.classList.remove(REDUCED_CLASS);
    } catch (e) {}
  }

  function onReducedChange() {
    readReduced();
    setReducedClass(reduced);
    if (reduced) {
      /* Настройка сменилась на лету — снимаем всё, что могло анимироваться. */
      var list = [];
      try { list = document.querySelectorAll(".view"); } catch (e) { list = []; }
      for (var i = 0; i < list.length; i++) cleanupView(list[i]);
      lastPlayedView = null;
    }
  }

  function watchReduced() {
    if (!reduceMq) return;
    try {
      if (typeof reduceMq.addEventListener === "function") {
        reduceMq.addEventListener("change", onReducedChange);
      } else if (typeof reduceMq.addListener === "function") {
        reduceMq.addListener(onReducedChange);
      }
    } catch (e) {}
  }

  function isReduced() {
    return readReduced();
  }

  /* Есть ли в строке class токен "active" (для attributeOldValue). */
  function classHasActive(str) {
    if (!str) return false;
    try {
      return (" " + String(str).replace(/\s+/g, " ") + " ").indexOf(" active ") !== -1;
    } catch (e) {
      return false;
    }
  }

  /* ------------------------------- селекторы ------------------------------ */

  /* Как анимировать сам экран: fade — для главной и fixed-экранов, иначе enter. */
  function viewAnimKind(view) {
    try {
      if (view.id === HOME_ID || view.id === GRAPH_ID) return "fade";
      var cs = computed(view);
      if (cs && (cs.position === "fixed" || cs.position === "sticky")) return "fade";
    } catch (e) {}
    return "enter";
  }

  /*
   * Прямые дети экрана, которым можно дать каскад.
   * Вызывается, когда на view висит .motion-measure (animation:none на детях),
   * поэтому computed-стили отражают их собственное базовое состояние, а не
   * уже бегущую panelIn/cardIn.
   */
  function cascadeCandidates(view) {
    var out = [];
    try {
      if (!view || view.id === HOME_ID) return out;
      if (view.getAttribute && view.getAttribute("data-motion") === "off") return out;
      var kids = view.children;
      if (!kids || !kids.length) return out;
      for (var i = 0; i < kids.length && out.length < CASCADE_MAX; i++) {
        var el = kids[i];
        if (!el || el.nodeType !== 1) continue;
        var tag = el.tagName ? String(el.tagName).toUpperCase() : "";
        if (SKIP_TAGS[tag]) continue;
        if (el.hidden === true) continue;
        if (el.getAttribute && el.getAttribute("data-motion") === "off") continue;
        if (el.classList) {
          if (el.classList.contains("motion-no-cascade") ||
              el.classList.contains("bottom-dock") ||
              el.classList.contains("fab")) {
            continue;
          }
        }
        var cs = computed(el);
        if (cs) {
          if (cs.display === "none" || cs.visibility === "hidden") continue;
          /* absolute/fixed/sticky не двигаем: не создаём containing block
             и не задеваем фиксированные панели/оверлеи. */
          if (cs.position === "fixed" || cs.position === "absolute" || cs.position === "sticky") continue;
          /* не перетираем собственные transform/opacity элемента */
          if (cs.transform && cs.transform !== "none") continue;
          if (cs.opacity && cs.opacity !== "" && cs.opacity !== "1") continue;
        }
        try {
          /* пустые/схлопнутые обёртки не анимируем — они не видны */
          if (el.getBoundingClientRect && el.getBoundingClientRect().height < 1) continue;
        } catch (e) {}
        out.push(el);
      }
    } catch (e) {}
    return out;
  }

  /* ------------------------------ классы/сброс ---------------------------- */

  function clearChildren(view) {
    try {
      if (view && view.classList) view.classList.remove(CASCADE_CLASS);
      var kids = view && view.children;
      if (!kids) return;
      for (var i = 0; i < kids.length; i++) {
        var el = kids[i];
        if (el && el.classList && el.classList.contains(STAGGER_CLASS)) {
          el.classList.remove(STAGGER_CLASS);
          try { el.style.removeProperty(STAGGER_VAR); } catch (e) {}
        }
      }
    } catch (e) {}
  }

  function cleanupView(view) {
    if (!view || !view.classList) return false;
    try {
      view.classList.remove(VIEW_CLASS, FADE_CLASS, MEASURE_CLASS);
    } catch (e) {}
    clearChildren(view);
    return true;
  }

  /* ------------------------------ проигрывание ---------------------------- */

  /*
   * play(viewOrId, opts)
   *   opts.cascade === false — только вход экрана, без каскада
   *   opts.force === true    — не считать guard повторного запуска
   * Возвращает true, если анимация запущена (false — reduce/не .view/guard).
   */
  function play(view, opts) {
    try {
      if (typeof view === "string") view = document.getElementById(view);
      if (!view || view.nodeType !== 1 || !view.classList || !view.classList.contains("view")) return false;
      opts = opts || {};

      if (isReduced()) {
        cleanupView(view);
        return false;
      }

      var now = nowMs();
      if (!opts.force && lastPlayedView === view && (now - lastPlayedAt) < REPLAY_GUARD_MS) {
        return false;
      }
      lastPlayedView = view;
      lastPlayedAt = now;

      var kind = viewAnimKind(view);

      /* 1. Замеряем кандидатов каскада в «спокойном» состоянии: временно
            выключаем анимации детей, чтобы computed transform/opacity были
            базовыми, а не промежуточными от panelIn. */
      var kids = [];
      if (view.id !== HOME_ID && opts.cascade !== false) {
        try { view.classList.add(MEASURE_CLASS); } catch (e) {}
        kids = cascadeCandidates(view);
        try { view.classList.remove(MEASURE_CLASS); } catch (e) {}
      }

      /* 2. Снимаем прошлые motion-классы: так анимация корректно перезапускается
            при повторном входе на тот же экран. */
      try { view.classList.remove(VIEW_CLASS, FADE_CLASS); } catch (e) {}
      clearChildren(view);

      /* 3. Форсируем reflow, чтобы браузер гарантированно перезапустил keyframes. */
      try { void view.offsetWidth; } catch (e) {}

      /* 4. Вход экрана. */
      try {
        view.classList.add(kind === "fade" ? FADE_CLASS : VIEW_CLASS);
      } catch (e) {}

      /* 5. Каскад: только прямые дочерние карточки, только не для главной. */
      if (kids.length) {
        try { view.classList.add(CASCADE_CLASS); } catch (e) {}
        for (var i = 0; i < kids.length; i++) {
          var el = kids[i];
          try {
            el.style.setProperty(STAGGER_VAR, String(i));
            el.classList.add(STAGGER_CLASS);
          } catch (e) {}
        }
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  /* -------------------------- наблюдение за .view ------------------------- */

  function onActive(view) {
    var now = nowMs();
    if (lastPlayedView === view && (now - lastPlayedAt) < REPLAY_GUARD_MS) {
      return;
    }
    play(view);
  }

  function handleMutations(mutations) {
    if (!mutations || !mutations.length) return;
    for (var i = 0; i < mutations.length; i++) {
      var m = mutations[i];
      if (!m || m.type !== "attributes" || m.attributeName !== "class") continue;
      var view = m.target;
      if (!view || !view.classList || !view.classList.contains("view")) continue;

      /* Реагируем только на смену активности. Наши собственные классы
         (motion-view-enter, motion-measure, motion-cascade, motion-stagger)
         активность не меняют — благодаря oldValue они игнорируются,
         поэтому наблюдатель не зацикливается сам на себя. */
      var wasActive = classHasActive(m.oldValue);
      var isActiveNow = view.classList.contains("active");
      if (wasActive === isActiveNow) continue;

      if (isActiveNow) {
        onActive(view);
      } else {
        if (lastPlayedView === view) lastPlayedView = null;
        cleanupView(view);
      }
    }
  }

  function bindViews() {
    try {
      if (!observer && typeof window.MutationObserver === "function") {
        observer = new window.MutationObserver(handleMutations);
      }
    } catch (e) {
      observer = null;
    }
    var list = [];
    try { list = document.querySelectorAll(".view"); } catch (e) { list = []; }
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      if (!v || v.__synapseMotionBound) continue;
      v.__synapseMotionBound = true;
      observedCount++;
      if (observer) {
        try {
          observer.observe(v, {
            attributes: true,
            attributeFilter: ["class"],
            attributeOldValue: true
          });
        } catch (e) {}
      }
    }
    return observedCount;
  }

  function init() {
    if (started) return true;
    started = true;
    readReduced();
    watchReduced();
    try {
      var root = document.documentElement;
      if (root && root.classList) {
        /* Только после инициализации: без JS контент не прячем. */
        root.classList.add(READY_CLASS);
        if (reduced) root.classList.add(REDUCED_CLASS);
      }
    } catch (e) {}
    bindViews();
    return true;
  }

  /* ------------------------------- экспорт -------------------------------- */

  var api = {
    version: VERSION,
    __installed: true,
    init: init,
    play: play,
    refresh: function () {
      readReduced();
      return bindViews();
    },
    cleanup: cleanupView,
    isReduced: isReduced,
    constants: {
      VIEW_MS: VIEW_MS,
      FADE_MS: FADE_MS,
      CARD_MS: CARD_MS,
      STAGGER_MS: STAGGER_MS,
      CASCADE_MAX: CASCADE_MAX,
      REPLAY_GUARD_MS: REPLAY_GUARD_MS
    },
    classes: {
      ready: READY_CLASS,
      reduced: REDUCED_CLASS,
      viewEnter: VIEW_CLASS,
      viewFade: FADE_CLASS,
      cascade: CASCADE_CLASS,
      stagger: STAGGER_CLASS,
      staggerVar: STAGGER_VAR,
      measure: MEASURE_CLASS
    },
    homeId: HOME_ID
  };

  try {
    window[NS] = api;
  } catch (e) {}

  try {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
      init();
    }
  } catch (e) {
    try { init(); } catch (e2) {}
  }
})();
