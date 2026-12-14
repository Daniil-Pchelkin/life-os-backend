/* ==========================================================================
   Synapse Haptics — тактильный отклик (Telegram Mini App + Capacitor APK)
   --------------------------------------------------------------------------
   Глобальный объект: window.SynapseHaptics

   API:
     impact("light" | "medium" | "heavy")  — короткий удар, по умолчанию light
     success()  warning()  error()         — уведомляющий отклик
     selection()                           — самый лёгкий «тик» (выбор, переключение)
     setEnabled(bool) / isEnabled()        — включить/выключить отклик
     isSupported()                         — есть ли хоть один бэкенд
     isReduced()                           — активен ли prefers-reduced-motion

   Бэкенды по приоритету:
     1) window.Capacitor.Plugins.Haptics (нативный APK): impact / notification / selectionChanged
     2) window.Telegram.WebApp.HapticFeedback (Telegram Mini App): impactOccurred / notificationOccurred / selectionChanged
     3) navigator.vibrate с короткими паттернами 10/20/30 мс
   Любая ошибка бэкенда глушится: модуль никогда не бросает исключений и не
   мешает штатным обработчикам (все слушатели passive, без preventDefault).

   Троттлинг: не чаще одного отклика в 70 мс — серия быстрых кликов не «жужжит».
   prefers-reduced-motion: оставляем только самый лёгкий вариант
   (impact → light, success/warning/error → light, selection → selection).

   Делегирование: pointerdown/click на document для
     button, [role="button"], .t-btn, a.t-btn, .u2-act, .chip
   и элементов с data-haptic="light|medium|heavy|success|warning|error"
   (data-haptic="none" — выключить). Пропускаются input, textarea, select,
   label, disabled / aria-disabled, contenteditable и [data-no-haptic].
   ========================================================================== */
(function () {
  "use strict";

  if (typeof window === "undefined" || typeof document === "undefined") return;

  var NS = "SynapseHaptics";
  var VERSION = "1.0.0";

  try {
    var existing = window[NS];
    if (existing && existing.__installed) return;
  } catch (e0) {}

  /* ------------------------------- настройки ------------------------------ */

  var THROTTLE_MS = 70;      /* один отклик в 70 мс (60–80 мс по ТЗ) */
  var CLICK_DEDUPE_MS = 1000; /* pointerdown + click по одному тапу = один отклик */

  var INTERACTIVE_SELECTOR = [
    "button",
    "[role='button']",
    ".t-btn",
    "a.t-btn",
    ".u2-act",
    ".chip",
    "[data-haptic]"
  ].join(",");

  var SKIP_SELECTOR = [
    "input",
    "textarea",
    "select",
    "label",
    "[contenteditable='true']",
    "[contenteditable='']",
    "[data-haptic='none']",
    "[data-haptic='off']",
    "[data-no-haptic]"
  ].join(",");

  var VIBRATE = {
    light: [10],
    medium: [20],
    heavy: [30],
    success: [10, 40, 10],
    warning: [20, 50, 20],
    error: [30, 60, 30],
    selection: [8]
  };

  var CAP_STYLE = { light: "LIGHT", medium: "MEDIUM", heavy: "HEAVY" };
  var CAP_NOTIFY = { success: "SUCCESS", warning: "WARNING", error: "ERROR" };
  var TG_NOTIFY = { success: "success", warning: "warning", error: "error" };

  var state = {
    enabled: true,
    lastAt: -10000,
    lastPointerEl: null,
    lastPointerAt: -10000
  };

  /* -------------------------------- утилиты ------------------------------- */

  function nowMs() {
    try {
      if (window.performance && typeof window.performance.now === "function") {
        return window.performance.now();
      }
    } catch (e) {}
    return new Date().getTime();
  }

  var reduceMq = null;
  var reduced = false;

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
  readReduced();

  function watchReduced() {
    if (!reduceMq) return;
    try {
      if (typeof reduceMq.addEventListener === "function") {
        reduceMq.addEventListener("change", readReduced);
      } else if (typeof reduceMq.addListener === "function") {
        reduceMq.addListener(readReduced);
      }
    } catch (e) {}
  }

  function closestEl(node, selector) {
    try {
      if (!node || node.nodeType !== 1) return null;
      if (typeof node.closest === "function") return node.closest(selector);
      var cur = node;
      while (cur && cur.nodeType === 1) {
        if (typeof cur.matches === "function" && cur.matches(selector)) return cur;
        cur = cur.parentElement || cur.parentNode;
      }
    } catch (e) {}
    return null;
  }

  function toElement(target) {
    try {
      if (!target) return null;
      if (target.nodeType === 1) return target;
      if (target.nodeType === 3 && target.parentElement) return target.parentElement;
    } catch (e) {}
    return null;
  }

  /* ------------------------------- бэкенды -------------------------------- */

  function getCapPlugin() {
    try {
      var cap = window.Capacitor;
      if (!cap || !cap.Plugins) return null;
      var plugin = cap.Plugins.Haptics;
      if (!plugin || typeof plugin !== "object") return null;
      if (typeof plugin.impact !== "function" &&
          typeof plugin.notification !== "function" &&
          typeof plugin.selectionChanged !== "function") {
        return null;
      }
      return plugin;
    } catch (e) {
      return null;
    }
  }

  function getTelegramHaptics() {
    try {
      var tg = window.Telegram;
      var wa = tg && tg.WebApp;
      var hf = wa && wa.HapticFeedback;
      if (!hf || typeof hf !== "object") return null;
      if (typeof hf.impactOccurred !== "function" &&
          typeof hf.notificationOccurred !== "function" &&
          typeof hf.selectionChanged !== "function") {
        return null;
      }
      return hf;
    } catch (e) {
      return null;
    }
  }

  function canVibrate() {
    try {
      return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
    } catch (e) {
      return false;
    }
  }

  function vibrate(pattern) {
    try {
      if (!canVibrate()) return false;
      return navigator.vibrate(pattern) !== false;
    } catch (e) {
      return false;
    }
  }

  /* Вызов метода плагина: синхронные исключения и rejected Promise глушим. */
  function callMethod(ctx, fn, args) {
    try {
      if (typeof fn !== "function") return false;
      var res = fn.apply(ctx, args || []);
      if (res && typeof res.then === "function" && typeof res.catch === "function") {
        res.catch(function () {});
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function fireCapacitor(plugin, kind, value) {
    if (!plugin) return false;
    try {
      if (kind === "impact") {
        return callMethod(plugin, plugin.impact, [{ style: CAP_STYLE[value] || "LIGHT" }]);
      }
      if (kind === "notification") {
        return callMethod(plugin, plugin.notification, [{ type: CAP_NOTIFY[value] || "SUCCESS" }]);
      }
      if (kind === "selection") {
        return callMethod(plugin, plugin.selectionChanged, []);
      }
    } catch (e) {}
    return false;
  }

  function fireTelegram(hf, kind, value) {
    if (!hf) return false;
    try {
      if (kind === "impact") {
        if (typeof hf.impactOccurred !== "function") return false;
        hf.impactOccurred(value === "medium" || value === "heavy" ? value : "light");
        return true;
      }
      if (kind === "notification") {
        if (typeof hf.notificationOccurred !== "function") return false;
        hf.notificationOccurred(TG_NOTIFY[value] || "success");
        return true;
      }
      if (kind === "selection") {
        if (typeof hf.selectionChanged !== "function") return false;
        hf.selectionChanged();
        return true;
      }
    } catch (e) {}
    return false;
  }

  /* --------------------------- ядро отклика ------------------------------- */

  /*
   * kind: "impact" | "notification" | "selection"
   * value: impact — light|medium|heavy; notification — success|warning|error
   * Возвращает true, если отклик реально отправлен (и не был подавлен троттлингом).
   */
  function trigger(kind, value) {
    try {
      if (!state.enabled) return false;

      var t = nowMs();
      if (t - state.lastAt < THROTTLE_MS) return false;

      /* reduced-motion: только самый лёгкий вариант */
      if (reduced) {
        if (kind === "impact") {
          value = "light";
        } else if (kind === "notification") {
          kind = "impact";
          value = "light";
        }
        /* selection — и без того самый лёгкий «тик», оставляем как есть */
      }

      var ok = false;

      /* 1) Capacitor (Android APK) */
      var plugin = getCapPlugin();
      if (plugin) ok = fireCapacitor(plugin, kind, value);

      /* 2) Telegram Mini App */
      if (!ok) {
        var hf = getTelegramHaptics();
        if (hf) ok = fireTelegram(hf, kind, value);
      }

      /* 3) navigator.vibrate */
      if (!ok) {
        var pattern;
        if (kind === "impact") pattern = VIBRATE[value] || VIBRATE.light;
        else if (kind === "notification") pattern = VIBRATE[value] || VIBRATE.light;
        else pattern = VIBRATE.selection;
        ok = vibrate(pattern);
      }

      if (ok) state.lastAt = t;
      return ok;
    } catch (e) {
      return false;
    }
  }

  /* ------------------------------ публичный API --------------------------- */

  function impact(style) {
    var s = String(style == null ? "light" : style).toLowerCase();
    if (s !== "light" && s !== "medium" && s !== "heavy") s = "light";
    return trigger("impact", s);
  }

  function success() { return trigger("notification", "success"); }
  function warning() { return trigger("notification", "warning"); }
  function error() { return trigger("notification", "error"); }
  function selection() { return trigger("selection", "selection"); }

  function setEnabled(v) {
    state.enabled = !!v;
    return state.enabled;
  }

  function isEnabled() { return !!state.enabled; }

  function isSupported() {
    return !!(getCapPlugin() || getTelegramHaptics() || canVibrate());
  }

  function isReduced() { return readReduced(); }

  /* --------------------------- делегирование ------------------------------ */

  function isDisabled(el) {
    try {
      if (el.disabled === true) return true;
      if (typeof el.getAttribute === "function") {
        if (el.getAttribute("aria-disabled") === "true") return true;
        if (el.getAttribute("data-haptic") === "none") return true;
        if (el.getAttribute("data-haptic") === "off") return true;
      }
      if (typeof el.hasAttribute === "function" && el.hasAttribute("disabled")) return true;
      if (el.classList && (el.classList.contains("is-disabled") || el.classList.contains("disabled"))) return true;
      if (closestEl(el, "[aria-disabled='true'], .is-disabled, fieldset[disabled]")) return true;
    } catch (e) {}
    return false;
  }

  function resolveTarget(ev) {
    try {
      var t = toElement(ev && ev.target);
      if (!t) return null;
      /* input/textarea/select/label/contenteditable и явные «не надо» */
      if (closestEl(t, SKIP_SELECTOR)) return null;
      var el = closestEl(t, INTERACTIVE_SELECTOR);
      if (!el) return null;
      if (isDisabled(el)) return null;
      return el;
    } catch (e) {
      return null;
    }
  }

  function hapticFor(el) {
    try {
      var attr = el && typeof el.getAttribute === "function" ? el.getAttribute("data-haptic") : null;
      if (attr) {
        var v = String(attr).toLowerCase();
        if (v === "medium" || v === "heavy") return impact(v);
        if (v === "success") return success();
        if (v === "warning") return warning();
        if (v === "error") return error();
        if (v === "selection") return selection();
        if (v === "none" || v === "off" || v === "false") return false;
        return impact("light");
      }
    } catch (e) {}
    return impact("light");
  }

  function onPointerDown(ev) {
    try {
      if (!state.enabled) return;
      if (ev) {
        if (ev.isPrimary === false) return;
        if (typeof ev.button === "number" && ev.button !== 0) return;
      }
      var el = resolveTarget(ev);
      if (!el) return;
      /* Запоминаем тап: парный click не должен дать второй отклик. */
      state.lastPointerEl = el;
      state.lastPointerAt = nowMs();
      hapticFor(el);
    } catch (e) {}
  }

  function onClick(ev) {
    try {
      if (!state.enabled) return;
      var el = resolveTarget(ev);
      if (!el) return;
      var t = nowMs();
      if (state.lastPointerEl === el && (t - state.lastPointerAt) < CLICK_DEDUPE_MS) {
        /* Уже откликнулись на pointerdown этого тапа. */
        state.lastPointerEl = null;
        state.lastPointerAt = -10000;
        return;
      }
      hapticFor(el);
    } catch (e) {}
  }

  /* Фолбэк для WebView без PointerEvent. */
  function onTouchStart(ev) {
    try {
      if (!state.enabled) return;
      if (ev && ev.touches && ev.touches.length > 1) return;
      var el = resolveTarget(ev);
      if (!el) return;
      state.lastPointerEl = el;
      state.lastPointerAt = nowMs();
      hapticFor(el);
    } catch (e) {}
  }

  var bound = false;

  function bind() {
    if (bound) return true;
    try {
      if (typeof window.PointerEvent !== "undefined") {
        document.addEventListener("pointerdown", onPointerDown, { passive: true, capture: true });
      } else {
        document.addEventListener("touchstart", onTouchStart, { passive: true, capture: true });
      }
      document.addEventListener("click", onClick, { passive: true, capture: true });
      bound = true;
    } catch (e) {
      try {
        /* Старые движки без options-объекта. */
        if (typeof window.PointerEvent !== "undefined") {
          document.addEventListener("pointerdown", onPointerDown, true);
        } else {
          document.addEventListener("touchstart", onTouchStart, true);
        }
        document.addEventListener("click", onClick, true);
        bound = true;
      } catch (e2) {}
    }
    return bound;
  }

  function start() {
    readReduced();
    watchReduced();
    bind();
  }

  /* ------------------------------- экспорт -------------------------------- */

  var api = {
    version: VERSION,
    __installed: true,
    impact: impact,
    success: success,
    warning: warning,
    error: error,
    selection: selection,
    setEnabled: setEnabled,
    isEnabled: isEnabled,
    isSupported: isSupported,
    isReduced: isReduced,
    /* для тестов/отладки: не входит в обязательный контракт */
    _throttleMs: THROTTLE_MS,
    _refresh: function () { readReduced(); }
  };

  try {
    window[NS] = api;
  } catch (e) {}

  try {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
      start();
    }
  } catch (e) {
    try { start(); } catch (e2) {}
  }
})();
