/* =====================================================================
   Synapse Health — Health Connect (Android APK)

   Мост между нативным плагином HealthConnect (HealthConnectPlugin.java) и
   приложением: шаги, сон и пульс из Health Connect подтягиваются в state и
   в карточку на вкладке «Здоровье» → «Данные».

   Работает только в нативном APK. В браузере и Telegram Mini App плагина
   нет: карточка не монтируется, а isAvailable()/checkPermissions()/
   requestPermissions() спокойно резолвятся пустыми значениями.

   Публичный API (window.HealthConnect):
     isAvailable()            -> Promise<{ available, status }>
     checkPermissions()       -> Promise<{ granted: [perm, ...] }>
     requestPermissions()     -> Promise<{ granted: [perm, ...] }>
     readSummary({days})      -> Promise<{ stepsToday, stepsByDay,
                                           sleepHours, sleepMinutes,
                                           heartRateAvg, heartRateLast }>
     syncToState({days})      -> Promise<summary>
     refresh()                -> Promise<info|null>   (перепроверить доступ)
     applyToState(summary)    -> { steps, sleep, pulse, ... }  (для тестов)
     _state()                 -> снимок внутреннего состояния (для тестов)

   Куда пишутся данные (реальные поля приложения, structure не меняем):
     • шаги  -> state.modules.health2.profile.steps + stepsDate (YYYY-MM-DD);
     • сон   -> state.sleepLog: запись на сегодня {bed, wake, quality, hours,
                date: "DD.MM.YYYY"} (ручную запись за сегодня не затираем);
     • пульс -> отдельного поля в state нет (bpLog требует давление), поэтому
                последний и средний пульс живут в снимке
                state.modules.health_connect и показываются в карточке;
     • снимок -> state.modules.health_connect (переживает loadState(), т.к.
                модули сохраняются как есть) + localStorage
                "synapse_hc_last_v1" (чтобы карточка не пустела до синка).

   Синхронизация сама ничего не делает, пока не выданы разрешения. Если все
   три разрешения уже выданы, один раз за запуск выполняется автосинк — но
   только после того, как приложение дотянуло серверное состояние (/state),
   иначе серверный снимок затёр бы свежие шаги и сон.
   ===================================================================== */
(function () {
  "use strict";

  var PLUGIN_NAME = "HealthConnect";
  var CARD_ID = "hc-card";
  var SLOT_ID = "hardware-health-slot";
  var STORE_KEY = "synapse_hc_last_v1";
  var MOUNT_RETRY_MS = 1200;
  var AUTO_SYNC_MAX_WAIT_MS = 25000;
  var READ_DAYS = 1;

  /* Разрешения — ровно те, что объявлены в AndroidManifest.xml. */
  var PERM_STEPS = "android.permission.health.READ_STEPS";
  var PERM_SLEEP = "android.permission.health.READ_SLEEP";
  var PERM_PULSE = "android.permission.health.READ_HEART_RATE";
  var PERMS = [PERM_STEPS, PERM_SLEEP, PERM_PULSE];
  var PERM_LABELS = {};
  PERM_LABELS[PERM_STEPS] = "шаги";
  PERM_LABELS[PERM_SLEEP] = "сон";
  PERM_LABELS[PERM_PULSE] = "пульс";

  /* --- внутреннее состояние --- */
  var cardEl = null;
  var els = null;
  var mountTimer = null;
  var refreshing = false;
  var busyAction = "";       // "" | "connect" | "sync"
  var available = false;
  var status = -1;           // -1 — ещё не спрашивали; 1/2/3 — как в SDK
  var granted = [];
  var lastSummary = null;    // нормализованный ответ readSummary за этот запуск
  var snapshot = null;       // последний снимок (localStorage / state)
  var lastSyncAt = 0;
  var lastError = "";
  var autoSyncState = "idle"; // idle | waiting | done

  /* =====================================================================
     Утилиты
     ===================================================================== */

  function getCapacitor() {
    return (typeof window !== "undefined" && window.Capacitor) || null;
  }

  function getPlugin() {
    var cap = getCapacitor();
    if (!cap || !cap.Plugins) return null;
    return cap.Plugins[PLUGIN_NAME] || null;
  }

  function isNative() {
    var cap = getCapacitor();
    if (!cap) return false;
    if (typeof cap.isNativePlatform === "function") {
      try { return !!cap.isNativePlatform(); } catch (e) { return false; }
    }
    /* Фейковый Capacitor в тестах может не иметь isNativePlatform —
       тогда считаем нативным, если плагин вообще есть. */
    return !!getPlugin();
  }

  function hcError(code, message) {
    var e = new Error(message || "Health Connect: ошибка");
    e.code = code || "E_HEALTH_CONNECT";
    return e;
  }

  function wrapError(err, fallbackCode) {
    if (err && typeof err === "object" && err.code) {
      if (!err.message) err.message = "Health Connect: ошибка";
      return err;
    }
    var msg = "";
    if (err && typeof err === "object" && err.message) msg = String(err.message);
    else if (err != null) msg = String(err);
    return hcError(fallbackCode || "E_HEALTH_CONNECT", msg || "Health Connect: ошибка");
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  /* Локальная дата YYYY-MM-DD (как stepsDate в health2). */
  function todayIso() {
    try { if (typeof window.todayIso === "function") return window.todayIso(); } catch (e) {}
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  /* Локальная дата ДД.ММ.ГГГГ (как date в sleepLog). */
  function todayKey() {
    try { if (typeof window.todayKey === "function") return window.todayKey(); } catch (e) {}
    var d = new Date();
    return pad2(d.getDate()) + "." + pad2(d.getMonth() + 1) + "." + d.getFullYear();
  }

  function fmtInt(n) {
    var v = Math.round(Number(n));
    if (!isFinite(v)) return "—";
    return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  }

  function fmtHours(h) {
    return String(Math.round(Number(h) * 10) / 10).replace(".", ",") + " ч";
  }

  function fmtDuration(min) {
    var m = Math.max(0, Math.round(Number(min)));
    if (m < 60) return m + " мин";
    return Math.floor(m / 60) + " ч " + (m % 60) + " мин";
  }

  function fmtClock(ts) {
    var d = new Date(ts);
    return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }

  function fmtSyncAt(ts) {
    if (!ts) return "";
    var d = new Date(ts);
    var sameDay = todayIso() === (d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()));
    return sameDay ? fmtClock(ts) : (pad2(d.getDate()) + "." + pad2(d.getMonth() + 1) + " " + fmtClock(ts));
  }

  function numOrNull(v) {
    return (typeof v === "number" && isFinite(v)) ? v : null;
  }

  function clampDays(v) {
    var n = Number(v);
    if (!isFinite(n)) n = READ_DAYS;
    n = Math.round(n);
    if (n < 1) n = 1;
    if (n > 7) n = 7;
    return n;
  }

  /* =====================================================================
     Нормализация ответов плагина
     ===================================================================== */

  function normalizeGranted(list) {
    var out = [];
    if (!list || typeof list.length !== "number") return out;
    for (var i = 0; i < PERMS.length; i++) {
      for (var j = 0; j < list.length; j++) {
        if (list[j] === PERMS[i]) { out.push(PERMS[i]); break; }
      }
    }
    return out;
  }

  function normalizeSummary(raw) {
    raw = (raw && typeof raw === "object") ? raw : {};

    var stepsToday = numOrNull(raw.stepsToday);
    if (stepsToday != null) stepsToday = Math.max(0, Math.round(stepsToday));

    var stepsByDay = null;
    if (Array.isArray(raw.stepsByDay)) {
      stepsByDay = [];
      for (var i = 0; i < raw.stepsByDay.length; i++) {
        var it = raw.stepsByDay[i];
        if (!it || typeof it !== "object") continue;
        var date = String(it.date == null ? "" : it.date);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        var steps = numOrNull(it.steps);
        if (steps == null) continue;
        stepsByDay.push({ date: date, steps: Math.max(0, Math.round(steps)) });
      }
    }

    var sleepMinutes = numOrNull(raw.sleepMinutes);
    if (sleepMinutes != null) sleepMinutes = Math.max(0, Math.round(sleepMinutes));
    var sleepHours = numOrNull(raw.sleepHours);
    if (sleepHours != null) sleepHours = Math.max(0, Math.round(sleepHours * 10) / 10);
    if (sleepHours == null && sleepMinutes != null) sleepHours = Math.round((sleepMinutes / 60) * 10) / 10;
    if (sleepMinutes == null && sleepHours != null) sleepMinutes = Math.round(sleepHours * 60);

    var hrAvg = numOrNull(raw.heartRateAvg);
    var hrLast = numOrNull(raw.heartRateLast);

    return {
      stepsToday: stepsToday,
      stepsByDay: stepsByDay,
      sleepHours: sleepHours,
      sleepMinutes: sleepMinutes,
      heartRateAvg: hrAvg != null ? Math.round(hrAvg) : null,
      heartRateLast: hrLast != null ? Math.round(hrLast) : null,
      fetchedAt: Date.now()
    };
  }

  /* =====================================================================
     Публичные методы
     ===================================================================== */

  function isAvailable() {
    return new Promise(function (resolve) {
      var plugin = getPlugin();
      if (!plugin || typeof plugin.isAvailable !== "function") {
        resolve({ available: false, status: 0 });
        return;
      }
      var p;
      try { p = plugin.isAvailable(); } catch (e) { resolve({ available: false, status: 0 }); return; }
      Promise.resolve(p).then(function (res) {
        res = (res && typeof res === "object") ? res : {};
        var st = numOrNull(res.status);
        resolve({ available: !!res.available, status: st == null ? 0 : Math.round(st) });
      }, function () {
        resolve({ available: false, status: 0 });
      });
    });
  }

  function checkPermissions() {
    return new Promise(function (resolve) {
      var plugin = getPlugin();
      if (!plugin || typeof plugin.checkPermissions !== "function") {
        resolve({ granted: [] });
        return;
      }
      var p;
      try { p = plugin.checkPermissions(); } catch (e) { resolve({ granted: [] }); return; }
      Promise.resolve(p).then(function (res) {
        resolve({ granted: normalizeGranted(res && res.granted) });
      }, function () {
        resolve({ granted: [] });
      });
    });
  }

  function requestPermissions() {
    return new Promise(function (resolve, reject) {
      var plugin = getPlugin();
      if (!plugin || typeof plugin.requestPermissions !== "function") {
        resolve({ granted: [] });
        return;
      }
      var p;
      try { p = plugin.requestPermissions(); } catch (e) { reject(wrapError(e, "E_REQUEST")); return; }
      Promise.resolve(p).then(function (res) {
        resolve({ granted: normalizeGranted(res && res.granted) });
      }, function (err) {
        reject(wrapError(err, "E_REQUEST"));
      });
    });
  }

  function readSummary(opts) {
    opts = opts || {};
    var days = clampDays(opts.days);
    return new Promise(function (resolve, reject) {
      var plugin = getPlugin();
      if (!plugin || typeof plugin.readSummary !== "function") {
        reject(hcError("E_NOT_AVAILABLE", "Health Connect доступен только в приложении Android"));
        return;
      }
      var p;
      try { p = plugin.readSummary({ days: days }); } catch (e) { reject(wrapError(e, "E_READ")); return; }
      Promise.resolve(p).then(function (raw) {
        resolve(normalizeSummary(raw));
      }, function (err) {
        reject(wrapError(err, "E_READ"));
      });
    });
  }

  /* =====================================================================
     Запись в state
     ===================================================================== */

  function sleepEntryTimes(hours) {
    var now = new Date();
    var wakeMin = now.getHours() * 60 + now.getMinutes();
    var durMin = Math.max(1, Math.round(hours * 60));
    var bedMin = ((wakeMin - durMin) % 1440 + 1440) % 1440;
    return {
      bed: pad2(Math.floor(bedMin / 60)) + ":" + pad2(bedMin % 60),
      wake: pad2(Math.floor(wakeMin / 60)) + ":" + pad2(wakeMin % 60)
    };
  }

  /* Пишет summary в реальные поля state. Возвращает отчёт о том, что
     реально записано (нужен для снимка и для тестов). */
  function applyToState(summary) {
    var applied = { steps: false, sleep: false, pulse: false, sleepDate: null, sleepHoursWritten: null, sleepSkippedManual: false };
    var st = (typeof window !== "undefined") ? window.state : null;
    if (!st || typeof st !== "object" || !summary || typeof summary !== "object") return applied;

    var key = todayKey();

    /* --- Шаги: state.modules.health2.profile.steps + stepsDate --- */
    if (summary.stepsToday != null) {
      try {
        if (!st.modules || typeof st.modules !== "object") st.modules = {};
        if (!st.modules.health2 || typeof st.modules.health2 !== "object") st.modules.health2 = {};
        var h2 = st.modules.health2;
        if (!h2.profile || typeof h2.profile !== "object") h2.profile = {};
        var steps = Math.max(0, Math.min(100000, Math.round(summary.stepsToday)));
        h2.profile.steps = steps;
        h2.profile.stepsDate = todayIso();
        applied.steps = true;
      } catch (e) {}
    }

    /* --- Сон: state.sleepLog (одна запись на сегодня) --- */
    if (summary.sleepHours != null && summary.sleepHours > 0) {
      try {
        if (!Array.isArray(st.sleepLog)) st.sleepLog = [];
        var hours = Math.round(summary.sleepHours * 10) / 10;
        if (hours > 16) hours = 16;
        if (hours <= 0) hours = 0.1;

        var prevMeta = (st.modules && st.modules.health_connect && typeof st.modules.health_connect === "object")
          ? st.modules.health_connect : {};
        var oursHours = numOrNull(prevMeta.sleepHoursWritten);
        var oursToday = (prevMeta.sleepDate === key) && (oursHours != null);

        var idx = -1;
        for (var i = 0; i < st.sleepLog.length; i++) {
          if (st.sleepLog[i] && st.sleepLog[i].date === key) { idx = i; break; }
        }

        var times = sleepEntryTimes(hours);
        if (idx >= 0) {
          var cur = st.sleepLog[idx] || {};
          var curHours = numOrNull(cur.hours) || 0;
          var matchesOurs = oursToday && Math.abs(curHours - oursHours) < 0.06;
          var isOurs = (cur.hc === true) || matchesOurs;
          if (isOurs) {
            st.sleepLog[idx] = {
              bed: (typeof cur.bed === "string" && cur.bed) ? cur.bed : times.bed,
              wake: (typeof cur.wake === "string" && cur.wake) ? cur.wake : times.wake,
              quality: (typeof cur.quality === "number" && cur.quality >= 1 && cur.quality <= 5) ? cur.quality : 3,
              hours: hours,
              date: key,
              hc: true,
              syncedAt: Date.now()
            };
            applied.sleep = true;
            applied.sleepDate = key;
            applied.sleepHoursWritten = hours;
          } else {
            /* Ручную запись за сегодня не затираем: пользователь внёс её сам.
               HC-значение всё равно видно в карточке и в снимке. */
            applied.sleepSkippedManual = true;
          }
        } else {
          st.sleepLog.unshift({
            bed: times.bed,
            wake: times.wake,
            quality: 3,
            hours: hours,
            date: key,
            hc: true,
            syncedAt: Date.now()
          });
          if (st.sleepLog.length > 60) st.sleepLog.length = 60;
          applied.sleep = true;
          applied.sleepDate = key;
          applied.sleepHoursWritten = hours;
        }
      } catch (e) {}
    }

    /* --- Пульс: отдельного поля в state нет; последний пульс — в снимке
       (state.modules.health_connect) и в карточке. bpLog не трогаем:
       туда пишут только полноценные измерения с систолическим и
       диастолическим давлением. --- */
    if (summary.heartRateLast != null || summary.heartRateAvg != null) {
      applied.pulse = true;
      try {
        if (!st.health || typeof st.health !== "object") st.health = {};
        /* Дублируем в state.health.pulse — на случай, если другие модули
           захотят прочитать пульс в этой же сессии. loadState() это поле
           не восстанавливает, поэтому источник правды — снимок ниже. */
        if (summary.heartRateLast != null) st.health.pulse = Math.round(summary.heartRateLast);
      } catch (e) {}
    }

    return applied;
  }

  function writeSnapshot(summary, applied, syncedAt) {
    var snap = {
      stepsToday: summary.stepsToday,
      stepsByDay: summary.stepsByDay || [],
      sleepHours: summary.sleepHours,
      sleepMinutes: summary.sleepMinutes,
      heartRateAvg: summary.heartRateAvg,
      heartRateLast: summary.heartRateLast,
      syncedAt: syncedAt || Date.now(),
      sleepDate: (applied && applied.sleepDate) || null,
      sleepHoursWritten: (applied && applied.sleepHoursWritten != null) ? applied.sleepHoursWritten : null,
      source: "health_connect"
    };
    snapshot = snap;
    try {
      var st = (typeof window !== "undefined") ? window.state : null;
      if (st && typeof st === "object") {
        if (!st.modules || typeof st.modules !== "object") st.modules = {};
        st.modules.health_connect = snap;
      }
    } catch (e) {}
    try { localStorage.setItem(STORE_KEY, JSON.stringify(snap)); } catch (e) {}
    return snap;
  }

  function loadSnapshot() {
    var snap = null;
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) snap = JSON.parse(raw);
    } catch (e) { snap = null; }
    if (!snap || typeof snap !== "object") {
      try {
        var st = window.state;
        if (st && st.modules && st.modules.health_connect && typeof st.modules.health_connect === "object") {
          snap = st.modules.health_connect;
        }
      } catch (e) { snap = null; }
    }
    if (snap && typeof snap === "object") {
      snapshot = snap;
      lastSyncAt = numOrNull(snap.syncedAt) || 0;
    }
  }

  /* =====================================================================
     Синхронизация
     ===================================================================== */

  function saveAndRender(applied) {
    try { if (typeof window.saveState === "function") window.saveState(); } catch (e) {}
    /* renderAll перерисовывает все вкладки, включая health2; отдельный
       вызов Health2Module.render() — страховка, если renderAll не тронул
       health2. Карточка живёт в #hardware-health-slot, health2 её не
       пересоздаёт; если всё же снесёт — цикл монтирования вернёт. */
    try { if (typeof window.renderAll === "function") window.renderAll(); } catch (e) {}
    try {
      if (window.Health2Module && typeof window.Health2Module.render === "function") {
        window.Health2Module.render();
      }
    } catch (e) {}
    try {
      if (typeof window.CustomEvent === "function") {
        window.dispatchEvent(new CustomEvent("synapse:health-updated", {
          detail: { summary: lastSummary, applied: applied, syncedAt: lastSyncAt }
        }));
      }
    } catch (e) {}
  }

  function syncToState(opts) {
    opts = opts || {};
    if (busyAction) return Promise.reject(hcError("E_BUSY", "Синхронизация уже выполняется"));
    busyAction = "sync";
    lastError = "";
    updateCard();
    return readSummary({ days: opts.days }).then(function (summary) {
      var applied = applyToState(summary);
      var at = Date.now();
      lastSummary = summary;
      lastSyncAt = at;
      writeSnapshot(summary, applied, at);
      saveAndRender(applied);
      busyAction = "";
      updateCard();
      return summary;
    }, function (err) {
      busyAction = "";
      lastError = (err && err.message) ? String(err.message) : "Не удалось получить данные Health Connect";
      updateCard();
      throw err;
    });
  }

  /* Приложение ещё тянет /state? Синкать в state до этого нельзя: серверный
     снимок затрёт свежие шаги и сон. STATE_LOADING/STATE_LOADED/ACCESS_STATE —
     глобальные привязки основного скрипта index.html; проверяем через typeof,
     чтобы модуль жил и вне приложения (тесты/превью). */
  function stateReady() {
    try {
      if (typeof STATE_LOADING === "undefined") return true;
      if (STATE_LOADING != null) return false;
      if (typeof ACCESS_STATE !== "undefined" && ACCESS_STATE && ACCESS_STATE.checked === true) return true;
      if (typeof STATE_LOADED !== "undefined" && STATE_LOADED === true) return true;
      return false;
    } catch (e) {
      return true;
    }
  }

  function scheduleAutoSync() {
    if (autoSyncState !== "idle") return;
    if (granted.length === 0) return;
    autoSyncState = "waiting";
    var started = Date.now();
    var timer = setInterval(function () {
      if (autoSyncState !== "waiting") { clearInterval(timer); return; }
      var ready = stateReady();
      var expired = (Date.now() - started) >= AUTO_SYNC_MAX_WAIT_MS;
      if (!ready && !expired) return;
      clearInterval(timer);
      autoSyncState = "done";
      if (!granted.length) return;
      syncToState({ days: READ_DAYS }).catch(function () {});
    }, 350);
  }

  function syncWhenPossible() {
    if (granted.length === 0) return;
    if (stateReady()) {
      syncToState({ days: READ_DAYS }).catch(function () {});
      return;
    }
    if (autoSyncState === "waiting") return;
    autoSyncState = "idle";
    scheduleAutoSync();
  }

  /* =====================================================================
     Проверка доступности и разрешений
     ===================================================================== */

  function refresh(opts) {
    opts = opts || {};
    if (refreshing) return Promise.resolve(null);
    refreshing = true;
    return isAvailable().then(function (info) {
      available = !!info.available;
      status = numOrNull(info.status);
      if (status == null) status = 0;
      if (!available) {
        granted = [];
        refreshing = false;
        updateCard();
        return info;
      }
      return checkPermissions().then(function (res) {
        granted = res.granted || [];
        refreshing = false;
        updateCard();
        if (granted.length === PERMS.length && opts.autoSync !== false) scheduleAutoSync();
        return info;
      });
    }).catch(function () {
      refreshing = false;
      updateCard();
      return null;
    });
  }

  /* =====================================================================
     Карточка
     ===================================================================== */

  function ensureCss() {
    try {
      if (document.querySelector('link[href*="health_connect.css"]')) return;
      var link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "css/health_connect.css";
      link.setAttribute("data-hc-css", "1");
      (document.head || document.documentElement).appendChild(link);
    } catch (e) {}
  }

  function cardHtml() {
    return [
      '<div class="hc-head">',
      '  <div class="hc-title-wrap">',
      '    <span class="hc-dot" aria-hidden="true"></span>',
      '    <div class="hc-title-block">',
      '      <div class="hc-title">Health Connect</div>',
      '      <div class="hc-sub">Шаги, сон и пульс из Android</div>',
      '    </div>',
      '  </div>',
      '  <span class="hc-badge">APK</span>',
      '</div>',
      '<div class="hc-state-text" id="hc-state-text">Проверяем Health Connect…</div>',
      '<div class="hc-metrics">',
      '  <div class="hc-metric">',
      '    <div class="hc-metric-label">Шаги</div>',
      '    <div class="hc-metric-value" id="hc-steps">—</div>',
      '    <div class="hc-metric-hint" id="hc-steps-hint">сегодня</div>',
      '  </div>',
      '  <div class="hc-metric">',
      '    <div class="hc-metric-label">Сон</div>',
      '    <div class="hc-metric-value" id="hc-sleep">—</div>',
      '    <div class="hc-metric-hint" id="hc-sleep-hint">нет данных</div>',
      '  </div>',
      '  <div class="hc-metric">',
      '    <div class="hc-metric-label">Пульс</div>',
      '    <div class="hc-metric-value" id="hc-pulse">—</div>',
      '    <div class="hc-metric-hint" id="hc-pulse-hint">нет данных</div>',
      '  </div>',
      '</div>',
      '<div class="hc-actions">',
      '  <button type="button" class="hc-btn hc-btn-primary" id="hc-btn-connect">Подключить</button>',
      '  <button type="button" class="hc-btn" id="hc-btn-sync">Синхронизировать</button>',
      '</div>',
      '<div class="hc-foot" id="hc-foot"></div>'
    ].join("");
  }

  function buildCard() {
    var el = document.createElement("div");
    el.id = CARD_ID;
    el.className = "hc-card";
    el.setAttribute("data-state", "loading");
    el.setAttribute("role", "region");
    el.setAttribute("aria-label", "Health Connect");
    el.innerHTML = cardHtml();
    return el;
  }

  function cacheEls() {
    if (!cardEl) { els = null; return; }
    function byId(id) { return cardEl.querySelector("#" + id); }
    els = {
      state: byId("hc-state-text"),
      steps: byId("hc-steps"),
      stepsHint: byId("hc-steps-hint"),
      sleep: byId("hc-sleep"),
      sleepHint: byId("hc-sleep-hint"),
      pulse: byId("hc-pulse"),
      pulseHint: byId("hc-pulse-hint"),
      connect: byId("hc-btn-connect"),
      sync: byId("hc-btn-sync"),
      foot: byId("hc-foot")
    };
  }

  function setText(el, text) {
    if (el) el.textContent = text == null ? "" : String(text);
  }

  function missingPermLabels() {
    var out = [];
    for (var i = 0; i < PERMS.length; i++) {
      var has = false;
      for (var j = 0; j < granted.length; j++) { if (granted[j] === PERMS[i]) { has = true; break; } }
      if (!has) out.push(PERM_LABELS[PERMS[i]] || PERMS[i]);
    }
    return out;
  }

  function currentView() {
    if (lastSummary) return lastSummary;
    return snapshot;
  }

  function updateCard() {
    if (!cardEl || !els) return;

    var allGranted = granted.length === PERMS.length;
    var hasAny = granted.length > 0;

    /* --- состояние --- */
    var state = "loading";
    var stateText = "Проверяем Health Connect…";
    var stateHint = "";

    if (status !== -1) {
      if (!available) {
        state = "off";
        if (status === 2) {
          stateText = "Нужно обновить Health Connect";
          stateHint = "Установите или обновите приложение Health Connect (на Android 14+ — «Здоровье») и откройте Synapse заново.";
        } else if (status === 1) {
          stateText = "Health Connect недоступен";
          stateHint = "Нужен Android 9+ и приложение Health Connect.";
        } else {
          stateText = "Health Connect недоступен";
          stateHint = "Плагин не ответил. Перезапустите приложение.";
        }
      } else if (!hasAny) {
        state = "need";
        stateText = "Доступ не подключён";
        stateHint = "Разрешите чтение шагов, сна и пульса — данные будут подтягиваться автоматически.";
      } else if (!allGranted) {
        state = "partial";
        stateText = "Подключено частично";
        stateHint = "Не хватает разрешений: " + missingPermLabels().join(", ") + ".";
      } else {
        state = "ok";
        stateText = "Подключено";
        stateHint = "Шаги, сон и пульс синхронизируются автоматически.";
      }
    }

    cardEl.setAttribute("data-state", state);
    if (lastError) cardEl.setAttribute("data-error", "1");
    else cardEl.removeAttribute("data-error");

    setText(els.state, stateText + (stateHint ? ". " + stateHint : ""));

    /* --- метрики --- */
    var view = currentView();
    if (view) {
      if (view.stepsToday != null) {
        setText(els.steps, fmtInt(view.stepsToday));
        setText(els.stepsHint, "сегодня");
      } else {
        setText(els.steps, "—");
        setText(els.stepsHint, "нет данных");
      }

      if (view.sleepHours != null && view.sleepHours > 0) {
        setText(els.sleep, fmtHours(view.sleepHours));
        setText(els.sleepHint, view.sleepMinutes != null ? fmtDuration(view.sleepMinutes) : "за сутки");
      } else {
        setText(els.sleep, "—");
        setText(els.sleepHint, "нет данных");
      }

      var hrValue = (view.heartRateLast != null) ? view.heartRateLast : view.heartRateAvg;
      if (hrValue != null) {
        setText(els.pulse, fmtInt(hrValue));
        var hrHint = "уд/мин";
        if (view.heartRateLast != null && view.heartRateAvg != null) {
          hrHint += " · средний " + fmtInt(view.heartRateAvg);
        }
        setText(els.pulseHint, hrHint);
      } else {
        setText(els.pulse, "—");
        setText(els.pulseHint, "нет данных");
      }
    } else {
      setText(els.steps, "—");
      setText(els.stepsHint, "сегодня");
      setText(els.sleep, "—");
      setText(els.sleepHint, "нет данных");
      setText(els.pulse, "—");
      setText(els.pulseHint, "нет данных");
    }

    /* --- кнопки --- */
    var busy = !!busyAction;
    if (els.connect) {
      var showConnect = available && !allGranted;
      els.connect.style.display = showConnect ? "" : "none";
      els.connect.disabled = busy || !available;
      els.connect.textContent = busyAction === "connect" ? "Запрашиваем…" : "Подключить";
      els.connect.setAttribute("aria-busy", busyAction === "connect" ? "true" : "false");
    }
    if (els.sync) {
      var showSync = available && hasAny;
      els.sync.style.display = showSync ? "" : "none";
      els.sync.disabled = busy || !available;
      els.sync.textContent = busyAction === "sync" ? "Синхронизация…" : "Синхронизировать";
      els.sync.setAttribute("aria-busy", busyAction === "sync" ? "true" : "false");
    }

    /* --- подвал: ошибка / время синка / подсказка --- */
    var foot = "";
    var footErr = false;
    if (lastError) {
      foot = "⚠ " + lastError;
      footErr = true;
    } else if (lastSyncAt) {
      foot = "Синхронизировано в " + fmtSyncAt(lastSyncAt);
    } else if (available && hasAny) {
      foot = "Синхронизация ещё не выполнялась";
    } else if (status !== -1) {
      foot = "Данные читаются на устройстве и не покидают его без вашего согласия";
    }
    setText(els.foot, foot);
    if (els.foot) {
      if (footErr) els.foot.className = "hc-foot hc-foot--err";
      else els.foot.className = "hc-foot";
    }
  }

  /* =====================================================================
     Действия пользователя
     ===================================================================== */

  function doConnect() {
    if (busyAction) return;
    if (!available) { refresh({ autoSync: false }); return; }
    busyAction = "connect";
    lastError = "";
    updateCard();
    requestPermissions().then(function (res) {
      granted = res.granted || [];
      busyAction = "";
      updateCard();
      if (granted.length > 0) {
        syncWhenPossible();
      } else {
        lastError = "Разрешения не выданы";
        updateCard();
      }
    }, function (err) {
      busyAction = "";
      lastError = (err && err.message) ? String(err.message) : "Не удалось запросить разрешения";
      updateCard();
    });
  }

  function doSync() {
    if (busyAction) return;
    if (!available) { refresh({ autoSync: false }); return; }
    if (granted.length === 0) { doConnect(); return; }
    syncWhenPossible();
  }

  function onCardClick(ev) {
    var t = ev && ev.target;
    var id = "";
    while (t && t !== cardEl) {
      if (t.id) { id = t.id; break; }
      t = t.parentNode;
    }
    if (id === "hc-btn-connect") { doConnect(); return; }
    if (id === "hc-btn-sync") { doSync(); return; }
  }

  function bindCard() {
    if (!cardEl || cardEl.__hcBound) return;
    cardEl.__hcBound = true;
    cardEl.addEventListener("click", onCardClick, false);
  }

  function ensureCard() {
    if (!isNative()) return false;
    var slot = null;
    try { slot = document.getElementById(SLOT_ID); } catch (e) { slot = null; }
    if (!slot) return false;

    var existing = null;
    try { existing = document.getElementById(CARD_ID); } catch (e) { existing = null; }

    if (existing) {
      if (existing.parentNode !== slot) {
        try { slot.appendChild(existing); } catch (e) {}
      }
      if (cardEl !== existing) {
        cardEl = existing;
        cacheEls();
        updateCard();
        bindCard();
        refresh({ autoSync: false }).then(function () {
          if (granted.length === PERMS.length) scheduleAutoSync();
        });
      } else {
        updateCard();
      }
      return true;
    }

    ensureCss();
    cardEl = buildCard();
    slot.appendChild(cardEl);
    cacheEls();
    bindCard();
    updateCard();
    refresh({ autoSync: true });
    return true;
  }

  function tryMount() {
    try { ensureCard(); } catch (e) {}
  }

  function startMountLoop() {
    if (mountTimer) return;
    tryMount();
    mountTimer = setInterval(tryMount, MOUNT_RETRY_MS);
  }

  /* =====================================================================
     Инициализация
     ===================================================================== */

  function init() {
    loadSnapshot();
    if (!isNative()) return;
    if (typeof document === "undefined") return;
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", startMountLoop);
    } else {
      startMountLoop();
    }
  }

  /* =====================================================================
     Экспорт
     ===================================================================== */

  window.HealthConnect = {
    version: "1.0.0",
    isAvailable: isAvailable,
    checkPermissions: checkPermissions,
    requestPermissions: requestPermissions,
    readSummary: readSummary,
    syncToState: syncToState,
    applyToState: applyToState,
    refresh: function () { return refresh({ autoSync: false }); },
    mount: ensureCard,
    _state: function () {
      return {
        native: isNative(),
        available: available,
        status: status,
        granted: granted.slice(),
        busy: busyAction,
        lastError: lastError,
        lastSyncAt: lastSyncAt,
        autoSyncState: autoSyncState,
        view: currentView()
      };
    }
  };

  try {
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["features/health/health_connect"] = true;
  } catch (e) {}

  if (typeof document !== "undefined" && document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
