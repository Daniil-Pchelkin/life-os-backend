/* =====================================================================
   МОДУЛЬ weather/weather — ПОГОДА В HERO-БЛОКЕ ГЛАВНОЙ + МИНИ-СОВЕТ.
   Город по умолчанию определяется по IP (ipwho.is, резерв — ipapi.co),
   но пользователь может выбрать город вручную (Open-Meteo Geocoding).
   Погода берётся из Open-Meteo (без API-ключей, CORS разрешён).
   Кэш — localStorage "synapse_weather_v1": { ts, city, country, current, daily },
   обновление раз в 30 минут и при каждом открытии главной/приложения.
   Ручной выбор города — localStorage "synapse_weather_city_v1" (+ state.weatherCity).
   Виджет рисуется в #hero-weather (слот под датой в hero, его строит ui_home.js).
   Если сети/API нет — строка аккуратно показывает «Погода недоступна»,
   главная не ломается.
   Коды погоды Open-Meteo (WMO): 0 ясно, 1 почти ясно, 2 переменная
   облачность, 3 пасмурно, 45/48 туман, 51–57 морось, 61–67/80–82 дождь,
   71–77/85–86 снег, 95–99 гроза.
   ===================================================================== */
(function () {
    "use strict";

    var CACHE_KEY = "synapse_weather_v1";
    var LOC_KEY = "synapse_weather_loc_v1";
    var CITY_KEY = "synapse_weather_city_v1";
    var CACHE_TTL = 30 * 60 * 1000;
    var LOC_TTL = 7 * 24 * 60 * 60 * 1000;
    var REFRESH_TIMER = null;
    var MOUNT_RETRY = 0;
    var inFlight = false;
    var loadGen = 0;
    var cache = null;
    var locCache = null;
    var observer = null;
    var searchResults = [];
    var searchSeq = 0;
    var searchTimer = null;
    var modalBuilt = false;
    /* После неудачного запроса не долбим сеть на каждую перерисовку главной. */
    var failUntil = 0;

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
    /* Короткий совет для компактной строки в hero (тот же смысл, что advice()). */
    function shortAdvice(c, d) {
        var t = num(c.temp, 0);
        var f = (c.feels == null || !isFinite(Number(c.feels))) ? t : num(c.feels, t);
        var w = num(c.wind, 0);
        var precip = num(c.precip, 0);
        var prob = num(d && d.precipProb, 0);
        var cat = category(c.code);
        if (cat === "storm") return "лучше переждать дома";
        if (cat === "snow") return "обувь нескользящую, выйди заранее";
        if (cat === "rain" || (cat === "drizzle" && (precip > 0.1 || prob >= 70))) return "возьми зонт";
        if (cat === "drizzle") return "зонт не помешает";
        if (t >= 27 || f >= 28) return "пей больше воды";
        if (t <= 5 || f <= 5) return "оденься теплее";
        if (w >= 28) return "застегни куртку";
        if (cat === "fog") return "внимательнее на дороге";
        if (d && isFinite(Number(d.max)) && isFinite(Number(d.min)) && (Number(d.max) - Number(d.min)) >= 12) {
            return "возьми слой одежды";
        }
        if (cat === "clear" && t >= 18) return "день для прогулки";
        if (f <= 10) return "куртка не помешает";
        if (t >= 15) return "можно пройтись пешком";
        return "одевайся по сезону";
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
    function svgPin() {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s6.5-5.4 6.5-11a6.5 6.5 0 1 0-13 0C5.5 15.6 12 21 12 21z"/><circle cx="12" cy="10" r="2.2"/></svg>';
    }
    function svgSearch() {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>';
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

    /* ------------------------- ручной выбор города ------------------------- */

    function normCity(c) {
        if (!c || typeof c !== "object") return null;
        var lat = Number(c.lat), lon = Number(c.lon);
        if (!isFinite(lat) || !isFinite(lon)) return null;
        return {
            id: c.id != null ? c.id : null,
            name: String(c.name || c.city || "").slice(0, 64),
            admin1: String(c.admin1 || c.region || "").slice(0, 64),
            country: String(c.country || c.country_name || "").slice(0, 64),
            country_code: String(c.country_code || "").slice(0, 8),
            lat: lat,
            lon: lon
        };
    }
    function readCityFromState() {
        return safe(function () {
            var s = window.state;
            if (!s) return null;
            var c = null;
            if (s.weatherCity && typeof s.weatherCity === "object") c = s.weatherCity;
            else if (s.modules && s.modules.weatherCity && typeof s.modules.weatherCity === "object") c = s.modules.weatherCity;
            return normCity(c);
        }, null);
    }
    /* Ручной город: localStorage главнее, state — резерв (например, при
       переносе данных между устройствами через сервер). */
    function readCity() {
        var c = safe(function () {
            var raw = localStorage.getItem(CITY_KEY);
            if (!raw) return null;
            return normCity(JSON.parse(raw));
        }, null);
        if (!c) c = readCityFromState();
        return c;
    }
    function saveCity(city) {
        if (city) safe(function () { localStorage.setItem(CITY_KEY, JSON.stringify(city)); });
        else safe(function () { localStorage.removeItem(CITY_KEY); });
        syncStateCity(city);
    }
    function syncStateCity(city) {
        safe(function () {
            var s = window.state;
            if (!s) return;
            if (city) {
                s.weatherCity = city;
                s.modules = s.modules || {};
                s.modules.weatherCity = city;
            } else {
                try { delete s.weatherCity; } catch (e1) {}
                if (s.modules) { try { delete s.modules.weatherCity; } catch (e2) {} }
            }
            if (typeof window.saveState === "function") window.saveState();
        });
    }

    function locFromIpwho(d) {
        if (!d || d.success === false) throw new Error("geo");
        var lat = Number(d.latitude), lon = Number(d.longitude);
        if (!isFinite(lat) || !isFinite(lon)) throw new Error("geo");
        return {
            lat: lat, lon: lon,
            city: String(d.city || d.region || "").slice(0, 48),
            admin1: String(d.region || "").slice(0, 48),
            country: String(d.country || "").slice(0, 48),
            country_code: String(d.country_code || "").slice(0, 8),
            ts: Date.now()
        };
    }
    function locFromIpapi(d) {
        if (!d || d.error) throw new Error("geo");
        var lat = Number(d.latitude), lon = Number(d.longitude);
        if (!isFinite(lat) || !isFinite(lon)) throw new Error("geo");
        return {
            lat: lat, lon: lon,
            city: String(d.city || d.region || "").slice(0, 48),
            admin1: String(d.region || "").slice(0, 48),
            country: String(d.country_name || d.country || "").slice(0, 48),
            country_code: String(d.country_code || "").slice(0, 8),
            ts: Date.now()
        };
    }
    function locateAuto() {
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
    /* Локация для прогноза: выбранный вручную город или автоопределение по IP. */
    function resolveLoc() {
        var city = readCity();
        if (city) {
            return Promise.resolve({
                lat: city.lat, lon: city.lon,
                city: city.name, admin1: city.admin1, country: city.country,
                country_code: city.country_code, manual: true, id: city.id
            });
        }
        return locateAuto().then(function (loc) {
            loc = loc || {};
            return {
                lat: loc.lat, lon: loc.lon,
                city: loc.city || "", admin1: loc.admin1 || "",
                country: loc.country || "", country_code: loc.country_code || "",
                manual: false
            };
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
            admin1: loc.admin1 || "",
            country: loc.country || "",
            country_code: loc.country_code || "",
            lat: num(loc.lat, null),
            lon: num(loc.lon, null),
            manual: !!loc.manual,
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
    function cityLabel(src) {
        if (!src) return "";
        var c = src.city || src.name || "";
        var country = src.country || "";
        if (c && country) return c + ", " + country;
        return c || country || src.admin1 || "";
    }

    /* ------------------------------ рендер ------------------------------ */

    function mountEl() {
        return document.getElementById("hero-weather") || document.getElementById("weather-mount");
    }
    function setHtml(el, html) {
        if (!el) return;
        if (el.getAttribute("data-wx-html") !== html) {
            el.innerHTML = html;
            el.setAttribute("data-wx-html", html);
        }
    }
    function widgetHtml() {
        var c = cache && cache.current;
        if (!c) return "";
        var d = cache.daily || {};
        var cat = category(c.code);
        var desc = describe(c.code);
        var feels = (c.feels == null || !isFinite(Number(c.feels))) ? c.temp : c.feels;
        var label = cityLabel(cache) || "Погода";
        var adv = shortAdvice(c, d);
        var title = label + " · " + desc + ", ощущается " + fmtTemp(feels) + " · " + adv + ". Нажми, чтобы выбрать город.";
        var h = '';
        h += '<button type="button" class="wx-hero wx-' + cat + '" data-wx-cat="' + cat + '" aria-haspopup="dialog" title="' + esc(title) + '">';
        h += '<span class="wx-h-ico" aria-hidden="true">' + svgOpen(c.code) + '</span>';
        h += '<span class="wx-h-body">';
        h += '<span class="wx-h-l1">';
        h += '<span class="wx-h-temp">' + fmtTemp(c.temp) + '</span>';
        h += '<span class="wx-h-desc">' + esc(desc) + '</span>';
        h += '<span class="wx-h-feels">ощущается ' + fmtTemp(feels) + '</span>';
        h += '</span>';
        h += '<span class="wx-h-l2">';
        h += '<span class="wx-h-city">' + esc(label) + '</span>';
        h += '<span class="wx-h-dot" aria-hidden="true">·</span>';
        h += '<span class="wx-h-adv">' + esc(adv) + '</span>';
        h += '</span>';
        h += '</span>';
        h += '</button>';
        return h;
    }
    function renderWidget() {
        var el = mountEl();
        if (!el) return;
        if (!cache || !cache.current) { renderUnavailable(); return; }
        setHtml(el, widgetHtml());
    }
    function renderLoading() {
        var el = mountEl();
        if (!el) return;
        setHtml(el, '<button type="button" class="wx-hero wx-state" aria-haspopup="dialog" title="Выбрать город">' +
            '<span class="wx-h-state">Погода загружается…</span></button>');
    }
    function renderUnavailable() {
        var el = mountEl();
        if (!el) return;
        var html = '<button type="button" class="wx-hero wx-state wx-unavail" aria-haspopup="dialog" title="Выбрать город">' +
            '<span class="wx-h-state">Погода недоступна</span>' +
            '<span class="wx-h-pick">выбрать город</span></button>';
        setHtml(el, html);
    }

    /* ------------------------------ обновление ------------------------------ */

    function scheduleNext(ms) {
        if (REFRESH_TIMER) { clearTimeout(REFRESH_TIMER); REFRESH_TIMER = null; }
        REFRESH_TIMER = setTimeout(function () {
            REFRESH_TIMER = null;
            refresh(false);
        }, ms || CACHE_TTL);
    }
    function resetWeatherState() {
        loadGen++;
        inFlight = false;
        cache = null;
        failUntil = 0;
        if (REFRESH_TIMER) { clearTimeout(REFRESH_TIMER); REFRESH_TIMER = null; }
        safe(function () { localStorage.removeItem(CACHE_KEY); });
    }
    function refresh(force) {
        if (inFlight) return;
        var now = Date.now();
        if (!force && failUntil && now < failUntil) {
            if (cache && cache.current) renderWidget(); else renderUnavailable();
            scheduleNext(failUntil - now);
            return;
        }
        if (!force && cache && cache.ts && now - num(cache.ts, 0) < CACHE_TTL) {
            renderWidget();
            scheduleNext(CACHE_TTL - (now - cache.ts));
            return;
        }
        inFlight = true;
        var gen = ++loadGen;
        var el = mountEl();
        if (el && !cache) renderLoading();
        resolveLoc().then(function (loc) {
            return fetchJson(weatherUrl(loc)).then(function (data) {
                if (gen !== loadGen) return;
                parseWeather(loc, data);
                failUntil = 0;
            });
        }).then(function () {
            if (gen !== loadGen) return;
            inFlight = false;
            renderWidget();
            scheduleNext(CACHE_TTL);
        }).catch(function () {
            if (gen !== loadGen) return;
            inFlight = false;
            if (cache && cache.current) {
                failUntil = Date.now() + 5 * 60 * 1000;
                renderWidget();
                scheduleNext(5 * 60 * 1000); /* сеть пропала — попробуем позже, кэш оставляем */
            } else {
                failUntil = Date.now() + 10 * 60 * 1000;
                renderUnavailable();
                scheduleNext(10 * 60 * 1000);
            }
        });
    }

    function cacheMatchesCity() {
        if (!cache) return true;
        var manual = readCity();
        if (manual) {
            if (cache.lat == null || cache.lon == null) return false;
            return Math.abs(num(cache.lat, 999) - manual.lat) < 0.01 &&
                Math.abs(num(cache.lon, 999) - manual.lon) < 0.01;
        }
        /* Ручной город сбросили (в т.ч. в другой вкладке) — старый кэш не при делах. */
        return !cache.manual;
    }
    function mount() {
        var el = mountEl();
        if (!el) {
            /* hero строится ui_home.js после первого apply — подождём немного */
            if (MOUNT_RETRY < 12) {
                MOUNT_RETRY++;
                setTimeout(function () { safe(function () { mount(); }); }, 300);
            }
            return;
        }
        MOUNT_RETRY = 0;
        if (!cache) loadCache();
        if (cache && !cacheMatchesCity()) {
            cache = null;
            safe(function () { localStorage.removeItem(CACHE_KEY); });
        }
        if (cache && cache.current) {
            /* Кэш мог быть отрисован до смены города: сверяем координаты. */
            renderWidget();
        }
        if (!cache || Date.now() - num(cache.ts, 0) >= CACHE_TTL) refresh(false);
        else scheduleNext(CACHE_TTL - (Date.now() - num(cache.ts, 0)));
    }

    /* ------------------------------ выбор города ------------------------------ */

    function resultsHint(text) {
        var box = document.getElementById("wx-city-results");
        if (!box) return;
        box.innerHTML = '<div class="wx-res-hint">' + esc(text) + '</div>';
    }
    function renderResults(list, query) {
        var box = document.getElementById("wx-city-results");
        if (!box) return;
        searchResults = list || [];
        if (!searchResults.length) {
            resultsHint("Город «" + query + "» не найден. Попробуй другое название.");
            return;
        }
        var manual = readCity();
        var h = "";
        for (var i = 0; i < searchResults.length; i++) {
            var r = searchResults[i];
            if (!r) continue;
            var sub = [r.admin1, r.country].filter(function (x) { return !!x; }).join(", ");
            var sel = manual && Math.abs(manual.lat - Number(r.latitude)) < 0.01 && Math.abs(manual.lon - Number(r.longitude)) < 0.01;
            h += '<button type="button" class="wx-res' + (sel ? " is-sel" : "") + '" role="option" aria-selected="' + (sel ? "true" : "false") + '" data-wx-idx="' + i + '">';
            h += '<span class="wx-res-main">';
            h += '<span class="wx-res-name">' + esc(r.name || "") + '</span>';
            if (sub) h += '<span class="wx-res-sub">' + esc(sub) + '</span>';
            h += '</span>';
            h += '<span class="wx-res-pin" aria-hidden="true">' + svgPin() + '</span>';
            h += '</button>';
        }
        box.innerHTML = h;
    }
    function doSearch(q) {
        var seq = ++searchSeq;
        resultsHint("Ищем…");
        var url = "https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(q) + "&count=6&language=ru&format=json";
        fetchJson(url).then(function (data) {
            if (seq !== searchSeq) return;
            var list = (data && Object.prototype.toString.call(data.results) === "[object Array]") ? data.results : [];
            renderResults(list, q);
        }).catch(function () {
            if (seq !== searchSeq) return;
            resultsHint("Не удалось найти города. Проверь соединение и попробуй ещё раз.");
        });
    }
    function onQueryInput() {
        var input = document.getElementById("wx-city-q");
        if (!input) return;
        var q = String(input.value || "").replace(/^\s+|\s+$/g, "");
        if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
        if (q.length < 2) {
            searchSeq++;
            searchResults = [];
            resultsHint(q ? "Введи хотя бы 2 буквы" : "Начни вводить название города");
            return;
        }
        searchTimer = setTimeout(function () {
            searchTimer = null;
            doSearch(q);
        }, 350);
    }
    function ensureModal() {
        if (modalBuilt) return document.getElementById("wx-city-modal");
        if (!document.body) return null;
        var wrap = document.createElement("div");
        wrap.className = "wx-modal";
        wrap.id = "wx-city-modal";
        wrap.setAttribute("role", "dialog");
        wrap.setAttribute("aria-modal", "true");
        wrap.setAttribute("aria-labelledby", "wx-city-title");
        wrap.setAttribute("aria-hidden", "true");
        wrap.innerHTML =
            '<div class="wx-modal-sheet" role="document">' +
            '<div class="wx-modal-head">' +
            '<div class="wx-modal-titles">' +
            '<div class="wx-modal-k">ПОГОДА</div>' +
            '<div class="wx-modal-t" id="wx-city-title">Город</div>' +
            '</div>' +
            '<button type="button" class="wx-modal-x" data-wx-close aria-label="Закрыть">×</button>' +
            '</div>' +
            '<div class="wx-search">' +
            '<span class="wx-search-ico" aria-hidden="true">' + svgSearch() + '</span>' +
            '<input class="wx-search-in" id="wx-city-q" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Найди свой город…" aria-label="Поиск города">' +
            '</div>' +
            '<div class="wx-results" id="wx-city-results" role="listbox" aria-label="Города"></div>' +
            '<button type="button" class="wx-auto" id="wx-city-auto">' +
            '<span class="wx-auto-ico" aria-hidden="true">' + svgPin() + '</span>' +
            '<span class="wx-auto-t">Определять автоматически</span>' +
            '<span class="wx-auto-s">по IP</span>' +
            '</button>' +
            '<div class="wx-modal-note" id="wx-city-note"></div>' +
            '</div>';
        document.body.appendChild(wrap);
        modalBuilt = true;
        var input = document.getElementById("wx-city-q");
        if (input) {
            input.addEventListener("input", onQueryInput, false);
            input.addEventListener("keydown", function (e) {
                if (e && e.key === "Enter") {
                    e.preventDefault();
                    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
                    var q = String(input.value || "").replace(/^\s+|\s+$/g, "");
                    if (q.length >= 2) doSearch(q);
                }
            }, false);
        }
        return wrap;
    }
    function currentNote() {
        var manual = readCity();
        if (manual) {
            var l = cityLabel(manual);
            return "Сейчас выбран вручную: " + (l || "город") + ". Прогноз строится по его координатам.";
        }
        if (cache && cache.city) {
            return "Сейчас определяется автоматически: " + cityLabel(cache) + ". Прогноз по координатам из сети.";
        }
        return "Сейчас город определяется автоматически по IP. Прогноз строится по его координатам.";
    }
    function openModal() {
        var modal = ensureModal();
        if (!modal) return;
        var input = document.getElementById("wx-city-q");
        if (input) input.value = "";
        searchSeq++;
        searchResults = [];
        resultsHint("Начни вводить название города");
        var note = document.getElementById("wx-city-note");
        if (note) note.textContent = currentNote();
        modal.classList.add("is-open");
        modal.setAttribute("aria-hidden", "false");
        if (input) {
            var coarse = safe(function () { return window.matchMedia && window.matchMedia("(pointer: coarse)").matches; }, false);
            if (!coarse) setTimeout(function () { safe(function () { input.focus(); }); }, 60);
        }
    }
    function closeModal() {
        var modal = document.getElementById("wx-city-modal");
        if (!modal) return;
        modal.classList.remove("is-open");
        modal.setAttribute("aria-hidden", "true");
    }
    function chooseCity(r) {
        var city = normCity({
            id: r.id, name: r.name, admin1: r.admin1, country: r.country,
            country_code: r.country_code, lat: r.latitude, lon: r.longitude
        });
        if (!city) return;
        saveCity(city);
        resetWeatherState();
        closeModal();
        renderLoading();
        refresh(true);
    }
    function resetAuto() {
        saveCity(null);
        resetWeatherState();
        closeModal();
        renderLoading();
        refresh(true);
    }

    /* ------------------------------ наблюдатель ------------------------------ */

    function installObserver() {
        if (observer || typeof MutationObserver !== "function") return;
        var root = document.getElementById("view-home") || document.body;
        if (!root) return;
        observer = new MutationObserver(function (muts) {
            try {
                /* Собственная перерисовка виджета не должна запускать mount():
                   иначе при недоступной сети получится бесконечный цикл. */
                var host = mountEl();
                if (host && muts && muts.length) {
                    var allOwn = true;
                    for (var i = 0; i < muts.length; i++) {
                        if (!(muts[i].target === host || host.contains(muts[i].target))) { allOwn = false; break; }
                    }
                    if (allOwn) return;
                }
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
    function onDocClick(e) {
        var t = e && e.target;
        if (!t || !t.closest) return;
        safe(function () {
            if (t.closest("#hero-weather .wx-hero") || t.closest("#weather-mount .wx-card") || t.closest(".wx-hero")) {
                e.preventDefault();
                openModal();
                return;
            }
            if (t.closest("[data-wx-close]")) {
                closeModal();
                return;
            }
            var modal = document.getElementById("wx-city-modal");
            if (modal && t === modal) {
                closeModal();
                return;
            }
            var res = t.closest(".wx-res");
            if (res) {
                var idx = Number(res.getAttribute("data-wx-idx"));
                if (isFinite(idx) && searchResults[idx]) chooseCity(searchResults[idx]);
                return;
            }
            if (t.closest("#wx-city-auto")) {
                resetAuto();
                return;
            }
        });
    }
    function onDocKey(e) {
        if (e && (e.key === "Escape" || e.key === "Esc")) {
            var modal = document.getElementById("wx-city-modal");
            if (modal && modal.classList.contains("is-open")) closeModal();
        }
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
        document.addEventListener("click", onDocClick, false);
        document.addEventListener("keydown", onDocKey, false);
        mount();
        installObserver();
        document.addEventListener("visibilitychange", onVisible, false);
        window.addEventListener("online", function () { safe(function () { failUntil = 0; refresh(false); }); }, false);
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
        openCityPicker: openModal,
        getCache: function () { return cache ? JSON.parse(JSON.stringify(cache)) : null; },
        getCity: function () { return readCity(); },
        advice: advice,
        shortAdvice: shortAdvice,
        describe: describe,
        category: category,
        fmtTemp: fmtTemp
    };

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
