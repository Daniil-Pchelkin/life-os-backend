/* =====================================================================
   МОДУЛЬ weather/weather — ПОГОДА НА ГЛАВНОЙ + МИНИ-СОВЕТ.
   Город определяется по IP (ipwho.is, резерв — ipapi.co), погода берётся
   из Open-Meteo (без API-ключей, CORS разрешён).
   Кэш — localStorage "synapse_weather_v1": { ts, city, current, daily },
   обновление раз в 30 минут и при каждом открытии главной/приложения.
   Виджет рисуется в #weather-mount (секцию «ПОГОДА» вставляет home.js).
   Если сети/API нет — секция аккуратно скрывается, главная не ломается.
   Коды погоды Open-Meteo (WMO): 0 ясно, 1 почти ясно, 2 переменная
   облачность, 3 пасмурно, 45/48 туман, 51–57 морось, 61–67/80–82 дождь,
   71–77/85–86 снег, 95–99 гроза.
   ===================================================================== */
(function () {
    "use strict";

    var CACHE_KEY = "synapse_weather_v1";
    var LOC_KEY = "synapse_weather_loc_v1";
    var CACHE_TTL = 30 * 60 * 1000;
    var LOC_TTL = 7 * 24 * 60 * 60 * 1000;
    var REFRESH_TIMER = null;
    var inFlight = false;
    var cache = null;
    var locCache = null;
    var observer = null;
    var userDismissed = false;

    function safe(fn, dflt) { try { return fn(); } catch (e) { return dflt; } }
    function esc(s) {
        return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }
    function num(v, dflt) {
        var n = Number(v);
        return isFinite(n) ? n : dflt;
    }
    function first(arr, dflt) {
        if (Object.prototype.toString.call(arr) === "[object Array]" && arr.length) return num(arr[0], dflt);
        return dflt;
    }
    function fmtTemp(n) {
        n = Math.round(num(n, 0));
        if (n === 0) n = 0;
        return (n < 0 ? "−" : "") + Math.abs(n) + "°";
    }
    function fmtTempShort(n) {
        n = Math.round(num(n, 0));
        if (n === 0) n = 0;
        return (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n) + "°";
    }

    /* ------------------------------ коды погоды ------------------------------ */

    function category(code) {
        code = Math.round(num(code, 0));
        if (code === 0 || code === 1) return "clear";
        if (code === 2) return "partly";
        if (code === 3) return "cloudy";
        if (code === 45 || code === 48) return "fog";
        if (code >= 51 && code <= 57) return "drizzle";
        if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
        if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
        if (code >= 95) return "storm";
        return "cloudy";
    }
    function describe(code) {
        code = Math.round(num(code, 0));
        var cat = category(code);
        if (code === 0) return "Ясно";
        if (code === 1) return "Почти ясно";
        if (code === 2) return "С прояснениями";
        if (code === 3) return "Пасмурно";
        if (cat === "fog") return "Туман";
        if (cat === "drizzle") return "Морось";
        if (cat === "rain") return "Дождь";
        if (cat === "snow") return "Снег";
        if (cat === "storm") return "Гроза";
        return "Облачно";
    }
    function advice(c, d) {
        var t = num(c.temp, 0);
        var f = (c.feels == null || !isFinite(Number(c.feels))) ? t : num(c.feels, t);
        var w = num(c.wind, 0);
        var precip = num(c.precip, 0);
        var prob = num(d && d.precipProb, 0);
        var cat = category(c.code);
        if (cat === "storm") return "Гроза — лучше переждать дома, если есть возможность";
        if (cat === "snow") return "Снег — обувь нескользящую, выходи заранее";
        if (cat === "rain" || (cat === "drizzle" && (precip > 0.1 || prob >= 70))) return "Дождь — возьми зонт и что-нибудь непромокаемое";
        if (cat === "drizzle") return "Морось — зонт не помешает";
        if (t >= 27 || f >= 28) return "Жара (" + fmtTemp(f) + ") — пей больше воды и не перегревайся";
        if (t <= 5 || f <= 5) return "Сегодня холодно (" + fmtTemp(f) + ") — оденься теплее и не забудь шапку";
        if (w >= 28) return "Ветрено — застегни куртку и держи шапку";
        if (cat === "fog") return "Туман — будь внимательнее на дороге";
        if (d && isFinite(Number(d.max)) && isFinite(Number(d.min)) && (Number(d.max) - Number(d.min)) >= 12) {
            return "Температура скачет за день — возьми слой одежды про запас";
        }
        if (cat === "clear" && t >= 18) return "Тепло и солнечно — хороший день для прогулки";
        if (f <= 10) return "Прохладно — куртка не помешает";
        if (t >= 15) return "Комфортно — можно лишний раз пройтись пешком";
        return "Погода спокойная — одевайся по сезону";
    }

    /* ------------------------------ SVG-иконки ------------------------------ */

    function svgOpen(code) {
        var cat = category(code);
        var open = '<svg class="wx-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
        var sunRays = '<path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7"/>';
        var cloud = '<path d="M6.4 17.5h10.8a3.6 3.6 0 0 0 .5-7.17A5.5 5.5 0 0 0 7 9.1a4.3 4.3 0 0 0-.6 8.4z"/>';
        if (cat === "clear") {
            return open + '<circle cx="12" cy="12" r="4"/>' + sunRays + '</svg>';
        }
        if (cat === "partly") {
            return open + '<circle cx="8.4" cy="8.2" r="2.8"/><path d="M8.4 3.4v1.5M3.6 8.2h1.5M4.9 4.7l1.1 1.1"/><path d="M10.8 17.6h7a3 3 0 0 0 .4-5.97A4.8 4.8 0 0 0 9 10.9a3.7 3.7 0 0 0 1.8 6.7z"/></svg>';
        }
        if (cat === "fog") {
            return open + cloud + '<path d="M5.5 20h13M8 22.2h8"/></svg>';
        }
        if (cat === "drizzle") {
            return open + '<path d="M6.4 15.2h10.8a3.6 3.6 0 0 0 .5-7.17A5.5 5.5 0 0 0 7 6.8a4.3 4.3 0 0 0-.6 8.4z"/><path d="M9 18v1.6M12.2 18.2v1.6M15.4 18v1.6"/></svg>';
        }
        if (cat === "rain") {
            return open + '<path d="M6.4 14.6h10.8a3.6 3.6 0 0 0 .5-7.17A5.5 5.5 0 0 0 7 6.2a4.3 4.3 0 0 0-.6 8.4z"/><path d="M8.4 17.4l-1 2.8M12 17.4l-1 2.8M15.6 17.4l-1 2.8"/></svg>';
        }
        if (cat === "snow") {
            return open + '<path d="M6.4 14.4h10.8a3.6 3.6 0 0 0 .5-7.17A5.5 5.5 0 0 0 7 6a4.3 4.3 0 0 0-.6 8.4z"/><circle cx="8.4" cy="18.6" r="0.9" fill="currentColor"/><circle cx="12" cy="20.4" r="0.9" fill="currentColor"/><circle cx="15.6" cy="18.6" r="0.9" fill="currentColor"/></svg>';
        }
        if (cat === "storm") {
            return open + '<path d="M6.4 14h10.8a3.6 3.6 0 0 0 .5-7.17A5.5 5.5 0 0 0 7 5.6a4.3 4.3 0 0 0-.6 8.4z"/><path d="M12.6 15.4l-2.4 3.6h2.6l-1 3" fill="none"/></svg>';
        }
        return open + cloud + '</svg>';
    }

    /* ------------------------------ данные ------------------------------ */

    function fetchJson(url) {
        if (typeof fetch !== "function") return Promise.reject(new Error("no fetch"));
        /* Свой таймаут: зависший запрос не должен оставлять на главной
           вечную строку «Погода загружается…». */
        return new Promise(function (resolve, reject) {
            var done = false;
            var ctrl = null;
            var timer = 0;
            try { if (typeof AbortController === "function") ctrl = new AbortController(); } catch (eC) { ctrl = null; }
            function finish(err, val) {
                if (done) return;
                done = true;
                if (timer) { try { clearTimeout(timer); } catch (eT) {} }
                if (err) reject(err); else resolve(val);
            }
            timer = setTimeout(function () {
                try { if (ctrl) ctrl.abort(); } catch (eA) {}
                finish(new Error("timeout"));
            }, 10000);
            try {
                var opts = { method: "GET", cache: "no-store" };
                if (ctrl) opts.signal = ctrl.signal;
                fetch(url, opts).then(function (r) {
                    if (!r || !r.ok) throw new Error("HTTP " + (r ? r.status : 0));
                    return r.json();
                }).then(function (data) { finish(null, data); }, function (e) { finish(e || new Error("net")); });
            } catch (e) { finish(e); }
        });
    }
    function loadCache() {
        safe(function () {
            var raw = localStorage.getItem(CACHE_KEY);
            if (!raw) return;
            var c = JSON.parse(raw);
            if (c && typeof c === "object" && c.current && isFinite(Number(c.ts))) cache = c;
        });
        safe(function () {
            var raw = localStorage.getItem(LOC_KEY);
            if (!raw) return;
            var l = JSON.parse(raw);
            if (l && isFinite(Number(l.lat)) && isFinite(Number(l.lon))) locCache = l;
        });
    }
    function saveCache() { safe(function () { if (cache) localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); }); }
    function saveLoc() { safe(function () { if (locCache) localStorage.setItem(LOC_KEY, JSON.stringify(locCache)); }); }

    function locFromIpwho(d) {
        if (!d || d.success === false) throw new Error("geo");
        var lat = Number(d.latitude), lon = Number(d.longitude);
        if (!isFinite(lat) || !isFinite(lon)) throw new Error("geo");
        return { lat: lat, lon: lon, city: String(d.city || d.region || "").slice(0, 48), ts: Date.now() };
    }
    function locFromIpapi(d) {
        if (!d || d.error) throw new Error("geo");
        var lat = Number(d.latitude), lon = Number(d.longitude);
        if (!isFinite(lat) || !isFinite(lon)) throw new Error("geo");
        return { lat: lat, lon: lon, city: String(d.city || d.region || "").slice(0, 48), ts: Date.now() };
    }
    function locate() {
        var now = Date.now();
        if (locCache && now - num(locCache.ts, 0) < LOC_TTL) return Promise.resolve(locCache);
        return fetchJson("https://ipwho.is/").then(locFromIpwho).then(function (loc) {
            locCache = loc; saveLoc(); return loc;
        }).catch(function () {
            return fetchJson("https://ipapi.co/json/").then(locFromIpapi).then(function (loc) {
                locCache = loc; saveLoc(); return loc;
            });
        });
    }
    function weatherUrl(loc) {
        return "https://api.open-meteo.com/v1/forecast?latitude=" + encodeURIComponent(loc.lat) +
            "&longitude=" + encodeURIComponent(loc.lon) +
            "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation" +
            "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
            "&hourly=temperature_2m,apparent_temperature" +
            "&timezone=auto&forecast_days=1";
    }
    function parseWeather(loc, data) {
        var cur = data && data.current ? data.current : null;
        if (!cur || !isFinite(Number(cur.temperature_2m))) throw new Error("bad weather");
        var daily = data.daily || {};
        var next = {
            ts: Date.now(),
            city: loc.city || "",
            current: {
                temp: num(cur.temperature_2m, null),
                feels: num(cur.apparent_temperature, null),
                humidity: num(cur.relative_humidity_2m, null),
                code: Math.round(num(cur.weather_code, 0)),
                wind: num(cur.wind_speed_10m, 0),
                precip: num(cur.precipitation, 0)
            },
            daily: {
                max: first(daily.temperature_2m_max, null),
                min: first(daily.temperature_2m_min, null),
                precipProb: first(daily.precipitation_probability_max, 0)
            }
        };
        cache = next;
        saveCache();
    }

    /* ------------------------------ рендер ------------------------------ */

    function mountEl() {
        return document.getElementById("weather-mount");
    }
    function sectionEl() {
        var m = mountEl();
        if (!m) return null;
        var el = m;
        var steps = 0;
        while (el && steps < 5) {
            if (el.getAttribute && el.getAttribute("data-hm-weather") != null) return el;
            el = el.parentNode; steps++;
        }
        return null;
    }
    function setSectionVisible(v) {
        var sec = sectionEl();
        if (sec) sec.style.display = v ? "" : "none";
    }
    function widgetHtml() {
        var c = cache && cache.current;
        if (!c) return "";
        var d = cache.daily || {};
        var cat = category(c.code);
        var desc = describe(c.code);
        var adv = advice(c, d);
        var feels = (c.feels == null || !isFinite(Number(c.feels))) ? c.temp : c.feels;
        var city = cache.city ? esc(cache.city) : "Погода";
        var meta = "ощущается " + fmtTemp(feels);
        if (c.wind != null && isFinite(Number(c.wind))) meta += " · ветер " + Math.round(Number(c.wind)) + " км/ч";
        if (d.min != null && d.max != null && isFinite(Number(d.min)) && isFinite(Number(d.max))) {
            meta += " · днём " + fmtTempShort(d.min) + "…" + fmtTempShort(d.max);
        }
        var h = '';
        h += '<div class="wx-card wx-' + cat + '" data-wx-cat="' + cat + '">';
        h += '<div class="wx-top">';
        h += '<div class="wx-ico">' + svgOpen(c.code) + '</div>';
        h += '<div class="wx-main">';
        h += '<div class="wx-city">' + city + '</div>';
        h += '<div class="wx-line"><span class="wx-temp">' + fmtTemp(c.temp) + '</span><span class="wx-desc">' + esc(desc) + '</span></div>';
        h += '<div class="wx-meta">' + esc(meta) + '</div>';
        h += '</div>';
        h += '</div>';
        h += '<div class="wx-advice"><span class="wx-advice-k">СОВЕТ</span><span class="wx-advice-t">' + esc(adv) + '</span></div>';
        h += '</div>';
        return h;
    }
    function renderWidget() {
        var el = mountEl();
        if (!el) return;
        if (userDismissed) { setSectionVisible(false); return; }
        if (!cache || !cache.current) { renderUnavailable(); return; }
        var html = widgetHtml();
        /* Сравниваем с тем, что реально лежит в элементе: главная может
           перерисоваться и создать новый пустой #weather-mount. */
        if (html && el.getAttribute("data-wx-html") !== html) {
            el.innerHTML = html;
            el.setAttribute("data-wx-html", html);
        }
        setSectionVisible(true);
    }
    function renderUnavailable() {
        var el = mountEl();
        if (!el) return;
        var html = '<div class="wx-unavail">Погода недоступна</div>';
        if (el.getAttribute("data-wx-html") !== html) {
            el.innerHTML = html;
            el.setAttribute("data-wx-html", html);
        }
        /* Секцию целиком не показываем: маленькая строка не мешает главной. */
        setSectionVisible(true);
    }

    /* ------------------------------ обновление ------------------------------ */

    function scheduleNext(ms) {
        if (REFRESH_TIMER) { clearTimeout(REFRESH_TIMER); REFRESH_TIMER = null; }
        REFRESH_TIMER = setTimeout(function () {
            REFRESH_TIMER = null;
            refresh(false);
        }, ms || CACHE_TTL);
    }
    function refresh(force) {
        if (inFlight) return;
        var now = Date.now();
        if (!force && cache && cache.ts && now - num(cache.ts, 0) < CACHE_TTL) {
            renderWidget();
            scheduleNext(CACHE_TTL - (now - cache.ts));
            return;
        }
        inFlight = true;
        var el = mountEl();
        if (el && !cache) {
            /* первая загрузка: тихая строка, без прыжков вёрстки */
            var html = '<div class="wx-loading">Погода загружается…</div>';
            if (el.getAttribute("data-wx-html") !== html) {
                el.innerHTML = html;
                el.setAttribute("data-wx-html", html);
            }
            setSectionVisible(true);
        }
        locate().then(function (loc) {
            return fetchJson(weatherUrl(loc)).then(function (data) { parseWeather(loc, data); });
        }).then(function () {
            inFlight = false;
            renderWidget();
            scheduleNext(CACHE_TTL);
        }).catch(function () {
            inFlight = false;
            if (cache && cache.current) {
                renderWidget();
                scheduleNext(5 * 60 * 1000); /* сеть пропала — попробуем позже, кэш оставляем */
            } else {
                renderUnavailable();
                scheduleNext(10 * 60 * 1000);
            }
        });
    }

    function mount() {
        var el = mountEl();
        if (!el) return;
        if (!cache) loadCache();
        if (cache && cache.current) renderWidget();
        if (!cache || Date.now() - num(cache.ts, 0) >= CACHE_TTL) refresh(false);
        else scheduleNext(CACHE_TTL - (Date.now() - num(cache.ts, 0)));
    }

    /* ------------------------------ наблюдатель ------------------------------ */

    function installObserver() {
        if (observer || typeof MutationObserver !== "function") return;
        var root = document.getElementById("view-home") || document.body;
        if (!root) return;
        observer = new MutationObserver(function () {
            try {
                var sec = document.getElementById("view-home");
                if (sec && sec.classList && sec.classList.contains("active")) mount();
                else if (mountEl()) mount();
            } catch (e) {}
        });
        observer.observe(root, { childList: true, subtree: true });
    }
    function onVisible() {
        safe(function () {
            if (document.visibilityState === "visible") {
                var sec = document.getElementById("view-home");
                if (!sec || (sec.classList && sec.classList.contains("active"))) mount();
            }
        });
    }
    function init() {
        safe(function () {
            var links = document.querySelectorAll('link[rel="stylesheet"]');
            var has = false;
            for (var i = 0; i < links.length; i++) if (/css\/weather\.css/.test(links[i].getAttribute("href") || "")) has = true;
            if (!has) {
                var l = document.createElement("link");
                l.id = "weather-css";
                l.rel = "stylesheet";
                l.href = "css/weather.css";
                (document.head || document.documentElement).appendChild(l);
            }
        });
        mount();
        installObserver();
        document.addEventListener("visibilitychange", onVisible, false);
        window.addEventListener("online", function () { safe(function () { refresh(false); }); }, false);
        window.addEventListener("synapse:reload", function () { safe(function () { mount(); }); }, false);
        safe(function () {
            var arr = window.__APP_MODULES_LIST;
            if (Object.prototype.toString.call(arr) === "[object Array]" && arr.indexOf("weather") < 0) arr.push("weather");
        });
        window.weatherModule = { render: function () { safe(function () { mount(); }); } };
    }

    window.SynapseWeather = {
        refresh: function (force) { refresh(!!force); },
        mount: mount,
        getCache: function () { return cache ? JSON.parse(JSON.stringify(cache)) : null; },
        advice: advice,
        describe: describe,
        category: category,
        fmtTemp: fmtTemp
    };

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
