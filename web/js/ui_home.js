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
    var TRIGGER_DOCK_KEY = "synapse_ai_trigger_dock_v1";
    var TRIGGER_REMOVED_KEY = "synapse_ai_trigger_removed_v1";
    var TRASH_ID = "u2-assist-trash";
    var EDGE_LEFT_ID = "u2-assist-edge-left";
    var EDGE_RIGHT_ID = "u2-assist-edge-right";
    var RESTORE_ROW_ID = "row-ai-trigger-restore";
    var DOCK_EDGE = 24;
    var ORB_SIZE = 58;
    var DOCK_W = 14;
    var DOCK_H = 56;
    var DOCK_BOTTOM_RESERVE = 92;

    var PULSE_OPEN = false;
    var MORE_OPEN = false;
    var ASSIST_OPEN = false;
    var ASSIST_RETURN_FOCUS = null;
    var ASSIST_BODY_OVERFLOW = null;
    var TRIGGER_SUPPRESS_CLICK = false;
    var TRIGGER_WIDTH = ORB_SIZE;
    var TRIGGER_HEIGHT = ORB_SIZE;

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
":root{--u2-bg:#f8f4eb;--u2-bg-soft:#f1ebe0;--u2-panel:#f1ebe0;--u2-panel-2:#f1ebe0;" +
"--u2-line:rgba(44,40,34,.09);--u2-line-2:rgba(44,40,34,.16);--u2-amber:#a63a24;" +
"--u2-amber-hi:#a63a24;--u2-amber-dim:#b5482e;--u2-text:#2c2822;--u2-muted:#6b6357;--u2-dim:#6b6357;" +
"--u2-ok:#486a53;--u2-danger:#8c3e34;--u2-radius:18px;" +
"--u2-ease:cubic-bezier(.22,.61,.36,1);--u2-sans:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;" +
"--u2-mono:'JetBrains Mono',ui-monospace,SFMono-Regular,Consolas,monospace;}",
"#view-home{font-family:var(--u2-sans);font-size:15px;line-height:1.5;color:var(--u2-text);-webkit-font-smoothing:antialiased}",

/* ---------- каскад появления (класс .u2-c вешает JS один раз) ---------- */
"#view-home .u2-c{animation:u2-rise .52s var(--u2-ease) backwards;animation-delay:calc(var(--u2-d,0ms) + var(--u2-i,0) * 38ms)}",
"#view-home #home-panel .hm-acts > button.hm-act.u2-c{animation:u2-rise .5s var(--u2-ease) backwards;animation-delay:calc(var(--u2-d,0ms) + var(--u2-i,0) * 55ms)}",

/* ---------- hero: дата, серия, уровень, фокус дня ---------- */
"#view-home #u2-hero{position:relative;overflow:hidden;margin:0 0 10px;padding:18px 18px 16px;" +
"border:1px solid rgba(44,40,34,.1);border-radius:22px;color:var(--u2-text);" +
"background:radial-gradient(120% 120% at 94% -12%,rgba(166,58,36,.26),rgba(166,58,36,.08) 42%,transparent 68%)," +
"radial-gradient(90% 80% at 0% 100%,rgba(66,96,115,.07),transparent 70%)," +
"linear-gradient(158deg,#f1ebe0 0%,#f1ebe0 56%,#f1ebe0 100%);" +
"box-shadow:0 18px 40px rgba(248,244,235,.45),inset 0 1px 0 rgba(166,58,36,.07);}",
"#view-home #u2-hero .u2-hero-bg{position:absolute;inset:0;pointer-events:none;overflow:hidden}",
"#view-home #u2-hero .u2-orbits{position:absolute;right:-50px;top:-62px;width:310px;height:270px;opacity:.55}",
"#view-home #u2-hero .u2-hero-top{position:relative;display:flex;align-items:flex-start;justify-content:space-between;gap:12px}",
"#view-home #u2-hero .u2-hero-main{min-width:0;padding-top:2px}",
"#view-home #u2-hero .u2-date{margin:0}",
"#view-home #u2-hero .u2-date-num{display:block;font:500 32px/1.06 var(--u2-sans);letter-spacing:-.02em;color:#a63a24}",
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
"#view-home #u2-hero .u2-ring-bg{fill:none;stroke:rgba(44,40,34,.1);stroke-width:4.5}",
"#view-home #u2-hero .u2-ring-val{fill:none;stroke:url(#u2g-ring);stroke-width:4.5;stroke-linecap:round;" +
"stroke-dasharray:157.1;stroke-dashoffset:var(--u2-off,157.1);" +
"animation:u2-ring .72s var(--u2-ease) backwards;filter:drop-shadow(0 0 5px rgba(166,58,36,.35))}",
 "#view-home #u2-hero .u2-ring-num{position:absolute;left:0;right:0;top:calc(var(--u2-ring) / 2 + 9px);transform:translateY(-50%);z-index:5;" +
"text-align:center;font:600 23px/1 var(--u2-mono);color:var(--u2-amber-hi);font-variant-numeric:tabular-nums}",
"#view-home #u2-hero .u2-ring-cap{display:block;white-space:nowrap;text-align:center;font:11.5px/1.3 var(--u2-sans);" +
"letter-spacing:.01em;text-transform:none;color:var(--u2-muted)}",
"#view-home #u2-hero .u2-streak-reward{display:block;min-height:14px;max-width:110px;text-align:center;font:9px/1.25 var(--u2-sans);color:var(--u2-amber-dim)}",
"#view-home #u2-hero .u2-streak-mark{position:absolute;top:-5px;right:-1px;z-index:2;width:24px;height:24px;display:none;" +
"color:var(--u2-amber);pointer-events:none;filter:drop-shadow(0 0 6px rgba(166,58,36,.45))}",
"#view-home #u2-hero .u2-streak-mark svg{display:block;width:100%;height:100%}",
"#view-home #u2-hero .u2-streak.is-zero .u2-streak-mark{display:block}",
"#view-home #u2-hero .u2-streak.is-zero .u2-ring-bg{stroke:rgba(44,40,34,.17);stroke-dasharray:2 6}",
"#view-home #u2-hero .u2-streak.is-zero .u2-ring-val{opacity:0;animation:none}",
"#view-home #u2-hero .u2-streak.is-zero .u2-ring-num{color:#a63a24;font-weight:500}",
"#view-home #u2-hero .u2-streak.is-zero .u2-ring-cap{color:var(--u2-amber-dim)}",
"#view-home #u2-hero .u2-streak .u2-streak-dot:not(.is-live){display:none}",
"#view-home #u2-hero .u2-streak .u2-streak-dot.is-live{top:0;right:2px}",

/* уровень (home_level.css) — плоская строка внутри hero, без «коробки в коробке» */
"#view-home #u2-hero .u2-level{display:flex;align-items:center;gap:11px;margin:10px 0 0;padding:10px 0 0;" +
"border:0;border-top:1px solid rgba(44,40,34,.09);border-radius:0;background:none;box-shadow:none;overflow:visible}",
"#view-home #u2-hero .u2-lvl-badge{min-width:0;padding-right:11px;gap:2px;border-right:1px solid rgba(44,40,34,.09)}",
"#view-home #u2-hero .u2-lvl-k{font:11px/1.2 var(--u2-mono);letter-spacing:.12em;text-transform:uppercase;color:var(--u2-muted)}",
"#view-home #u2-hero .u2-lvl-n{font:600 24px/1 var(--u2-mono);letter-spacing:-.02em;color:var(--u2-amber-hi);" +
"background:none;-webkit-text-fill-color:currentColor;filter:none}",
"#view-home #u2-hero .u2-lvl-body{gap:5px}",
"#view-home #u2-hero .u2-lvl-row{align-items:baseline}",
"#view-home #u2-hero .u2-lvl-xp{font:12px/1.2 var(--u2-mono);letter-spacing:.02em;color:var(--u2-amber-hi);font-variant-numeric:tabular-nums}",
"#view-home #u2-hero .u2-lvl-xp b{font-size:13px;font-weight:600}",
"#view-home #u2-hero .u2-lvl-xpt{font-size:11px;letter-spacing:.02em;color:var(--u2-muted)}",
"#view-home #u2-hero .u2-lvl-next{font:11px/1.2 var(--u2-sans);letter-spacing:.02em;text-transform:none;color:var(--u2-muted)}",
"#view-home #u2-hero .u2-lvl-track{height:4px;background:rgba(44,40,34,.08);box-shadow:none}",
"#view-home #u2-hero .u2-lvl-spark{display:none}",

/* фокус дня */
"#view-home #u2-hero .u2-focus{position:relative;display:flex;align-items:flex-start;gap:11px;margin-top:12px;padding:11px 0 0;" +
"border:0;border-top:1px solid rgba(44,40,34,.09);border-radius:0;background:none}",
"#view-home #u2-hero .u2-focus-ico{flex:0 0 auto;display:flex;width:30px;height:30px;align-items:center;justify-content:center;" +
"border-radius:9px;background:rgba(166,58,36,.1);border:1px solid rgba(166,58,36,.2);color:var(--u2-amber)}",
"#view-home #u2-hero .u2-focus-ico svg{width:15px;height:15px}",
"#view-home #u2-hero .u2-focus-body{display:flex;flex-direction:column;gap:3px;flex:1 1 auto;min-width:0}",
"#view-home #u2-hero .u2-focus-k{display:block;font:11px/1.3 var(--u2-mono);letter-spacing:.14em;text-transform:uppercase;color:var(--u2-amber-dim)}",
"#view-home #u2-hero .u2-focus-t{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;" +
"min-width:0;margin:0;font:15.5px/1.45 var(--u2-sans);color:#2c2822}",

/* ---------- помощник: фирменный голосовой орб ---------- */
  "#u2-assist-open{position:fixed;right:18px;bottom:calc(92px + env(safe-area-inset-bottom));z-index:190;display:flex;align-items:center;justify-content:center;gap:0;width:58px;min-width:58px;height:58px;min-height:58px;margin:0;padding:0;" +
 "touch-action:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;" +
"border:1px solid rgba(166,58,36,.65);border-radius:50%;text-align:left;font-family:var(--u2-sans);color:#f1ebe0;" +
"background:radial-gradient(circle at 30% 22%,rgba(166,58,36,.95),rgba(166,58,36,0) 35%),linear-gradient(145deg,#a63a24 0%,#a63a24 46%,#8f3520 100%);cursor:pointer;" +
"box-shadow:0 0 0 4px rgba(166,58,36,.14),0 14px 32px rgba(248,244,235,.46),0 0 26px rgba(166,58,36,.36);transition:transform .2s var(--u2-ease),box-shadow .2s var(--u2-ease),opacity .2s}",
 "#u2-assist-open:before{content:'';position:absolute;inset:-7px;border-radius:50%;border:1px solid rgba(166,58,36,.32);animation:u2-orb-ring 2.6s ease-out infinite;pointer-events:none}",
 "@keyframes u2-orb-ring{0%{transform:scale(.84);opacity:.85}70%{transform:scale(1.18);opacity:0}100%{transform:scale(1.18);opacity:0}}",
 "#u2-assist-open:hover{transform:translateY(-1px) scale(1.03);box-shadow:0 0 0 5px rgba(166,58,36,.17),0 18px 36px rgba(248,244,235,.5),0 0 32px rgba(166,58,36,.44)}",
 "#u2-assist-open:active{transform:scale(.97)}",
 "#u2-assist-open:focus-visible{outline:2px solid rgba(166,58,36,.75);outline-offset:3px}",
 "#u2-assist-open .u2-as-ico{flex:0 0 auto;display:flex;width:58px;height:58px;align-items:center;justify-content:center;" +
"border-radius:50%;background:transparent;border:0;color:#f1ebe0;pointer-events:none}",
 "#u2-assist-open .u2-as-ico svg{width:27px;height:27px}",
 "#u2-assist-open .u2-as-body{display:none}",
"#u2-assist-open .u2-as-k{display:block;font:600 12px/1.25 var(--u2-sans);letter-spacing:.01em;text-transform:none;color:var(--u2-amber-dim)}",
"#u2-assist-open .u2-as-ph{display:block;margin-top:2px;font:15px/1.35 var(--u2-sans);color:#2c2822;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
 "#u2-assist-open .u2-as-chev{display:none}",
"#u2-assist-open .u2-as-chev svg{width:15px;height:15px}",
 "#u2-assist-open.is-open{border-color:rgba(166,58,36,.28);opacity:0;pointer-events:none}",
  "#u2-assist-open.u2-dragging{transition:none;cursor:grabbing;transform:scale(1.07);box-shadow:0 16px 34px rgba(248,244,235,.46),0 0 30px rgba(166,58,36,.4)}",

/* ---------- помощник: удаление перетаскиванием и док-палочка у края ---------- */
 "body.u2-vo-native #u2-assist-open{display:none !important}",
 // z-index кнопки — 190: выше дока (130), но НИЖЕ модалок/шторок (200+), чтобы орб не перекрывал их содержимое.
 // Шторка «Ещё» (135) и аварийный экран здоровья (90) лежат ниже — их прячем явно.
 "body:has(.nav-sheet.open) #u2-assist-open,body:has(.h2-emerg) #u2-assist-open{display:none !important}",
 "#u2-assist-open.u2-docked{width:14px;min-width:14px;height:56px;min-height:56px;padding:0;gap:0;overflow:hidden;cursor:grab;" +
 "border:1px solid rgba(166,58,36,.72);background:linear-gradient(180deg,#a63a24 0%,#a63a24 48%,#8f3520 100%);" +
 "box-shadow:0 0 0 3px rgba(166,58,36,.13),0 0 18px rgba(166,58,36,.58),0 6px 16px rgba(248,244,235,.45);opacity:.97;" +
 "transition:box-shadow .2s var(--u2-ease),opacity .2s var(--u2-ease),transform .2s var(--u2-ease)}",
 "#u2-assist-open.u2-docked.u2-dock-left{left:0;right:auto;border-left:0;border-radius:0 8px 8px 0}",
 "#u2-assist-open.u2-docked.u2-dock-right{right:0;left:auto;border-right:0;border-radius:8px 0 0 8px}",
 "#u2-assist-open.u2-docked:before{display:none}",
 "#u2-assist-open.u2-docked .u2-as-ico,#u2-assist-open.u2-docked .u2-as-body,#u2-assist-open.u2-docked .u2-as-chev{display:none}",
 "#u2-assist-open.u2-docked:hover{transform:none;opacity:1;box-shadow:0 0 0 4px rgba(166,58,36,.22),0 0 24px rgba(166,58,36,.78),0 6px 16px rgba(248,244,235,.45)}",
 "#u2-assist-open.u2-docked:active{transform:scale(.97)}",
 "#u2-assist-open.u2-docked.u2-dragging{transition:none;transform:none;cursor:grabbing}",
 "#u2-assist-trash{position:fixed;left:50%;bottom:calc(108px + env(safe-area-inset-bottom));z-index:1190;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;" +
 "width:112px;height:78px;margin:0 0 0 -56px;padding:0;box-sizing:border-box;border-radius:20px;border:1px dashed rgba(166,58,36,.5);" +
 "background:rgba(241,235,224,.88);color:#a63a24;font:600 11px/1 var(--u2-sans);letter-spacing:.07em;text-transform:uppercase;" +
 "box-shadow:0 10px 26px rgba(248,244,235,.42),inset 0 1px 0 rgba(166,58,36,.06);pointer-events:none;opacity:0;visibility:hidden;transform:translateY(12px) scale(.94);" +
 "transition:opacity .18s var(--u2-ease),transform .18s var(--u2-ease),background .15s,border-color .15s,box-shadow .15s,color .15s,visibility 0s linear .18s}",
 "#u2-assist-trash svg{display:block;width:25px;height:25px;transition:transform .15s var(--u2-ease)}",
 "body.u2-trigger-dragging #u2-assist-trash{opacity:1;visibility:visible;transform:none;transition:opacity .18s var(--u2-ease),transform .18s var(--u2-ease),background .15s,border-color .15s,box-shadow .15s,color .15s,visibility 0s}",
 "#u2-assist-trash.is-over{border-style:solid;border-color:#a63a24;background:rgba(124,60,51,.95);color:#a63a24;" +
 "box-shadow:0 0 0 4px rgba(140,62,52,.24),0 0 30px rgba(140,62,52,.45),0 12px 28px rgba(248,244,235,.5);transform:scale(1.07)}",
 "#u2-assist-trash.is-over svg{transform:scale(1.14)}",
 "body.u2-trigger-over-trash #u2-assist-open.u2-dragging{opacity:.32;box-shadow:0 0 0 6px rgba(166,58,36,.22),0 10px 24px rgba(248,244,235,.35)}",
 ".u2-assist-edge{position:fixed;top:50%;z-index:1185;width:5px;height:92px;margin-top:-46px;border-radius:4px;pointer-events:none;opacity:0;" +
 "background:linear-gradient(180deg,rgba(166,58,36,.15),#a63a24 45%,#a63a24 55%,rgba(166,58,36,.15));box-shadow:0 0 18px 3px rgba(166,58,36,.55);" +
 "transition:opacity .16s var(--u2-ease),transform .16s var(--u2-ease)}",
 "#u2-assist-edge-left{left:5px;transform:translateX(-10px) scaleY(.8)}",
 "#u2-assist-edge-right{right:5px;transform:translateX(10px) scaleY(.8)}",
 "body.u2-edge-left #u2-assist-edge-left,body.u2-edge-right #u2-assist-edge-right{opacity:1;transform:none}",
 "body.u2-trigger-dragging,body.u2-trigger-dragging *{-webkit-user-select:none !important;user-select:none !important}",

/* ---------- помощник: раскрытая панель ---------- */
 "#assistant-panel{position:fixed;inset:0;z-index:1300;display:flex;flex-direction:column;max-height:none;overflow:auto;opacity:0;visibility:hidden;pointer-events:none;" +
 "margin:0;padding:calc(clamp(54px,8vh,96px) + env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) calc(28px + env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));border-width:0;border-radius:0;box-sizing:border-box;font-family:var(--u2-sans);" +
"transition:opacity .26s var(--u2-ease),visibility 0s linear .26s;}",
 "#assistant-panel.u2-open{opacity:1;visibility:visible;pointer-events:auto;" +
 "margin:0;border-width:0;border-color:var(--u2-line);" +
"background:linear-gradient(180deg,var(--u2-panel-2),var(--u2-panel));box-shadow:0 12px 30px rgba(248,244,235,.32);" +
 "transition-delay:0s;background:rgba(248,244,235,.97);}",
 "#assistant-panel.u2-open .assist-chat{flex:1 1 auto;max-height:none;min-height:80px}",
 "#assistant-panel.u2-open .assist-input-row,#assistant-panel.u2-open .assist-actions,#assistant-panel.u2-open .assist-examples,#assistant-panel.u2-open .assist-hint{flex:0 0 auto}",
 "#assistant-panel.u2-open:before{content:'SYNAPSE // ИИ-ПОМОЩНИК';position:fixed;top:calc(18px + env(safe-area-inset-top));left:max(16px,env(safe-area-inset-left));width:auto;height:auto;border:0;background:none;white-space:nowrap;font:600 12px/1 var(--u2-mono);letter-spacing:.12em;color:var(--u2-amber)}",
"#assistant-panel .micro-row{display:none}",
"#assistant-panel [hidden]{display:none !important}",
"#assistant-panel .assist-hint{margin:0 0 12px;padding-right:32px;font:13px/1.55 var(--u2-sans);letter-spacing:0;text-transform:none;color:var(--u2-muted)}",
"#assistant-panel .assist-input{width:100%;min-height:92px;padding:13px;box-sizing:border-box;resize:vertical;" +
"border:1px solid var(--u2-line-2);border-radius:13px;background:rgba(248,244,235,.32);color:var(--u2-text);" +
"font:15px/1.5 var(--u2-sans);outline:none;transition:border-color .2s,box-shadow .2s}",
"#assistant-panel .assist-input:focus{border-color:rgba(166,58,36,.42);box-shadow:0 0 0 3px rgba(166,58,36,.08)}",
"#assistant-panel .assist-input::placeholder{color:#6b6357}",
"#assistant-panel .assist-mic{width:54px;min-height:54px;flex:0 0 54px;border-radius:13px;border:1px solid var(--u2-line-2);" +
"background:rgba(166,58,36,.07);color:var(--u2-amber);font-size:20px;cursor:pointer;transition:background .2s,transform .15s}",
"#assistant-panel .assist-mic:hover{background:rgba(166,58,36,.14)}",
"#assistant-panel .assist-mic:active{transform:scale(.96)}",
"#assistant-panel .assist-actions{display:flex;gap:9px;margin-top:10px}",
"#assistant-panel .assist-btn{flex:1 1 0;min-height:46px;border-radius:13px;border:1px solid var(--u2-line-2);" +
"background:transparent;color:var(--u2-text);font:600 12px/1 var(--u2-sans);letter-spacing:.05em;text-transform:uppercase;cursor:pointer;" +
"transition:background .18s,border-color .18s,transform .15s}",
"#assistant-panel .assist-btn:hover{background:rgba(166,58,36,.07);border-color:rgba(166,58,36,.34)}",
"#assistant-panel .assist-btn:active{transform:scale(.98)}",
"#assistant-panel #assist-understand{background:var(--u2-amber);border-color:var(--u2-amber);color:#f1ebe0;font-weight:700}",
"#assistant-panel #assist-understand:hover{background:var(--u2-amber-hi);border-color:var(--u2-amber-hi)}",
"#assistant-panel .assist-result,.u2-result{overflow-wrap:anywhere}",
"#assistant-panel #assist-result{margin-top:10px;padding:13px;border:1px solid var(--u2-line);border-radius:13px;" +
"background:rgba(248,244,235,.26);font:13.5px/1.6 var(--u2-sans);color:var(--u2-text);text-transform:none;letter-spacing:0}",
"#assistant-panel #assist-example-list{padding:11px;border:1px dashed var(--u2-line-2);border-radius:13px;" +
"font:13px/1.6 var(--u2-sans);color:var(--u2-muted);text-transform:none;letter-spacing:0}",
"#u2-assist-close{position:fixed;top:calc(10px + env(safe-area-inset-top));right:max(10px,env(safe-area-inset-right));z-index:2;width:44px;height:44px;display:flex;align-items:center;justify-content:center;" +
"border:1px solid var(--u2-line);border-radius:10px;background:rgba(248,244,235,.2);color:var(--u2-muted);font:17px/1 var(--u2-sans);cursor:pointer;padding:0}",
"#u2-assist-close:hover{color:var(--u2-text);border-color:var(--u2-line-2)}",

/* ---------- сферы: 8 плиток 4×2, у каждой свой цвет ---------- */
"#view-home #hudbar-panel{margin:0 0 4px;font-family:var(--u2-sans)}",
"#view-home #hudbar-panel .hb-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin:0 2px 10px}",
"#view-home #hudbar-panel .hb-head > *{font:12px/1.3 var(--u2-sans);letter-spacing:.01em;text-transform:none;color:var(--u2-muted)}",
"#view-home #hudbar-panel .hb-head > *:first-child{color:var(--u2-text);font:600 16px/1.3 var(--u2-sans);letter-spacing:0}",
"#view-home #hudbar-panel .hb-head > *:last-child{white-space:nowrap}",
"#view-home #hudbar-panel .hb-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;overflow:visible;padding:0}",
"#view-home #hudbar-panel .hb-tile{--sp:var(--u2-amber);--sp-soft:rgba(166,58,36,.12);position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;" +
"min-height:78px;height:auto;padding:10px 4px 12px;border:1px solid var(--u2-line);border-radius:15px;overflow:hidden;" +
"color:var(--u2-text);background-repeat:no-repeat;" +
"background-image:linear-gradient(90deg,var(--sp),var(--sp)),linear-gradient(var(--u2-line),var(--u2-line)),linear-gradient(180deg,#f1ebe0,#f1ebe0);" +
"background-size:calc((100% - 18px) * var(--u2-p,0)) 2px,calc(100% - 18px) 2px,100% 100%;" +
"background-position:9px calc(100% - 6px),9px calc(100% - 6px),0 0;" +
"transition:border-color .18s var(--u2-ease),transform .18s var(--u2-ease),box-shadow .18s var(--u2-ease)}",
"#view-home #hudbar-panel .hb-tile[data-pillar='mind']{--sp:var(--sp-mind,#426073);--sp-soft:rgba(66,96,115,.14)}",
"#view-home #hudbar-panel .hb-tile[data-pillar='body']{--sp:var(--sp-body,#486a53);--sp-soft:rgba(72,106,83,.13)}",
"#view-home #hudbar-panel .hb-tile[data-pillar='inner_state']{--sp:var(--sp-spirit,#68546e);--sp-soft:rgba(104,84,110,.14)}",
"#view-home #hudbar-panel .hb-tile[data-pillar='career']{--sp:var(--sp-career,#a63a24);--sp-soft:rgba(166,58,36,.14)}",
"#view-home #hudbar-panel .hb-tile[data-pillar='connections']{--sp:var(--sp-conn,#a04336);--sp-soft:rgba(160,67,54,.13)}",
"#view-home #hudbar-panel .hb-tile-pair{--sp:var(--sp-pair,#a04336);--sp-soft:rgba(160,67,54,.13)}",
"#view-home #hudbar-panel .hb-tile-assist,#view-home #hudbar-panel .hb-tile[data-act='assist']{--sp:var(--u2-amber);--sp-soft:rgba(166,58,36,.13)}",
"#view-home #hudbar-panel .hb-tile-level,#view-home #hudbar-panel .hb-tile[data-act='level']{--sp:var(--u2-amber);--sp-soft:rgba(166,58,36,.13)}",
"#view-home #hudbar-panel .hb-tile::before{content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none;" +
"background:radial-gradient(120% 90% at 50% 0%,var(--sp-soft),transparent 72%);opacity:.9}",
"#view-home #hudbar-panel .hb-tile:hover{border-color:var(--sp);transform:translateY(-1px);box-shadow:0 8px 20px rgba(248,244,235,.3)}",
"#view-home #hudbar-panel .hb-tile:active{transform:scale(.975)}",
"#view-home #hudbar-panel .hb-tile:focus-visible{outline:2px solid var(--sp);outline-offset:2px}",
"#view-home #hudbar-panel .hb-tile.is-active,#view-home #hudbar-panel .hb-tile.on{border-color:var(--sp)}",
"#view-home #hudbar-panel .hb-tile-ico{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;width:38px;height:38px;" +
"border-radius:50%;border:1px solid var(--u2-line);background:rgba(248,244,235,.46);color:var(--sp);" +
"transition:border-color .18s var(--u2-ease),background .18s var(--u2-ease)}",
"#view-home #hudbar-panel .hb-tile:hover .hb-tile-ico,#view-home #hudbar-panel .hb-tile.is-active .hb-tile-ico,#view-home #hudbar-panel .hb-tile.on .hb-tile-ico{border-color:var(--sp);background:rgba(248,244,235,.62)}",
"#view-home #hudbar-panel .hb-tile-ico svg{width:20px;height:20px}",
"#view-home #hudbar-panel .hb-tile-lbl{position:relative;z-index:1;display:block;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;" +
"font:11.5px/1.25 var(--u2-sans);letter-spacing:.01em;text-transform:lowercase;color:#a63a24}",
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
"background:linear-gradient(180deg,#f1ebe0,#f1ebe0);border-top:1px solid var(--u2-line);border-bottom:1px solid var(--u2-line);" +
"box-shadow:0 10px 26px rgba(248,244,235,.24)}",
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
"border:1px solid var(--u2-line);border-left:1px solid var(--u2-line);border-radius:14px;background:rgba(28,26,22,.018);" +
"color:var(--u2-text);font-family:var(--u2-sans);text-align:left;cursor:pointer;" +
"transition:border-color .18s var(--u2-ease),background .18s var(--u2-ease),transform .15s var(--u2-ease)}",
"#view-home #home-panel .hm-act:hover{border-color:rgba(166,58,36,.3);background:rgba(166,58,36,.045)}",
"#view-home #home-panel .hm-act:active{background:rgba(166,58,36,.09);border-color:rgba(166,58,36,.4);transform:scale(.995)}",
"#view-home #home-panel .hm-act:focus-visible{outline:1px solid rgba(166,58,36,.55);outline-offset:2px}",
"#view-home #home-panel .hm-act-n{grid-area:n;align-self:center;display:flex;align-items:center;justify-content:center;width:30px;height:30px;" +
"border-radius:10px;border:1px solid rgba(166,58,36,.2);background:rgba(166,58,36,.07);" +
"font:11px/1 var(--u2-mono);letter-spacing:.02em;color:var(--u2-amber)}",
"#view-home #home-panel .hm-act-body{grid-area:body;display:flex;flex-direction:column;gap:3px;min-width:0}",
"#view-home #home-panel .hm-act-t{font:500 15px/1.38 var(--u2-sans);letter-spacing:0;color:#2c2822;text-transform:none}",
"#view-home #home-panel .hm-act-h{font:12px/1.45 var(--u2-sans);letter-spacing:0;color:var(--u2-muted);text-transform:none}",
"#view-home #home-panel .hm-act-go{grid-area:go;align-self:center;padding:5px 9px;border:1px solid var(--u2-line-2);border-radius:999px;" +
"background:rgba(166,58,36,.06);font:11px/1.35 var(--u2-mono);letter-spacing:.02em;text-transform:lowercase;color:var(--u2-amber);white-space:nowrap}",
"#view-home #home-panel .hm-act-go::first-letter{text-transform:uppercase}",

/* ---------- пустые состояния ---------- */
"#view-home #home-panel .hm-empty{padding:14px;border:1px dashed var(--u2-line-2);border-radius:14px;color:var(--u2-muted);" +
"font:13.5px/1.55 var(--u2-sans);letter-spacing:0;text-transform:none}",
"#view-home #home-panel .hm-empty.u2-empty{display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 10px 8px;" +
"border:0;border-radius:16px;background:radial-gradient(90% 100% at 50% 0%,rgba(166,58,36,.06),transparent 72%);" +
"text-align:center;font:14px/1.5 var(--u2-sans);color:#6b6357}",
"#view-home #home-panel .u2-empty-art{display:flex;align-items:center;justify-content:center;width:100%;margin:0 0 4px;color:var(--u2-amber);opacity:.92}",
"#view-home #home-panel .u2-empty-art svg{display:block;width:150px;height:auto;max-width:100%}",

/* ---------- «Разбор дня»: свёрнутые доп. блоки ---------- */
"#view-home #home-panel .u2-more{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:54px;" +
"margin:0 0 10px;padding:11px 16px;border:1px dashed var(--u2-line-2);border-radius:16px;background:transparent;" +
"color:var(--u2-muted);cursor:pointer;text-align:left;font-family:var(--u2-sans);transition:border-color .2s,background .2s}",
"#view-home #home-panel .u2-more:hover{border-color:rgba(166,58,36,.3);background:rgba(166,58,36,.03)}",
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
"#view-home #home-panel .hm-sec-next{background:linear-gradient(130deg,rgba(166,58,36,.09),#f1ebe0 62%);border-color:rgba(166,58,36,.2)}",
"#view-home #home-panel .hm-next{margin-top:2px;padding:0;border:0;border-radius:0;background:transparent}",
"#view-home #home-panel .hm-next-why{font:11px/1.4 var(--u2-mono);letter-spacing:.06em;text-transform:lowercase;color:var(--u2-amber-dim);margin-bottom:5px}",
"#view-home #home-panel .hm-next-why::first-letter{text-transform:uppercase}",
"#view-home #home-panel .hm-next-t{font:500 15px/1.4 var(--u2-sans);color:var(--u2-amber-hi);margin-bottom:5px}",
"#view-home #home-panel .hm-next-x{font:12.5px/1.5 var(--u2-sans);color:var(--u2-muted);margin-bottom:10px}",
"#view-home #home-panel .hm-next-btn{min-height:46px;width:100%;margin-top:2px;border-radius:13px;border:1px solid rgba(166,58,36,.5);" +
"background:rgba(166,58,36,.1);color:var(--u2-amber);font:600 13px/1 var(--u2-sans);letter-spacing:.02em;text-transform:lowercase;cursor:pointer;" +
"transition:background .18s,transform .15s}",
"#view-home #home-panel .hm-next-btn::first-letter{text-transform:uppercase}",
"#view-home #home-panel .hm-next-btn:hover{background:rgba(166,58,36,.18)}",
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

    /* =====================================================================
       home-gold: главная в языке «Энергии» и «Графа мыслей» — глубокий
       графит, тёплое золото, Literata + JetBrains Mono, объёмные сферы-орбы
       с огненным ореолом. Отдельный слой правил поверх базового u2-home-css
       (подключается сразу следом, поэтому перекрывает его без !important).
       Разметка огня (.hb-fire > .hb-flame/.hb-ember) — в hudbar.js.
       ===================================================================== */
    var GOLD_STYLE_ID = "u2-home-gold-css";
    var GOLD_CSS = [
        ":root{--u2-display:'Literata','Segoe UI',system-ui,sans-serif}",

        /* ---------- отступ под нижний док + плавающие кнопки ---------- */
        "#view-home#view-home{padding-bottom:156px;overflow-x:clip}",

        /* ---------- hero: графитовая шкатулка с золотым свечением ---------- */
        "#view-home #u2-hero{isolation:isolate;margin:0 0 12px;padding:20px 18px 16px;" +
        "border:1px solid rgba(166,58,36,.14);border-radius:26px;" +
        "background:radial-gradient(120% 110% at 92% -10%,rgba(166,58,36,.2),rgba(166,58,36,.05) 40%,transparent 66%)," +
        "radial-gradient(90% 80% at 0% 100%,rgba(66,96,115,.05),transparent 70%)," +
        "linear-gradient(162deg,#f1ebe0 0%,#f1ebe0 52%,#f8f4eb 100%);" +
        "box-shadow:0 22px 48px rgba(248,244,235,.5),inset 0 1px 0 rgba(166,58,36,.07),inset 0 -34px 54px -34px rgba(166,58,36,.07)}",
        "#view-home #u2-hero::before{content:'';position:absolute;left:30px;right:30px;top:0;height:1px;z-index:3;pointer-events:none;" +
        "background:linear-gradient(90deg,transparent,rgba(166,58,36,.72) 30%,rgba(166,58,36,.26) 64%,transparent)}",
        "#view-home #u2-hero .u2-hero-bg{position:absolute;inset:0;z-index:0;pointer-events:none;overflow:hidden}",
        "#view-home #u2-hero .u2-hero-bg::before{content:'';position:absolute;right:-78px;top:-126px;width:312px;height:312px;border-radius:50%;" +
        "background:radial-gradient(circle,rgba(166,58,36,.22) 0%,rgba(166,58,36,.07) 38%,transparent 68%);animation:u2-ember-glow 6s ease-in-out infinite}",
        "#view-home #u2-hero .u2-hero-bg::after{content:'';position:absolute;inset:0;opacity:.5;" +
        "background-image:radial-gradient(rgba(166,58,36,.17) 1px,transparent 1.3px);background-size:16px 16px;" +
        "-webkit-mask-image:radial-gradient(72% 64% at 90% 0%,#f8f4eb 0%,transparent 72%);mask-image:radial-gradient(72% 64% at 90% 0%,#f8f4eb 0%,transparent 72%)}",
        "#view-home #u2-hero .u2-orbits{opacity:.46}",
        "#view-home #u2-hero .u2-hero-top{z-index:1}",
        "#view-home #u2-hero .u2-date::before{content:'СЕГОДНЯ';display:block;margin-bottom:6px;padding-left:15px;" +
        "font:600 9px/1.2 var(--u2-mono);letter-spacing:.26em;color:var(--u2-amber);text-shadow:0 0 12px rgba(166,58,36,.35);" +
        "background:radial-gradient(circle at 4px 50%,#a63a24 0 2.4px,rgba(166,58,36,.4) 3px,transparent 4.4px) no-repeat}",
        "#view-home #u2-hero .u2-date-num{font:600 41px/1 var(--u2-display);letter-spacing:.005em;color:#a63a24;text-shadow:0 0 28px rgba(166,58,36,.22)}",
        "#view-home #u2-hero .u2-date-sub{margin-top:6px;font:500 10.5px/1.4 var(--u2-mono);letter-spacing:.19em;color:#a63a24}",
        "#view-home #u2-hero .u2-hero-wx{margin-top:12px}",
        "#view-home #u2-hero .u2-hero-wx .wx-hero{padding:6px 10px 6px 6px;border-color:rgba(166,58,36,.12);border-radius:14px;" +
        "background:linear-gradient(180deg,rgba(28,26,22,.032),rgba(28,26,22,.008));transition:border-color .2s var(--u2-ease),background .2s var(--u2-ease)}",
        "#view-home #u2-hero .u2-hero-wx .wx-hero:hover{border-color:rgba(166,58,36,.3);background:rgba(166,58,36,.07)}",
        "#view-home #u2-hero .u2-hero-wx .wx-hero.wx-unavail{border-style:solid;background:linear-gradient(180deg,rgba(28,26,22,.032),rgba(28,26,22,.008))}",
        "#view-home #u2-hero .u2-hero-wx .wx-h-pick{font-family:var(--u2-mono);letter-spacing:.01em}",

        /* серия: золотое кольцо-медальон */
        "#view-home #u2-hero .u2-streak::before{content:'';position:absolute;left:50%;top:calc(var(--u2-ring) / 2 + 1px);" +
        "width:calc(var(--u2-ring) + 40px);height:calc(var(--u2-ring) + 40px);margin:calc((var(--u2-ring) + 40px) / -2) 0 0 calc((var(--u2-ring) + 40px) / -2);" +
        "border-radius:50%;z-index:0;pointer-events:none;background:radial-gradient(circle,rgba(166,58,36,.24) 0%,rgba(166,58,36,.08) 42%,transparent 68%)}",
        "#view-home #u2-hero .u2-ring{position:relative;z-index:1;filter:drop-shadow(0 4px 12px rgba(248,244,235,.4))}",
        "#view-home #u2-hero .u2-ring-bg{stroke:rgba(166,58,36,.12);stroke-width:3.6}",
        "#view-home #u2-hero .u2-ring-val{stroke-width:3.6;filter:drop-shadow(0 0 6px rgba(166,58,36,.55))}",
        "#view-home #u2-hero .u2-ring-num{font:600 25px/1 var(--u2-display);letter-spacing:.01em;text-shadow:0 0 16px rgba(166,58,36,.5)}",
        "#view-home #u2-hero .u2-ring-cap{position:relative;z-index:1;color:#6b6357}",
        "#view-home #u2-hero .u2-streak-reward{position:relative;z-index:1;font:500 9px/1.3 var(--u2-mono);letter-spacing:.01em;white-space:nowrap}",

        /* уровень и фокус — плоские строки в ритме hero */
        "#view-home #u2-hero .u2-level{position:relative;z-index:1;gap:12px;margin:12px 0 0;padding:12px 0 0;border-top-color:rgba(166,58,36,.1)}",
        "#view-home #u2-hero .u2-lvl-badge{padding-right:12px;gap:3px;border-right-color:rgba(166,58,36,.1)}",
        "#view-home #u2-hero .u2-lvl-k{font:600 8px/1.2 var(--u2-mono);letter-spacing:.2em;color:var(--u2-amber-dim)}",
        "#view-home #u2-hero .u2-lvl-n{font:600 31px/1 var(--u2-display);letter-spacing:.01em;" +
        "background:linear-gradient(180deg,#a63a24,#a63a24 58%,#b5482e);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 0 10px rgba(166,58,36,.28))}",
        "#view-home #u2-hero .u2-lvl-body{gap:6px}",
        "#view-home #u2-hero .u2-lvl-xp{font-weight:500;letter-spacing:.03em}",
        "#view-home #u2-hero .u2-lvl-next{font:500 7.5px/1.2 var(--u2-mono);letter-spacing:.12em;text-transform:uppercase;color:rgba(166,58,36,.9)}",
        "#view-home #u2-hero .u2-lvl-track{height:5px;background:rgba(166,58,36,.09);box-shadow:inset 0 0 0 1px rgba(166,58,36,.04)}",
        "#view-home #u2-hero .u2-focus{z-index:1;gap:12px;margin-top:13px;padding:13px 0 0;border-top-color:rgba(166,58,36,.1)}",
        "#view-home #u2-hero .u2-focus-ico{width:34px;height:34px;border-radius:11px;" +
        "background:radial-gradient(circle at 50% 30%,rgba(166,58,36,.22),rgba(166,58,36,.06));border-color:rgba(166,58,36,.26);color:var(--u2-amber-hi);" +
        "box-shadow:0 0 18px rgba(166,58,36,.14),inset 0 1px 0 rgba(166,58,36,.12)}",
        "#view-home #u2-hero .u2-focus-ico svg{width:16px;height:16px;filter:drop-shadow(0 0 5px rgba(166,58,36,.55))}",
        "#view-home #u2-hero .u2-focus-k{font:600 9px/1.3 var(--u2-mono);letter-spacing:.24em;color:var(--u2-amber-dim)}",
        "#view-home #u2-hero .u2-focus-t{color:#2c2822}",
        "#view-home #u2-hero #streak-freeze-card{margin-top:13px;padding:13px 0 0;border-top-color:rgba(166,58,36,.1)}",
        "#view-home #u2-hero #streak-freeze-card .sf-ico{width:34px;height:34px;border-radius:11px;" +
        "background:radial-gradient(circle at 50% 30%,rgba(166,58,36,.22),rgba(166,58,36,.06));border-color:rgba(166,58,36,.26);color:var(--u2-amber-hi);" +
        "box-shadow:0 0 18px rgba(166,58,36,.14),inset 0 1px 0 rgba(166,58,36,.12)}",
        "#view-home #u2-hero #streak-freeze-card .sf-ico svg{width:17px;height:17px}",
        "#view-home #u2-hero #streak-freeze-card .sf-title{font-size:14.5px;letter-spacing:.005em;color:#2c2822}",

        /* ---------- «Главное на сегодня» (focus_today.js): в том же графите ---------- */
        "#view-home #ft-today{margin:0 0 12px;border-radius:26px;border-color:rgba(166,58,36,.11);" +
        "background:radial-gradient(100% 80% at 100% 0%,rgba(166,58,36,.08),transparent 62%),linear-gradient(170deg,#f1ebe0 0%,#f8f4eb 100%);" +
        "box-shadow:0 20px 44px rgba(248,244,235,.42),inset 0 1px 0 rgba(166,58,36,.055)}",
        "#view-home #ft-today .ft-kicker{font:600 9.5px/1.25 var(--u2-mono);letter-spacing:.22em;color:var(--u2-amber)}",
        "#view-home #ft-today .ft-kicker-dot{box-shadow:0 0 9px 2px rgba(166,58,36,.55)}",
        "#view-home #ft-today .ft-mode{border-color:rgba(166,58,36,.16);background:rgba(166,58,36,.04);font-family:var(--u2-mono);font-size:9.5px;letter-spacing:.05em;color:#a63a24}",
        "#view-home #ft-today .ft-mode:hover{border-color:rgba(166,58,36,.42);color:var(--u2-text)}",
        "#view-home #ft-today .ft-mode.is-on{border-color:rgba(166,58,36,.55);color:var(--u2-amber-hi);background:rgba(166,58,36,.13)}",
        "#view-home #ft-today .ft-empty{font-size:13.5px;line-height:1.55;color:#6b6357}",
        "#view-home #ft-today .ft-input{border-color:rgba(166,58,36,.13);background:rgba(248,244,235,.28);border-radius:14px}",
        "#view-home #ft-today .ft-input:focus{border-color:rgba(166,58,36,.6);box-shadow:0 0 0 3px rgba(166,58,36,.08)}",
        "#view-home #ft-today .ft-add-btn{border-radius:14px;border-color:rgba(166,58,36,.5);color:#f1ebe0;" +
        "background:linear-gradient(180deg,#a63a24,#a63a24 58%,#b5482e);box-shadow:0 8px 20px rgba(166,58,36,.18),inset 0 1px 0 rgba(28,26,22,.4)}",
        "#view-home #ft-today .ft-add-btn:hover{background:linear-gradient(180deg,#a63a24,#a63a24 58%,#b5482e)}",
        "#view-home #ft-today .ft-add-btn:active{transform:scale(.96)}",
        "#view-home #ft-today .ft-progress-n{font-family:var(--u2-display);letter-spacing:.01em}",
        "#view-home #ft-today .ft-progress-n b{font-family:var(--u2-display);font-size:38px;font-weight:600;" +
        "background:linear-gradient(180deg,#a63a24,#a63a24 60%,#b5482e);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 0 10px rgba(166,58,36,.25))}",
        "#view-home #ft-today .ft-rec{border-top-color:rgba(166,58,36,.09)}",
        "#view-home #ft-today .ft-rec-k{letter-spacing:.2em;color:var(--u2-amber-dim)}",
        "#view-home #ft-today .ft-check{border-radius:14px;border-color:rgba(166,58,36,.2);background:rgba(28,26,22,.018)}",
        "#view-home #ft-today .ft-foot{margin-top:6px;padding-top:2px;border-top:1px solid rgba(166,58,36,.08)}",
        "#view-home #ft-today .ft-link{color:var(--u2-amber)}",
        "#view-home #ft-today .ft-link:hover{color:var(--u2-amber-hi)}",

        /* ---------- СФЕРЫ: заголовок-секция как в «Энергии» ---------- */
        "#view-home #hudbar-panel{margin:8px 0 0}",
        "#view-home #hudbar-panel .hb-head{align-items:center;margin:0 2px 12px}",
        "#view-home #hudbar-panel .hb-head > *{font:500 9px/1.3 var(--u2-mono);letter-spacing:.12em;text-transform:uppercase;color:var(--u2-muted)}",
        "#view-home #hudbar-panel .hb-head > *:first-child{display:inline-flex;align-items:center;gap:8px;" +
        "font:600 10.5px/1.3 var(--u2-mono);letter-spacing:.24em;text-transform:uppercase;color:var(--u2-amber)}",
        "#view-home #hudbar-panel .hb-head > *:first-child::before{content:'';flex:0 0 auto;width:6px;height:6px;border-radius:50%;" +
        "background:var(--u2-amber);box-shadow:0 0 9px 2px rgba(166,58,36,.65)}",
        "#view-home #hudbar-panel .hb-head > *:last-child{flex:0 0 auto;padding:4px 10px;border:1px solid rgba(166,58,36,.16);border-radius:999px;" +
        "background:rgba(166,58,36,.04);font-size:9px;letter-spacing:.1em;color:#a63a24}",

        /* ---------- СФЕРЫ: сетка 4×2 без плиток, только орбы ---------- */
        "#view-home #hudbar-panel .hb-strip{grid-template-columns:repeat(4,minmax(0,1fr));gap:14px 4px;overflow:visible;padding:2px 0 4px}",
        "#view-home #hudbar-panel .hb-tile{--orb:58px;--orb-top:6px;" +
        "--sp:#a63a24;--sp-hi:#a63a24;--sp-deep:#e0d7c8;--sp-rgb:226,190,125;--sp-glow:rgba(166,58,36,.6);--sp-soft:rgba(166,58,36,.16);" +
        "--orb-bg:radial-gradient(circle at 31% 24%,rgba(28,26,22,.92) 0%,rgba(28,26,22,.38) 8%,rgba(28,26,22,0) 24%)," +
        "radial-gradient(circle at 68% 86%,rgba(var(--sp-rgb),.85) 0%,rgba(var(--sp-rgb),0) 48%)," +
        "radial-gradient(circle at 50% 43%,#1c1a16 0%,var(--sp-hi) 9%,var(--sp) 34%,var(--sp-deep) 68%,#f8f4eb 100%);" +
        "position:relative;isolation:isolate;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:8px;" +
        "min-height:0;height:auto;min-width:0;margin:0;padding:var(--orb-top) 2px 6px;border:0;border-radius:20px;overflow:visible;" +
        "background:none;background-image:none;box-shadow:none;color:var(--u2-text);text-align:center;cursor:pointer;-webkit-tap-highlight-color:transparent;" +
        "transition:transform .22s var(--u2-ease)}",
        "#view-home #hudbar-panel .hb-tile[data-pillar='mind']{--sp:#426073;--sp-hi:#3b5e75;--sp-deep:#4b6473;--sp-rgb:111,157,255;--sp-glow:rgba(66,96,115,.62);--sp-soft:rgba(66,96,115,.18)}",
        "#view-home #hudbar-panel .hb-tile[data-pillar='body']{--sp:#3e5e4a;--sp-hi:#3e5e4a;--sp-deep:#e0d7c8;--sp-rgb:87,201,138;--sp-glow:rgba(62,94,74,.6);--sp-soft:rgba(62,94,74,.17)}",
        "#view-home #hudbar-panel .hb-tile[data-pillar='inner_state']{--sp:#68546e;--sp-hi:#654a6c;--sp-deep:#645468;--sp-rgb:176,132,245;--sp-glow:rgba(104,84,110,.62);--sp-soft:rgba(104,84,110,.18)}",
        "#view-home #hudbar-panel .hb-tile[data-pillar='career']{--sp:#a63a24;--sp-hi:#a63a24;--sp-deep:#e0d7c8;--sp-rgb:240,154,74;--sp-glow:rgba(166,58,36,.6);--sp-soft:rgba(166,58,36,.17)}",
        "#view-home #hudbar-panel .hb-tile[data-pillar='connections']{--sp:#a04336;--sp-hi:#a54236;--sp-deep:#7c3c33;--sp-rgb:238,143,163;--sp-glow:rgba(160,67,54,.6);--sp-soft:rgba(160,67,54,.17)}",
        "#view-home #hudbar-panel .hb-tile-pair,#view-home #hudbar-panel .hb-tile[data-act='relationship']{--sp:#a04336;--sp-hi:#a54236;--sp-deep:#7c3c33;--sp-rgb:239,127,107;--sp-glow:rgba(160,67,54,.6);--sp-soft:rgba(160,67,54,.17)}",
        "#view-home #hudbar-panel .hb-tile-assist,#view-home #hudbar-panel .hb-tile[data-act='assist']{--sp:#a63a24;--sp-hi:#a63a24;--sp-deep:#7a583a;--sp-rgb:232,194,124;--sp-glow:rgba(166,58,36,.62);--sp-soft:rgba(166,58,36,.17)}",
        "#view-home #hudbar-panel .hb-tile-level,#view-home #hudbar-panel .hb-tile[data-act='level']{--sp:#a63a24;--sp-hi:#a63a24;--sp-deep:#e0d7c8;--sp-rgb:223,180,108;--sp-glow:rgba(166,58,36,.62);--sp-soft:rgba(166,58,36,.17)}",

        /* ореол-подсветка позади орба */
        "#view-home #hudbar-panel .hb-tile::before{content:'';position:absolute;left:50%;top:calc(var(--orb-top) + var(--orb) / 2);" +
        "width:calc(var(--orb) * 1.95);height:calc(var(--orb) * 1.95);margin:calc(var(--orb) * -.975) 0 0 calc(var(--orb) * -.975);border-radius:50%;z-index:0;pointer-events:none;" +
        "background:radial-gradient(circle,var(--sp-glow) 0%,rgba(var(--sp-rgb),.2) 36%,rgba(var(--sp-rgb),0) 70%);opacity:.4;filter:blur(3px);" +
        "transition:opacity .3s var(--u2-ease),transform .3s var(--u2-ease)}",

        /* огненный ореол: обёртка .hb-fire — точка в центре орба */
        "#view-home #hudbar-panel .hb-fire{position:absolute;left:50%;top:calc(var(--orb-top) + var(--orb) / 2);width:0;height:0;z-index:1;pointer-events:none;" +
        "transition:transform .3s var(--u2-ease)}",
        "#view-home #hudbar-panel .hb-flame{position:absolute;left:0;top:0;width:var(--fw,12px);height:var(--fh,24px);" +
        "margin:calc(var(--fh,24px) * -.5) 0 0 calc(var(--fw,12px) * -.5);" +
        "transform:translate(var(--fx,0px),var(--fy,0px)) rotate(var(--fr,0deg));transform-origin:50% 82%;pointer-events:none;" +
        "filter:drop-shadow(0 0 5px var(--sp-glow))}",
        "#view-home #hudbar-panel .hb-flame::before{content:'';position:absolute;inset:0;" +
        "background:radial-gradient(ellipse 66% 72% at 50% 80%,#a63a24 0%,var(--sp-hi) 22%,var(--sp) 48%,rgba(var(--sp-rgb),.66) 68%,rgba(var(--sp-rgb),0) 86%);" +
        "-webkit-clip-path:polygon(50% 0%,64% 22%,80% 46%,92% 68%,86% 86%,68% 97%,50% 100%,32% 97%,14% 86%,8% 68%,20% 46%,36% 22%);" +
        "clip-path:polygon(50% 0%,64% 22%,80% 46%,92% 68%,86% 86%,68% 97%,50% 100%,32% 97%,14% 86%,8% 68%,20% 46%,36% 22%);" +
        "transform-origin:50% 86%;animation:hbFlicker var(--fd,1.1s) ease-in-out var(--fdel,0s) infinite alternate;will-change:transform,opacity}",
        "#view-home #hudbar-panel .hb-flame.f1{--fx:-10px;--fy:-30px;--fw:15px;--fh:30px;--fr:-9deg;--fd:1.05s;--fdel:-.2s}",
        "#view-home #hudbar-panel .hb-flame.f2{--fx:11px;--fy:-28px;--fw:12px;--fh:24px;--fr:11deg;--fd:.86s;--fdel:-.5s}",
        "#view-home #hudbar-panel .hb-flame.f3{--fx:27px;--fy:-3px;--fw:11px;--fh:22px;--fr:48deg;--fd:1.2s;--fdel:-.7s}",
        "#view-home #hudbar-panel .hb-flame.f4{--fx:-27px;--fy:-1px;--fw:10px;--fh:20px;--fr:-48deg;--fd:.98s;--fdel:-.3s}",
        "#view-home #hudbar-panel .hb-flame.f5{--fx:0px;--fy:-36px;--fw:9px;--fh:20px;--fr:2deg;--fd:1.35s;--fdel:-.9s}",
        "#view-home #hudbar-panel .hb-ember{position:absolute;left:0;top:0;width:var(--e,3px);height:var(--e,3px);border-radius:50%;pointer-events:none;" +
        "background:radial-gradient(circle,#a63a24 0%,var(--sp-hi) 35%,var(--sp) 66%,rgba(var(--sp-rgb),0) 78%);box-shadow:0 0 7px 1px var(--sp-glow);" +
        "opacity:0;animation:hbEmber var(--ed,3s) linear var(--edel,0s) infinite;will-change:transform,opacity}",
        "#view-home #hudbar-panel .hb-ember.e1{--ex:-24px;--ey:-12px;--edx:-10px;--ery:38px;--e:3px;--ed:2.6s;--edel:-.4s}",
        "#view-home #hudbar-panel .hb-ember.e2{--ex:23px;--ey:-16px;--edx:10px;--ery:44px;--e:2.5px;--ed:3.1s;--edel:-1.3s}",
        "#view-home #hudbar-panel .hb-ember.e3{--ex:-12px;--ey:-30px;--edx:-7px;--ery:40px;--e:2px;--ed:2.4s;--edel:-.8s}",
        "#view-home #hudbar-panel .hb-ember.e4{--ex:12px;--ey:-32px;--edx:8px;--ery:46px;--e:3px;--ed:3.4s;--edel:-2s}",
        "#view-home #hudbar-panel .hb-ember.e5{--ex:29px;--ey:-4px;--edx:12px;--ery:34px;--e:2px;--ed:2.9s;--edel:-1.7s}",
        "#view-home #hudbar-panel .hb-ember.e6{--ex:-29px;--ey:0px;--edx:-12px;--ery:30px;--e:2.5px;--ed:3.3s;--edel:-2.4s}",

        /* сам орб: тёмная стеклянная оболочка, расплавленное ядро, блик */
        "#view-home #hudbar-panel .hb-tile-ico{position:relative;z-index:2;flex:0 0 auto;width:var(--orb);height:var(--orb);border:0;border-radius:50%;overflow:visible;" +
        "background:var(--orb-bg);color:#a63a24;" +
        "box-shadow:inset 0 0 0 1px rgba(166,58,36,.2),inset 0 1px 2px rgba(28,26,22,.34),inset 0 -8px 14px rgba(248,244,235,.5),inset 0 0 16px rgba(var(--sp-rgb),.24)," +
        "0 8px 16px rgba(248,244,235,.5),0 0 18px rgba(var(--sp-rgb),.34),0 0 34px rgba(var(--sp-rgb),.16);" +
        "transition:box-shadow .28s var(--u2-ease),filter .28s var(--u2-ease)}",
        "#view-home #hudbar-panel .hb-tile-ico::before{content:'';position:absolute;inset:-6px;border-radius:50%;pointer-events:none;" +
        "background:conic-gradient(from -90deg,var(--sp-hi) 0deg,var(--sp) calc(var(--u2-p,0) * 360deg),rgba(166,58,36,.1) calc(var(--u2-p,0) * 360deg));" +
        "-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 1.6px),#f8f4eb calc(100% - 1.2px));mask:radial-gradient(farthest-side,transparent calc(100% - 1.6px),#f8f4eb calc(100% - 1.2px));opacity:.92}",
        "#view-home #hudbar-panel .hb-tile-ico::after{content:'';position:absolute;inset:-6px;border-radius:50%;pointer-events:none;" +
        "border:1px solid rgba(166,58,36,.15);box-shadow:0 0 10px rgba(var(--sp-rgb),.12)}",
        "#view-home #hudbar-panel .hb-tile-ico svg{position:relative;z-index:1;width:26px;height:26px;filter:drop-shadow(0 1px 1px rgba(248,244,235,.55)) drop-shadow(0 0 7px rgba(28,26,22,.3))}",
        "#view-home #hudbar-panel .hb-tile:hover .hb-tile-ico,#view-home #hudbar-panel .hb-tile.is-active .hb-tile-ico," +
        "#view-home #hudbar-panel .hb-tile.on .hb-tile-ico,#view-home #hudbar-panel .hb-tile:focus-visible .hb-tile-ico{border-color:transparent;background:var(--orb-bg);" +
        "box-shadow:inset 0 0 0 1px rgba(166,58,36,.3),inset 0 1px 2px rgba(28,26,22,.4),inset 0 -8px 14px rgba(248,244,235,.45),inset 0 0 20px rgba(var(--sp-rgb),.34)," +
        "0 10px 18px rgba(248,244,235,.5),0 0 26px rgba(var(--sp-rgb),.62),0 0 54px rgba(var(--sp-rgb),.32);filter:brightness(1.1)}",
        "#view-home #hudbar-panel .hb-tile:hover .hb-tile-ico::after,#view-home #hudbar-panel .hb-tile.is-active .hb-tile-ico::after," +
        "#view-home #hudbar-panel .hb-tile.on .hb-tile-ico::after{border-color:rgba(166,58,36,.4)}",

        /* подпись сферы — моно-капс, как подписи на «Энергии» */
        "#view-home #hudbar-panel .hb-tile-lbl{position:relative;z-index:3;display:block;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;" +
        "font:500 10px/1.3 var(--u2-mono);letter-spacing:.1em;text-transform:uppercase;color:#a63a24;transition:color .2s var(--u2-ease)}",
        "#view-home #hudbar-panel .hb-tile-lbl::first-letter{text-transform:uppercase}",
        "#view-home #hudbar-panel .hb-tile:hover .hb-tile-lbl,#view-home #hudbar-panel .hb-tile.is-active .hb-tile-lbl,#view-home #hudbar-panel .hb-tile.on .hb-tile-lbl{color:#a63a24}",

        /* наведение / тап / открытая карточка: огонь и свечение сильнее */
        "#view-home #hudbar-panel .hb-tile:hover{transform:translateY(-2px);border-color:transparent;box-shadow:none}",
        "#view-home #hudbar-panel .hb-tile:active{transform:scale(.965)}",
        "#view-home #hudbar-panel .hb-tile:focus-visible{outline:2px solid var(--sp);outline-offset:-2px;border-radius:20px}",
        "#view-home #hudbar-panel .hb-tile:hover::before,#view-home #hudbar-panel .hb-tile.is-active::before,#view-home #hudbar-panel .hb-tile.on::before{opacity:.95;transform:scale(1.12)}",
        "#view-home #hudbar-panel .hb-tile:hover .hb-fire,#view-home #hudbar-panel .hb-tile.is-active .hb-fire,#view-home #hudbar-panel .hb-tile.on .hb-fire{transform:scale(1.1)}",
        "#view-home #hudbar-panel .hb-tile:hover .hb-flame,#view-home #hudbar-panel .hb-tile.is-active .hb-flame{filter:drop-shadow(0 0 8px var(--sp-glow)) brightness(1.12)}",
        "#view-home #hudbar-panel .hb-tile:hover .hb-tile-ico svg{filter:drop-shadow(0 1px 1px rgba(248,244,235,.5)) drop-shadow(0 0 10px rgba(28,26,22,.55))}",
        "#view-home #hudbar-panel .hb-tile-lv{display:none}",

        /* карточка уровня — тёмное стекло с золотой кромкой */
        "#view-home #hudbar-panel .hb-card{border-radius:18px;border-color:rgba(166,58,36,.16);background:linear-gradient(180deg,#f1ebe0,#f1ebe0)}",
        "#view-home #hudbar-panel .hb-card-t{color:var(--u2-amber);letter-spacing:.2em}",

        /* подсказка под сеткой */
        "#view-home #u2-sph-note{justify-content:center;min-height:18px;margin:10px 2px 2px;padding:0 2px;text-align:center;" +
        "font:500 9.5px/1.5 var(--u2-mono);letter-spacing:.08em;text-transform:uppercase;color:#6b6357}",
        "#view-home #u2-sph-note.is-live{color:var(--u2-amber-hi);text-shadow:0 0 14px rgba(166,58,36,.35)}",

        /* ---------- keyframes огня ---------- */
        "@keyframes u2-ember-glow{0%,100%{opacity:.72;transform:scale(1)}50%{opacity:1;transform:scale(1.06)}}",
        "@keyframes hbFlicker{0%{transform:scale(.9,.86) skewX(-4deg);opacity:.78}35%{transform:scale(1.02,1.08) skewX(3deg);opacity:.98}" +
        "65%{transform:scale(.95,1) skewX(-2deg);opacity:.88}100%{transform:scale(1.06,.94) skewX(4deg);opacity:1}}",
        "@keyframes hbEmber{0%{transform:translate(var(--ex),var(--ey)) scale(.7);opacity:0}10%{opacity:.95}55%{opacity:.7}" +
        "100%{transform:translate(calc(var(--ex) + var(--edx)),calc(var(--ey) - var(--ery))) scale(.25);opacity:0}}",

        /* ---------- узкие экраны: 360px и меньше ---------- */
        "@media (max-width:400px){" +
        "#view-home#view-home{padding-bottom:150px}" +
        "#view-home #u2-hero{padding:18px 15px 15px;border-radius:24px}" +
        "#view-home #u2-hero .u2-date-num{font-size:36px}" +
        "#view-home #u2-hero .u2-date-sub{font-size:10px;letter-spacing:.15em}" +
        "#view-home #u2-hero .u2-streak{width:86px}" +
        "#view-home #u2-hero .u2-hero-wx .wx-hero.wx-state{padding:6px 10px}" +
        "#view-home #u2-hero .u2-hero-wx .wx-hero.wx-state .wx-h-ico{display:none}" +
        "#view-home #u2-hero .u2-hero-wx .wx-h-state{font-size:10px}" +
        "#view-home #u2-hero .u2-hero-wx .wx-h-pick{font-size:9.5px}" +
        "#view-home #u2-hero .u2-ring-num{font-size:23px}" +
        "#view-home #u2-hero .u2-lvl-n{font-size:28px}" +
        "#view-home #ft-today{padding:17px 15px 13px;border-radius:24px}" +
        "#view-home #hudbar-panel .hb-tile{--orb:52px;--orb-top:4px;gap:7px}" +
        "#view-home #hudbar-panel .hb-strip{gap:12px 3px}" +
        "#view-home #hudbar-panel .hb-tile-ico svg{width:23px;height:23px}" +
        "#view-home #hudbar-panel .hb-tile-lbl{font-size:9.5px;letter-spacing:.08em}" +
        "#view-home #hudbar-panel .hb-head > *:first-child{font-size:10px}" +
        "}",
        "@media (max-width:340px){" +
        "#view-home #hudbar-panel .hb-tile{--orb:48px}" +
        "#view-home #hudbar-panel .hb-tile-lbl{font-size:9px;letter-spacing:.05em}" +
        "#view-home #u2-hero .u2-date-num{font-size:33px}" +
        "}",

        /* ---------- меньше движения ---------- */
        "@media (prefers-reduced-motion: reduce){" +
        "#view-home #u2-hero .u2-hero-bg::before,#view-home #hudbar-panel .hb-flame::before{animation:none !important}" +
        "#view-home #hudbar-panel .hb-ember{display:none}" +
        "#view-home #hudbar-panel .hb-tile,#view-home #hudbar-panel .hb-tile::before,#view-home #hudbar-panel .hb-fire," +
        "#view-home #hudbar-panel .hb-tile-ico,#view-home #hudbar-panel .hb-tile-lbl,#view-home #ft-today *{transition:none !important}" +
        "}"
    ].join("\n");

    /* =====================================================================
       home-editorial: обложка «полевого журнала» поверх домашних слоёв.
       Только hero: бумага без свечений, Literata, Golos Text и mono-подписи,
       терракотовая линейная печать лисы и газетные линейки между строками.
       Стоит после home-gold и journal.css, поэтому перекрывает их (для
       правил journal.css с !important — тоже с !important).
       ===================================================================== */
    var EDITORIAL_STYLE_ID = "u2-home-editorial-css";
    var EDITORIAL_CSS = [
        "#view-home #u2-hero{" +
        "--ed-paper:#faf7ef;--ed-ink:#1e1b16;--ed-muted:#6f6759;--ed-accent:#b8472a;--ed-accent-deep:#8f3520;" +
        "--ed-rule:#cfc4b0;--ed-mono:'JetBrains Mono',ui-monospace,Consolas,monospace;" +
        "--ed-serif:'Literata',Georgia,serif;--ed-body:'Golos Text','Segoe UI',sans-serif;" +
        "position:relative!important;isolation:isolate!important;overflow:hidden!important;" +
        "margin:0 0 14px!important;padding:19px 19px 8px!important;" +
        "border:1px solid var(--ed-rule)!important;border-top:2px solid var(--ed-ink)!important;border-radius:4px!important;" +
        "background:var(--ed-paper)!important;background-image:none!important;color:var(--ed-ink)!important;" +
        "font-family:var(--ed-body)!important;text-align:left!important}",
        "#view-home #u2-hero::before,#view-home #u2-hero::after{content:none!important;display:none!important;background:none!important}",
        "#view-home #u2-hero *{box-sizing:border-box}",

        /* шапка обложки: дата слева, печать справа */
        "#view-home #u2-hero .u2-hero-top{position:relative!important;z-index:1!important;display:grid!important;" +
        "grid-template-columns:minmax(0,1fr) auto!important;align-items:start!important;justify-content:initial!important;" +
        "column-gap:10px!important;row-gap:0!important}",
        "#view-home #u2-hero .u2-hero-main{min-width:0!important;padding-top:0!important}",
        "#view-home #u2-hero .u2-date{min-width:0!important;margin:0!important;padding:0!important}",
        "#view-home #u2-hero .u2-date::before{content:'СЕГОДНЯ'!important;display:block!important;width:auto!important;height:auto!important;" +
        "margin:0 0 10px!important;padding:0!important;background:none!important;border:0!important;" +
        "font-family:var(--ed-mono)!important;font-size:9.5px!important;font-weight:600!important;line-height:1.2!important;" +
        "letter-spacing:.24em!important;color:var(--ed-accent)!important;text-shadow:none!important}",
        "#view-home #u2-hero .u2-date-num{display:block!important;width:auto!important;max-width:100%!important;margin:0!important;padding:0!important;" +
        "font-family:var(--ed-serif)!important;font-size:clamp(32px,9.5vw,40px)!important;font-weight:600!important;font-style:normal!important;" +
        "line-height:1.02!important;letter-spacing:-.025em!important;color:var(--ed-accent)!important;white-space:nowrap!important;" +
        "text-shadow:none!important;font-variant-numeric:lining-nums!important}",
        "#view-home #u2-hero .u2-date-sub{display:block!important;margin-top:8px!important;padding:0!important;" +
        "font-family:var(--ed-mono)!important;font-size:10px!important;font-weight:500!important;line-height:1.4!important;" +
        "letter-spacing:.19em!important;text-transform:uppercase!important;color:var(--ed-muted)!important;text-shadow:none!important}",

        /* погода — тихая строка-сноска, вся кнопка остаётся кликабельной */
        "#view-home #u2-hero .u2-hero-wx{margin-top:2px!important;min-width:0!important}",
        "#view-home #u2-hero .u2-hero-wx:empty{display:none!important}",
        "#view-home #u2-hero .u2-hero-wx .wx-hero.wx-state{display:inline-flex!important;align-items:center!important;justify-content:flex-start!important;" +
        "gap:6px!important;width:auto!important;max-width:100%!important;min-width:0!important;min-height:40px!important;margin:0!important;" +
        "padding:2px 2px 0 0!important;border:0!important;border-radius:0!important;background:none!important;box-shadow:none!important;" +
        "color:var(--ed-muted)!important;font-family:var(--ed-mono)!important;font-size:9.5px!important;font-weight:500!important;" +
        "line-height:1.55!important;letter-spacing:.015em!important;text-transform:none!important;text-align:left!important;cursor:pointer!important;" +
        "transition:color .18s ease!important}",
        "#view-home #u2-hero .u2-hero-wx .wx-hero.wx-state:hover{color:var(--ed-ink)!important}",
        "#view-home #u2-hero .u2-hero-wx .wx-hero.wx-state:focus-visible{outline:2px solid var(--ed-accent)!important;outline-offset:2px!important}",
        "#view-home #u2-hero .u2-hero-wx .wx-h-state{display:block!important;min-width:0!important;overflow:hidden!important;text-overflow:ellipsis!important;" +
        "white-space:nowrap!important;font:inherit!important;color:inherit!important}",
        "#view-home #u2-hero .u2-hero-wx .wx-h-pick{display:inline-flex!important;align-items:center!important;flex:0 0 auto!important;margin:0!important;" +
        "padding:0!important;border:0!important;background:none!important;font-family:inherit!important;font-size:inherit!important;font-weight:600!important;" +
        "line-height:1.55!important;letter-spacing:.045em!important;color:var(--ed-accent)!important;text-decoration:underline!important;" +
        "text-decoration-thickness:1px!important;text-underline-offset:3px!important;white-space:nowrap!important}",
        "#view-home #u2-hero .u2-hero-wx .wx-h-pick::after{content:'\\2192';display:inline-block!important;margin-left:4px!important;" +
        "font-family:var(--ed-body)!important;font-size:12px!important;font-weight:500!important;line-height:1!important;" +
        "letter-spacing:0!important;color:var(--ed-accent)!important;text-decoration:none!important;transition:transform .18s ease}",
        "#view-home #u2-hero .u2-hero-wx .wx-hero:hover .wx-h-pick::after{transform:translateX(2px)}",

        /* печать лисы: только линии, без кольца прогресса, ореола и анимации */
        "#view-home #u2-hero .u2-streak{position:relative!important;display:block!important;flex:0 0 auto!important;align-self:start!important;" +
        "width:92px!important;min-width:0!important;height:auto!important;margin:0!important;padding:0!important;gap:0!important;" +
        "line-height:0!important;color:var(--ed-accent)!important;isolation:auto!important}",
        "#view-home #u2-hero .u2-streak::before,#view-home #u2-hero .u2-streak::after{content:none!important;display:none!important;background:none!important}",
        "#view-home #u2-hero .u2-seal{display:block!important;width:100%!important;height:auto!important;margin:0!important;padding:0!important;" +
        "color:inherit!important;opacity:1!important;filter:none!important;animation:none!important;transform:none!important;transition:opacity .25s ease!important;will-change:auto!important}",
        "#view-home #u2-hero .u2-seal svg{display:block!important;width:100%!important;height:auto!important;overflow:visible!important}",
        "#view-home #u2-hero .u2-streak.is-zero .u2-seal{opacity:.32!important}",
        "#view-home #u2-hero .u2-streak-dot{display:none!important}",

        /* полоса серии: подарок живёт в собственной строке и не обрезается */
        "#view-home #u2-hero .u2-streak-ledger{position:relative!important;z-index:1!important;display:grid!important;" +
        "grid-template-columns:minmax(0,1fr) auto!important;align-items:center!important;column-gap:12px!important;" +
        "margin:10px 0 0!important;padding:9px 0 8px!important;border-top:1px solid var(--ed-ink)!important;border-bottom:1px solid var(--ed-rule)!important}",
        "#view-home #u2-hero .u2-ledger-main{display:flex!important;flex-direction:column!important;align-items:flex-start!important;" +
        "gap:2px!important;min-width:0!important}",
        "#view-home #u2-hero .u2-ledger-k{display:block!important;margin:0!important;padding:0!important;font-family:var(--ed-mono)!important;" +
        "font-size:9px!important;font-weight:600!important;line-height:1.35!important;letter-spacing:.2em!important;text-transform:uppercase!important;color:var(--ed-accent)!important}",
        "#view-home #u2-hero .u2-streak-reward{position:static!important;z-index:auto!important;display:block!important;width:auto!important;" +
        "max-width:none!important;min-height:17px!important;margin:0!important;padding:0!important;text-align:left!important;white-space:normal!important;" +
        "overflow:visible!important;font-family:var(--ed-body)!important;font-size:12.5px!important;font-weight:400!important;line-height:1.35!important;" +
        "letter-spacing:0!important;color:var(--ed-muted)!important;text-shadow:none!important;overflow-wrap:anywhere!important}",
        "#view-home #u2-hero .u2-ledger-value{display:inline-flex!important;align-items:baseline!important;gap:6px!important;white-space:nowrap!important;margin:0!important;padding:0!important}",
        "#view-home #u2-hero .u2-ring-num{position:static!important;left:auto!important;right:auto!important;top:auto!important;z-index:auto!important;" +
        "display:inline!important;transform:none!important;min-width:0!important;margin:0!important;padding:0!important;text-align:left!important;" +
        "font-family:var(--ed-serif)!important;font-size:clamp(27px,7.3vw,31px)!important;font-weight:600!important;line-height:.95!important;" +
        "letter-spacing:-.015em!important;color:var(--ed-accent)!important;background:none!important;-webkit-text-fill-color:currentColor!important;" +
        "text-shadow:none!important;font-variant-numeric:lining-nums tabular-nums!important;white-space:nowrap!important}",
        "#view-home #u2-hero .u2-ring-cap{position:static!important;z-index:auto!important;display:inline!important;margin:0!important;padding:0!important;" +
        "font-family:var(--ed-body)!important;font-size:11.5px!important;font-weight:400!important;line-height:1.3!important;" +
        "letter-spacing:.005em!important;text-transform:none!important;color:var(--ed-muted)!important;white-space:nowrap!important;text-align:left!important}",

        /* уровень: газетная строка с крупной серифной цифрой и тонкой шкалой */
        "#view-home #u2-hero .u2-level{position:relative!important;z-index:1!important;display:flex!important;align-items:center!important;" +
        "gap:14px!important;margin:0!important;padding:12px 0 11px!important;border:0!important;border-radius:0!important;" +
        "background:none!important;box-shadow:none!important;overflow:visible!important}",
        "#view-home #u2-hero .u2-lvl-badge{flex:0 0 auto!important;display:flex!important;flex-direction:column!important;align-items:flex-start!important;" +
        "gap:1px!important;min-width:68px!important;margin:0!important;padding:0 12px 0 0!important;border:0!important;border-right:1px solid var(--ed-rule)!important;" +
        "border-radius:0!important;background:none!important}",
        "#view-home #u2-hero .u2-lvl-k{display:block!important;margin:0!important;padding:0!important;font-family:var(--ed-mono)!important;" +
        "font-size:9px!important;font-weight:600!important;line-height:1.35!important;letter-spacing:.19em!important;text-transform:uppercase!important;color:var(--ed-accent)!important}",
        "#view-home #u2-hero .u2-lvl-n{display:block!important;margin:0!important;padding:0!important;font-family:var(--ed-serif)!important;" +
        "font-size:32px!important;font-weight:600!important;line-height:1!important;letter-spacing:.005em!important;color:var(--ed-ink)!important;" +
        "background:none!important;-webkit-background-clip:border-box!important;background-clip:border-box!important;" +
        "-webkit-text-fill-color:currentColor!important;filter:none!important;text-shadow:none!important}",
        "#view-home #u2-hero .u2-lvl-body{display:flex!important;flex:1 1 auto!important;flex-direction:column!important;gap:8px!important;min-width:0!important}",
        "#view-home #u2-hero .u2-lvl-row{display:flex!important;align-items:baseline!important;justify-content:space-between!important;gap:8px!important;min-width:0!important}",
        "#view-home #u2-hero .u2-lvl-xp{display:inline-flex!important;align-items:baseline!important;min-width:0!important;white-space:nowrap!important;" +
        "font-family:var(--ed-mono)!important;font-size:10.5px!important;font-weight:500!important;line-height:1.2!important;letter-spacing:.02em!important;" +
        "color:var(--ed-muted)!important;font-variant-numeric:tabular-nums!important}",
        "#view-home #u2-hero .u2-lvl-xp b{font-family:var(--ed-serif)!important;font-size:15px!important;font-weight:600!important;line-height:1!important;" +
        "letter-spacing:0!important;color:var(--ed-ink)!important}",
        "#view-home #u2-hero .u2-lvl-xpt{font:inherit!important;color:var(--ed-muted)!important}",
        "#view-home #u2-hero .u2-lvl-next{flex:0 0 auto!important;margin:0!important;padding:0!important;white-space:nowrap!important;" +
        "font-family:var(--ed-mono)!important;font-size:8.5px!important;font-weight:600!important;line-height:1.2!important;letter-spacing:.13em!important;" +
        "text-transform:uppercase!important;color:var(--ed-accent)!important}",
        "#view-home #u2-hero .u2-lvl-track{position:relative!important;display:block!important;width:100%!important;height:3px!important;min-height:3px!important;" +
        "margin:0!important;border:0!important;border-radius:0!important;background:var(--ed-rule)!important;box-shadow:none!important;overflow:hidden!important}",
        "#view-home #u2-hero .u2-lvl-fill{display:block!important;height:100%!important;min-height:3px!important;border-radius:0!important;" +
        "background:var(--ed-accent)!important;box-shadow:none!important;filter:none!important;transition:width .5s cubic-bezier(.22,.61,.36,1)!important}",
        "#view-home #u2-hero .u2-lvl-spark{display:none!important}",

        /* фокус дня: наборная звёздочка-ссылка, без плитки и свечения */
        "#view-home #u2-hero .u2-focus{position:relative!important;z-index:1!important;display:flex!important;align-items:flex-start!important;" +
        "gap:10px!important;margin:0!important;padding:12px 0!important;border:0!important;border-top:1px solid var(--ed-rule)!important;" +
        "border-radius:0!important;background:none!important;box-shadow:none!important;min-height:44px!important}",
        "#view-home #u2-hero .u2-focus-ico{flex:0 0 auto!important;display:flex!important;align-items:center!important;justify-content:center!important;" +
        "width:20px!important;height:22px!important;margin:1px 0 0!important;padding:0!important;border:0!important;border-radius:0!important;" +
        "background:none!important;box-shadow:none!important;color:var(--ed-accent)!important;filter:none!important}",
        "#view-home #u2-hero .u2-focus-ico svg{display:block!important;width:19px!important;height:19px!important;filter:none!important}",
        "#view-home #u2-hero .u2-focus-body{display:flex!important;flex:1 1 auto!important;flex-direction:column!important;gap:3px!important;min-width:0!important}",
        "#view-home #u2-hero .u2-focus-k{display:block!important;margin:0!important;padding:0!important;font-family:var(--ed-mono)!important;" +
        "font-size:9px!important;font-weight:600!important;line-height:1.35!important;letter-spacing:.2em!important;text-transform:uppercase!important;color:var(--ed-accent)!important}",
        "#view-home #u2-hero .u2-focus-t{display:block!important;min-width:0!important;margin:0!important;padding:0!important;overflow:visible!important;" +
        "-webkit-line-clamp:unset!important;-webkit-box-orient:initial!important;font-family:var(--ed-body)!important;" +
        "font-size:clamp(15px,3.85vw,16.5px)!important;font-weight:400!important;line-height:1.42!important;letter-spacing:-.006em!important;" +
        "color:var(--ed-ink)!important;text-wrap:balance}",

        /* заморозка: плоская строка и квадратный штамп вместо глянцевой пилюли */
        "#view-home #u2-hero #streak-freeze-card{width:auto!important;min-height:0!important;margin:0!important;padding:11px 0 10px!important;" +
        "border:0!important;border-top:1px solid var(--ed-rule)!important;border-radius:0!important;background:none!important;box-shadow:none!important;" +
        "font-family:var(--ed-body)!important;color:var(--ed-ink)!important;text-align:left!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-head{display:flex!important;align-items:center!important;flex-wrap:wrap!important;gap:8px!important;" +
        "width:100%!important;min-height:24px!important;margin:0!important;padding:0!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-ico{flex:0 0 auto!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;" +
        "width:20px!important;height:22px!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;" +
        "background:none!important;box-shadow:none!important;filter:none!important;color:var(--ed-accent)!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-ico svg{display:block!important;width:18px!important;height:18px!important;filter:none!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-ico.is-ok{color:#3f5b48!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-ico.is-warn{color:var(--ed-accent-deep)!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-title{flex:1 1 auto!important;min-width:0!important;margin:0!important;padding:0!important;" +
        "font-family:var(--ed-body)!important;font-size:14.5px!important;font-weight:500!important;line-height:1.4!important;letter-spacing:.005em!important;" +
        "color:var(--ed-ink)!important;white-space:normal!important;overflow-wrap:anywhere!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-pill{flex:0 0 auto!important;display:inline-block!important;margin:0 0 0 auto!important;padding:3px 7px 2px!important;" +
        "border:1px solid rgba(30,27,22,.36)!important;border-radius:2px!important;background:none!important;box-shadow:none!important;" +
        "font-family:var(--ed-mono)!important;font-size:8.5px!important;font-weight:600!important;line-height:1.35!important;letter-spacing:.1em!important;" +
        "text-transform:uppercase!important;color:var(--ed-muted)!important;white-space:nowrap!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-pill.is-on{border-color:var(--ed-accent)!important;color:var(--ed-accent)!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-pill.is-warn{border-color:var(--ed-accent-deep)!important;color:var(--ed-accent-deep)!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-text{margin:8px 0 0!important;font-family:var(--ed-body)!important;font-size:12.5px!important;" +
        "font-weight:400!important;line-height:1.5!important;color:var(--ed-muted)!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-text b{font-weight:600!important;color:var(--ed-ink)!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-actions{display:flex!important;gap:8px!important;margin-top:10px!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-btn{flex:1 1 0!important;min-height:44px!important;margin:0!important;padding:0 12px!important;" +
        "border-radius:2px!important;background-image:none!important;box-shadow:none!important;font-family:var(--ed-body)!important;" +
        "font-size:12.5px!important;font-weight:500!important;line-height:1.2!important;letter-spacing:.005em!important;white-space:nowrap!important;text-transform:none!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-btn-main{flex:1.3 1 0!important;border:1px solid var(--ed-accent)!important;" +
        "background-color:var(--ed-accent)!important;color:var(--ed-paper)!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-btn-ghost{border:1px solid rgba(30,27,22,.45)!important;" +
        "background-color:transparent!important;color:var(--ed-ink)!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-btn:focus-visible{outline:2px solid var(--ed-ink)!important;outline-offset:2px!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-btn:active{transform:translateY(1px)!important}",
        "#view-home #u2-hero #streak-freeze-card .sf-foot{margin:8px 0 0!important;font-family:var(--ed-body)!important;font-size:10px!important;" +
        "line-height:1.45!important;color:var(--ed-muted)!important}",

        /* 360–400px: те же поля, что и у ленты; печать чуть меньше, сети не тесно */
        "@media (max-width:400px){" +
        "#view-home #u2-hero{padding:18px 16px 7px!important}" +
        "#view-home #u2-hero .u2-hero-top{column-gap:8px!important}" +
        "#view-home #u2-hero .u2-date::before{margin-bottom:9px!important;font-size:9px!important;letter-spacing:.22em!important}" +
        "#view-home #u2-hero .u2-date-sub{margin-top:7px!important;font-size:9.5px!important;letter-spacing:.17em!important}" +
        "#view-home #u2-hero .u2-streak{width:80px!important}" +
        "#view-home #u2-hero .u2-hero-wx .wx-hero.wx-state{font-size:9.2px!important;gap:5px!important}" +
        "#view-home #u2-hero .u2-hero-wx .wx-h-pick::after{font-size:11px!important;margin-left:3px!important}" +
        "#view-home #u2-hero .u2-streak-ledger{column-gap:8px!important;margin-top:9px!important;padding:9px 0 8px!important}" +
        "#view-home #u2-hero .u2-ring-cap{font-size:11px!important}" +
        "#view-home #u2-hero .u2-level{gap:12px!important;padding:11px 0 10px!important}" +
        "#view-home #u2-hero .u2-lvl-n{font-size:30px!important}" +
        "#view-home #u2-hero .u2-focus{padding:11px 0!important}" +
        "#view-home #u2-hero #streak-freeze-card{padding:10px 0 9px!important}" +
        "}",
        "@media (max-width:340px){" +
        "#view-home #u2-hero{padding-left:13px!important;padding-right:13px!important}" +
        "#view-home #u2-hero .u2-date-num{font-size:29px!important}" +
        "#view-home #u2-hero .u2-streak{width:70px!important}" +
        "#view-home #u2-hero .u2-lvl-n{font-size:28px!important}" +
        "}",
        "@media (prefers-reduced-motion:reduce){" +
        "#view-home #u2-hero *{animation:none!important;transition:none!important}" +
        "}"
    ].join("\n");


    var MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня",
        "июля", "августа", "сентября", "октября", "ноября", "декабря"];
    var WEEKDAYS = ["воскресенье", "понедельник", "вторник", "среда",
        "четверг", "пятница", "суббота"];

    function injectCss() {
        if (!document.head) return;
        if (!document.getElementById(STYLE_ID)) {
            var st = document.createElement("style");
            st.id = STYLE_ID;
            st.type = "text/css";
            st.appendChild(document.createTextNode(CSS));
            document.head.appendChild(st);
        }
        /* home-gold: слой поверх базового — подключается следом и один раз */
        if (!document.getElementById(GOLD_STYLE_ID)) {
            var gs = document.createElement("style");
            gs.id = GOLD_STYLE_ID;
            gs.type = "text/css";
            gs.appendChild(document.createTextNode(GOLD_CSS));
            document.head.appendChild(gs);
        }
        /* home-editorial: последний слой, только для hero главной */
        if (!document.getElementById(EDITORIAL_STYLE_ID)) {
            var es = document.createElement("style");
            es.id = EDITORIAL_STYLE_ID;
            es.type = "text/css";
            es.appendChild(document.createTextNode(EDITORIAL_CSS));
            document.head.appendChild(es);
        }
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

    /* Наборная звёздочка-ремарка для строки «Фокус»: один штрих, без плитки. */
    var FOCUS_MARK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" aria-hidden="true">' +
        '<path d="M12 3.2v17.6M3.9 7.9l16.2 8.2M20.1 7.9L3.9 16.1"/>' +
        '<circle cx="12" cy="12" r="1.45" fill="currentColor" stroke="none"/>' +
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

    /* Печать лисы — линейная гравюра в терракотовых чернилах.
       Здесь только геометрия знака: цвет наследуется от .u2-seal
       (currentColor), поэтому печать остаётся монохромной в любой теме.
       Смысл серии несёт число дней в соседней наборной полосе, а не
       «уровни огня»: один спокойный знак на каждый день. */
    var FOX_SEAL_SVG = '<svg viewBox="0 0 96 96" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
        '<g stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">' +
        /* двойная рамка печати */
        '<circle cx="48" cy="48" r="45" stroke-width="1.1" opacity=".68"/>' +
        '<circle cx="48" cy="48" r="42.4" stroke-width=".5" opacity=".38"/>' +
        /* уши и наружный контур головы с шерстью на щеках */
        '<path d="M48 29.6C43.4 27.3 38.6 28.6 35 32.3L22.5 19.5L22 36.5L16.5 45.5L25.5 46.2L20.5 55.5L30.8 55.2L28.4 62.5L38.2 61.2C40.8 68.8 44.4 75 48 79.2C51.6 75 55.2 68.8 57.8 61.2L67.6 62.5L65.2 55.2L75.5 55.5L70.5 46.2L79.5 45.5L74 36.5L73.5 19.5L61 32.3C57.4 28.6 52.6 27.3 48 29.6Z" stroke-width="1.6"/>' +
        /* внутренние плоскости ушей */
        '<path d="M25.7 24.8L32.9 33.5L25.5 34.5Z" stroke-width="1.05" opacity=".85"/>' +
        '<path d="M70.3 24.8L63.1 33.5L70.5 34.5Z" stroke-width="1.05" opacity=".85"/>' +
        /* переносица */
        '<path d="M40.6 40.2C41.7 47.4 42.8 54.6 43.6 61.8" stroke-width="1.05"/>' +
        '<path d="M55.4 40.2C54.3 47.4 53.2 54.6 52.4 61.8" stroke-width="1.05"/>' +
        /* глаза-миндаль: сплошная терракотовая тушь и бумажный блик */
        '<path d="M30.4 43.1Q35.8 42.3 41.2 46.4Q35.4 47.4 30.4 43.1Z" fill="currentColor" stroke-width=".65"/>' +
        '<path d="M65.6 43.1Q60.2 42.3 54.8 46.4Q60.6 47.4 65.6 43.1Z" fill="currentColor" stroke-width=".65"/>' +
        '<circle cx="36.5" cy="44.45" r=".68" fill="#faf7ef" stroke="none"/>' +
        '<circle cx="59.5" cy="44.45" r=".68" fill="#faf7ef" stroke="none"/>' +
        /* штриховка на лбу и щеках — как резец по линолеуму */
        '<g stroke-width=".85" opacity=".62">' +
        '<path d="M45.1 32.1L44.3 36.1M48 31.7V36.3M50.9 32.1L51.7 36.1"/>' +
        '<path d="M26.5 49.5L33.5 51.5M25.2 53.4L34.8 55.1M28.8 57.8L37.2 58.3M33.5 59.3L41.8 59"/>' +
        '<path d="M69.5 49.5L62.5 51.5M70.8 53.4L61.2 55.1M67.2 57.8L58.8 58.3M62.5 59.3L54.2 59"/>' +
        '</g>' +
        /* нос, улыбка и точки вибрисс */
        '<path d="M42.4 63.6C44.8 61.4 51.2 61.4 53.6 63.6C52.4 66.4 50 68.4 48 70.1C46 68.4 43.6 66.4 42.4 63.6Z" fill="currentColor" stroke-width=".8"/>' +
        '<path d="M46.1 64.25Q47.3 63.6 48.4 64.2" stroke="#faf7ef" stroke-width=".65" opacity=".68"/>' +
        '<path d="M48 70.1V73.6M48 73.6C45.6 76.2 41.8 76.4 39.2 73.8M48 73.6C50.4 76.2 54.2 76.4 56.8 73.8" stroke-width="1.15"/>' +
        '<g fill="currentColor" stroke="none" opacity=".72">' +
        '<circle cx="38.8" cy="67.8" r=".55"/><circle cx="36.5" cy="71" r=".55"/><circle cx="40.9" cy="71.3" r=".55"/>' +
        '<circle cx="57.2" cy="67.8" r=".55"/><circle cx="59.5" cy="71" r=".55"/><circle cx="55.1" cy="71.3" r=".55"/>' +
        '</g>' +
        '</g>' +
        '</svg>';

    /* Иллюстрация пустого «Сегодня»: тихий закат над горизонтом. */
    var EMPTY_ART_SVG = '<svg viewBox="0 0 180 92" fill="none" aria-hidden="true">' +
        '<defs><linearGradient id="u2g-art" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#a63a24" stop-opacity=".85"/>' +
        '<stop offset="1" stop-color="#a63a24" stop-opacity=".1"/>' +
        '</linearGradient></defs>' +
        '<circle cx="90" cy="60" r="31" fill="url(#u2g-art)" opacity=".22"/>' +
        '<path d="M73 76a17 17 0 0 1 34 0" fill="url(#u2g-art)" stroke="#a63a24" stroke-opacity=".68" stroke-width="1.3" stroke-linecap="round"/>' +
        '<g stroke="#a63a24" stroke-opacity=".48" stroke-width="1.2" stroke-linecap="round">' +
        '<path d="M90 47v-6"/><path d="M70 52l-4-4"/><path d="M110 52l4-4"/>' +
        '<path d="M61 68l-6-1.6"/><path d="M119 68l6-1.6"/>' +
        '</g>' +
        '<path d="M16 77h148" stroke="#a63a24" stroke-opacity=".26" stroke-width="1.2" stroke-linecap="round"/>' +
        '<path d="M30 77c7-8 16-10 24-5 5-7 14-9 22-4" stroke="#a63a24" stroke-opacity=".2" stroke-width="1.2" stroke-linecap="round"/>' +
        '<path d="M119 77c5-5 11-7 17-4 4-5 10-6 15-3" stroke="#a63a24" stroke-opacity=".2" stroke-width="1.2" stroke-linecap="round"/>' +
        '<g fill="#a63a24" fill-opacity=".5"><circle cx="42" cy="28" r="1.6"/><circle cx="136" cy="22" r="1.4"/><circle cx="152" cy="41" r="1.1"/><circle cx="28" cy="45" r="1.1"/></g>' +
        '<path d="M150 56l1.3 3.7 3.7 1.3-3.7 1.3-1.3 3.7-1.3-3.7-3.7-1.3 3.7-1.3z" fill="#a63a24" fill-opacity=".38"/>' +
        '</svg>';

    function buildHero() {
        var hero = document.createElement("section");
        hero.id = HERO_ID;
        hero.className = "u2-hero";
        hero.setAttribute("aria-label", "Сводка дня");
        hero.innerHTML =
            '<div class="u2-hero-top">' +
            '<div class="u2-hero-main">' +
            '<div class="u2-date">' +
            '<span class="u2-date-num"></span>' +
            '<span class="u2-date-sub"></span>' +
            '</div>' +
            '<div id="hero-weather" class="u2-hero-wx" aria-live="polite"></div>' +
            '</div>' +
            '<div class="u2-streak" aria-hidden="true">' +
            '<span class="u2-seal">' + FOX_SEAL_SVG + '</span>' +
            '</div>' +
            '</div>' +
            '<div class="u2-streak-ledger">' +
            '<div class="u2-ledger-main">' +
            '<span class="u2-ledger-k">Серия дней</span>' +
            '<span class="u2-streak-reward" aria-live="polite"></span>' +
            '</div>' +
            '<div class="u2-ledger-value">' +
            '<span class="u2-ring-num">0</span>' +
            '<span class="u2-ring-cap">дней подряд</span>' +
            '</div>' +
            '</div>' +
            '<div class="u2-focus">' +
            '<span class="u2-focus-ico">' + FOCUS_MARK_SVG + '</span>' +
            '<span class="u2-focus-body">' +
            '<span class="u2-focus-k">Фокус</span>' +
            '<span class="u2-focus-t"></span>' +
            '</span>' +
            '</div>';
        return hero;
    }

    function updateHero(hero, s) {
        if (!hero) return;

        var d = new Date();
        setText(hero.querySelector(".u2-date-num"), d.getDate() + " " + MONTHS[d.getMonth()]);
        setText(hero.querySelector(".u2-date-sub"),
            WEEKDAYS[d.getDay()] + " · " + d.getFullYear());

        var streak = streakOf(s);
        var rewards = streakRewards(streak, s);
        /* Серия живёт в наборной полосе под шапкой: число, согласованная
           подпись и награда не делят одну узкую колонку с печатью. */
        setText(hero.querySelector(".u2-ring-num"), String(streak));
        setText(hero.querySelector(".u2-ring-cap"), plural(streak, "день", "дня", "дней") + " подряд");
        var reward = hero.querySelector(".u2-streak-reward");
        if (reward) {
            var gift = rewards.latest >= 100 ? "аватар легенды" : (rewards.latest >= 60 ? "рамка силы" : (rewards.latest >= 30 ? "значок огня" : (rewards.latest >= 14 ? "цвет спутника" : (rewards.latest >= 7 ? "новая аватарка" : ""))));
            setText(reward, gift ? "✦ " + gift : (streak > 0 ? "до подарка: " + (rewards.unlocked.length ? ([3,7,14,30,60,100].filter(function (m) { return rewards.unlocked.indexOf(m) < 0; })[0] || 100) - streak : 3 - streak) + " дн." : ""));
        }
        var ringBox = hero.querySelector(".u2-streak");
        if (ringBox) setCls(ringBox, "is-zero", streak <= 0);
        /* Тире не должно начинать строку при переносе: держим его с левым словом. */
        var focusText = String(focusOf(s)).replace(/ — /g, "\u00A0— ");
        setText(hero.querySelector(".u2-focus-t"), focusText);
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

    function storeGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
    function storeSet(key, val) { try { localStorage.setItem(key, val); } catch (e) { /* ignore */ } }
    function storeDel(key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } }

    function triggerRemoved() { return storeGet(TRIGGER_REMOVED_KEY) === "1"; }

    function storedDock() {
        var raw = storeGet(TRIGGER_DOCK_KEY);
        if (!raw) return null;
        try {
            var d = JSON.parse(raw);
            if (d && (d.side === "left" || d.side === "right") && typeof d.y === "number" && isFinite(d.y)) return d;
        } catch (e) { /* ignore */ }
        return null;
    }

    function isDocked(t) {
        return !!(t && t.classList && t.classList.contains("u2-docked"));
    }

    function clampDockTop(y) {
        var vp = viewportSize();
        var maxTop = Math.max(12, vp.h - DOCK_BOTTOM_RESERVE - DOCK_H);
        y = Number(y);
        if (!isFinite(y)) y = Math.round(vp.h * 0.62);
        return Math.max(12, Math.min(maxTop, y));
    }

    /* Палочка у края: узкая золотая полоса, прижатая к левому или правому краю
       и не заходящая на нижний док. */
    function applyDockLayout(side, y) {
        var t = document.getElementById(TRIGGER_ID);
        if (!t) return null;
        var top = clampDockTop(y);
        setCls(t, "u2-docked", true);
        setCls(t, "u2-dock-left", side === "left");
        setCls(t, "u2-dock-right", side === "right");
        t.style.top = top + "px";
        t.style.bottom = "auto";
        if (side === "left") { t.style.left = "0px"; t.style.right = "auto"; }
        else { t.style.right = "0px"; t.style.left = "auto"; }
        t.title = "Вернуть кнопку ИИ";
        t.setAttribute("aria-label", side === "left"
            ? "Кнопка ИИ свёрнута к левому краю. Нажми, чтобы вернуть"
            : "Кнопка ИИ свёрнута к правому краю. Нажми, чтобы вернуть");
        return top;
    }

    function clearDockState(t) {
        storeDel(TRIGGER_DOCK_KEY);
        if (!t) return;
        setCls(t, "u2-docked", false);
        setCls(t, "u2-dock-left", false);
        setCls(t, "u2-dock-right", false);
        t.title = "ИИ-помощник";
        t.setAttribute("aria-label", "Открыть ИИ-помощник");
    }

    function restoreTriggerPos() {
        var t = document.getElementById(TRIGGER_ID);
        if (!t) return;
        if (t.__u2PosRestored || (t.classList && t.classList.contains("u2-dragging"))) return;
        var d = storedDock();
        if (d) {
            applyDockLayout(d.side, d.y);
        } else {
            if (isDocked(t)) clearDockState(t);
            var p = storedTriggerPos();
            if (p) applyTriggerPos(p.x, p.y);
        }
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

    function relayoutTrigger() {
        var t = document.getElementById(TRIGGER_ID);
        if (!t || ASSIST_OPEN) return;
        if (isDocked(t)) {
            var side = t.classList.contains("u2-dock-left") ? "left" : "right";
            var top = parseFloat(t.style.top);
            if (!isFinite(top)) { var d = storedDock(); top = d ? d.y : 0; }
            var nt = applyDockLayout(side, top);
            if (nt !== null && nt !== top) storeSet(TRIGGER_DOCK_KEY, JSON.stringify({ side: side, y: nt }));
        } else if (t.style.left) {
            var r = t.getBoundingClientRect();
            applyTriggerPos(r.left, r.top);
        }
    }

    /* Корзина и подсказки у краёв создаются только на время перетаскивания. */
    var TRASH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M4 7h16"/><path d="M9 7V5.2c0-.7.5-1.2 1.2-1.2h3.6c.7 0 1.2.5 1.2 1.2V7"/>' +
        '<path d="M6.5 7l.9 11.3c.1 1 .9 1.7 1.9 1.7h5.4c1 0 1.8-.7 1.9-1.7L17.5 7"/><path d="M10 11v5M14 11v5"/></svg>';

    function ensureDragUi() {
        if (!document.body) return;
        if (!document.getElementById(TRASH_ID)) {
            var z = document.createElement("div");
            z.id = TRASH_ID;
            z.className = "u2-assist-trash";
            z.setAttribute("aria-hidden", "true");
            z.innerHTML = TRASH_SVG + '<span>Убрать</span>';
            document.body.appendChild(z);
        }
        if (!document.getElementById(EDGE_LEFT_ID)) {
            var l = document.createElement("div");
            l.id = EDGE_LEFT_ID;
            l.className = "u2-assist-edge";
            l.setAttribute("aria-hidden", "true");
            document.body.appendChild(l);
        }
        if (!document.getElementById(EDGE_RIGHT_ID)) {
            var r = document.createElement("div");
            r.id = EDGE_RIGHT_ID;
            r.className = "u2-assist-edge";
            r.setAttribute("aria-hidden", "true");
            document.body.appendChild(r);
        }
    }

    function pointerOverTrash(x, y) {
        var z = document.getElementById(TRASH_ID);
        if (!z) return false;
        var r = z.getBoundingClientRect();
        if (!r.width || !r.height) return false;
        var m = 12;
        return x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m;
    }

    function edgeForOrb(x, y) {
        var vp = viewportSize();
        if (x <= DOCK_EDGE) return "left";
        if (x + TRIGGER_WIDTH >= vp.w - DOCK_EDGE) return "right";
        return null;
    }

    function setDragUi(active, overTrash, edge, centerY) {
        var body = document.body;
        if (!body || !body.classList) return;
        body.classList.toggle("u2-trigger-dragging", !!active);
        body.classList.toggle("u2-trigger-over-trash", !!active && !!overTrash);
        body.classList.toggle("u2-edge-left", !!active && edge === "left");
        body.classList.toggle("u2-edge-right", !!active && edge === "right");
        var z = document.getElementById(TRASH_ID);
        if (z) {
            if (active && overTrash) z.classList.add("is-over");
            else z.classList.remove("is-over");
        }
        if (active && centerY !== undefined) {
            var vp = viewportSize();
            var top = Math.max(70, Math.min(vp.h - 110, centerY));
            var l = document.getElementById(EDGE_LEFT_ID);
            var r = document.getElementById(EDGE_RIGHT_ID);
            if (l) l.style.top = top + "px";
            if (r) r.style.top = top + "px";
        }
    }

    function restoreCommittedTrigger() {
        var t = document.getElementById(TRIGGER_ID);
        if (!t) return;
        var d = storedDock();
        if (d) { applyDockLayout(d.side, d.y); return; }
        if (isDocked(t)) clearDockState(t);
        var p = storedTriggerPos();
        if (p) applyTriggerPos(p.x, p.y);
        else { t.style.left = ""; t.style.top = ""; t.style.right = ""; t.style.bottom = ""; }
    }

    /* Палочку тапнули/потянули — снова показываем кружок у этого края. */
    function undockFromBar(side, dockTop) {
        var t = document.getElementById(TRIGGER_ID);
        if (!t) return;
        var vp = viewportSize();
        clearDockState(t);
        var x = side === "left" ? 6 : vp.w - ORB_SIZE - 6;
        var y = clampDockTop(dockTop) + (DOCK_H - ORB_SIZE) / 2;
        TRIGGER_WIDTH = ORB_SIZE;
        TRIGGER_HEIGHT = ORB_SIZE;
        applyTriggerPos(x, y);
        saveTriggerPos();
    }

    function dockTrigger(side) {
        var t = document.getElementById(TRIGGER_ID);
        if (!t) return;
        var r = t.getBoundingClientRect();
        var top = applyDockLayout(side, Math.round(r.top + r.height / 2 - DOCK_H / 2));
        if (top !== null) storeSet(TRIGGER_DOCK_KEY, JSON.stringify({ side: side, y: top }));
    }

    function bindTriggerDrag(b) {
        if (!b || b.__u2DragBound) return;
        b.__u2DragBound = true;
        var drag = { active: false, moved: false, id: null, sx: 0, sy: 0, ox: 0, oy: 0, fromDock: false, dockSide: null, overTrash: false, edge: null };

        function suppressClick() {
            TRIGGER_SUPPRESS_CLICK = true;
            try {
                window.setTimeout(function () { TRIGGER_SUPPRESS_CLICK = false; }, 400);
            } catch (e) { TRIGGER_SUPPRESS_CLICK = false; }
        }

        b.addEventListener("pointerdown", function (ev) {
            if (ev.pointerType === "mouse" && ev.button !== 0) return;
            if (triggerRemoved()) return;
            var r = b.getBoundingClientRect();
            drag.active = true;
            drag.moved = false;
            drag.fromDock = isDocked(b);
            drag.dockSide = drag.fromDock ? (b.classList.contains("u2-dock-left") ? "left" : "right") : null;
            drag.id = ev.pointerId;
            drag.sx = ev.clientX;
            drag.sy = ev.clientY;
            drag.overTrash = false;
            drag.edge = null;
            if (drag.fromDock) {
                var dt = parseFloat(b.style.top);
                drag.ox = 0;
                drag.oy = isFinite(dt) ? dt : r.top;
            } else {
                drag.ox = r.left;
                drag.oy = r.top;
                TRIGGER_WIDTH = r.width || ORB_SIZE;
                TRIGGER_HEIGHT = r.height || ORB_SIZE;
            }
            try { b.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
        });

        b.addEventListener("pointermove", function (ev) {
            if (!drag.active || ev.pointerId !== drag.id) return;
            var dx = ev.clientX - drag.sx;
            var dy = ev.clientY - drag.sy;
            if (!drag.moved) {
                if ((dx * dx + dy * dy) < 49) return;
                drag.moved = true;
                ensureDragUi();
                if (drag.fromDock) {
                    /* Палочку вытянули — она снова становится кружком под курсором. */
                    var vp = viewportSize();
                    var ox = Math.max(8, Math.min(vp.w - ORB_SIZE - 8, ev.clientX - ORB_SIZE / 2));
                    var oy = Math.max(8, Math.min(vp.h - ORB_SIZE - 8, ev.clientY - ORB_SIZE / 2));
                    clearDockState(b);
                    drag.ox = ox;
                    drag.oy = oy;
                    drag.sx = ev.clientX;
                    drag.sy = ev.clientY;
                    dx = 0;
                    dy = 0;
                    drag.fromDock = false;
                    TRIGGER_WIDTH = ORB_SIZE;
                    TRIGGER_HEIGHT = ORB_SIZE;
                    applyTriggerPos(ox, oy);
                }
                if (b.classList) b.classList.add("u2-dragging");
            }
            var nx = drag.ox + dx;
            var ny = drag.oy + dy;
            applyTriggerPos(nx, ny);
            var p = clampTriggerPos(nx, ny);
            var overTrash = pointerOverTrash(ev.clientX, ev.clientY);
            var edge = edgeForOrb(p.x, p.y);
            drag.overTrash = overTrash;
            drag.edge = edge;
            setDragUi(true, overTrash, edge, p.y + TRIGGER_HEIGHT / 2);
            if (ev.cancelable) ev.preventDefault();
        });

        function finishDrag(ev, cancelled) {
            if (!drag.active) return;
            if (ev && ev.pointerId !== undefined && ev.pointerId !== drag.id) return;
            drag.active = false;
            var wasMoved = drag.moved;
            var wasFromDock = drag.fromDock;
            var dockSide = drag.dockSide;
            var dockTop = drag.oy;
            var overTrash = drag.overTrash;
            var edge = drag.edge;
            var pid = drag.id;
            drag.id = null;
            drag.moved = false;
            drag.fromDock = false;
            drag.dockSide = null;
            drag.overTrash = false;
            drag.edge = null;
            if (b.classList) b.classList.remove("u2-dragging");
            setDragUi(false);
            try { if (pid !== null) b.releasePointerCapture(pid); } catch (e) { /* ignore */ }
            if (wasFromDock) {
                if (!wasMoved && !cancelled) {
                    /* Тап по палочке возвращает кружок и не открывает чат. */
                    suppressClick();
                    undockFromBar(dockSide === "left" ? "left" : "right", dockTop);
                }
                return;
            }
            if (!wasMoved) return;
            suppressClick();
            if (cancelled) { restoreCommittedTrigger(); return; }
            if (overTrash) { removeTrigger(); return; }
            if (edge === "left" || edge === "right") { dockTrigger(edge); return; }
            saveTriggerPos();
        }
        b.addEventListener("pointerup", function (ev) { finishDrag(ev, false); });
        b.addEventListener("pointercancel", function (ev) { finishDrag(ev, true); });
        b.addEventListener("lostpointercapture", function (ev) { finishDrag(ev, true); });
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
            if (triggerRemoved()) {
                if (ev && ev.preventDefault) ev.preventDefault();
                if (ev && ev.stopPropagation) ev.stopPropagation();
                return;
            }
            if (TRIGGER_SUPPRESS_CLICK) {
                TRIGGER_SUPPRESS_CLICK = false;
                if (ev && ev.preventDefault) ev.preventDefault();
                if (ev && ev.stopPropagation) ev.stopPropagation();
                return;
            }
            if (isDocked(b)) {
                if (ev && ev.preventDefault) ev.preventDefault();
                if (ev && ev.stopPropagation) ev.stopPropagation();
                var topD = parseFloat(b.style.top);
                undockFromBar(b.classList.contains("u2-dock-left") ? "left" : "right", isFinite(topD) ? topD : 0);
                return;
            }
            setAssist(!ASSIST_OPEN, true);
        });
        bindTriggerDrag(b);
        return b;
    }

    function ensureTrigger() {
        if (triggerRemoved()) return null;
        var t = document.getElementById(TRIGGER_ID);
        if (t) return t;
        if (!document.body) return null;
        t = createTrigger();
        document.body.appendChild(t);
        return t;
    }

    /* Убрать кнопку с экрана (корзина). Флаг живёт в localStorage, поэтому
       apply()/recoverTrigger() не создают её заново до явного восстановления. */
    function removeTrigger() {
        if (triggerRemoved()) return;
        if (ASSIST_OPEN) setAssist(false, false);
        storeSet(TRIGGER_REMOVED_KEY, "1");
        storeDel(TRIGGER_DOCK_KEY);
        setDragUi(false);
        var t = document.getElementById(TRIGGER_ID);
        if (t && t.parentNode) t.parentNode.removeChild(t);
        updateRestoreRow();
        try { if (typeof window.showToast === "function") window.showToast("Кнопка ИИ убрана. Вернуть — в настройках"); } catch (eR) { /* ignore */ }
    }

    function restoreTrigger() {
        storeDel(TRIGGER_REMOVED_KEY);
        storeDel(TRIGGER_DOCK_KEY);
        var t = ensureTrigger();
        if (!t) return null;
        t.__u2PosRestored = false;
        restoreTriggerPos();
        syncTrigger();
        updateRestoreRow();
        try { if (typeof window.showToast === "function") window.showToast("Кнопка ИИ возвращена"); } catch (eR) { /* ignore */ }
        return t;
    }

    /* Строка возврата в настройках — рядом с row-voice-overlay, без правки index.html. */
    function updateRestoreRow() {
        var row = document.getElementById(RESTORE_ROW_ID);
        if (!row) {
            var anchor = document.getElementById("row-voice-overlay");
            if (!anchor || !anchor.parentNode) return null;
            row = document.createElement("div");
            row.className = "setting-row";
            row.id = RESTORE_ROW_ID;
            row.style.flexDirection = "column";
            row.style.alignItems = "stretch";
            row.style.gap = "8px";
            row.innerHTML = '<div><div style="color:var(--amber-bright);font-weight:600;">КНОПКА ИИ НА ГЛАВНОЙ</div>' +
                '<div style="font-size:9px;color:var(--ash);">Кнопка убрана с экрана. Верни её, чтобы снова открывать помощника.</div></div>';
            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "t-btn";
            btn.id = "btn-ai-trigger-restore";
            btn.style.width = "100%";
            btn.textContent = "ВЕРНУТЬ КНОПКУ ИИ";
            btn.addEventListener("click", function () { restoreTrigger(); });
            row.appendChild(btn);
            anchor.parentNode.insertBefore(row, anchor.nextSibling);
        }
        row.style.display = triggerRemoved() ? "" : "none";
        return row;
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
        if (triggerRemoved()) {
            if (ASSIST_OPEN && p) setAssist(false, false);
            var stale = document.getElementById(TRIGGER_ID);
            if (stale && stale.parentNode) stale.parentNode.removeChild(stale);
        } else {
            ensureTrigger();
            restoreTriggerPos();
        }
        updateRestoreRow();
        if (p && !p.classList.contains("u2-open") && ASSIST_OPEN) {
            ASSIST_OPEN = false;
            try { document.body.style.overflow = ASSIST_BODY_OVERFLOW || ""; } catch (e) {}
        }
        var t = document.getElementById(TRIGGER_ID);
        if (t) {
            if (t.classList) t.classList.remove("u2-dragging");
            if (isDocked(t)) {
                relayoutTrigger();
            } else if (!ASSIST_OPEN) {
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

        if (!triggerRemoved()) {
            ensureTrigger();
            restoreTriggerPos();
        } else {
            var staleTrg = document.getElementById(TRIGGER_ID);
            if (staleTrg && staleTrg.parentNode) staleTrg.parentNode.removeChild(staleTrg);
        }
        updateRestoreRow();
        if (!document.__u2AssistResizeBound) {
            document.__u2AssistResizeBound = true;
            window.addEventListener("resize", relayoutTrigger);
            window.addEventListener("orientationchange", relayoutTrigger);
            document.addEventListener("visibilitychange", function () {
                if (!document.hidden) recoverTrigger();
            });
            window.addEventListener("pageshow", recoverTrigger);
            window.addEventListener("focus", recoverTrigger);
            window.addEventListener("storage", function (ev) {
                if (!ev || (ev.key !== TRIGGER_REMOVED_KEY && ev.key !== TRIGGER_DOCK_KEY && ev.key !== TRIGGER_POS_KEY)) return;
                if (triggerRemoved()) {
                    if (ASSIST_OPEN) setAssist(false, false);
                    var gone = document.getElementById(TRIGGER_ID);
                    if (gone && gone.parentNode) gone.parentNode.removeChild(gone);
                } else {
                    var back = ensureTrigger();
                    if (back) {
                        back.__u2PosRestored = false;
                        restoreTriggerPos();
                        syncTrigger();
                    }
                }
                updateRestoreRow();
            });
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
        isTriggerRemoved: triggerRemoved,
        restoreTrigger: restoreTrigger,
        removeTrigger: removeTrigger,
        version: "2.0"
    };
})();
