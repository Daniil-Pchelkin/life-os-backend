/* ==========================================================================
   Synapse perf runtime (парный к css/perf.css).
   Подключать КАК МОЖНО РАНЬШЕ — в <head> после стилей, до feature-скриптов:
   только тогда мы успеваем обойти resize-слушатели окна. Всю работу с DOM
   скрипт откладывает до DOMContentLoaded, поэтому в <head> он безопасен.

   Что делает (и чего НЕ делает):
   1) html.syn-doc-hidden по visibilitychange → perf.css усыпляет все
      CSS-анимации, пока приложение свёрнуто.
   2) Автономный планировщик кадров для canvas-графа (js/graph.js):
      ограничивает частоту его requestAnimationFrame 60 к/с (на 120/144 Гц
      экранах это вдвое меньше работы), не меняя ни одного пикселя картинки;
      ставит его на паузу, когда канвас вне вьюпорта (IntersectionObserver)
      или документ скрыт; возобновляет, когда он снова видим.
      Остальные rAF-вызовы приложения не трогаются.
   3) resize/orientationchange окна склеиваются в один проход раз в ~85 мс
      (несколько слушателей и частые события не вызывают лавину reflow).
   4) Новые scroll-слушатели получают passive:true (чужие touch/wheel с
      preventDefault не переопределяются — их семантика сохранена).
   5) Всем <img> без атрибута decoding проставляет decoding="async"
      (включая динамически добавленные) — декодирование вне критического пути.

   Глобальных обёрток над canvas/context, сторонними библиотеками и rAF
   других модулей нет — только адресный планировщик для graph.js.
   ========================================================================== */
(function () {
  "use strict";

  var win = window;
  var doc = document;
  if (!win || !doc || win.__synPerfInstalled) return;
  win.__synPerfInstalled = true;

  var root = doc.documentElement;
  var perf = (win.performance && typeof win.performance.now === "function")
    ? win.performance
    : { now: function () { return Date.now(); } };

  var nativeRAF = typeof win.requestAnimationFrame === "function" ? win.requestAnimationFrame.bind(win) : null;
  var nativeCAF = typeof win.cancelAnimationFrame === "function" ? win.cancelAnimationFrame.bind(win) : null;
  var nativeAEL = (win.EventTarget && win.EventTarget.prototype.addEventListener)
    ? win.EventTarget.prototype.addEventListener
    : null;
  var nativeREL = (win.EventTarget && win.EventTarget.prototype.removeEventListener)
    ? win.EventTarget.prototype.removeEventListener
    : null;

  /* ------------------------------------------------------------------------
     1. Документ скрыт → CSS-анимации на паузе (класс на <html>).
     ------------------------------------------------------------------------ */
  function syncHidden() {
    try {
      if (doc.hidden) root.classList.add("syn-doc-hidden");
      else root.classList.remove("syn-doc-hidden");
    } catch (e) { /* no-op */ }
  }

  /* ------------------------------------------------------------------------
     2. Коалесцинг resize + passive scroll для НОВЫХ подписок.
     ------------------------------------------------------------------------ */
  var resizeRecords = [];
  var resizeTimer = 0;
  var resizeMap = (typeof WeakMap === "function") ? new WeakMap() : null;
  var RESIZE_SETTLE_MS = 85;

  function flushResize() {
    resizeTimer = 0;
    var list = resizeRecords;
    resizeRecords = [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      r.queued = false;
      try { r.fn.call(r.ctx, r.ev); } catch (e) {
        if (win.console && win.console.error) win.console.error(e);
      }
    }
  }
  function scheduleResizeFlush() {
    if (resizeTimer) return;
    resizeTimer = win.setTimeout(flushResize, RESIZE_SETTLE_MS);
  }
  function wrapResizeListener(listener) {
    if (resizeMap && resizeMap.has(listener)) return resizeMap.get(listener);
    var rec = { queued: false, fn: listener, ctx: null, ev: null };
    var wrapper = function (ev) {
      rec.ctx = this;
      rec.ev = ev;
      if (!rec.queued) {
        rec.queued = true;
        resizeRecords.push(rec);
        scheduleResizeFlush();
      }
    };
    if (resizeMap) resizeMap.set(listener, wrapper);
    return wrapper;
  }

  if (nativeAEL) {
    win.EventTarget.prototype.addEventListener = function (type, listener, options) {
      try {
        if ((type === "resize" || type === "orientationchange") &&
            this === win && typeof listener === "function") {
          return nativeAEL.call(this, type, wrapResizeListener(listener), options);
        }
        /* scroll-события некэнселябельны: passive им не вредит и снимает
           лишнюю блокировку потока прокрутки. */
        if (type === "scroll" && listener) {
          if (options === undefined || options === null) {
            options = { passive: true };
          } else if (typeof options === "boolean") {
            options = { capture: options, passive: true };
          } else if (typeof options === "object" && options.passive === undefined) {
            var o = {};
            for (var k in options) {
              if (Object.prototype.hasOwnProperty.call(options, k)) o[k] = options[k];
            }
            o.passive = true;
            options = o;
          }
        }
      } catch (e) { /* никогда не ломаем регистрацию из-за оптимизации */ }
      return nativeAEL.call(this, type, listener, options);
    };
    if (nativeREL) {
      win.EventTarget.prototype.removeEventListener = function (type, listener, options) {
        if ((type === "resize" || type === "orientationchange") &&
            this === win && typeof listener === "function" &&
            resizeMap && resizeMap.has(listener)) {
          return nativeREL.call(this, type, resizeMap.get(listener), options);
        }
        return nativeREL.call(this, type, listener, options);
      };
    }
  }

  /* ------------------------------------------------------------------------
     3. Планировщик кадров для canvas-графа (не более 60 к/с + пауза вне экрана).
        graph.js использует requestAnimationFrame(frame) и cancelAnimationFrame —
        для его вызовов мы возвращаем синтетический id из «высокого» диапазона,
        чтобы не пересечься с нативными id. Все остальные rAF — нативные.
     ------------------------------------------------------------------------ */
  var GRAPH_FRAME_MS = 1000 / 60;
  var graphPending = Object.create(null);
  var graphSeq = 4000000000;
  var graphTimer = 0;
  var graphRafHandle = 0;
  var graphLastStart = -1e9;
  var graphVisible = true;
  var graphObserved = false;

  function looksLikeGraphCaller() {
    var stack = "";
    try { stack = (new Error()).stack || ""; } catch (e) { stack = ""; }
    return stack.indexOf("graph.js") !== -1;
  }

  function scheduleGraph() {
    if (!nativeRAF || graphTimer || graphRafHandle) return;
    if (!graphVisible || doc.hidden) return;
    var since = perf.now() - graphLastStart;
    var wait = Math.max(0, GRAPH_FRAME_MS - since);
    graphTimer = win.setTimeout(function () {
      graphTimer = 0;
      if (!graphVisible || doc.hidden) return;
      graphRafHandle = nativeRAF(function (ts) {
        graphRafHandle = 0;
        runGraphFrame(ts);
      });
    }, wait);
  }

  function runGraphFrame(ts) {
    if (!graphVisible || doc.hidden) return;
    graphLastStart = perf.now();
    var keys = [];
    for (var k in graphPending) keys.push(k);
    for (var i = 0; i < keys.length; i++) {
      var id = keys[i];
      var cb = graphPending[id];
      delete graphPending[id];
      if (typeof cb === "function") {
        try { cb(ts); } catch (e) {
          if (win.console && win.console.error) win.console.error("syn-perf graph frame:", e);
        }
      }
    }
    scheduleGraph();
  }

  if (nativeRAF) {
    win.requestAnimationFrame = function (cb) {
      if (typeof cb !== "function") return nativeRAF(cb);
      if (looksLikeGraphCaller()) {
        graphSeq += 1;
        graphPending[graphSeq] = cb;
        scheduleGraph();
        return graphSeq;
      }
      return nativeRAF(cb);
    };
    win.cancelAnimationFrame = function (id) {
      if (graphPending[id]) {
        delete graphPending[id];
        return;
      }
      if (nativeCAF) nativeCAF(id);
    };
  }

  function initGraphObserver() {
    if (graphObserved) return;
    var canvas = null;
    try { canvas = doc.querySelector("#view-graph .gr-canvas") || doc.querySelector(".gr-canvas"); } catch (e) { canvas = null; }
    if (!canvas || !canvas.parentNode) return;
    graphObserved = true;
    if (typeof win.IntersectionObserver === "function") {
      var io = new win.IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          graphVisible = !!entries[i].isIntersecting;
        }
        if (graphVisible) scheduleGraph();
      }, { threshold: 0.01 });
      io.observe(canvas);
    }
  }

  /* ------------------------------------------------------------------------
     4. Асинхронное декодирование изображений (в т.ч. динамических).
     ------------------------------------------------------------------------ */
  function decorateImage(img) {
    try {
      if (img && img.tagName === "IMG" && !img.hasAttribute("decoding")) {
        img.setAttribute("decoding", "async");
      }
    } catch (e) { /* no-op */ }
  }
  function decorateImages(scope) {
    if (!scope) return;
    if (scope.tagName === "IMG") decorateImage(scope);
    if (!scope.getElementsByTagName) return;
    var imgs = scope.getElementsByTagName("img");
    for (var i = 0; i < imgs.length; i++) decorateImage(imgs[i]);
  }
  function observeImages() {
    decorateImages(doc);
    if (typeof win.MutationObserver !== "function") return;
    try {
      var mo = new win.MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var added = mutations[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var n = added[j];
            if (n && n.nodeType === 1) decorateImages(n);
          }
        }
      });
      mo.observe(doc.documentElement, { childList: true, subtree: true });
    } catch (e) { /* no-op */ }
  }

  /* ------------------------------------------------------------------------
     5. «Стоп-кадр» фонового созвездия.
        Звёзды (.sa-star) мерцают opacity, сигналы (.sa-pulse) бегут
        stroke-dashoffset, туманность (.sa-base) дрейфует transform, сеть
        (.sa-net) «дышит» transform+opacity. В Chromium каждая такая анимация
        держит композитный слой и продолжает стоить кадров даже на паузе.
        Замер на home: с живыми .sa-base/.sa-net — 37.8 к/с, после заморозки
        всего созвездия — 53–60 к/с при том же виде. Поэтому мы:
          • читаем текущий вычисленный кадр (opacity / stroke-dashoffset /
            transform) и пишем его в inline-стиль — картинка остаётся ровно
            той же, что была в этот момент, это стазис, а не «выключение»,
          • вешаем класс .syn-frozen → perf.css ставит animation:none.
        Живые видимые эффекты (орб, ember-glow, кольцо орба, пульс точки
        серии, кнопка «Итоги дня») не замораживаются — они уже на
        transform/opacity и стоят копейки (замер all_but_orb: 60.4 к/с).
     ------------------------------------------------------------------------ */
  var ambientFrozen = false;
  function freezeAmbient() {
    if (ambientFrozen) return;
    var nodes = null;
    try {
      nodes = doc.querySelectorAll("#synapse-ambient .sa-base, #synapse-ambient .sa-net, #synapse-ambient .sa-star, #synapse-ambient .sa-pulse");
    } catch (e) { nodes = null; }
    if (!nodes || !nodes.length) return; /* разметка фона ещё не в DOM — попробуем позже */
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      try {
        var cs = win.getComputedStyle(n);
        if (n.classList.contains("sa-star")) {
          /* мерцание: анимируется только opacity */
          n.style.opacity = cs.opacity;
        } else if (n.classList.contains("sa-pulse")) {
          /* бегущий сигнал: анимируется только stroke-dashoffset */
          n.style.strokeDashoffset = cs.strokeDashoffset;
        } else {
          /* .sa-base / .sa-net: дрейф/дыхание — transform (+ opacity у сети).
             Фиксируем текущий вычисленный кадр, чтобы стазис выглядел
             в точности как живой фон в момент загрузки. */
          if (cs.transform && cs.transform !== "none") n.style.transform = cs.transform;
          if (n.classList.contains("sa-net")) n.style.opacity = cs.opacity;
        }
        n.classList.add("syn-frozen");
      } catch (e) { /* no-op */ }
    }
    ambientFrozen = true;
  }

  /* ------------------------------------------------------------------------
     Boot.
     ------------------------------------------------------------------------ */
  function boot() {
    try { root.classList.add("syn-perf"); } catch (e) { /* no-op */ }
    syncHidden();
    freezeAmbient();
    observeImages();
    initGraphObserver();
    /* граф и фон могут строиться чуть позже DOMContentLoaded — подстраховки */
    win.setTimeout(freezeAmbient, 200);
    win.setTimeout(initGraphObserver, 300);
    win.setTimeout(freezeAmbient, 900);
    win.setTimeout(initGraphObserver, 1500);
    win.setTimeout(freezeAmbient, 2600);
    win.setTimeout(initGraphObserver, 4000);
  }

  if (nativeAEL) {
    nativeAEL.call(doc, "visibilitychange", function () {
      syncHidden();
      if (!doc.hidden) scheduleGraph();
    }, false);
    nativeAEL.call(win, "focus", function () { scheduleGraph(); }, false);
  }

  if (doc.readyState === "loading") {
    if (nativeAEL) nativeAEL.call(doc, "DOMContentLoaded", boot, false);
    else doc.addEventListener("DOMContentLoaded", boot, false);
  } else {
    boot();
  }

  /* Небольшой публичный API для диагностики/тестов (не обязателен приложению). */
  win.__synPerf = {
    nativeRAF: nativeRAF,
    graphPendingCount: function () {
      var n = 0;
      for (var k in graphPending) n++;
      return n;
    },
    isGraphVisible: function () { return graphVisible; },
    graphObserved: function () { return graphObserved; }
  };

  /* Файл подключается обычным тегом на странице (не через loadModule);
     отмечаемся в общем реестре модулей так же, как остальные js/*.js. */
  win.__MODULES = win.__MODULES || {};
  win.__MODULES["perf"] = true;
})();
