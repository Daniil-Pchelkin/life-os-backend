/* UI v2: главная — hero, компактный помощник, полоса сфер, спокойная лента дня.
   Модуль только оформляет существующие блоки (#view-home, #home-panel,
   #hudbar-panel, #assistant-panel): id, onclick, data-* и логика home.js /
   hudbar.js не меняются. Переживает повторный рендер через MutationObserver.
   ES5, без внешних зависимостей. */
(function () {
    "use strict";
    if (typeof window === "undefined" || typeof document === "undefined") return;

    var HOST_ID = "view-home";
    var PANEL_ID = "home-panel";
    var HUD_ID = "hudbar-panel";
    var ASSIST_ID = "assistant-panel";
    var STYLE_ID = "u2-home-css";
    var HERO_ID = "u2-hero";
    var TRIGGER_ID = "u2-assist-open";
    var NOTE_ID = "u2-sph-note";
    var TRIGGER_POS_KEY = "synapse_ai_trigger_pos_v1";

    var PULSE_OPEN = false;
    var MORE_OPEN = false;
    var ASSIST_OPEN = false;
    var ASSIST_RETURN_FOCUS = null;
    var ASSIST_BODY_OVERFLOW = null;
    var TRIGGER_SUPPRESS_CLICK = false;
    var TRIGGER_WIDTH = 48;
    var TRIGGER_HEIGHT = 48;

    var applyTimer = null;
    var observer = null;
    var attrObserver = null;
    var wasActive = false;
    var noteTimer = null;
    var bootTries = 0;

    var REDUCE = false;
    try {
        REDUCE = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (e) { REDUCE = false; }

    var CSS = [
/* ---------- токены и базовый тон главной ---------- */
":root{--u2-bg:#0a0a0c;--u2-bg-soft:#0e0f12;--u2-panel:#131418;--u2-panel-2:#17181d;" +
"--u2-line:rgba(232,226,213,.09);--u2-line-2:rgba(232,226,213,.16);--u2-amber:#e2be7d;" +
"--u2-amber-hi:#f7e3b6;--u2-amber-dim:#a8946a;--u2-text:#ede8dd;--u2-muted:#a39c8e;--u2-dim:#8b857a;" +
"--u2-ok:#86b58d;--u2-danger:#d96b43;--u2-radius:18px;" +
"--u2-ease:cubic-bezier(.22,.61,.36,1);--u2-sans:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;" +
"--u2-mono:'JetBrains Mono',ui-monospace,SFMono-Regular,Consolas,monospace;}",
"#view-home{font-family:var(--u2-sans);font-size:15px;line-height:1.5;color:var(--u2-text);-webkit-font-smoothing:antialiased}",

/* ---------- каскад появления (класс .u2-c вешает JS один раз) ---------- */
"#view-home .u2-c{animation:u2-rise .52s var(--u2-ease) backwards;animation-delay:calc(var(--u2-d,0ms) + var(--u2-i,0) * 38ms)}",
"#view-home #home-panel .hm-acts > button.hm-act.u2-c{animation:u2-rise .5s var(--u2-ease) backwards;animation-delay:calc(var(--u2-d,0ms) + var(--u2-i,0) * 55ms)}",

/* ---------- hero: дата, серия, уровень, фокус дня ---------- */
"#view-home #u2-hero{position:relative;overflow:hidden;margin:0 0 10px;padding:18px 18px 16px;" +
"border:1px solid rgba(232,226,213,.1);border-radius:22px;color:var(--u2-text);" +
"background:radial-gradient(120% 120% at 94% -12%,rgba(226,190,125,.26),rgba(226,190,125,.08) 42%,transparent 68%)," +
"radial-gradient(90% 80% at 0% 100%,rgba(122,167,255,.07),transparent 70%)," +
"linear-gradient(158deg,#1a1713 0%,#131317 56%,#0e0f12 100%);" +
"box-shadow:0 18px 40px rgba(0,0,0,.45),inset 0 1px 0 rgba(247,227,182,.07);}",
"#view-home #u2-hero .u2-hero-bg{position:absolute;inset:0;pointer-events:none;overflow:hidden}",
"#view-home #u2-hero .u2-orbits{position:absolute;right:-50px;top:-62px;width:310px;height:270px;opacity:.55}",
"#view-home #u2-hero .u2-hero-top{position:relative;display:flex;align-items:flex-start;justify-content:space-between;gap:12px}",
"#view-home #u2-hero .u2-hero-main{min-width:0;padding-top:2px}",
"#view-home #u2-hero .u2-date{margin:0}",
"#view-home #u2-hero .u2-date-num{display:block;font:500 32px/1.06 var(--u2-sans);letter-spacing:-.02em;color:#f7f1e4}",
"#view-home #u2-hero .u2-date-sub{display:block;margin-top:8px;font:11px/1.35 var(--u2-mono);letter-spacing:.13em;text-transform:uppercase;color:var(--u2-muted)}",
"/* погода: компактная строка под датой, без отдельной панели */" +
"#view-home #u2-hero .u2-hero-wx{margin-top:10px}" +
"#view-home #u2-hero .u2-hero-wx:empty{display:none}",

/* серия: кольцо + знак «серии пока нет» */
 "#view-home #u2-hero .u2-streak{--u2-ring:78px;position:relative;flex:0 0 auto;width:96px;display:flex;flex-direction:column;align-items:center;gap:7px}",
 "#view-home #u2-hero .u2-streak-creature{position:absolute;z-index:3;top:-2px;left:50%;width:calc(var(--u2-ring) * .46);height:calc(var(--u2-ring) * .46);margin-left:calc(var(--u2-ring) * -.23);transform:scale(var(--u2-creature-scale,1));transform-origin:center top;transition:transform .45s var(--u2-ease),filter .3s;animation:u2-creature-float 3s ease-in-out infinite;pointer-events:none}",
 "#view-home #u2-hero .u2-streak-creature svg{display:block;width:100%;height:100%;overflow:visible}",
 "@keyframes foxRise{0%{opacity:0}35%{opacity:.58}100%{opacity:0;transform:translate(-2px,-9px)}}",
 "@keyframes foxBurn{50%{transform:skewX(-5deg) scaleY(.78)}}",
 ".u2-streak-creature .fx-fire{transform-origin:bottom;transform-box:fill-box;animation:foxBurn .58s ease-in-out infinite}",
 ".u2-streak-creature .fx-smoke{animation:foxRise 2s linear infinite}.u2-streak-creature .fx-spark{animation:foxRise .92s linear infinite}",
 ".u2-streak-creature g[transform] .fx-fire,.u2-streak-creature g[transform] .fx-smoke{animation-delay:-.8s}",
 "@media (prefers-reduced-motion: reduce){#view-home #u2-hero .u2-streak-creature,#view-home #u2-hero .u2-streak-creature *{animation:none;transition:none}}",
"#view-home #u2-hero .u2-ring{display:block;width:var(--u2-ring);height:var(--u2-ring);transform:rotate(-90deg)}",
"#view-home #u2-hero .u2-ring-bg{fill:none;stroke:rgba(232,226,213,.1);stroke-width:4.5}",
"#view-home #u2-hero .u2-ring-val{fill:none;stroke:url(#u2g-ring);stroke-width:4.5;stroke-linecap:round;" +
"stroke-dasharray:157.1;stroke-dashoffset:var(--u2-off,157.1);" +
"animation:u2-ring .72s var(--u2-ease) backwards;filter:drop-shadow(0 0 5px rgba(226,190,125,.35))}",
 "#view-home #u2-hero .u2-ring-num{position:absolute;left:0;right:0;top:calc(var(--u2-ring) / 2 + 9px);transform:translateY(-50%);z-index:5;" +
"text-align:center;font:600 23px/1 var(--u2-mono);color:var(--u2-amber-hi);font-variant-numeric:tabular-nums}",
"#view-home #u2-hero .u2-ring-cap{display:block;white-space:nowrap;text-align:center;font:11.5px/1.3 var(--u2-sans);" +
"letter-spacing:.01em;text-transform:none;color:var(--u2-muted)}",
"#view-home #u2-hero .u2-streak-reward{display:block;min-height:14px;max-width:110px;text-align:center;font:9px/1.25 var(--u2-sans);color:var(--u2-amber-dim)}",
"#view-home #u2-hero .u2-streak-mark{position:absolute;top:-5px;right:-1px;z-index:2;width:24px;height:24px;display:none;" +
"color:var(--u2-amber);pointer-events:none;filter:drop-shadow(0 0 6px rgba(226,190,125,.45))}",
"#view-home #u2-hero .u2-streak-mark svg{display:block;width:100%;height:100%}",
"#view-home #u2-hero .u2-streak.is-zero .u2-streak-mark{display:block}",
"#view-home #u2-hero .u2-streak.is-zero .u2-ring-bg{stroke:rgba(232,226,213,.17);stroke-dasharray:2 6}",
"#view-home #u2-hero .u2-streak.is-zero .u2-ring-val{opacity:0;animation:none}",
"#view-home #u2-hero .u2-streak.is-zero .u2-ring-num{color:#cbc4b5;font-weight:500}",
"#view-home #u2-hero .u2-streak.is-zero .u2-ring-cap{color:var(--u2-amber-dim)}",
"#view-home #u2-hero .u2-streak .u2-streak-dot:not(.is-live){display:none}",
"#view-home #u2-hero .u2-streak .u2-streak-dot.is-live{top:0;right:2px}",

/* уровень (home_level.css) — плоская строка внутри hero, без «коробки в коробке» */
"#view-home #u2-hero .u2-level{display:flex;align-items:center;gap:11px;margin:10px 0 0;padding:10px 0 0;" +
"border:0;border-top:1px solid rgba(232,226,213,.09);border-radius:0;background:none;box-shadow:none;overflow:visible}",
"#view-home #u2-hero .u2-lvl-badge{min-width:0;padding-right:11px;gap:2px;border-right:1px solid rgba(232,226,213,.09)}",
"#view-home #u2-hero .u2-lvl-k{font:11px/1.2 var(--u2-mono);letter-spacing:.12em;text-transform:uppercase;color:var(--u2-muted)}",
"#view-home #u2-hero .u2-lvl-n{font:600 24px/1 var(--u2-mono);letter-spacing:-.02em;color:var(--u2-amber-hi);" +
"background:none;-webkit-text-fill-color:currentColor;filter:none}",
"#view-home #u2-hero .u2-lvl-body{gap:5px}",
"#view-home #u2-hero .u2-lvl-row{align-items:baseline}",
"#view-home #u2-hero .u2-lvl-xp{font:12px/1.2 var(--u2-mono);letter-spacing:.02em;color:var(--u2-amber-hi);font-variant-numeric:tabular-nums}",
"#view-home #u2-hero .u2-lvl-xp b{font-size:13px;font-weight:600}",
"#view-home #u2-hero .u2-lvl-xpt{font-size:11px;letter-spacing:.02em;color:var(--u2-muted)}",
"#view-home #u2-hero .u2-lvl-next{font:11px/1.2 var(--u2-sans);letter-spacing:.02em;text-transform:none;color:var(--u2-muted)}",
"#view-home #u2-hero .u2-lvl-track{height:4px;background:rgba(232,226,213,.08);box-shadow:none}",
"#view-home #u2-hero .u2-lvl-spark{display:none}",

/* фокус дня */
"#view-home #u2-hero .u2-focus{position:relative;display:flex;align-items:flex-start;gap:11px;margin-top:12px;padding:11px 0 0;" +
"border:0;border-top:1px solid rgba(232,226,213,.09);border-radius:0;background:none}",
"#view-home #u2-hero .u2-focus-ico{flex:0 0 auto;display:flex;width:30px;height:30px;align-items:center;justify-content:center;" +
"border-radius:9px;background:rgba(226,190,125,.1);border:1px solid rgba(226,190,125,.2);color:var(--u2-amber)}",
"#view-home #u2-hero .u2-focus-ico svg{width:15px;height:15px}",
"#view-home #u2-hero .u2-focus-body{display:flex;flex-direction:column;gap:3px;flex:1 1 auto;min-width:0}",
"#view-home #u2-hero .u2-focus-k{display:block;font:11px/1.3 var(--u2-mono);letter-spacing:.14em;text-transform:uppercase;color:var(--u2-amber-dim)}",
"#view-home #u2-hero .u2-focus-t{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;" +
"min-width:0;margin:0;font:15.5px/1.45 var(--u2-sans);color:#f3eee3}",

/* ---------- помощник: фирменный голосовой орб ---------- */
  "#u2-assist-open{position:fixed;right:18px;bottom:calc(92px + env(safe-area-inset-bottom));z-index:1200;display:flex;align-items:center;justify-content:center;gap:0;width:58px;min-width:58px;height:58px;min-height:58px;margin:0;padding:0;" +
 "touch-action:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;" +
"border:1px solid rgba(255,239,203,.65);border-radius:50%;text-align:left;font-family:var(--u2-sans);color:#1b150d;" +
"background:radial-gradient(circle at 30% 22%,rgba(255,248,226,.95),rgba(255,248,226,0) 35%),linear-gradient(145deg,#f7e2b1 0%,#e5b76c 46%,#a9732f 100%);cursor:pointer;" +
"box-shadow:0 0 0 4px rgba(226,190,125,.14),0 14px 32px rgba(0,0,0,.46),0 0 26px rgba(226,190,125,.36);transition:transform .2s var(--u2-ease),box-shadow .2s var(--u2-ease),opacity .2s}",
 "#u2-assist-open:before{content:'';position:absolute;inset:-7px;border-radius:50%;border:1px solid rgba(226,190,125,.32);animation:u2-orb-ring 2.6s ease-out infinite;pointer-events:none}",
 "@keyframes u2-orb-ring{0%{transform:scale(.84);opacity:.85}70%{transform:scale(1.18);opacity:0}100%{transform:scale(1.18);opacity:0}}",
 "#u2-assist-open:hover{transform:translateY(-1px) scale(1.03);box-shadow:0 0 0 5px rgba(226,190,125,.17),0 18px 36px rgba(0,0,0,.5),0 0 32px rgba(226,190,125,.44)}",
 "#u2-assist-open:active{transform:scale(.97)}",
 "#u2-assist-open:focus-visible{outline:2px solid rgba(226,190,125,.75);outline-offset:3px}",
 "#u2-assist-open .u2-as-ico{flex:0 0 auto;display:flex;width:58px;height:58px;align-items:center;justify-content:center;" +
"border-radius:50%;background:transparent;border:0;color:#1a140c;pointer-events:none}",
 "#u2-assist-open .u2-as-ico svg{width:27px;height:27px}",
 "#u2-assist-open .u2-as-body{display:none}",
"#u2-assist-open .u2-as-k{display:block;font:600 12px/1.25 var(--u2-sans);letter-spacing:.01em;text-transform:none;color:var(--u2-amber-dim)}",
"#u2-assist-open .u2-as-ph{display:block;margin-top:2px;font:15px/1.35 var(--u2-sans);color:#f0ebe0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
 "#u2-assist-open .u2-as-chev{display:none}",
"#u2-assist-open .u2-as-chev svg{width:15px;height:15px}",
 "#u2-assist-open.is-open{border-color:rgba(226,190,125,.28);opacity:0;pointer-events:none}",
  "#u2-assist-open.u2-dragging{transition:none;cursor:grabbing;transform:scale(1.07);box-shadow:0 16px 34px rgba(0,0,0,.46),0 0 30px rgba(226,190,125,.4)}",

/* ---------- помощник: раскрытая панель ---------- */
 "#assistant-panel{position:fixed;inset:0;z-index:1300;display:flex;flex-direction:column;max-height:none;overflow:auto;opacity:0;visibility:hidden;pointer-events:none;" +
 "margin:0;padding:calc(clamp(54px,8vh,96px) + env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) calc(28px + env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));border-width:0;border-radius:0;box-sizing:border-box;font-family:var(--u2-sans);" +
"transition:opacity .26s var(--u2-ease),visibility 0s linear .26s;}",
 "#assistant-panel.u2-open{opacity:1;visibility:visible;pointer-events:auto;" +
 "margin:0;border-width:0;border-color:var(--u2-line);" +
"background:linear-gradient(180deg,var(--u2-panel-2),var(--u2-panel));box-shadow:0 12px 30px rgba(0,0,0,.32);" +
 "transition-delay:0s;background:rgba(10,10,12,.97);}",
 "#assistant-panel.u2-open .assist-chat{flex:1 1 auto;max-height:none;min-height:80px}",
 "#assistant-panel.u2-open .assist-input-row,#assistant-panel.u2-open .assist-actions,#assistant-panel.u2-open .assist-examples,#assistant-panel.u2-open .assist-hint{flex:0 0 auto}",
 "#assistant-panel.u2-open:before{content:'SYNAPSE // ИИ-ПОМОЩНИК';position:fixed;top:calc(18px + env(safe-area-inset-top));left:max(16px,env(safe-area-inset-left));font:600 12px/1 var(--u2-mono);letter-spacing:.12em;color:var(--u2-amber)}",
"#assistant-panel .micro-row{display:none}",
"#assistant-panel [hidden]{display:none !important}",
"#assistant-panel .assist-hint{margin:0 0 12px;padding-right:32px;font:13px/1.55 var(--u2-sans);letter-spacing:0;text-transform:none;color:var(--u2-muted)}",
"#assistant-panel .assist-input{width:100%;min-height:92px;padding:13px;box-sizing:border-box;resize:vertical;" +
"border:1px solid var(--u2-line-2);border-radius:13px;background:rgba(0,0,0,.32);color:var(--u2-text);" +
"font:15px/1.5 var(--u2-sans);outline:none;transition:border-color .2s,box-shadow .2s}",
"#assistant-panel .assist-input:focus{border-color:rgba(226,190,125,.42);box-shadow:0 0 0 3px rgba(226,190,125,.08)}",
"#assistant-panel .assist-input::placeholder{color:#7c766b}",
"#assistant-panel .assist-mic{width:54px;min-height:54px;flex:0 0 54px;border-radius:13px;border:1px solid var(--u2-line-2);" +
"background:rgba(226,190,125,.07);color:var(--u2-amber);font-size:20px;cursor:pointer;transition:background .2s,transform .15s}",
"#assistant-panel .assist-mic:hover{background:rgba(226,190,125,.14)}",
"#assistant-panel .assist-mic:active{transform:scale(.96)}",
"#assistant-panel .assist-actions{display:flex;gap:9px;margin-top:10px}",
"#assistant-panel .assist-btn{flex:1 1 0;min-height:46px;border-radius:13px;border:1px solid var(--u2-line-2);" +
"background:transparent;color:var(--u2-text);font:600 12px/1 var(--u2-sans);letter-spacing:.05em;text-transform:uppercase;cursor:pointer;" +
"transition:background .18s,border-color .18s,transform .15s}",
"#assistant-panel .assist-btn:hover{background:rgba(226,190,125,.07);border-color:rgba(226,190,125,.34)}",
"#assistant-panel .assist-btn:active{transform:scale(.98)}",
"#assistant-panel #assist-understand{background:var(--u2-amber);border-color:var(--u2-amber);color:#15120d;font-weight:700}",
"#assistant-panel #assist-understand:hover{background:var(--u2-amber-hi);border-color:var(--u2-amber-hi)}",
"#assistant-panel .assist-result,.u2-result{overflow-wrap:anywhere}",
"#assistant-panel #assist-result{margin-top:10px;padding:13px;border:1px solid var(--u2-line);border-radius:13px;" +
"background:rgba(0,0,0,.26);font:13.5px/1.6 var(--u2-sans);color:var(--u2-text);text-transform:none;letter-spacing:0}",
"#assistant-panel #assist-example-list{padding:11px;border:1px dashed var(--u2-line-2);border-radius:13px;" +
"font:13px/1.6 var(--u2-sans);color:var(--u2-muted);text-transform:none;letter-spacing:0}",
"#u2-assist-close{position:fixed;top:calc(10px + env(safe-area-inset-top));right:max(10px,env(safe-area-inset-right));z-index:2;width:44px;height:44px;display:flex;align-items:center;justify-content:center;" +
"border:1px solid var(--u2-line);border-radius:10px;background:rgba(0,0,0,.2);color:var(--u2-muted);font:17px/1 var(--u2-sans);cursor:pointer;padding:0}",
"#u2-assist-close:hover{color:var(--u2-text);border-color:var(--u2-line-2)}",

/* ---------- сферы: 8 плиток 4×2, у каждой свой цвет ---------- */
"#view-home #hudbar-panel{margin:0 0 4px;font-family:var(--u2-sans)}",
"#view-home #hudbar-panel .hb-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin:0 2px 10px}",
"#view-home #hudbar-panel .hb-head > *{font:12px/1.3 var(--u2-sans);letter-spacing:.01em;text-transform:none;color:var(--u2-muted)}",
"#view-home #hudbar-panel .hb-head > *:first-child{color:var(--u2-text);font:600 16px/1.3 var(--u2-sans);letter-spacing:0}",
"#view-home #hudbar-panel .hb-head > *:last-child{white-space:nowrap}",
"#view-home #hudbar-panel .hb-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;overflow:visible;padding:0}",
"#view-home #hudbar-panel .hb-tile{--sp:var(--u2-amber);--sp-soft:rgba(226,190,125,.12);position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;" +
"min-height:78px;height:auto;padding:10px 4px 12px;border:1px solid var(--u2-line);border-radius:15px;overflow:hidden;" +
"color:var(--u2-text);background-repeat:no-repeat;" +
"background-image:linear-gradient(90deg,var(--sp),var(--sp)),linear-gradient(var(--u2-line),var(--u2-line)),linear-gradient(180deg,#181920,#131418);" +
"background-size:calc((100% - 18px) * var(--u2-p,0)) 2px,calc(100% - 18px) 2px,100% 100%;" +
"background-position:9px calc(100% - 6px),9px calc(100% - 6px),0 0;" +
"transition:border-color .18s var(--u2-ease),transform .18s var(--u2-ease),box-shadow .18s var(--u2-ease)}",
"#view-home #hudbar-panel .hb-tile[data-pillar='mind']{--sp:var(--sp-mind,#7aa7ff);--sp-soft:rgba(122,167,255,.14)}",
"#view-home #hudbar-panel .hb-tile[data-pillar='body']{--sp:var(--sp-body,#7fd19a);--sp-soft:rgba(127,209,154,.13)}",
"#view-home #hudbar-panel .hb-tile[data-pillar='inner_state']{--sp:var(--sp-spirit,#b48cf2);--sp-soft:rgba(180,140,242,.14)}",
"#view-home #hudbar-panel .hb-tile[data-pillar='career']{--sp:var(--sp-career,#f0a35e);--sp-soft:rgba(240,163,94,.14)}",
"#view-home #hudbar-panel .hb-tile[data-pillar='connections']{--sp:var(--sp-conn,#ef9aa8);--sp-soft:rgba(239,154,168,.13)}",
"#view-home #hudbar-panel .hb-tile-pair{--sp:var(--sp-pair,#f08a7a);--sp-soft:rgba(240,138,122,.13)}",
"#view-home #hudbar-panel .hb-tile-assist,#view-home #hudbar-panel .hb-tile[data-act='assist']{--sp:var(--u2-amber);--sp-soft:rgba(226,190,125,.13)}",
"#view-home #hudbar-panel .hb-tile-level,#view-home #hudbar-panel .hb-tile[data-act='level']{--sp:var(--u2-amber);--sp-soft:rgba(226,190,125,.13)}",
"#view-home #hudbar-panel .hb-tile::before{content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none;" +
"background:radial-gradient(120% 90% at 50% 0%,var(--sp-soft),transparent 72%);opacity:.9}",
"#view-home #hudbar-panel .hb-tile:hover{border-color:var(--sp);transform:translateY(-1px);box-shadow:0 8px 20px rgba(0,0,0,.3)}",
"#view-home #hudbar-panel .hb-tile:active{transform:scale(.975)}",
"#view-home #hudbar-panel .hb-tile:focus-visible{outline:2px solid var(--sp);outline-offset:2px}",
"#view-home #hudbar-panel .hb-tile.is-active,#view-home #hudbar-panel .hb-tile.on{border-color:var(--sp)}",
"#view-home #hudbar-panel .hb-tile-ico{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;width:38px;height:38px;" +
"border-radius:50%;border:1px solid var(--u2-line);background:rgba(9,9,11,.46);color:var(--sp);" +
"transition:border-color .18s var(--u2-ease),background .18s var(--u2-ease)}",
"#view-home #hudbar-panel .hb-tile:hover .hb-tile-ico,#view-home #hudbar-panel .hb-tile.is-active .hb-tile-ico,#view-home #hudbar-panel .hb-tile.on .hb-tile-ico{border-color:var(--sp);background:rgba(9,9,11,.62)}",
"#view-home #hudbar-panel .hb-tile-ico svg{width:20px;height:20px}",
"#view-home #hudbar-panel .hb-tile-lbl{position:relative;z-index:1;display:block;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;" +
"font:11.5px/1.25 var(--u2-sans);letter-spacing:.01em;text-transform:lowercase;color:#d5cfc2}",
"#view-home #hudbar-panel .hb-tile-lbl::first-letter{text-transform:uppercase}",
"#view-home #hudbar-panel .hb-tile-lv{display:none}",
"#view-home #hudbar-panel .hb-card{border-radius:16px;border-color:var(--u2-line);background:var(--u2-panel-2)}",
"#view-home #u2-sph-note{display:flex;align-items:center;min-height:16px;margin:8px 2px 10px;padding:0 2px;" +
"font:12px/1.4 var(--u2-sans);letter-spacing:0;text-transform:none;color:var(--u2-dim);transition:color .2s}",
"#view-home #u2-sph-note.is-live{color:var(--u2-amber)}",

/* ---------- панель дня: карточки-разделы ---------- */
"#view-home #home-panel{margin:0 0 10px;padding:0;border:0;background:none;box-shadow:none;border-radius:0;font-family:var(--u2-sans)}",
"#view-home #home-panel::before,#view-home #home-panel::after{display:none}",
"#view-home #home-panel .hm-head,#view-home #home-panel .hm-status{display:none}",
"#view-home #home-panel .hm-sec{margin:0 0 10px;padding:17px 16px 16px;border:1px solid var(--u2-line);border-radius:20px;" +
"background:linear-gradient(180deg,#15161a,#121317);border-top:1px solid var(--u2-line);border-bottom:1px solid var(--u2-line);" +
"box-shadow:0 10px 26px rgba(0,0,0,.24)}",
 "#view-home #home-panel .hm-sec-pulse{display:none}",
"#view-home #home-panel .hm-sec-h{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0 0 12px;" +
"font:600 17px/1.3 var(--u2-sans);letter-spacing:0;text-transform:none;color:var(--u2-text);border:0}",
"#view-home #home-panel .hm-sec-h > *:first-child{font:inherit;letter-spacing:inherit;text-transform:inherit;color:inherit}",
"#view-home #home-panel .hm-sec-r{font:12px/1.3 var(--u2-sans);letter-spacing:0;text-transform:none;color:var(--u2-muted);font-weight:400}",
"#view-home #home-panel .hm-sec-pulse .hm-sec-h{display:none}",

/* ---------- пульс: свёрнутая строка + раскрытая неделя ---------- */
"#view-home #home-panel .u2-pulse-row{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:2px 0;" +
"border:0;background:none;cursor:pointer;text-align:left;font-family:var(--u2-sans);color:var(--u2-text)}",
"#view-home #home-panel .u2-pulse-k{font:600 13px/1.2 var(--u2-sans);letter-spacing:0;text-transform:none;color:var(--u2-amber)}",
"#view-home #home-panel .u2-pulse-v{font:500 14px/1.3 var(--u2-sans);color:var(--u2-text)}",
"#view-home #home-panel .u2-pulse-v em{font:11px/1 var(--u2-mono);font-style:normal;margin-left:4px;color:var(--u2-muted);letter-spacing:.02em}",
"#view-home #home-panel .u2-pulse-c{margin-left:auto;display:flex;align-items:center;gap:7px;font:12px/1 var(--u2-sans);" +
"letter-spacing:0;text-transform:none;color:var(--u2-muted)}",
"#view-home #home-panel .u2-pulse-c i{font-style:normal;font-size:16px;line-height:1;transition:transform .25s var(--u2-ease)}",
"#view-home #home-panel .u2-pulse-open .u2-pulse-c i{transform:rotate(90deg)}",
"#view-home #home-panel .hm-sec-pulse:not(.u2-pulse-open) .hm-pulse," +
"#view-home #home-panel .hm-sec-pulse:not(.u2-pulse-open) .hm-pulse-note," +
"#view-home #home-panel .hm-sec-pulse:not(.u2-pulse-open) .hm-pulse-focus{display:none}",
"#view-home #home-panel .hm-sec-pulse.u2-pulse-open .hm-pulse{margin-top:8px;animation:u2-fade .3s var(--u2-ease)}",
"#view-home #home-panel .hm-pulse-note,#view-home #home-panel .hm-pulse-focus{font:12px/1.5 var(--u2-sans);letter-spacing:0;text-transform:none;color:var(--u2-muted)}",
"#view-home #home-panel .hm-bar-v,#view-home #home-panel .hm-bar-d{font:11px/1 var(--u2-sans);color:var(--u2-muted)}",
"#view-home #home-panel .hm-bar-v.cur,#view-home #home-panel .hm-bar-d.cur{color:var(--u2-amber-hi);font-weight:600}",
"#view-home #home-panel .hm-pf-k{font:11px/1.3 var(--u2-mono);letter-spacing:.06em;text-transform:uppercase;color:var(--u2-amber-dim)}",
"#view-home #home-panel .hm-pf-v{font:12px/1.3 var(--u2-sans);color:var(--u2-text)}",

/* ---------- «Сегодня»: задачи ---------- */
"#view-home #home-panel .hm-acts{display:flex;flex-direction:column;gap:8px;margin-top:2px}",
"#view-home #home-panel .hm-act{display:flex;align-items:center;gap:10px;width:100%;min-height:58px;padding:11px 12px;" +
"border:1px solid var(--u2-line);border-left:1px solid var(--u2-line);border-radius:14px;background:rgba(255,255,255,.018);" +
"color:var(--u2-text);font-family:var(--u2-sans);text-align:left;cursor:pointer;" +
"transition:border-color .18s var(--u2-ease),background .18s var(--u2-ease),transform .15s var(--u2-ease)}",
"#view-home #home-panel .hm-act:hover{border-color:rgba(226,190,125,.3);background:rgba(226,190,125,.045)}",
"#view-home #home-panel .hm-act:active{background:rgba(226,190,125,.09);border-color:rgba(226,190,125,.4);transform:scale(.995)}",
"#view-home #home-panel .hm-act:focus-visible{outline:1px solid rgba(226,190,125,.55);outline-offset:2px}",
"#view-home #home-panel .hm-act-n{grid-area:n;align-self:center;display:flex;align-items:center;justify-content:center;width:30px;height:30px;" +
"border-radius:10px;border:1px solid rgba(226,190,125,.2);background:rgba(226,190,125,.07);" +
"font:11px/1 var(--u2-mono);letter-spacing:.02em;color:var(--u2-amber)}",
"#view-home #home-panel .hm-act-body{grid-area:body;display:flex;flex-direction:column;gap:3px;min-width:0}",
"#view-home #home-panel .hm-act-t{font:500 15px/1.38 var(--u2-sans);letter-spacing:0;color:#f1ede3;text-transform:none}",
"#view-home #home-panel .hm-act-h{font:12px/1.45 var(--u2-sans);letter-spacing:0;color:var(--u2-muted);text-transform:none}",
"#view-home #home-panel .hm-act-go{grid-area:go;align-self:center;padding:5px 9px;border:1px solid var(--u2-line-2);border-radius:999px;" +
"background:rgba(226,190,125,.06);font:11px/1.35 var(--u2-mono);letter-spacing:.02em;text-transform:lowercase;color:var(--u2-amber);white-space:nowrap}",
"#view-home #home-panel .hm-act-go::first-letter{text-transform:uppercase}",

/* ---------- пустые состояния ---------- */
"#view-home #home-panel .hm-empty{padding:14px;border:1px dashed var(--u2-line-2);border-radius:14px;color:var(--u2-muted);" +
"font:13.5px/1.55 var(--u2-sans);letter-spacing:0;text-transform:none}",
"#view-home #home-panel .hm-empty.u2-empty{display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 10px 8px;" +
"border:0;border-radius:16px;background:radial-gradient(90% 100% at 50% 0%,rgba(226,190,125,.06),transparent 72%);" +
"text-align:center;font:14px/1.5 var(--u2-sans);color:#b3aca0}",
"#view-home #home-panel .u2-empty-art{display:flex;align-items:center;justify-content:center;width:100%;margin:0 0 4px;color:var(--u2-amber);opacity:.92}",
"#view-home #home-panel .u2-empty-art svg{display:block;width:150px;height:auto;max-width:100%}",

/* ---------- «Разбор дня»: свёрнутые доп. блоки ---------- */
"#view-home #home-panel .u2-more{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:54px;" +
"margin:0 0 10px;padding:11px 16px;border:1px dashed var(--u2-line-2);border-radius:16px;background:transparent;" +
"color:var(--u2-muted);cursor:pointer;text-align:left;font-family:var(--u2-sans);transition:border-color .2s,background .2s}",
"#view-home #home-panel .u2-more:hover{border-color:rgba(226,190,125,.3);background:rgba(226,190,125,.03)}",
"#view-home #home-panel .u2-more b{display:block;font:500 14px/1.3 var(--u2-sans);color:var(--u2-text);letter-spacing:0}",
"#view-home #home-panel .u2-more small{display:block;margin-top:2px;font:12px/1.35 var(--u2-sans);letter-spacing:0;text-transform:none;color:var(--u2-muted)}",
"#view-home #home-panel .u2-more-c{display:flex;align-items:center;gap:7px;font:12px/1 var(--u2-sans);letter-spacing:0;text-transform:none;color:var(--u2-amber)}",
"#view-home #home-panel .u2-more-c i{font-style:normal;font-size:16px;line-height:1;transition:transform .25s var(--u2-ease)}",
"#view-home.u2-more-open #home-panel .u2-more-c i{transform:rotate(90deg)}",
"#view-home:not(.u2-more-open) #home-panel .hm-sec.u2-extra{display:none}",
"#view-home:not(.u2-more-open) #body-analytics-panel{display:none}",
"#view-home #home-panel .u2-more,#view-home #home-panel .hm-sec.u2-extra,#view-home #body-analytics-panel{display:none!important}",
"#view-home #body-analytics-panel{margin:0 0 10px;padding:16px;border-radius:18px;border:1px solid var(--u2-line);background:var(--u2-panel)}",
"#view-home #body-analytics-panel::before,#view-home #body-analytics-panel::after{display:none}",
"#view-home #body-analytics-panel .micro-row{display:none}",

/* доп. блоки: кольца, сила дня, следующий шаг — читаемые размеры */
"#view-home #home-panel .hm-rings{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}",
"#view-home #home-panel .hm-ring-wrap{gap:5px}",
"#view-home #home-panel .hm-ring-cap{font:600 11.5px/1.3 var(--u2-sans);letter-spacing:.01em;color:var(--u2-text)}",
"#view-home #home-panel .hm-ring-note{font:11px/1.4 var(--u2-sans);color:var(--u2-muted)}",
"#view-home #home-panel .hm-rings-note{font:12px/1.4 var(--u2-sans);color:var(--u2-muted);margin-top:9px}",
"#view-home #home-panel .hm-ring-parts{margin-top:9px;gap:4px;border-top:1px solid var(--u2-line);padding-top:8px}",
"#view-home #home-panel .hm-ring-pitem{font:12px/1.5 var(--u2-sans);color:var(--u2-muted);gap:6px}",
"#view-home #home-panel .hm-ring-pname{font:11px/1.5 var(--u2-mono);letter-spacing:.06em;color:var(--u2-amber-dim)}",
"#view-home #home-panel .hm-force{gap:10px;padding:2px 0 2px 11px}",
"#view-home #home-panel .hm-force-t{font:13.5px/1.5 var(--u2-sans);color:var(--u2-text)}",
"#view-home #home-panel .hm-force-th{font:11px/1.4 var(--u2-mono);letter-spacing:.06em;color:var(--u2-muted);margin-top:5px}",
"#view-home #home-panel .hm-sec-next{background:linear-gradient(130deg,rgba(226,190,125,.09),#131418 62%);border-color:rgba(226,190,125,.2)}",
"#view-home #home-panel .hm-next{margin-top:2px;padding:0;border:0;border-radius:0;background:transparent}",
"#view-home #home-panel .hm-next-why{font:11px/1.4 var(--u2-mono);letter-spacing:.06em;text-transform:lowercase;color:var(--u2-amber-dim);margin-bottom:5px}",
"#view-home #home-panel .hm-next-why::first-letter{text-transform:uppercase}",
"#view-home #home-panel .hm-next-t{font:500 15px/1.4 var(--u2-sans);color:var(--u2-amber-hi);margin-bottom:5px}",
"#view-home #home-panel .hm-next-x{font:12.5px/1.5 var(--u2-sans);color:var(--u2-muted);margin-bottom:10px}",
"#view-home #home-panel .hm-next-btn{min-height:46px;width:100%;margin-top:2px;border-radius:13px;border:1px solid rgba(226,190,125,.5);" +
"background:rgba(226,190,125,.1);color:var(--u2-amber);font:600 13px/1 var(--u2-sans);letter-spacing:.02em;text-transform:lowercase;cursor:pointer;" +
"transition:background .18s,transform .15s}",
"#view-home #home-panel .hm-next-btn::first-letter{text-transform:uppercase}",
"#view-home #home-panel .hm-next-btn:hover{background:rgba(226,190,125,.18)}",
"#view-home #home-panel .hm-next-btn:active{transform:scale(.99)}",

/* ---------- анимации ---------- */
"@keyframes u2-rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}" +
"@keyframes u2-fade{from{opacity:0}to{opacity:1}}" +
 "@keyframes u2-ring{from{stroke-dashoffset:157.1}to{stroke-dashoffset:var(--u2-off,157.1)}}",
 "@keyframes u2-creature-float{0%,100%{margin-top:0}50%{margin-top:-3px}}",

/* ---------- узкие экраны ---------- */
"@media (max-width:380px){" +
"#view-home #u2-hero{padding:15px 15px 14px;border-radius:20px}" +
"#view-home #u2-hero .u2-date-num{font-size:28px}" +
"#view-home #u2-hero .u2-streak{--u2-ring:70px;width:86px}" +
"#view-home #u2-hero .u2-ring-num{font-size:21px}" +
"#view-home #u2-hero .u2-streak-mark{width:21px;height:21px;top:-4px}" +
"#view-home #u2-hero .u2-focus-t{font-size:14.5px}" +
"#view-home #u2-hero .u2-lvl-n{font-size:22px}" +
"#view-home #hudbar-panel .hb-tile{min-height:74px;padding:9px 3px 11px}" +
"#view-home #hudbar-panel .hb-tile-ico{width:35px;height:35px}" +
"#view-home #hudbar-panel .hb-tile-lbl{font-size:11px}" +
"#view-home #home-panel .hm-sec{padding:15px 14px 14px;border-radius:18px}" +
"#view-home #home-panel .hm-act{padding:11px 11px;gap:5px 9px;grid-template-columns:28px minmax(0,1fr) auto}" +
"#view-home #home-panel .hm-act-n{width:28px;height:28px;font-size:11px}" +
"#view-home #home-panel .hm-act-t{font-size:14.5px}" +
"#view-home #home-panel .hm-act-go{font-size:11px;padding:4px 8px}" +
"}",
"@media (max-width:360px){" +
"#view-home #u2-hero{padding:14px 14px 13px}" +
"#view-home #u2-hero .u2-date-num{font-size:26px}" +
"#view-home #u2-hero .u2-date-sub{font-size:11px;letter-spacing:.1em}" +
"#view-home #u2-hero .u2-streak{--u2-ring:64px;width:80px}" +
"#view-home #u2-hero .u2-ring-num{font-size:20px}" +
"#view-home #u2-hero .u2-ring-cap{font-size:11px}" +
"#view-home #u2-hero .u2-streak-mark{width:19px;height:19px;top:-4px;right:-2px}" +
"#view-home #u2-hero .u2-focus-t{font-size:14px}" +
"#view-home #u2-hero .u2-lvl-xp{font-size:11px}" +
"#view-home #u2-hero .u2-lvl-xp b{font-size:12px}" +
"#view-home #u2-hero .u2-lvl-xpt{font-size:11px}" +
"#view-home #hudbar-panel .hb-tile{min-height:70px;padding:8px 2px 10px;gap:3px;border-radius:13px}" +
"#view-home #hudbar-panel .hb-tile-ico{width:32px;height:32px}" +
"#view-home #hudbar-panel .hb-tile-ico svg{width:18px;height:18px}" +
"#view-home #hudbar-panel .hb-tile-lbl{font-size:11px}" +
"#view-home #hudbar-panel .hb-strip{gap:6px}" +
"#view-home #home-panel .hm-sec{padding:14px 12px 13px}" +
"#view-home #home-panel .hm-act{padding:10px 10px;gap:5px 8px}" +
"#view-home #home-panel .hm-act-t{font-size:14px}" +
"#view-home #home-panel .hm-act-h{font-size:11.5px}" +
"#view-home #home-panel .u2-empty-art svg{width:132px}" +
"}",
"@media (prefers-reduced-motion: reduce){" +
"#view-home .u2-c,#view-home #home-panel .hm-acts > button.hm-act.u2-c,#view-home #u2-hero .u2-ring-val{animation:none !important}" +
"#view-home #u2-hero,#u2-assist-open,#view-home #home-panel .hm-act,#view-home #home-panel .hm-pulse," +
"#view-home #hudbar-panel .hb-tile,#u2-assist-open .u2-as-chev,#view-home #home-panel .u2-pulse-c i," +
"#view-home #home-panel .u2-more-c i{transition:none !important}" +
"}"
    ].join("\n");


    var MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня",
        "июля", "августа", "сентября", "октября", "ноября", "декабря"];
    var WEEKDAYS = ["воскресенье", "понедельник", "вторник", "среда",
        "четверг", "пятница", "суббота"];

    function injectCss() {
        if (document.getElementById(STYLE_ID)) return;
        if (!document.head) return;
        var st = document.createElement("style");
        st.id = STYLE_ID;
        st.type = "text/css";
        st.appendChild(document.createTextNode(CSS));
        document.head.appendChild(st);
    }

    function setText(el, txt) {
        if (!el) return;
        if (el.textContent !== txt) el.textContent = txt;
    }

    function setCls(el, name, on) {
        if (!el) return;
        if (on) {
            if (!el.classList.contains(name)) el.classList.add(name);
        } else if (el.classList.contains(name)) {
            el.classList.remove(name);
        }
    }

    function setAttr(el, name, val) {
        if (!el) return;
        if (el.getAttribute(name) !== val) el.setAttribute(name, val);
    }

    function plural(n, one, few, many) {
        var a = Math.abs(n) % 100;
        var b = a % 10;
        if (a > 10 && a < 20) return many;
        if (b > 1 && b < 5) return few;
        if (b === 1) return one;
        return many;
    }

    function readState() {
        var s = null;
        try {
            s = window.state;
            if (typeof s === "string") s = JSON.parse(s);
        } catch (e) { s = null; }
        return (s && typeof s === "object") ? s : {};
    }

     function streakOf(s) {
        /* Серия привычек (с учётом заморозки) считается в home.js;
           state.streak — отдельный счётчик «все задания выполнены». */
        if (window.HomeModule && typeof window.HomeModule.snapshot === "function") {
            try {
                var sn = window.HomeModule.snapshot();
                if (sn && typeof sn.streak === "number" && isFinite(sn.streak)) {
                    return Math.max(0, Math.round(sn.streak));
                }
            } catch (e) { /* ниже — прежний путь */ }
        }
        var v = parseInt(s && s.streak, 10);
        if (!isNaN(v) && v >= 0) return v;
        var st = document.querySelector("#home-panel .hm-status");
        if (st) {
            var m = /серия\s+(\d+)/i.exec(st.textContent || "");
            if (m) return parseInt(m[1], 10) || 0;
        }
         return 0;
     }

     /* Persistent milestone rewards live in state.home.streak_rewards. */
      function streakRewards(streak, state) {
         var home = state && state.home && typeof state.home === "object" ? state.home : null;
         if (!home) return { unlocked: [], latest: 0 };
         var r = home.streak_rewards;
         if (!r || typeof r !== "object" || Array.isArray(r)) r = home.streak_rewards = { unlocked: [], latest: 0 };
         if (!Array.isArray(r.unlocked)) r.unlocked = [];
          var milestones = [3, 7, 14, 30, 60, 100];
         var changed = false;
         for (var i = 0; i < milestones.length; i++) {
             if (streak >= milestones[i] && r.unlocked.indexOf(milestones[i]) < 0) { r.unlocked.push(milestones[i]); changed = true; }
         }
         r.unlocked.sort(function (a, b) { return a - b; });
         r.latest = r.unlocked.length ? r.unlocked[r.unlocked.length - 1] : 0;
         if (changed) { try { if (typeof saveState === "function") saveState(); } catch (e) {} }
         return r;
     }

    function focusOf(s) {
        var t = document.querySelector("#home-panel .hm-act .hm-act-t");
        if (t) {
            var v = String(t.textContent || "").replace(/\s+/g, " ").trim();
            if (v) return v;
        }
        if (s && s.goals && s.goals.length) {
            for (var i = 0; i < s.goals.length; i++) {
                var g = s.goals[i];
                if (g && !g.done && g.title) return String(g.title);
            }
        }
        return "Выбери одно дело — и день сложится.";
    }

    function pulseOf(s) {
        var arr = s && s.bpLog;
        if (arr && arr.length) {
            for (var i = arr.length - 1; i >= 0; i--) {
                var p = parseInt(arr[i] && arr[i].pulse, 10);
                if (p > 25 && p < 230) return p;
            }
        }
        var direct = parseInt(s && s.pulse, 10);
        if (direct > 25 && direct < 230) return direct;
        if (s && s.health) {
            var hp = parseInt(s.health.pulse, 10);
            if (hp > 25 && hp < 230) return hp;
        }
        var box = document.getElementById("body-analytics");
        if (box) {
            var m = /ПУЛЬС[\s\S]{0,48}?(\d{2,3})/i.exec(box.textContent || "");
            if (m) {
                var n = parseInt(m[1], 10);
                if (n > 25 && n < 230) return n;
            }
        }
        return null;
    }

    var ORBITS_SVG = '<svg class="u2-orbits" viewBox="0 0 310 270" preserveAspectRatio="xMidYMin slice" aria-hidden="true">' +
        '<defs>' +
        '<radialGradient id="u2g-glow" cx="50%" cy="50%" r="50%">' +
        '<stop offset="0" stop-color="#e2be7d" stop-opacity=".3"/>' +
        '<stop offset="1" stop-color="#e2be7d" stop-opacity="0"/>' +
        '</radialGradient>' +
        '</defs>' +
        '<circle cx="218" cy="86" r="112" fill="url(#u2g-glow)"/>' +
        '<g fill="none" stroke="#e2be7d" stroke-opacity=".17" stroke-width="1">' +
        '<ellipse cx="218" cy="92" rx="128" ry="48" transform="rotate(-18 218 92)"/>' +
        '<ellipse cx="218" cy="92" rx="100" ry="35" transform="rotate(26 218 92)"/>' +
        '<circle cx="218" cy="84" r="60"/>' +
        '</g>' +
        '<g fill="#f7e3b6" fill-opacity=".6">' +
        '<circle cx="332" cy="60" r="2.2"/><circle cx="118" cy="112" r="1.7"/>' +
        '<circle cx="262" cy="168" r="1.9"/><circle cx="186" cy="24" r="1.4"/>' +
        '</g>' +
        '<g stroke="#e2be7d" stroke-opacity=".06" stroke-width="1">' +
        '<path d="M0 210h310M0 232h310M0 254h310"/>' +
        '<path d="M40 170v100M96 170v100M152 170v100M208 170v100M264 170v100"/>' +
        '</g>' +
        '</svg>';

    var SPARK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">' +
        '<path d="M12 3l1.9 5.4L19 10l-5.1 1.6L12 17l-1.9-5.4L5 10l5.1-1.6z" stroke-linejoin="round"/>' +
        '<path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" stroke-linejoin="round" opacity=".65"/>' +
        '</svg>';

    var MIC_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">' +
        '<rect x="9" y="3" width="6" height="11" rx="3"/>' +
        '<path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6" stroke-linecap="round"/>' +
        '</svg>';

    var ORB_SVG = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
        '<path d="M12 2.4l1.95 5.2 5.2 1.95-5.2 1.95L12 16.7l-1.95-5.2L4.85 9.55l5.2-1.95L12 2.4z" fill="currentColor"/>' +
        '<path d="M4.6 18.3c2 2.2 4.4 3.3 7.4 3.3s5.4-1.1 7.4-3.3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
        '<circle cx="12" cy="21.2" r="1" fill="currentColor"/>' +
        '</svg>';

    var CHEV_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">' +
        '<path d="M6 9l6 6 6-6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    var RING_SVG = '<svg class="u2-ring" viewBox="0 0 74 74" aria-hidden="true">' +
        '<defs><linearGradient id="u2g-ring" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0" stop-color="#8a7550"/><stop offset=".55" stop-color="#e2be7d"/>' +
        '<stop offset="1" stop-color="#f7e3b6"/></linearGradient></defs>' +
        '<circle class="u2-ring-bg" cx="37" cy="37" r="25"/>' +
        '<circle class="u2-ring-val" cx="37" cy="37" r="25"/>' +
        '</svg>';

    /* Знак «серия ещё не началась»: маленький росток в углу кольца. */
    var STREAK_MARK_SVG = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
        '<path d="M12 21v-8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
        '<path d="M12 13.4c0-3.4 2.6-6 6-6 0 3.4-2.6 6-6 6z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>' +
        '<path d="M12 16.4c0-2.6-2-4.6-4.6-4.6 0 2.6 2 4.6 4.6 4.6z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>' +
        '</svg>';

    /* Иллюстрация пустого «Сегодня»: тихий закат над горизонтом. */
    var EMPTY_ART_SVG = '<svg viewBox="0 0 180 92" fill="none" aria-hidden="true">' +
        '<defs><linearGradient id="u2g-art" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#f7e3b6" stop-opacity=".85"/>' +
        '<stop offset="1" stop-color="#e2be7d" stop-opacity=".1"/>' +
        '</linearGradient></defs>' +
        '<circle cx="90" cy="60" r="31" fill="url(#u2g-art)" opacity=".22"/>' +
        '<path d="M73 76a17 17 0 0 1 34 0" fill="url(#u2g-art)" stroke="#e2be7d" stroke-opacity=".68" stroke-width="1.3" stroke-linecap="round"/>' +
        '<g stroke="#e2be7d" stroke-opacity=".48" stroke-width="1.2" stroke-linecap="round">' +
        '<path d="M90 47v-6"/><path d="M70 52l-4-4"/><path d="M110 52l4-4"/>' +
        '<path d="M61 68l-6-1.6"/><path d="M119 68l6-1.6"/>' +
        '</g>' +
        '<path d="M16 77h148" stroke="#e2be7d" stroke-opacity=".26" stroke-width="1.2" stroke-linecap="round"/>' +
        '<path d="M30 77c7-8 16-10 24-5 5-7 14-9 22-4" stroke="#e2be7d" stroke-opacity=".2" stroke-width="1.2" stroke-linecap="round"/>' +
        '<path d="M119 77c5-5 11-7 17-4 4-5 10-6 15-3" stroke="#e2be7d" stroke-opacity=".2" stroke-width="1.2" stroke-linecap="round"/>' +
        '<g fill="#f7e3b6" fill-opacity=".5"><circle cx="42" cy="28" r="1.6"/><circle cx="136" cy="22" r="1.4"/><circle cx="152" cy="41" r="1.1"/><circle cx="28" cy="45" r="1.1"/></g>' +
        '<path d="M150 56l1.3 3.7 3.7 1.3-3.7 1.3-1.3 3.7-1.3-3.7-3.7-1.3 3.7-1.3z" fill="#e2be7d" fill-opacity=".38"/>' +
        '</svg>';

    function buildHero() {
        var hero = document.createElement("section");
        hero.id = HERO_ID;
        hero.className = "u2-hero";
        hero.setAttribute("aria-label", "Сводка дня");
        hero.innerHTML =
            '<div class="u2-hero-bg" aria-hidden="true">' + ORBITS_SVG + '</div>' +
            '<div class="u2-hero-top">' +
            '<div class="u2-hero-main">' +
            '<div class="u2-date">' +
            '<span class="u2-date-num"></span>' +
            '<span class="u2-date-sub"></span>' +
            '</div>' +
            '<div id="hero-weather" class="u2-hero-wx" aria-live="polite"></div>' +
            '</div>' +
         '<div class="u2-streak" role="img" aria-label="Серия дней">' +
          '<span class="u2-streak-creature" aria-hidden="true"></span>' +
            '<span class="u2-streak-mark" aria-hidden="true">' + STREAK_MARK_SVG + '</span>' +
            RING_SVG +
            '<span class="u2-ring-num">0</span>' +
            '<span class="u2-ring-cap">серия дней</span>' +
            '<span class="u2-streak-reward" aria-live="polite"></span>' +
            '</div>' +
            '</div>' +
            '<div class="u2-focus">' +
            '<span class="u2-focus-ico">' + SPARK_SVG + '</span>' +
            '<span class="u2-focus-body">' +
            '<span class="u2-focus-k">Фокус</span>' +
            '<span class="u2-focus-t"></span>' +
            '</span>' +
            '</div>';
        return hero;
    }

    var FOX_NAMES = ['Лисёнок', 'Настороже', 'Охотник', 'Оскал', 'Пламенная', 'Королева огня', 'Затмение'];
    function foxTier(days) {
        return [3, 7, 14, 30, 60, 100].filter(function (n) { return days >= n; }).length;
    }
    function foxSvg(t) {
        var fur = ['#ffb853','#fc9239','#ef682b','#ce392b','#992137','#58204b','#221934'][t];
        var glow = t === 6 ? '#65efff' : t === 5 ? '#ff66d9' : '#ffb629';
        var fire = t === 6 ? '#764bff' : t === 5 ? '#cb245e' : '#ff441a';
        var ink = '#251629', cream = t >= 4 ? '#ffb88a' : '#fff0cf';
        var angle = [0,5,13,21,26,31,36][t];
        var fx = '', eye = t < 2 ? '<ellipse cx="18" cy="25" rx="2.4" ry="3.1" fill="'+ink+'"/><circle cx="17.4" cy="24" r=".9" fill="white"/>' :
            '<path d="M10 19L23 24Q15 34 10 19" fill="'+ink+'"/><path d="M12 21L21 24.5Q15 30 12 21" fill="'+(t<4?'#fff18a':glow)+'"/><path d="M16 22l2 1-1 4z" fill="'+ink+'"/>';
        if (t >= 3) fx += '<path class="fx-smoke" d="M6 31C-6 19 10 16 1 5C16 15 1 20 12 29" fill="#aba6c1" opacity=".55"/>';
        if (t >= 4) fx += '<g class="fx-fire"><path fill="'+fire+'" d="M17 38Q-3 37 0 18L5 23Q1 13 9 1Q6 13 15 15L21 38Z"/><path fill="'+glow+'" d="M14 36Q1 33 4 24L8 28L9 13L18 32Z"/></g>';
        if (t >= 5) fx += '<path class="fx-spark" fill="'+glow+'" d="M1 16l2-6 1 5-2 3zM13 10l2-5 1 4-2 2z"/>';
        var half = '<path d="M24 15L19 14L6 4L9 22L5 29L10 28L7 33L24 42" fill="'+fur+'" stroke="'+(t>=4?glow:'#ffda91')+'" stroke-width="1.2" stroke-linejoin="round"/>' +
            '<path d="M9 9L16 16L11 19Z" fill="'+ink+'"/><path d="M7 29Q19 28 24 34V42L10 34L15 34Z" fill="'+cream+'"/>' + eye +
            (t ? '<path transform="rotate('+angle+' 17 20)" d="M10 19L23 18L23 21Z" fill="'+ink+'"/>' : '');
        function pair(s) { return s + '<g transform="translate(48 0) scale(-1 1)">'+s+'</g>'; }
        var mouth = t < 3 ? '<path d="M20 35Q24 '+(38-2*t)+' 28 35" fill="none" stroke="'+ink+'" stroke-width="1.7"/>' :
            '<path fill="'+ink+'" d="M15 36Q24 29 33 36Q24 '+(39+t)+' 15 36Z"/>' + pair('<path fill="white" d="M18 35L21 34L20 '+(35+t)+'Z"/>');
        return '<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">'+pair(fx)+pair(half)+
            '<path d="M20 30Q24 28 28 30L24 34Z" fill="'+ink+'"/>'+mouth+
            (t>=5?'<path d="M18 15L15 6L21 10L24 2L27 10L33 6L30 15Z" fill="#ffda68" stroke="#733421"/>' : '')+
            (t===6?'<path fill="'+glow+'" d="M24 8L27 13L24 20L21 13Z"/>':'')+'</svg>';
    }

    function updateHero(hero, s) {
        if (!hero) return;

        var d = new Date();
        setText(hero.querySelector(".u2-date-num"), d.getDate() + " " + MONTHS[d.getMonth()]);
        setText(hero.querySelector(".u2-date-sub"),
            WEEKDAYS[d.getDay()] + " · " + d.getFullYear());

         var streak = streakOf(s);
         var rewards = streakRewards(streak, s);
        var pct = Math.max(0, Math.min(30, streak)) / 30;
        var ring = hero.querySelector(".u2-ring-val");
        if (ring) {
            var off = (157.1 * (1 - pct)).toFixed(2);
            if (ring.style.getPropertyValue("--u2-off") !== off) {
                ring.style.setProperty("--u2-off", off);
            }
        }
         setText(hero.querySelector(".u2-ring-num"), String(streak));
         var creature = hero.querySelector(".u2-streak-creature");
         if (creature) {
             var tier = foxTier(streak);
             if (creature.getAttribute('data-tier') !== String(tier)) {
                 creature.innerHTML = foxSvg(tier);
                 creature.style.setProperty('--u2-creature-scale', String(.85 + tier * .055));
             }
             creature.setAttribute("data-tier", String(tier));
             creature.setAttribute('title', 'Лиса · ' + FOX_NAMES[tier]);
         }
         var reward = hero.querySelector(".u2-streak-reward");
         if (reward) {
             var gift = rewards.latest >= 100 ? "аватар легенды" : (rewards.latest >= 60 ? "рамка силы" : (rewards.latest >= 30 ? "значок огня" : (rewards.latest >= 14 ? "цвет спутника" : (rewards.latest >= 7 ? "новая аватарка" : ""))));
             setText(reward, gift ? "✦ " + gift : (streak > 0 ? "до подарка: " + (rewards.unlocked.length ? ([3,7,14,30,60,100].filter(function (m) { return rewards.unlocked.indexOf(m) < 0; })[0] || 100) - streak : 3 - streak) + " дн." : ""));
         }
        var ringBox = hero.querySelector(".u2-streak");
        if (ringBox) {
            setCls(ringBox, "is-zero", streak <= 0);
            setAttr(ringBox, "aria-label", streak > 0
                ? "Серия: " + streak + " " + plural(streak, "день", "дня", "дней")
                : "Серия пока пуста — начни с одного дела");
        }
        setText(hero.querySelector(".u2-focus-t"), focusOf(s));
    }

    function viewportSize() {
        return {
            w: window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 360,
            h: window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 640
        };
    }

    function clampTriggerPos(x, y) {
        var pad = 8;
        var vp = viewportSize();
        var tw = TRIGGER_WIDTH || 48, th = TRIGGER_HEIGHT || 48;
        var cx = Math.max(pad, Math.min(vp.w - tw - pad, x));
        var cy = Math.max(pad, Math.min(vp.h - th - pad, y));
        return { x: cx, y: cy };
    }

    function applyTriggerPos(x, y) {
        var t = document.getElementById(TRIGGER_ID);
        if (!t) return;
        var p = clampTriggerPos(x, y);
        t.style.left = p.x + "px";
        t.style.top = p.y + "px";
        t.style.right = "auto";
        t.style.bottom = "auto";
    }

    function storedTriggerPos() {
        try {
            var raw = localStorage.getItem(TRIGGER_POS_KEY);
            if (!raw) return null;
            var p = JSON.parse(raw);
            if (p && typeof p.x === "number" && typeof p.y === "number" && isFinite(p.x) && isFinite(p.y)) return p;
        } catch (e) { /* ignore */ }
        return null;
    }

    function restoreTriggerPos() {
        var t = document.getElementById(TRIGGER_ID);
        if (!t) return;
        if (t.__u2PosRestored || (t.classList && t.classList.contains("u2-dragging"))) return;
        var p = storedTriggerPos();
        if (p) applyTriggerPos(p.x, p.y);
        t.__u2PosRestored = true;
    }

    function saveTriggerPos() {
        var t = document.getElementById(TRIGGER_ID);
        if (!t) return;
        try {
            var r = t.getBoundingClientRect();
            var p = clampTriggerPos(r.left, r.top);
            localStorage.setItem(TRIGGER_POS_KEY, JSON.stringify({ x: Math.round(p.x), y: Math.round(p.y) }));
        } catch (e) { /* ignore */ }
    }

    function bindTriggerDrag(b) {
        if (!b || b.__u2DragBound) return;
        b.__u2DragBound = true;
        var drag = { active: false, moved: false, id: null, sx: 0, sy: 0, ox: 0, oy: 0 };
        b.addEventListener("pointerdown", function (ev) {
            if (ev.pointerType === "mouse" && ev.button !== 0) return;
            var r = b.getBoundingClientRect();
            drag.active = true;
            drag.moved = false;
            drag.id = ev.pointerId;
            drag.sx = ev.clientX;
            drag.sy = ev.clientY;
            drag.ox = r.left;
            drag.oy = r.top;
            TRIGGER_WIDTH = r.width || 48;
            TRIGGER_HEIGHT = r.height || 48;
            try { b.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
        });
        b.addEventListener("pointermove", function (ev) {
            if (!drag.active || ev.pointerId !== drag.id) return;
            var dx = ev.clientX - drag.sx;
            var dy = ev.clientY - drag.sy;
            if (!drag.moved && (dx * dx + dy * dy) < 36) return;
            drag.moved = true;
            if (b.classList) b.classList.add("u2-dragging");
            applyTriggerPos(drag.ox + dx, drag.oy + dy);
            if (ev.cancelable) ev.preventDefault();
        });
        function finishDrag(ev) {
            if (!drag.active) return;
            if (ev && ev.pointerId !== undefined && ev.pointerId !== drag.id) return;
            drag.active = false;
            if (b.classList) b.classList.remove("u2-dragging");
            try { if (drag.id !== null) b.releasePointerCapture(drag.id); } catch (e) { /* ignore */ }
            if (drag.moved) {
                TRIGGER_SUPPRESS_CLICK = true;
                saveTriggerPos();
                try { window.setTimeout(function () { TRIGGER_SUPPRESS_CLICK = false; }, 400); } catch (e) { TRIGGER_SUPPRESS_CLICK = false; }
            }
            drag.id = null;
            drag.moved = false;
        }
        b.addEventListener("pointerup", finishDrag);
        b.addEventListener("pointercancel", finishDrag);
    }

    function createTrigger() {
        var b = document.createElement("button");
        b.id = TRIGGER_ID;
        b.type = "button";
        b.className = "u2-assist-open";
        b.setAttribute("aria-controls", ASSIST_ID);
        b.setAttribute("aria-label", "Открыть ИИ-помощник");
        b.title = "ИИ-помощник";
        b.setAttribute("aria-expanded", "false");
        b.innerHTML =
            '<span class="u2-as-ico">' + ORB_SVG + '</span>' +
            '<span class="u2-as-body">' +
            '<span class="u2-as-k">Помощник</span>' +
            '<span class="u2-as-ph">Скажи, что случилось…</span>' +
            '</span>' +
            '<span class="u2-as-chev">' + CHEV_SVG + '</span>';
        b.addEventListener("click", function (ev) {
            if (TRIGGER_SUPPRESS_CLICK) {
                TRIGGER_SUPPRESS_CLICK = false;
                if (ev && ev.preventDefault) ev.preventDefault();
                if (ev && ev.stopPropagation) ev.stopPropagation();
                return;
            }
            setAssist(!ASSIST_OPEN, true);
        });
        bindTriggerDrag(b);
        return b;
    }

    function syncTrigger() {
        var t = document.getElementById(TRIGGER_ID);
        if (!t) return;
        setCls(t, "is-open", ASSIST_OPEN);
        setAttr(t, "aria-expanded", ASSIST_OPEN ? "true" : "false");
        setText(t.querySelector(".u2-as-ph"),
            ASSIST_OPEN ? "Введи фразу ниже" : "Скажи, что случилось…");
    }

    function ensureAssistClose(p) {
        if (!p) return;
        var old = p.querySelector("#u2-assist-close");
        if (old) return;
        var b = document.createElement("button");
        b.id = "u2-assist-close";
        b.type = "button";
        b.className = "u2-assist-close";
        b.setAttribute("aria-label", "Свернуть помощник");
        b.textContent = "×";
        b.addEventListener("click", function () { setAssist(false, false); });
        p.appendChild(b);
    }

    function onAssistKeydown(ev) {
        if (ev.key === "Escape" && ASSIST_OPEN) {
            ev.preventDefault();
            setAssist(false, false);
        } else if (ev.key === "Tab" && ASSIST_OPEN) {
            var p = document.getElementById(ASSIST_ID);
            var items = p ? p.querySelectorAll('button:not([disabled]),textarea:not([disabled]),input:not([disabled]),a[href],[tabindex="0"]') : [];
            var visible = [];
            for (var j = 0; j < items.length; j++) {
                if (!items[j].hidden && items[j].getClientRects().length) visible.push(items[j]);
            }
            if (!visible.length) { ev.preventDefault(); if (p) p.focus(); return; }
            var first = visible[0], last = visible[visible.length - 1];
            if (!p.contains(document.activeElement) || (ev.shiftKey && document.activeElement === first)) {
                ev.preventDefault(); (ev.shiftKey ? last : first).focus();
            } else if (!ev.shiftKey && document.activeElement === last) {
                ev.preventDefault(); first.focus();
            }
        }
    }

    function setAssist(open, focus) {
        open = !!open;
        var p = document.getElementById(ASSIST_ID);
        var t = document.getElementById(TRIGGER_ID);
        if (!p) return;
        if (open === ASSIST_OPEN) {
            if (open) {
                if (!p.classList.contains("u2-open")) p.classList.add("u2-open");
                p.setAttribute("aria-hidden", "false");
                syncTrigger();
            }
            return;
        }
        if (open && !ASSIST_OPEN) {
            ASSIST_RETURN_FOCUS = document.activeElement;
            try { ASSIST_BODY_OVERFLOW = document.body.style.overflow; document.body.style.overflow = "hidden"; } catch (e) {}
        }
        ASSIST_OPEN = open;
        syncTrigger();
        p.classList.toggle("u2-open", ASSIST_OPEN);
        p.setAttribute("aria-hidden", ASSIST_OPEN ? "false" : "true");
        if (!ASSIST_OPEN && window.SynapseAIChat && typeof window.SynapseAIChat.stopVoice === "function") {
            try { window.SynapseAIChat.stopVoice(); } catch (e) { /* ignore */ }
        }
        if (ASSIST_OPEN && focus) {
            setTimeout(function () {
                var i = document.getElementById("assist-text");
                if (!ASSIST_OPEN) return;
                if (i && i.focus) { try { i.focus({ preventScroll: true }); } catch (e2) { i.focus(); } }
            }, 30);
        } else if (!ASSIST_OPEN) {
            try { document.body.style.overflow = ASSIST_BODY_OVERFLOW || ""; } catch (e3) {}
            if (ASSIST_RETURN_FOCUS && ASSIST_RETURN_FOCUS.focus) {
                try { ASSIST_RETURN_FOCUS.focus({ preventScroll: true }); } catch (e4) { ASSIST_RETURN_FOCUS.focus(); }
            } else if (t && t.focus) t.focus();
            ASSIST_RETURN_FOCUS = null;
        }
    }

    function ensureAssistant() {
        var p = document.getElementById(ASSIST_ID);
        if (!p) return;
        setAttr(p, "role", "dialog");
        setAttr(p, "aria-modal", "true");
        setAttr(p, "aria-label", "ИИ-помощник Synapse");
        setAttr(p, "tabindex", "-1");
        ensureAssistClose(p);
        if (ASSIST_OPEN) {
            if (!p.classList.contains("u2-open")) setAssist(true, false);
        } else {
            p.setAttribute("aria-hidden", "true");
            if (p.classList.contains("u2-open")) setAssist(false, false);
        }
    }

    /* Открыть чат Synapse и при желании подставить готовый вопрос. */
    function openAssistant(text) {
        setAssist(true, true);
        if (typeof text === "string" && text) {
            setTimeout(function () {
                var box = document.getElementById("assist-text");
                if (!box) return;
                box.value = text.slice(0, 1200);
                try { box.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) {}
                try { box.focus(); } catch (e2) {}
            }, 90);
        }
    }

    function defaultNote() {
        return "Нажми на сферу — покажу уровень";
    }

    function showNote(msg) {
        var n = document.getElementById(NOTE_ID);
        if (!n) return;
        n.textContent = msg;
        setCls(n, "is-live", true);
        if (noteTimer) clearTimeout(noteTimer);
        noteTimer = setTimeout(function () {
            n.textContent = defaultNote();
            setCls(n, "is-live", false);
            noteTimer = null;
        }, 4200);
    }

    function onHudClick(ev) {
        var node = ev.target;
        var tile = null;
        var act = "";
        while (node && node !== this) {
            if (node.getAttribute && node.getAttribute("data-act")) {
                tile = node;
                act = node.getAttribute("data-act");
                break;
            }
            node = node.parentNode;
        }
        if (!tile) return;
        if (act === "assist") {
            setTimeout(function () { setAssist(true, true); }, 50);
            return;
        }
        var pillar = tile.getAttribute("data-pillar");
        var snap = null;
        try {
            if (window.HudBarModule && window.HudBarModule.snapshot) snap = window.HudBarModule.snapshot();
        } catch (e) { snap = null; }
        if (snap && snap.pillars && pillar) {
            for (var i = 0; i < snap.pillars.length; i++) {
                var p = snap.pillars[i];
                if (p && p.id === pillar) {
                    var prog = null;
                    try {
                        if (window.HudBarModule.progressOf) prog = window.HudBarModule.progressOf(p.xp || 0);
                    } catch (e2) { prog = null; }
                    var msg = (p.label || p.ru || "Сфера") + " · LVL " +
                        (prog ? prog.level : "?") + " · " + (p.xp || 0) + " XP";
                    if (prog && prog.left > 0) msg += " · до след. " + prog.left;
                    showNote(msg);
                    return;
                }
            }
        }
        var lbl = tile.querySelector(".hb-tile-lbl");
        showNote(lbl ? (lbl.textContent + " · подробности открыты ниже") : "Подробности открыты");
    }

    function decorateHud() {
        var hud = document.getElementById(HUD_ID);
        if (!hud) return;
        var tiles = hud.querySelectorAll(".hb-tile");
        var snap = null;
        try {
            if (window.HudBarModule && window.HudBarModule.snapshot) snap = window.HudBarModule.snapshot();
        } catch (e) { snap = null; }

        var total = null;
        if (snap) {
            try {
                if (window.HudBarModule.progressOf) total = window.HudBarModule.progressOf(snap.total || 0);
            } catch (e3) { total = null; }
        }

        for (var i = 0; i < tiles.length; i++) {
            var t = tiles[i];
            var pct = 0;
            var pillar = t.getAttribute("data-pillar");
            var act = t.getAttribute("data-act");
            if (snap && snap.pillars) {
                for (var j = 0; j < snap.pillars.length; j++) {
                    var p = snap.pillars[j];
                    if (p && pillar && p.id === pillar) {
                        try {
                            var pr = window.HudBarModule.progressOf(p.xp || 0);
                            if (pr && typeof pr.pct === "number") pct = pr.pct / 100;
                        } catch (e4) { pct = 0; }
                        break;
                    }
                }
            }
            if (!pillar && total && typeof total.pct === "number") pct = total.pct / 100;
            if (pct === 100) pct = 1;
            pct = Math.max(0, Math.min(1, pct));
            var val = pct.toFixed(3);
            if (t.style.getPropertyValue("--u2-p") !== val) t.style.setProperty("--u2-p", val);
        }

        var brand = hud.querySelector(".hb-head > *:first-child");
        setText(brand, "Сферы");
        var headR = hud.querySelector(".hb-head-r");
        if (headR) {
            var lowR = String(headR.textContent || "").trim()
                .replace(/^ВСЕГО/, "всего")
                .replace(/^ПОКА ПУСТО/, "пока пусто");
            setText(headR, lowR);
        }

        var note = document.getElementById(NOTE_ID);
        if (!note) {
            note = document.createElement("div");
            note.id = NOTE_ID;
            note.className = "u2-sph-note";
            note.textContent = defaultNote();
        }
        if (!hud.__u2Bound) {
            hud.__u2Bound = true;
            hud.addEventListener("click", onHudClick);
        }
        if (note.parentNode !== hud.parentNode) {
            hud.parentNode.insertBefore(note, hud.nextSibling);
        }
    }

    function placePulse() {
        var panel = document.getElementById(PANEL_ID);
        if (!panel) return;
        var pulse = panel.querySelector(".hm-sec-pulse");
        if (!pulse) return;
        var today = null;
        for (var i = 0; i < panel.children.length; i++) {
            var el = panel.children[i];
            if (!el.classList || !el.classList.contains("hm-sec")) continue;
            if (el.classList.contains("hm-sec-pulse")) continue;
            if (el.querySelector(".hm-acts")) { today = el; break; }
        }
        if (!today) return;
        if (pulse.previousElementSibling !== today) {
            panel.insertBefore(pulse, today.nextSibling);
        }
    }

    function decoratePulse() {
        var sec = document.querySelector("#home-panel .hm-sec-pulse");
        if (!sec) return;
        var row = sec.querySelector(".u2-pulse-row");
        if (!row) {
            row = document.createElement("button");
            row.type = "button";
            row.className = "u2-pulse-row";
            row.innerHTML =
                '<span class="u2-pulse-k">Пульс</span>' +
                '<span class="u2-pulse-v"></span>' +
                '<span class="u2-pulse-c"><span class="u2-pulse-txt">Показать</span><i>›</i></span>';
            row.addEventListener("click", function () {
                PULSE_OPEN = !PULSE_OPEN;
                applyPulse();
            });
            sec.insertBefore(row, sec.firstChild);
        }
        row.setAttribute("aria-expanded", PULSE_OPEN ? "true" : "false");
        var v = pulseOf(readState());
        setText(row.querySelector(".u2-pulse-v"), v === null ? "нет замера" : v + " уд/мин");
        applyPulse();
    }

    function applyPulse() {
        var sec = document.querySelector("#home-panel .hm-sec-pulse");
        if (!sec) return;
        setCls(sec, "u2-pulse-open", PULSE_OPEN);
        var row = sec.querySelector(".u2-pulse-row");
        if (row) {
            var txt = row.querySelector(".u2-pulse-txt");
            setText(txt, PULSE_OPEN ? "Скрыть" : "Показать");
        }
    }

    var HEADER_MAP = {
        "СЕГОДНЯ": "Сегодня",
        "ТРИ КОЛЬЦА БАЛАНСА": "Баланс",
        "ЖИЗНЕННАЯ СИЛА": "Жизненная сила",
        "СИЛА ДНЯ": "Сила дня",
        "СЛЕДУЮЩИЙ ШАГ": "Следующий шаг",
        "ПУЛЬС": "Пульс"
    };
    var EXTRA_TITLES = { "Баланс": 1, "Жизненная сила": 1, "Сила дня": 1, "Следующий шаг": 1 };

    function ensureMoreToggle(panel, lastExtra) {
        var more = panel.querySelector(".u2-more");
        if (!lastExtra) {
            if (more && more.parentNode) more.parentNode.removeChild(more);
            return;
        }
        if (!more) {
            more = document.createElement("button");
            more.type = "button";
            more.className = "u2-more";
            more.innerHTML =
                '<span><b>Разбор дня</b><small>Следующий шаг · баланс · сила</small></span>' +
                '<span class="u2-more-c"><span class="u2-more-t"></span><i>›</i></span>';
            more.addEventListener("click", function () {
                MORE_OPEN = !MORE_OPEN;
                applyMore();
            });
        }
        if (lastExtra.nextElementSibling !== more) {
            if (lastExtra.nextSibling) panel.insertBefore(more, lastExtra.nextSibling);
            else panel.appendChild(more);
        }
        setText(more.querySelector(".u2-more-t"), MORE_OPEN ? "Скрыть" : "Показать");
    }

    function applyMore() {
        var host = document.getElementById(HOST_ID);
        if (host) setCls(host, "u2-more-open", MORE_OPEN);
        var more = document.querySelector("#home-panel .u2-more");
        if (more) setText(more.querySelector(".u2-more-t"), MORE_OPEN ? "Скрыть" : "Показать");
        /* При раскрытии «Разбора дня» доп. блоки появляются каскадом. */
        if (MORE_OPEN && host && host.classList.contains("active")) {
            var extras = document.querySelectorAll("#home-panel .hm-sec.u2-extra");
            for (var i = 0; i < extras.length; i++) extras[i].classList.remove("u2-c");
            var an = document.getElementById("body-analytics-panel");
            if (an) an.classList.remove("u2-c");
            void host.offsetWidth;
            cascade(host);
        }
    }

    function decorateEmpty() {
        var empties = document.querySelectorAll("#home-panel .hm-empty");
        for (var i = 0; i < empties.length; i++) {
            var e = empties[i];
            var parent = e.parentNode;
            if (!parent || !parent.classList || !parent.classList.contains("u2-today")) continue;
            setCls(e, "u2-empty", true);
            if (!e.querySelector(".u2-empty-art")) {
                var art = document.createElement("div");
                art.className = "u2-empty-art";
                art.setAttribute("aria-hidden", "true");
                art.innerHTML = EMPTY_ART_SVG;
                e.insertBefore(art, e.firstChild);
            }
        }
    }

    function decorateSections() {
        var panel = document.getElementById(PANEL_ID);
        if (!panel) return;
        var kids = panel.children;
        var lastExtra = null;
        var count = 0;
        for (var i = 0; i < kids.length; i++) {
            var el = kids[i];
            if (!el.classList || !el.classList.contains("hm-sec")) continue;
            if (el.classList.contains("hm-sec-pulse")) continue;
            count++;
            var head = el.querySelector(".hm-sec-h");
            var titleEl = null;
            if (head) {
                for (var k = 0; k < head.children.length; k++) {
                    if (head.children[k].tagName === "SPAN") { titleEl = head.children[k]; break; }
                }
            }
            var raw = titleEl ? String(titleEl.textContent || "").replace(/\s+/g, " ").trim() : "";
            var norm = HEADER_MAP[raw.toUpperCase()] || raw;
            if (titleEl && norm && titleEl.textContent !== norm) titleEl.textContent = norm;
            var isExtra = !!EXTRA_TITLES[norm];
            setCls(el, "u2-extra", isExtra);
            setCls(el, "hm-sec-next", norm === "Следующий шаг");
            setCls(el, "u2-today", norm === "Сегодня");
            if (isExtra) lastExtra = el;
        }
        decorateEmpty();
        if (count) ensureMoreToggle(panel, lastExtra);
        applyMore();
    }

    function reorder() {
        var host = document.getElementById(HOST_ID);
        if (!host) return;
        var hero = document.getElementById(HERO_ID);
        var trig = document.getElementById(TRIGGER_ID);
        var assist = document.getElementById(ASSIST_ID);
        var hud = document.getElementById(HUD_ID);
        var note = document.getElementById(NOTE_ID);
        var panel = document.getElementById(PANEL_ID);

        if (hero && host.firstElementChild !== hero) host.insertBefore(hero, host.firstChild);
        /* The assistant panel and its launcher live in <body> permanently.
           Never re-append them on apply(): moving a focused chat node closes
           the on-screen keyboard and can make the chat flicker shut. */
        if (assist && assist.parentNode !== document.body) {
            if (trig && trig.parentNode === document.body) document.body.insertBefore(assist, trig);
            else document.body.appendChild(assist);
        }
        if (trig && trig.parentNode !== document.body) document.body.appendChild(trig);
        if (panel && hero && panel.previousElementSibling !== hero) host.insertBefore(panel, hero.nextSibling);
        /* «Главное на сегодня» (focus_today.js) живёт сразу после панели дня:
           держим его в потоке и ставим hud/note уже после карточки. */
        var ft = document.getElementById("ft-today");
        if (ft && ft.parentNode === host && panel && ft.previousElementSibling !== panel) host.insertBefore(ft, panel.nextSibling);
        var afterPanel = (ft && ft.parentNode === host) ? ft : panel;
        if (hud && afterPanel && afterPanel.nextElementSibling !== hud) host.insertBefore(hud, afterPanel.nextSibling);
        if (hud && note && hud.nextElementSibling !== note) host.insertBefore(note, hud.nextSibling);
    }

    /* Каскад появления: класс .u2-c вешается один раз на элемент,
       поэтому повторные рендеры через MutationObserver не перезапускают анимацию. */
    function put(el, d, i) {
        if (!el || !el.classList) return;
        el.style.setProperty("--u2-d", String(d) + "ms");
        if (i !== undefined) el.style.setProperty("--u2-i", String(i));
        if (!el.classList.contains("u2-c")) el.classList.add("u2-c");
    }

    function cascade(host) {
        if (!host) return;
        var hero = document.getElementById(HERO_ID);
        var trig = document.getElementById(TRIGGER_ID);
        var hud = document.getElementById(HUD_ID);
        var panel = document.getElementById(PANEL_ID);
        var note = document.getElementById(NOTE_ID);

        put(hero, 0);
        put(trig, 60);

        var base = 140;
        if (panel) {
            var secs = panel.querySelectorAll(".hm-sec");
            var extra = 0;
            for (var j = 0; j < secs.length; j++) {
                var sec = secs[j];
                if (sec.classList.contains("hm-sec-pulse")) {
                    put(sec, 340, 0);
                    put(sec.querySelector(".u2-pulse-row"), 0, 0);
                } else if (sec.classList.contains("u2-today")) {
                    put(sec, 240, 0);
                    var acts = sec.querySelectorAll(".hm-act");
                    for (var k = 0; k < acts.length; k++) put(acts[k], 300, k);
                    put(sec.querySelector(".u2-empty-art"), 300, 0);
                } else {
                    put(sec, 460, extra++);
                }
            }
            put(panel.querySelector(".u2-more"), 560, 0);
            put(document.getElementById("body-analytics-panel"), 500, 0);
            base = 600;
        }

        if (hud) {
            put(hud.querySelector(".hb-head"), base);
            var tiles = hud.querySelectorAll(".hb-tile");
            for (var i = 0; i < tiles.length; i++) put(tiles[i], base + 30, i);
        }

        put(note, base + 110, 0);
    }

    function replayCascade(host) {
        if (!host) return;
        var nodes = host.querySelectorAll(".u2-c");
        for (var i = 0; i < nodes.length; i++) nodes[i].classList.remove("u2-c");
        void host.offsetWidth;
    }

    /* Возврат из фона: Android WebView может сбросить часть состояния вёрстки,
       а старая метка is-open оставляет кнопку невидимой. Восстанавливаем
       триггер, если он пропал, снимаем устаревшее скрытие и заново
       зажимаем сохранённую позицию в пределах актуального экрана. */
    function recoverTrigger() {
        var p = document.getElementById(ASSIST_ID);
        if (!document.getElementById(TRIGGER_ID)) {
            if (document.body) document.body.appendChild(createTrigger());
            restoreTriggerPos();
        }
        if (p && !p.classList.contains("u2-open") && ASSIST_OPEN) {
            ASSIST_OPEN = false;
            try { document.body.style.overflow = ASSIST_BODY_OVERFLOW || ""; } catch (e) {}
        }
        var t = document.getElementById(TRIGGER_ID);
        if (t) {
            if (t.classList) t.classList.remove("u2-dragging");
            if (!ASSIST_OPEN) {
                if (t.classList) t.classList.remove("is-open");
                t.style.opacity = "";
                t.style.pointerEvents = "";
                if (t.style.left) {
                    var r = t.getBoundingClientRect();
                    applyTriggerPos(r.left, r.top);
                }
            }
        }
        syncTrigger();
        var panel = document.getElementById(ASSIST_ID);
        if (panel && panel.classList.contains("u2-open") && !ASSIST_OPEN) {
            panel.classList.remove("u2-open");
            panel.setAttribute("aria-hidden", "true");
        }
        if (panel && !panel.classList.contains("u2-open") && ASSIST_OPEN) {
            panel.classList.add("u2-open");
            panel.setAttribute("aria-hidden", "false");
        }
    }

    function apply() {
        var host = document.getElementById(HOST_ID);
        if (!host) {
            if (bootTries < 40) {
                bootTries++;
                setTimeout(apply, 250);
            }
            return;
        }
        injectCss();

        var hero = document.getElementById(HERO_ID);
        if (!hero) {
            hero = buildHero();
            host.insertBefore(hero, host.firstChild);
        }
        updateHero(hero, readState());

        if (!document.getElementById(TRIGGER_ID)) document.body.appendChild(createTrigger());
        restoreTriggerPos();
        if (!document.__u2AssistResizeBound) {
            document.__u2AssistResizeBound = true;
            window.addEventListener("resize", function () {
                if (ASSIST_OPEN) return;
                var t = document.getElementById(TRIGGER_ID);
                if (!t || !t.style.left) return;
                var r = t.getBoundingClientRect();
                applyTriggerPos(r.left, r.top);
            });
            window.addEventListener("orientationchange", function () {
                if (ASSIST_OPEN) return;
                var t = document.getElementById(TRIGGER_ID);
                if (!t || !t.style.left) return;
                var r = t.getBoundingClientRect();
                applyTriggerPos(r.left, r.top);
            });
            document.addEventListener("visibilitychange", function () {
                if (!document.hidden) recoverTrigger();
            });
            window.addEventListener("pageshow", recoverTrigger);
            window.addEventListener("focus", recoverTrigger);
            try {
                document.addEventListener("resume", recoverTrigger, false);
                if (window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform()) {
                    var AppPlugin = window.Capacitor.Plugins && window.Capacitor.Plugins.App;
                    if (AppPlugin && AppPlugin.addListener) AppPlugin.addListener("appStateChange", function (st) {
                        if (st && st.isActive) recoverTrigger();
                    });
                }
            } catch (eResume) { /* ignore */ }
        }
        if (!document.__u2AssistKeyBound) {
            document.__u2AssistKeyBound = true;
            document.addEventListener("keydown", onAssistKeydown);
        }
        ensureAssistant();
        decorateHud();
        decoratePulse();
        decorateSections();
        placePulse();
        reorder();
        syncTrigger();

        /* Каскад: при первом рендере и при каждом возврате на главную.
           Пока экран открыт, повторные вызовы apply() только дополняют новые узлы. */
        var active = host.classList.contains("active");
        if (active) {
            if (!wasActive) replayCascade(host);
            cascade(host);
        }
        wasActive = active;
    }

    function schedule() {
        if (applyTimer) return;
        applyTimer = setTimeout(function () {
            applyTimer = null;
            apply();
        }, 40);
    }

    function observe() {
        var host = document.getElementById(HOST_ID);
        if (!host) return;
        if (observer) observer.disconnect();
        if (attrObserver) { attrObserver.disconnect(); attrObserver = null; }
        if (typeof window.MutationObserver !== "function") return;
        observer = new window.MutationObserver(schedule);
        observer.observe(host, { childList: true, subtree: true });
        /* Переключение вкладок меняет class у #view-home (.active) — ловим возврат на главную. */
        attrObserver = new window.MutationObserver(schedule);
        attrObserver.observe(host, { attributes: true, attributeFilter: ["class"] });
    }

    function boot() {
        injectCss();
        apply();
        observe();
        setTimeout(function () { apply(); observe(); }, 300);
        setTimeout(function () { apply(); observe(); }, 1200);
        setTimeout(function () { apply(); observe(); }, 2800);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["ui_home"] = true;
    window.UiHomeModule = {
        apply: apply,
        setAssist: setAssist,
        openAssistant: openAssistant,
        version: "2.0"
    };
})();
