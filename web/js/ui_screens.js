/* ============================================================================
   UI v2 — внутренние экраны («тихий терминал»)
   ----------------------------------------------------------------------------
   Слой только оформления: CSS-токены --u2-*, спокойная типографика, карточки,
   воздух, аккуратные пустые состояния, мягкие анимации.

   Ничего не переписывает по смыслу: id, onclick, data-атрибуты, обработчики,
   тексты-данные остаются на месте. Меняются классы/обёртки/регистр и вид.
   Экраны: courses, arena, vocab, profile, finance, reports, energy, health,
   coach, records, goals, diary, habits. Главная (home) не трогается.
   ========================================================================== */
(function () {
    "use strict";

    if (window.__U2_SCREENS_INIT) return;
    window.__U2_SCREENS_INIT = true;
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["ui_screens"] = true;

    var VIEW_IDS = [
        "view-courses", "view-arena", "view-vocab", "view-profile",
        "view-finance", "view-reports", "view-energy", "view-health",
        "view-coach", "view-records", "view-goals", "view-diary", "view-habits"
    ];
    var VIEW_NAMES = {
        "view-courses": "courses",
        "view-arena": "arena",
        "view-vocab": "vocab",
        "view-profile": "profile",
        "view-finance": "finance",
        "view-reports": "reports",
        "view-energy": "energy",
        "view-health": "health",
        "view-coach": "coach",
        "view-records": "records",
        "view-goals": "goals",
        "view-diary": "diary",
        "view-habits": "habits"
    };

    /* ---------------------------------------------------------------- CSS -- */

    var CSS = [
        "/* ---- tokens ---- */",
        ":root{",
        "  --u2-bg:#0a0a0c; --u2-bg-soft:#0e0f12; --u2-panel:#131418; --u2-panel-2:#17181d;",
        "  --u2-line:rgba(232,226,213,.08); --u2-line-2:rgba(232,226,213,.16);",
        "  --u2-amber:#e2be7d; --u2-amber-hi:#f7e3b6; --u2-amber-dim:#8a7550;",
        "  --u2-text:#ece7dc; --u2-muted:#8b857a; --u2-ok:#7fae87; --u2-danger:#d96b43;",
        "  --u2-radius:16px; --u2-ease:cubic-bezier(.22,.61,.36,1);",
        "  --u2-sans:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;",
        "  --u2-mono:'JetBrains Mono',ui-monospace,Consolas,monospace;",
        "}",

        "/* ---- base ---- */",
        ".u2-root{font-family:var(--u2-sans);font-size:13px;line-height:1.55;color:var(--u2-text);",
        "  letter-spacing:0;text-transform:none;-webkit-font-smoothing:antialiased;}",
        /* !important: у части экранов (energy, finance, health…) собственные
           правила с text-transform:uppercase и высокой специфичностью.
           Без !important класс .u2-sc проигрывал им — и одна и та же подпись
           выглядела капсом или обычным текстом в зависимости от того, успел
           ли refine() переписать текстовый узел. */
        ".u2-root .u2-sc{text-transform:lowercase!important;}",
        ".u2-root .u2-sc::first-letter{text-transform:uppercase!important;}",
        ".u2-root .u2-hide{display:none!important;}",

        "/* ---- panels ---- */",
        ".u2-root .t-panel{position:relative;background:linear-gradient(180deg,rgba(255,255,255,.014),rgba(255,255,255,0) 96px),var(--u2-panel);",
        "  border:1px solid var(--u2-line);border-radius:var(--u2-radius);padding:16px;margin:0 0 14px;",
        "  box-shadow:0 10px 30px rgba(0,0,0,.35);transition:border-color .18s var(--u2-ease);}",
        ".u2-root .t-panel:hover{border-color:var(--u2-line-2);}",
        ".u2-root .t-panel::before,.u2-root .t-panel::after{display:none;}",
        ".u2-root .t-panel > .micro-row{margin-top:-2px;}",

        "/* ---- micro labels: тихие, но читаемые ---- */",
        ".u2-root .micro-row{display:flex;align-items:center;justify-content:space-between;gap:10px;",
        "  margin:0 0 14px;padding:0 0 10px;border-bottom:1px solid var(--u2-line);",
        "  font-family:var(--u2-mono);font-size:9px;line-height:1.4;letter-spacing:.1em;",
        "  text-transform:uppercase;color:var(--u2-muted);}",
        ".u2-root .micro-row > span{min-width:0;}",
        ".u2-root .micro-row > span:first-child{color:rgba(236,231,220,.6);font-weight:600;}",
        ".u2-root .micro-row > span:last-child{color:var(--u2-muted);font-weight:400;text-align:right;}",

        "/* ---- buttons ---- */",
        ".u2-root .t-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;",
        "  min-height:42px;padding:10px 16px;border-radius:10px;border:1px solid var(--u2-line-2);",
        "  background:rgba(255,255,255,.02);color:var(--u2-text);",
        "  font-family:var(--u2-sans);font-size:12.5px;font-weight:500;letter-spacing:.01em;",
        "  text-transform:none;cursor:pointer;",
        "  transition:background .18s var(--u2-ease),border-color .18s var(--u2-ease),transform .18s var(--u2-ease);}",
        ".u2-root .t-btn:hover{border-color:rgba(226,190,125,.34);background:rgba(226,190,125,.06);}",
        ".u2-root .t-btn:active{transform:scale(.985);}",
        ".u2-root .t-btn-amber{background:linear-gradient(180deg,rgba(226,190,125,.2),rgba(226,190,125,.11));",
        "  border-color:rgba(226,190,125,.4);color:var(--u2-amber-hi);font-weight:600;box-shadow:none;}",
        ".u2-root .t-btn-amber:hover{background:rgba(226,190,125,.22);border-color:rgba(226,190,125,.55);}",
        ".u2-root .chips{display:flex;gap:8px;overflow-x:auto;padding:0 0 2px;margin:0 0 14px;scrollbar-width:none;}",
        ".u2-root .chips::-webkit-scrollbar{display:none;}",
        ".u2-root .chips .t-btn{min-height:34px;padding:6px 13px;border-radius:999px;font-size:11.5px;",
        "  background:transparent;border-color:var(--u2-line);color:var(--u2-muted);}",
        ".u2-root .chips .t-btn-amber{background:rgba(226,190,125,.12);border-color:rgba(226,190,125,.35);color:var(--u2-amber-hi);}",

        "/* ---- fields ---- */",
        ".u2-root input:not([type=range]):not([type=checkbox]):not([type=radio]),",
        ".u2-root select,.u2-root textarea{min-height:42px;padding:10px 12px;background:#0f1014;",
        "  border:1px solid var(--u2-line);border-radius:10px;color:var(--u2-text);",
        "  font-family:var(--u2-sans);font-size:13px;line-height:1.4;outline:none;",
        "  transition:border-color .18s var(--u2-ease),box-shadow .18s var(--u2-ease);}",
        ".u2-root textarea{min-height:96px;resize:vertical;}",
        ".u2-root input:focus,.u2-root select:focus,.u2-root textarea:focus{border-color:rgba(226,190,125,.45);",
        "  box-shadow:0 0 0 3px rgba(226,190,125,.08);}",
        ".u2-root ::placeholder{color:rgba(139,133,122,.65);}",

        "/* ---- empty states ---- */",
        ".u2-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;",
        "  margin:2px 0;padding:26px 18px;text-align:center;border:1px dashed rgba(226,190,125,.18);",
        "  border-radius:14px;background:radial-gradient(120% 130% at 50% 0,rgba(226,190,125,.05),transparent 72%);",
        "  color:var(--u2-muted);font-family:var(--u2-sans);font-size:12px;line-height:1.6;",
        "  letter-spacing:0;text-transform:none;}",
        ".u2-empty-art{width:52px;height:52px;flex:0 0 52px;display:flex;align-items:center;justify-content:center;",
        "  color:var(--u2-amber-dim);opacity:.9;}",
        ".u2-empty-art svg{width:52px;height:52px;display:block;}",

        "/* ---- KPI cards (reports) ---- */",
        ".u2-kpi-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}",
        ".u2-kpi{display:flex;flex-direction:column;justify-content:flex-start;gap:6px;min-height:84px;",
        "  padding:13px;border:1px solid var(--u2-line);border-radius:12px;background:var(--u2-panel-2);",
        "  transition:border-color .18s var(--u2-ease);}",
        ".u2-kpi:hover{border-color:var(--u2-line-2);}",
        ".u2-kpi-k{font-family:var(--u2-mono);font-size:9px;line-height:1.4;letter-spacing:.07em;",
        "  text-transform:uppercase;color:var(--u2-muted);}",
        ".u2-kpi-v{margin-top:2px;font-family:var(--u2-mono);font-size:21px;font-weight:600;line-height:1.15;",
        "  color:var(--u2-amber-hi);letter-spacing:.01em;}",
        ".u2-kpi.is-na{min-height:0;gap:4px;}",
        ".u2-kpi-n{margin-top:auto;font-family:var(--u2-sans);font-size:10px;line-height:1.45;",
        "  color:rgba(139,133,122,.9);}",
        ".u2-na{display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;",
        "  border:1px solid var(--u2-line);background:rgba(255,255,255,.025);",
        "  font-family:var(--u2-sans);font-size:10px;line-height:1;color:var(--u2-muted);letter-spacing:.02em;}",

        "/* ---- reports ---- */",
        "/* шапка экрана уже названа в sticky-баре: внутриэкранные дубли скрыты */",
        "#view-reports .rp-brand{display:none!important;}",
        "#view-finance .fin-head-k{display:none!important;}",
        "#view-finance .fin-head{display:none!important;}",
        "#view-finance .fin-priv{font-family:var(--u2-mono)!important;font-size:9.5px!important;",
        "  letter-spacing:.06em!important;text-transform:none!important;color:var(--u2-muted)!important;",
        "  margin:0 2px 10px!important;gap:0!important;}",
        "#view-finance .fin-priv b{display:none!important;}",
        "#view-health .h2-head{display:none!important;}",
        "#view-health .h2-privacy{display:none!important;}",
        "#view-vocab .vx-title{display:none!important;}",
        "#view-coach .c2-tag{display:none!important;}",
        ".u2-meta{font-family:var(--u2-mono)!important;font-size:9.5px!important;letter-spacing:.06em!important;",
        "  color:var(--u2-muted)!important;text-transform:none!important;}",
        ".u2-empty-line{font-family:var(--u2-sans);font-size:11.5px;line-height:1.6;color:var(--u2-muted);",
        "  padding:14px 2px 4px;}",
        "#view-reports .rp-head{display:flex;align-items:baseline;justify-content:flex-end;gap:10px;",
        "  margin:0 0 6px;padding:0 2px;min-height:0;}",
        "#view-reports .rp-brand{font-family:var(--u2-sans);font-size:19px;font-weight:600;line-height:1.3;",
        "  letter-spacing:.01em;color:var(--u2-text);text-transform:none;}",
        "#view-reports .rp-brand-r{font-family:var(--u2-mono);font-size:9px;letter-spacing:.1em;",
        "  text-transform:uppercase;color:var(--u2-muted);}",
        "#view-reports .rp-switch{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:4px;margin:0 0 14px;",
        "  background:rgba(255,255,255,.02);border:1px solid var(--u2-line);border-radius:12px;}",
        "#view-reports .rp-sw{min-height:36px;border:0;border-radius:9px;background:transparent;color:var(--u2-muted);",
        "  font-family:var(--u2-sans);font-size:12px;cursor:pointer;transition:background .18s,color .18s;}",
        "#view-reports .rp-sw.on{background:rgba(226,190,125,.13);color:var(--u2-amber-hi);font-weight:600;}",
        "#view-reports .rp-summary{display:grid;gap:8px;margin:0 0 12px;}",
        "#view-reports .rp-sum-p{margin:0;padding:13px 15px;background:var(--u2-panel);border:1px solid var(--u2-line);",
        "  border-radius:12px;font-family:var(--u2-sans);font-size:12.5px;line-height:1.55;color:var(--u2-muted);}",
        "#view-reports .rp-sum-n{font-family:var(--u2-mono);font-size:9px;letter-spacing:.1em;",
        "  color:var(--u2-amber-dim);margin-right:9px;}",
        "#view-reports .rp-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 14px;}",
        "#view-reports .rp-kpi{padding:13px 12px;background:var(--u2-panel);border:1px solid var(--u2-line);border-radius:13px;}",
        "#view-reports .rp-kpi-k{font-family:var(--u2-mono);font-size:9px;letter-spacing:.07em;",
        "  text-transform:uppercase;color:var(--u2-muted);}",
        "#view-reports .rp-kpi-v{margin-top:6px;font-family:var(--u2-mono);font-size:21px;font-weight:600;",
        "  line-height:1.2;color:var(--u2-amber-hi);}",
        "#view-reports .rp-kpi-n{margin-top:3px;font-family:var(--u2-sans);font-size:10px;line-height:1.4;",
        "  color:rgba(139,133,122,.85);}",
        "#view-reports .rp-sec{margin:0 0 14px;padding:16px;background:var(--u2-panel);border:1px solid var(--u2-line);",
        "  border-radius:var(--u2-radius);box-shadow:0 10px 30px rgba(0,0,0,.25);}",
        "#view-reports .rp-sec-h{display:flex;align-items:baseline;justify-content:space-between;gap:10px;",
        "  margin:0 0 12px;padding:0 0 10px;border-bottom:1px solid var(--u2-line);",
        "  font-family:var(--u2-mono);font-size:9px;letter-spacing:.1em;text-transform:uppercase;",
        "  color:rgba(236,231,220,.55);}",
        "#view-reports .rp-sec-r{font-weight:400;color:var(--u2-muted);}",
        "#view-reports .rp-actions{display:flex;flex-direction:column;gap:8px;margin:0;}",
        "#view-reports .rp-pdf{min-height:46px;border-radius:11px;font-family:var(--u2-sans);font-size:12.5px;letter-spacing:.02em;}",
        "#view-reports .rp-pdf-note{font-family:var(--u2-sans);font-size:10px;line-height:1.5;color:var(--u2-muted);text-align:center;}",
        "#view-reports .rp-heat{display:flex;flex-wrap:wrap;gap:3px;}",
        "#view-reports .rp-hc{width:14px;height:14px;border-radius:4px;}",
        "#view-reports .rp-empty{min-height:0;}",

        "/* ---- finance ---- */",
        "#view-finance .fin-wrap{display:flex;flex-direction:column;gap:14px;}",
        "#view-finance .fin-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;padding:18px;",
        "  border:1px solid var(--u2-line);border-radius:18px;",
        "  background:radial-gradient(120% 150% at 0 0,rgba(226,190,125,.09),transparent 62%),var(--u2-panel);}",
        "#view-finance .fin-head-k{display:flex;align-items:center;gap:10px;font-family:var(--u2-sans);",
        "  font-size:20px;font-weight:600;letter-spacing:.01em;color:var(--u2-text);text-transform:none;}",
        "#view-finance .fin-head-k svg{width:22px;height:22px;color:var(--u2-amber);}",
        "#view-finance .fin-head-s{flex-basis:100%;font-family:var(--u2-sans);font-size:11.5px;line-height:1.5;color:var(--u2-muted);}",
        "#view-finance .fin-priv{flex-basis:100%;font-family:var(--u2-mono);font-size:9px;letter-spacing:.06em;",
        "  text-transform:uppercase;color:rgba(139,133,122,.8);}",
        "#view-finance .fin-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:4px;",
        "  background:rgba(255,255,255,.02);border:1px solid var(--u2-line);border-radius:12px;}",
        "#view-finance .fin-tab{min-height:38px;border:0;border-radius:9px;background:transparent;color:var(--u2-muted);",
        "  font-family:var(--u2-sans);font-size:12px;cursor:pointer;transition:background .18s,color .18s;}",
        "#view-finance .fin-tab.on{background:rgba(226,190,125,.12);color:var(--u2-amber-hi);font-weight:600;}",
        "#view-finance .fin-tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}",
        "#view-finance .fin-tile{position:relative;min-height:98px;padding:14px 12px;background:var(--u2-panel);",
        "  border:1px solid var(--u2-line);border-radius:14px;}",
        "#view-finance .fin-tile .k{font-family:var(--u2-mono);font-size:9px;line-height:1.35;letter-spacing:.07em;",
        "  text-transform:uppercase;color:var(--u2-muted);}",
        "#view-finance .fin-tile .v{margin-top:9px;font-family:var(--u2-mono);font-size:22px;font-weight:600;",
        "  line-height:1.1;color:var(--u2-text);letter-spacing:.01em;}",
        "#view-finance .fin-tile .s{margin-top:7px;font-family:var(--u2-sans);font-size:10px;line-height:1.4;",
        "  color:rgba(139,133,122,.8);}",
        "#view-finance .fin-tile .ic{position:absolute;top:12px;right:12px;opacity:.35;width:16px;height:16px;}",
        "#view-finance .fin-tile.acc .v{color:var(--u2-amber-hi);}",
        "#view-finance .fin-tile .u2-na{padding:3px 8px;font-size:9.5px;}",
        "#view-finance .fin-tlight{padding:12px 14px;border:1px solid var(--u2-line);border-radius:12px;",
        "  background:var(--u2-panel-2);font-family:var(--u2-sans);font-size:11.5px;line-height:1.5;color:var(--u2-muted);}",
        "#view-finance .fin-tlight .tx b{color:var(--u2-text);font-weight:600;}",
        "#view-finance .fin-row{display:flex;align-items:center;justify-content:space-between;gap:10px;",
        "  padding:12px 14px;border:1px solid var(--u2-line);border-radius:12px;background:var(--u2-panel-2);}",
        "#view-finance .fin-row .l{font-family:var(--u2-sans);font-size:11.5px;line-height:1.4;color:var(--u2-muted);}",
        "#view-finance .fin-row .r{display:flex;gap:8px;flex:0 0 auto;}",
        "#view-finance .fin-btn{min-height:38px;padding:8px 13px;border-radius:9px;border:1px solid var(--u2-line-2);",
        "  background:rgba(255,255,255,.02);color:var(--u2-text);font-family:var(--u2-sans);font-size:11.5px;",
        "  letter-spacing:.01em;text-transform:none;cursor:pointer;transition:background .18s,border-color .18s;}",
        "#view-finance .fin-btn:hover{border-color:rgba(226,190,125,.32);background:rgba(226,190,125,.06);}",
        "#view-finance .fin-btn.mini{min-width:74px;}",
        "#view-finance .fin-btn-main{background:rgba(226,190,125,.14);border-color:rgba(226,190,125,.38);color:var(--u2-amber-hi);}",
        "#view-finance .fin-ring-row{display:flex;gap:16px;align-items:center;padding:16px;background:var(--u2-panel);",
        "  border:1px solid var(--u2-line);border-radius:16px;}",
        "#view-finance .fin-ring-row .rt{display:flex;flex-direction:column;gap:4px;min-width:0;}",
        "#view-finance .fin-ring-row .rk{font-family:var(--u2-mono);font-size:9px;letter-spacing:.08em;",
        "  text-transform:uppercase;color:var(--u2-muted);}",
        "#view-finance .fin-ring-row .rv{font-family:var(--u2-sans);font-size:17px;font-weight:600;color:var(--u2-text);}",
        "#view-finance .fin-ring-row .rnote{font-family:var(--u2-sans);font-size:11px;line-height:1.5;color:var(--u2-muted);}",
        "#view-finance .fin-card{padding:16px;background:var(--u2-panel);border:1px solid var(--u2-line);border-radius:16px;}",
        "#view-finance .fin-card + .fin-card{margin-top:0;}",
        "#view-finance .fin-bal-lbl{font-family:var(--u2-mono);font-size:9px;letter-spacing:.08em;",
        "  text-transform:uppercase;color:var(--u2-muted);margin-bottom:10px;}",
        "#view-finance .fin-act{display:flex;flex-wrap:wrap;align-items:flex-start;gap:10px 12px;padding:14px;",
        "  border:1px solid var(--u2-line);border-radius:12px;background:var(--u2-panel-2);}",
        "#view-finance .fin-act .t{font-family:var(--u2-sans);font-size:13.5px;font-weight:600;line-height:1.45;color:var(--u2-text);}",
        "#view-finance .fin-act .f{font-family:var(--u2-sans);font-size:11.5px;line-height:1.55;color:var(--u2-muted);}",
        "#view-finance .fin-act .u2-fi{width:20px;height:20px;flex:0 0 20px;color:var(--u2-amber-dim);margin-top:1px;}",
        "#view-finance .fin-act .fin-more{margin-top:2px;}",
        "#view-finance .fin-more{width:100%;min-height:40px;padding:9px 14px;border-radius:10px;",
        "  border:1px dashed var(--u2-line-2);background:transparent;color:var(--u2-muted);",
        "  font-family:var(--u2-sans);font-size:12px;text-transform:none;cursor:pointer;transition:border-color .18s,color .18s;}",
        "#view-finance .fin-more:hover{border-color:rgba(226,190,125,.35);color:var(--u2-amber-hi);}",
        "#view-finance .fin-addbig{width:100%;min-height:46px;margin:2px 0 10px;padding:11px 14px;border-radius:12px;",
        "  border:1px dashed rgba(226,190,125,.34);background:rgba(226,190,125,.06);color:var(--u2-amber-hi);",
        "  font-family:var(--u2-sans);font-size:12.5px;font-weight:600;letter-spacing:.01em;text-transform:none;",
        "  cursor:pointer;transition:background .18s,border-color .18s;}",
        "#view-finance .fin-addbig:hover{background:rgba(226,190,125,.1);border-color:rgba(226,190,125,.5);}",
        "#view-finance .fin-note{font-family:var(--u2-sans);font-size:10.5px;line-height:1.5;color:var(--u2-muted);}",
        "#view-finance .fin-empty{min-height:0;}",

        "/* ---- energy ---- */",
        "#view-energy .en-wrap{display:flex;flex-direction:column;gap:14px;}",
        "#view-energy .en-card{padding:18px;background:linear-gradient(180deg,rgba(255,255,255,.014),transparent 90px),var(--u2-panel);",
        "  border:1px solid var(--u2-line);border-radius:18px;}",
        "#view-energy .en-h{font-family:var(--u2-mono);font-size:9.5px;line-height:1.4;letter-spacing:.11em;",
        "  text-transform:uppercase;color:var(--u2-amber-dim);margin-bottom:14px;}",
        "#view-energy .en-val{font-family:var(--u2-mono);font-size:36px;font-weight:600;line-height:1;",
        "  color:var(--u2-amber-hi);letter-spacing:.01em;}",
        "#view-energy .en-sub{font-family:var(--u2-sans);font-size:11.5px;line-height:1.65;color:var(--u2-muted);}",
        "#view-energy .en-slider{-webkit-appearance:none;appearance:none;width:100%;height:24px;margin:4px 0;",
        "  background:transparent;cursor:pointer;}",
        "#view-energy .en-slider::-webkit-slider-runnable-track{height:2px;border-radius:2px;",
        "  background:rgba(232,226,213,.14);}",
        "#view-energy .en-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:18px;height:18px;",
        "  margin-top:-8px;border-radius:50%;background:var(--u2-amber);border:3px solid #0d0e11;",
        "  box-shadow:0 0 0 1px rgba(226,190,125,.4);}",
        "#view-energy .en-btn{min-height:44px;margin-top:12px;padding:10px 18px;border-radius:10px;",
        "  border:1px solid rgba(226,190,125,.35);background:rgba(226,190,125,.1);color:var(--u2-amber-hi);",
        "  font-family:var(--u2-sans);font-size:12.5px;font-weight:600;letter-spacing:.01em;text-transform:none;",
        "  cursor:pointer;transition:background .18s,border-color .18s;}",
        "#view-energy .en-btn:hover{background:rgba(226,190,125,.16);border-color:rgba(226,190,125,.5);}",
        "#view-energy .en-legend{font-family:var(--u2-mono);font-size:9px;line-height:1.5;letter-spacing:.04em;",
        "  color:rgba(139,133,122,.8);}",
        "#view-energy .en-card > svg{height:auto;display:block;max-height:180px;}",
        "#view-energy .en-card .u2-chart-empty{display:flex;align-items:center;gap:12px;padding:4px 0 10px;}",
        "#view-energy .en-card .u2-chart-empty .t{font-family:var(--u2-sans);font-size:11px;line-height:1.55;",
        "  color:var(--u2-muted);}",
        "#view-energy .en-card svg text{fill:rgba(236,231,220,.32);font-family:var(--u2-mono);}",

        "/* ---- health ---- */",
        "#view-health .h2-card{padding:16px;margin:0 0 14px;background:var(--u2-panel);border:1px solid var(--u2-line);",
        "  border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.28);font-family:var(--u2-sans);}",
        "#view-health .h2-card .h2-card{box-shadow:none;}",
        "#view-health .h2-hub{padding:20px 18px;",        "  background:radial-gradient(120% 130% at 100% 0,rgba(226,190,125,.08),transparent 58%),var(--u2-panel);}",
        "#view-health .h2-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin:0 0 6px;}",
        "#view-health .h2-title{display:inline-block;font-family:var(--u2-sans);font-size:20px;font-weight:600;",
        "  line-height:1.3;letter-spacing:.01em;color:var(--u2-text);text-transform:none;}",
        "#view-health .h2-hub .h2-title{font-size:21px;}",
        "#view-health .h2-hub.u2-hub-clean{padding:16px 18px 18px;}",
        "#view-health .h2-hub.u2-hub-clean .h2-privacy{margin-top:2px;}",
        "#view-health .h2-sub{font-family:var(--u2-mono);font-size:9px;line-height:1.5;letter-spacing:.09em;",
        "  text-transform:uppercase;color:var(--u2-muted);text-align:right;max-width:48%;}",
        "#view-health .h2-privacy{font-family:var(--u2-sans);font-size:11.5px;line-height:1.55;color:var(--u2-muted);}",
        "#view-health .h2-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:16px;}",
        "#view-health .h2-tab{display:grid;grid-template-columns:22px minmax(0,1fr);grid-template-rows:auto auto;",
        "  align-items:center;column-gap:10px;row-gap:2px;min-height:66px;padding:12px;text-align:left;",
        "  background:var(--u2-panel-2);border:1px solid var(--u2-line);border-radius:12px;cursor:pointer;",
        "  transition:border-color .18s,background .18s;}",
        "#view-health .h2-tab svg{grid-row:1/3;grid-column:1;width:20px;height:20px;color:var(--u2-amber-dim);}",
        "#view-health .h2-tab-n{display:none;}",
        "#view-health .h2-tab-l{grid-column:2;font-family:var(--u2-sans);font-size:12px;font-weight:600;",
        "  line-height:1.3;letter-spacing:.01em;color:var(--u2-text);text-transform:none;}",
        "#view-health .h2-tab-d{grid-column:2;font-family:var(--u2-sans);font-size:10px;line-height:1.35;color:var(--u2-muted);}",
        "#view-health .h2-tab.on{border-color:rgba(226,190,125,.42);background:rgba(226,190,125,.08);}",
        "#view-health .h2-tab.on svg{color:var(--u2-amber);}",
        "#view-health .h2-hstats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:12px;}",
        "#view-health .h2-hd-num{padding:13px 12px;background:var(--u2-panel-2);border:1px solid var(--u2-line);border-radius:12px;}",
        "#view-health .h2-hd-num .v{font-family:var(--u2-mono);font-size:19px;font-weight:600;line-height:1.2;",
        "  color:var(--u2-amber-hi);letter-spacing:.01em;}",
        "#view-health .h2-hd-num .k{font-family:var(--u2-mono);font-size:9px;letter-spacing:.07em;",
        "  text-transform:uppercase;color:var(--u2-muted);margin-top:7px;}",
        "#view-health .h2-hd-num .s{font-family:var(--u2-sans);font-size:10px;line-height:1.35;color:rgba(139,133,122,.8);margin-top:2px;}",
        "#view-health .h2-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px;}",
        "#view-health .h2-fld{display:flex;flex-direction:column;gap:6px;margin:0;",
        "  font-family:var(--u2-mono);font-size:9px;line-height:1.4;letter-spacing:.08em;text-transform:uppercase;color:var(--u2-muted);}",
        "#view-health .h2-input{min-height:44px;font-size:14px;}",
        "#view-health .h2-micro{font-family:var(--u2-mono);font-size:9px;letter-spacing:.08em;",
        "  text-transform:uppercase;color:var(--u2-muted);margin:14px 0 8px;}",
        "#view-health .h2-groups{display:flex;flex-wrap:wrap;gap:8px;}",
        "#view-health .h2-grp{min-height:38px;padding:8px 14px;border-radius:999px;border:1px solid var(--u2-line);",
        "  background:transparent;color:var(--u2-muted);font-family:var(--u2-sans);font-size:11.5px;text-transform:none;cursor:pointer;}",
        "#view-health .h2-grp.on,.u2-root #view-health .h2-grp.active{border-color:rgba(226,190,125,.4);",
        "  background:rgba(226,190,125,.1);color:var(--u2-amber-hi);}",
        "#view-health .h2-btn{min-height:44px;border-radius:10px;font-family:var(--u2-sans);font-size:12.5px;",
        "  border:1px solid var(--u2-line-2);background:rgba(255,255,255,.02);color:var(--u2-text);text-transform:none;}",
        "#view-health .h2-btn-main{background:rgba(226,190,125,.14);border-color:rgba(226,190,125,.38);color:var(--u2-amber-hi);font-weight:600;}",
        "#view-health .h2-row{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;}",
        "#view-health .h2-row .h2-btn{flex:1 1 0;min-width:120px;}",
        "#view-health .h2-empty{min-height:0;}",
        "#view-health .cal-card.u2-quiet .cal-hist{display:none;}",
        "#view-health .cal-card.u2-quiet .cal-hint{margin-top:2px;}",
        "#view-health .h2-note{font-family:var(--u2-sans);font-size:11px;line-height:1.55;color:var(--u2-muted);}",
        "#view-health .h2-water{position:relative;height:8px;border-radius:99px;background:rgba(232,226,213,.08);overflow:hidden;margin:10px 0 4px;}",
        "#view-health .h2-water-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,var(--u2-amber-dim),var(--u2-amber));}",
        "#view-health .mood-card{padding:16px;margin:0 0 14px;background:var(--u2-panel);border:1px solid var(--u2-line);",
        "  border-radius:16px;font-family:var(--u2-sans);}",
        "#view-health .mood-head{font-family:var(--u2-mono);font-size:9px;letter-spacing:.08em;text-transform:uppercase;",
        "  color:rgba(236,231,220,.55);margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--u2-line);}",
        "#view-health .mood-big{display:flex;align-items:center;gap:10px;min-height:64px;padding:8px 12px;width:100%;",
        "  border:1px solid var(--u2-line);border-radius:12px;background:var(--u2-panel-2);color:var(--u2-text);",
        "  font-family:var(--u2-sans);font-size:14px;text-align:left;text-transform:none;cursor:pointer;}",
        "#view-health .mood-big-sub{font-family:var(--u2-sans);font-size:11px;line-height:1.5;color:var(--u2-muted);margin-top:8px;}",
        "#view-health .mood-scale{display:grid;grid-template-columns:repeat(10,1fr);gap:4px;margin:10px 0 4px;}",
        "#view-health .mood-scale-btn{min-height:38px;border:1px solid var(--u2-line);border-radius:9px;",
        "  background:var(--u2-panel-2);color:var(--u2-muted);font-family:var(--u2-mono);font-size:11px;cursor:pointer;}",
        "#view-health .mood-scale-btn.on{border-color:rgba(226,190,125,.45);background:rgba(226,190,125,.14);color:var(--u2-amber-hi);}",
        "#view-health .mood-scale-legend{font-family:var(--u2-mono);font-size:8.5px;letter-spacing:.04em;",
        "  color:rgba(139,133,122,.75);display:flex;justify-content:space-between;}",
        "#view-health .mood-field{display:flex;flex-direction:column;gap:6px;margin-top:12px;",
        "  font-family:var(--u2-mono);font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:var(--u2-muted);}",
        "#view-health .mood-save{min-height:44px;width:100%;margin-top:12px;border-radius:10px;",
        "  border:1px solid rgba(226,190,125,.35);background:rgba(226,190,125,.12);color:var(--u2-amber-hi);",
        "  font-family:var(--u2-sans);font-size:12.5px;font-weight:600;text-transform:none;cursor:pointer;}",
        "#view-health .mood-chart-empty{font-family:var(--u2-sans);font-size:12px;line-height:1.6;color:var(--u2-muted);",
        "  padding:18px;text-align:center;border:1px dashed var(--u2-line-2);border-radius:12px;}",

        "/* ---- courses ---- */",
        "#view-courses .course-card{overflow:hidden;margin:0 0 16px;background:var(--u2-panel);",
        "  border:1px solid var(--u2-line);border-radius:18px;box-shadow:0 10px 30px rgba(0,0,0,.35);",
        "  transition:border-color .18s var(--u2-ease);}",
        "#view-courses .course-card:hover{border-color:var(--u2-line-2);}",
        "#view-courses .course-img{height:112px;object-fit:cover;opacity:.92;border-bottom:1px solid var(--u2-line);",
        "  filter:sepia(.25) contrast(1.02) brightness(.84);}",
        "#view-courses .course-body{padding:16px;gap:11px;}",
        "#view-courses .course-body > div > div:first-child{font-family:var(--u2-mono)!important;font-size:9px!important;",
        "  letter-spacing:.07em!important;color:var(--u2-muted)!important;text-transform:uppercase;}",
        "#view-courses .course-title{gap:8px!important;font-family:var(--u2-sans)!important;font-size:17px!important;",
        "  font-weight:600!important;line-height:1.35!important;letter-spacing:.01em!important;color:var(--u2-text)!important;}",
        "#view-courses .course-title svg{width:17px;height:17px;color:var(--u2-amber-dim);}",
        "#view-courses .course-title + div{font-family:var(--u2-sans)!important;font-size:12.5px!important;",
        "  line-height:1.65!important;color:var(--u2-muted)!important;}",
        "#view-courses .course-mini-bar{position:relative;height:3px!important;margin-top:16px;border-radius:99px;",
        "  background:rgba(232,226,213,.09);overflow:visible;}",
        "#view-courses .course-mini-bar > i{height:3px;border-radius:99px;background:linear-gradient(90deg,var(--u2-amber-dim),var(--u2-amber));}",
        "#view-courses .course-mini-bar::after{content:attr(data-u2pct);position:absolute;right:0;top:-17px;",
        "  font-family:var(--u2-mono);font-size:9px;letter-spacing:.06em;color:var(--u2-muted);}",
        "#view-courses .course-mini-bar + div{margin-top:12px;font-family:var(--u2-mono);font-size:9.5px!important;",
        "  letter-spacing:.06em;color:var(--u2-muted)!important;text-transform:uppercase;}",
        "#view-courses .course-card .t-btn{width:100%;min-height:46px;font-size:12.5px;}",
        "#view-courses .course-card.is-done{border-color:rgba(127,174,135,.3);box-shadow:0 10px 30px rgba(0,0,0,.3);}",
        "#view-courses .course-card.is-done .course-title{color:var(--u2-ok)!important;}",

        "/* ---- arena ---- */",
        "#view-arena .ar-card{margin:0 0 14px;padding:16px;background:var(--u2-panel);border:1px solid var(--u2-line);",
        "  border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.28);}",
        "#view-arena .ar-sec-title{font-family:var(--u2-mono);font-size:9px;letter-spacing:.1em;text-transform:uppercase;",
        "  color:rgba(236,231,220,.55);margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--u2-line);}",
        "#view-arena .ar-offline{padding:20px 18px;text-align:center;border:1px solid rgba(226,190,125,.18);",
        "  border-radius:14px;background:radial-gradient(120% 130% at 50% 0,rgba(226,190,125,.07),transparent 70%),var(--u2-panel-2);}",
        "#view-arena .ar-offline .t{font-family:var(--u2-sans);font-size:15px;font-weight:600;line-height:1.4;",
        "  letter-spacing:.01em;color:var(--u2-amber-hi);text-transform:none;}",
        "#view-arena .ar-offline .d{font-family:var(--u2-sans);font-size:12px;line-height:1.6;color:var(--u2-muted);margin-top:6px;}",
        "#view-arena .ar-btn{display:inline-flex;align-items:center;justify-content:center;min-height:40px;",
        "  padding:9px 16px;border-radius:10px;border:1px solid var(--u2-line-2);background:rgba(255,255,255,.02);",
        "  color:var(--u2-text);font-family:var(--u2-sans);font-size:12px;text-transform:none;cursor:pointer;",
        "  transition:background .18s,border-color .18s;}",
        "#view-arena .ar-btn:hover{border-color:rgba(226,190,125,.34);background:rgba(226,190,125,.06);}",
        "#view-arena .ar-btn-main{background:rgba(226,190,125,.14);border-color:rgba(226,190,125,.38);color:var(--u2-amber-hi);font-weight:600;}",
        "#view-arena .ar-input,#view-arena .ar-select{min-height:42px;border-radius:10px;}",
        "#view-arena .ar-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;}",
        "#view-arena .ar-tab{min-height:34px;padding:6px 12px;border-radius:999px;border:1px solid var(--u2-line);",
        "  background:transparent;color:var(--u2-muted);font-family:var(--u2-sans);font-size:11.5px;text-transform:none;cursor:pointer;}",
        "#view-arena .ar-tab.on{border-color:rgba(226,190,125,.35);background:rgba(226,190,125,.1);color:var(--u2-amber-hi);}",
        "#view-arena .ar-lb-row{padding:11px 13px;border:1px solid var(--u2-line);border-radius:11px;",
        "  background:var(--u2-panel-2);margin-bottom:6px;font-family:var(--u2-sans);font-size:12px;}",
        "#view-arena .ar-lb-row.ar-me,#view-arena .ar-lb-row.selected{border-color:rgba(226,190,125,.32);background:rgba(226,190,125,.05);}",
        "#view-arena .ar-hint{font-family:var(--u2-sans);font-size:11px;line-height:1.55;color:var(--u2-muted);}",
        "#view-arena .ar-empty{min-height:0;}",
        "#view-arena .ar-empty-friendly{min-height:0;}",

        "/* ---- vocab ---- */",
        "#view-vocab .vx-wrap{display:flex;flex-direction:column;gap:14px;}",
        "#view-vocab .vx-head{padding:18px;border:1px solid var(--u2-line);border-radius:18px;",
        "  background:radial-gradient(120% 140% at 0 0,rgba(226,190,125,.07),transparent 62%),var(--u2-panel);}",
        "#view-vocab .vx-title{font-family:var(--u2-sans);font-size:22px;font-weight:600;line-height:1.25;",
        "  letter-spacing:.01em;color:var(--u2-text);text-transform:none;}",
        "#view-vocab .vx-sub{font-family:var(--u2-sans);font-size:12px;line-height:1.6;color:var(--u2-muted);margin-top:6px;}",
        "#view-vocab .vx-day{font-family:var(--u2-mono);font-size:9px;line-height:1.5;letter-spacing:.08em;text-transform:uppercase;",
        "  color:var(--u2-amber-dim);margin-top:8px;}",
        "#view-vocab .vx-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-bottom:2px;}",
        "#view-vocab .vx-tab{display:flex;flex-direction:column;align-items:center;gap:4px;min-height:56px;padding:10px 6px;",
        "  border:1px solid var(--u2-line);border-radius:11px;background:var(--u2-panel);color:var(--u2-muted);",
        "  font-family:var(--u2-sans);font-size:11px;text-transform:none;cursor:pointer;transition:border-color .18s,background .18s;}",
        "#view-vocab .vx-tab.on{border-color:rgba(226,190,125,.38);background:rgba(226,190,125,.09);color:var(--u2-amber-hi);}",
        "#view-vocab .vx-n{font-family:var(--u2-mono);font-size:9px;letter-spacing:.04em;color:var(--u2-muted);}",
        "#view-vocab .vx-card{padding:16px;background:var(--u2-panel);border:1px solid var(--u2-line);",
        "  border-radius:16px;margin:0;}",
        "#view-vocab .vx-lbl{font-family:var(--u2-mono);font-size:9px;letter-spacing:.09em;text-transform:uppercase;",
        "  color:var(--u2-muted);margin-bottom:10px;}",
        "#view-vocab .vx-item{padding:12px 2px;border-bottom:1px solid var(--u2-line);gap:12px;}",
        "#view-vocab .vx-word{font-family:var(--u2-sans);font-size:14px;font-weight:600;line-height:1.35;color:var(--u2-text);}",
        "#view-vocab .vx-mean{font-family:var(--u2-sans);font-size:12px;line-height:1.5;color:var(--u2-muted);}",
        "#view-vocab .vx-ex{font-family:var(--u2-sans);font-size:11px;line-height:1.5;color:rgba(139,133,122,.7);font-style:italic;}",
        "#view-vocab .vx-syn{font-family:var(--u2-mono);font-size:9.5px;color:rgba(139,133,122,.75);}",
        "#view-vocab .vx-lvl{font-family:var(--u2-mono);font-size:9px;letter-spacing:.06em;color:var(--u2-amber-dim);}",
        "#view-vocab .vx-btn{min-height:34px;padding:6px 13px;border-radius:999px;border:1px solid var(--u2-line-2);",
        "  background:transparent;color:var(--u2-text);font-family:var(--u2-sans);font-size:11px;text-transform:none;cursor:pointer;}",
        "#view-vocab .vx-btn.sm{min-height:30px;padding:4px 11px;font-size:10.5px;}",
        "#view-vocab .vx-flash{padding:20px;border:1px solid var(--u2-line);border-radius:14px;background:var(--u2-panel-2);}",
        "#view-vocab .vx-chips{display:flex;flex-wrap:wrap;gap:6px;}",

        "/* ---- coach ---- */",
        "#view-coach .c2-panel{display:flex;flex-direction:column;gap:14px;padding:0!important;border:0!important;",
        "  background:none!important;border-radius:0!important;}",
        "#view-coach #coach2-panel{border:0!important;background:none!important;padding:0!important;",
        "  border-radius:0!important;margin:0!important;}",
        "#view-coach .c2-head{padding:2px 2px 0;border:0!important;border-radius:0!important;",
        "  background:none!important;box-shadow:none!important;}",
        "#view-coach .c2-panel::before{display:none!important;}",
        "  background:radial-gradient(120% 140% at 0 0,rgba(226,190,125,.08),transparent 62%),var(--u2-panel);}",
        "#view-coach .c2-tag{font-family:var(--u2-mono);font-size:9px;letter-spacing:.11em;text-transform:uppercase;color:var(--u2-amber-dim);}",
        "#view-coach .c2-date{font-family:var(--u2-mono);font-size:10px;letter-spacing:.04em;color:var(--u2-muted);}",
        "#view-coach .c2-forecast{font-family:var(--u2-mono);font-size:10px;letter-spacing:.05em;color:var(--u2-amber);}",
        "#view-coach .c2-card{padding:16px;background:var(--u2-panel);border:1px solid var(--u2-line);",
        "  border-radius:16px;margin:0;box-shadow:0 10px 30px rgba(0,0,0,.24);}",
        "#view-coach .c2-sec-h{font-family:var(--u2-mono);font-size:9px;letter-spacing:.09em;text-transform:uppercase;",
        "  color:rgba(236,231,220,.55);margin:0 0 12px;padding-bottom:10px;border-bottom:1px solid var(--u2-line);}",
        "#view-coach .c2-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:4px;}",
        "#view-coach .c2-tab{display:grid;grid-template-columns:20px minmax(0,1fr);grid-template-rows:auto auto;",
        "  align-items:center;column-gap:10px;row-gap:2px;min-height:60px;padding:11px;text-align:left;",
        "  border:1px solid var(--u2-line);border-radius:12px;background:var(--u2-panel-2);cursor:pointer;}",
        "#view-coach .c2-tab svg{grid-row:1/3;grid-column:1;width:18px;height:18px;color:var(--u2-amber-dim);}",
        "#view-coach .c2-tab-n{display:none;}",
        "#view-coach .c2-tab-l{grid-column:2;font-family:var(--u2-sans);font-size:11.5px;font-weight:600;",
        "  line-height:1.3;color:var(--u2-text);text-transform:none;}",
        "#view-coach .c2-tab-d{grid-column:2;font-family:var(--u2-sans);font-size:9.5px;line-height:1.35;color:var(--u2-muted);}",
        "#view-coach .c2-tab.on{border-color:rgba(226,190,125,.4);background:rgba(226,190,125,.08);}",
        "#view-coach .c2-k{font-family:var(--u2-mono);font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:var(--u2-muted);}",
        "#view-coach .c2-big{font-family:var(--u2-mono);font-size:34px;font-weight:600;line-height:1.1;",
        "  color:var(--u2-amber-hi);letter-spacing:.01em;}",
        "#view-coach .c2-sub{font-family:var(--u2-sans);font-size:11.5px;line-height:1.5;color:var(--u2-muted);}",
        "#view-coach .c2-progress{height:5px;border-radius:99px;background:var(--u2-line);overflow:hidden;margin-top:10px;}",
        "#view-coach .c2-progress > i{display:block;height:5px;min-width:6px;border-radius:99px;",
        "  background:linear-gradient(90deg,var(--u2-amber-dim),var(--u2-amber));}",
        "#view-coach .c2-block{margin:0 0 10px;padding:14px;border:1px solid var(--u2-line);border-radius:12px;",
        "  background:var(--u2-panel-2);}",
        "#view-coach .c2-time{font-family:var(--u2-mono);font-size:10px;letter-spacing:.04em;color:var(--u2-amber-dim);}",
        "#view-coach .c2-title{font-family:var(--u2-sans);font-size:13.5px;font-weight:600;line-height:1.45;color:var(--u2-text);}",
        "#view-coach .c2-meta{font-family:var(--u2-mono);font-size:9px;letter-spacing:.05em;color:var(--u2-muted);text-transform:uppercase;}",
        "#view-coach .c2-detail{font-family:var(--u2-sans);font-size:12px;line-height:1.6;color:var(--u2-muted);margin-top:8px;}",
        "#view-coach .c2-check{width:26px;height:26px;border-radius:8px;border:1px solid var(--u2-line-2);background:transparent;flex:0 0 26px;}",
        "#view-coach .c2-mini{min-height:34px;padding:6px 12px;border-radius:8px;font-family:var(--u2-sans);",
        "  font-size:11px;text-transform:none;border:1px solid var(--u2-line-2);background:transparent;color:var(--u2-muted);cursor:pointer;}",
        "#view-coach .c2-mini:hover{border-color:rgba(226,190,125,.35);color:var(--u2-amber-hi);}",
        "#view-coach .c2-wide{width:100%;min-height:42px;border-radius:10px;font-family:var(--u2-sans);font-size:12px;",
        "  border:1px solid var(--u2-line-2);background:rgba(255,255,255,.02);color:var(--u2-text);text-transform:none;cursor:pointer;}",
        "#view-coach .c2-adv-item{padding:12px 0;border-bottom:1px solid var(--u2-line);}",
        "#view-coach .c2-adv-t{font-family:var(--u2-sans);font-size:12.5px;font-weight:600;line-height:1.5;color:var(--u2-text);}",
        "#view-coach .c2-adv-a{font-family:var(--u2-sans);font-size:12px;line-height:1.6;color:var(--u2-muted);margin-top:4px;}",
        "#view-coach .c2-focus{padding:14px;border:1px solid rgba(226,190,125,.2);border-radius:12px;",
        "  background:rgba(226,190,125,.04);}",
        "#view-coach .c2-focus-k{font-family:var(--u2-mono);font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:var(--u2-amber-dim);}",
        "#view-coach .c2-focus-v{font-family:var(--u2-sans);font-size:14px;font-weight:600;line-height:1.45;color:var(--u2-text);margin-top:4px;}",

        "/* ---- records ---- */",
        "#view-records #records-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:12px 0 0;}",
        "#view-records .rec-card{margin:0;padding:14px;background:var(--u2-panel);border:1px solid var(--u2-line);",
        "  border-radius:14px;transition:border-color .18s var(--u2-ease);}",
        "#view-records .rec-card:hover{border-color:var(--u2-line-2);}",
        "#view-records .rec-name{font-family:var(--u2-sans);font-size:12px;font-weight:600;line-height:1.35;",
        "  letter-spacing:.01em;color:var(--u2-text);text-transform:none;}",
        "#view-records .rec-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;}",
        "#view-records .rec-badge{font-family:var(--u2-mono);font-size:9px;color:var(--u2-muted);}",
        "#view-records .rec-value{margin-top:10px;font-family:var(--u2-mono);font-size:18px;font-weight:600;",
        "  line-height:1.2;color:var(--u2-amber-hi);}",
        "#view-records .rec-empty{display:inline-flex;align-items:center;padding:3px 9px;border-radius:999px;",
        "  border:1px solid var(--u2-line);background:rgba(255,255,255,.025);",
        "  font-family:var(--u2-sans);font-size:9.5px;line-height:1;color:var(--u2-muted);text-transform:none;}",
        "#view-records .rec-bars{margin-top:8px;}",
        "#view-records .rec-bar{height:2px;border-radius:2px;background:rgba(232,226,213,.12);}",
        "#view-records .rec-desc{margin-top:8px;font-family:var(--u2-sans);font-size:10px;line-height:1.45;color:var(--u2-muted);}",
        "#view-records .rec-input-label{font-family:var(--u2-mono);font-size:9px;letter-spacing:.07em;text-transform:uppercase;color:var(--u2-muted);}",
        "#view-records .rec-input-row{display:flex;gap:8px;align-items:flex-end;margin-top:10px;}",

        "/* ---- goals / diary / habits (views may появиться позже) ---- */",
        "#view-goals .goals-title,#view-diary .d-title,#view-habits .hb-title{font-family:var(--u2-sans)!important;",
        "  font-size:15px!important;font-weight:600!important;line-height:1.4!important;letter-spacing:.01em!important;",
        "  color:var(--u2-text)!important;text-transform:none!important;}",
        "#view-goals .goals-sub,#view-diary .d-hint,#view-habits .hb-hint{font-family:var(--u2-sans);font-size:11px;",
        "  line-height:1.55;color:var(--u2-muted);}",
        "#view-goals .goals-block,#view-habits .hb-card{padding:14px;background:var(--u2-panel);",
        "  border:1px solid var(--u2-line);border-radius:14px;margin-bottom:10px;}",
        "#view-goals .goals-empty,#view-diary .d-empty,#view-habits .hb-empty{min-height:0;}",
        "#view-diary .d-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:14px;}",
        "#view-diary .d-stat{display:flex;align-items:center;gap:11px;padding:13px;border:1px solid var(--u2-line);border-radius:14px;background:linear-gradient(150deg,rgba(226,190,125,.06),transparent 62%),var(--u2-panel-2);}",
        "#view-diary .d-stat-ic{display:flex;align-items:center;justify-content:center;width:38px;height:38px;flex:0 0 38px;border-radius:12px;border:1px solid rgba(226,190,125,.24);background:rgba(226,190,125,.08);color:var(--u2-amber);}",
        "#view-diary .d-ic{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;flex:0 0 auto;}",
        "#view-diary .d-stat-body{min-width:0;}",
        "#view-diary .d-field-label{display:flex;align-items:center;gap:6px;font-family:var(--u2-mono);font-size:9px;letter-spacing:.06em;text-transform:uppercase;color:var(--u2-muted);margin-top:12px;}",
        "#view-diary .d-field-label .d-ic{width:14px;height:14px;color:var(--u2-amber);}",
        "#view-diary .d-search-wrap{position:relative;margin-bottom:10px;}",
        "#view-diary .d-search-wrap>.d-ic{position:absolute;left:12px;top:50%;transform:translateY(-50%);width:16px;height:16px;color:var(--u2-muted);pointer-events:none;z-index:1;}",
        "#view-diary .d-search-wrap .d-search{padding-left:36px;margin-bottom:0;}",
        "#view-diary .d-entry{border-radius:14px;padding:13px 14px;background:linear-gradient(155deg,rgba(226,190,125,.04),transparent 60%),var(--u2-panel-2);}",
        "#view-diary .d-entry-head svg{vertical-align:middle;}",
        "#view-diary .d-stat .l{font-family:var(--u2-mono);font-size:9px;letter-spacing:.07em;text-transform:uppercase;color:var(--u2-muted);}",
         "#view-diary .d-stat .v{font-family:var(--u2-mono);font-size:20px;font-weight:600;color:var(--u2-amber-hi);margin-top:4px;}",
         "#view-diary .d-stat{box-shadow:0 8px 22px rgba(0,0,0,.18);}",
         "#view-diary .d-entry-text{font-family:var(--u2-sans);font-size:12px;line-height:1.6;}",
         "#view-diary .d-entry-date{font-family:var(--u2-sans);font-size:11px;letter-spacing:.02em;text-transform:none;}",
         "#view-diary .d-tag{border-radius:999px;padding:3px 8px;font-family:var(--u2-sans);font-size:9px;text-transform:none;}",
         "#view-diary .d-actions{gap:8px;}",

        "/* ---- profile ---- */",
        "#view-profile .u2-prof-hero{padding:18px;background:radial-gradient(120% 140% at 0 0,rgba(226,190,125,.08),transparent 62%),var(--u2-panel);}",
        "#view-profile .u2-prof-id{display:flex;align-items:center;gap:14px;}",
         "#view-profile .u2-prof-ava{width:68px;height:68px;flex:0 0 68px;border-radius:14px;object-fit:cover;",
         "#view-profile .u2-reward-box{margin-top:14px;padding:12px;border:1px solid var(--u2-line);border-radius:14px;background:rgba(226,190,125,.05);font:12px/1.45 var(--u2-sans);color:var(--u2-muted)}#view-profile .u2-reward-title{font:600 11px/1.2 var(--u2-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--u2-amber)}#view-profile .u2-reward-list{display:flex;flex-wrap:wrap;gap:7px;margin-top:9px}#view-profile .u2-reward-btn{min-height:34px;padding:6px 9px;border:1px solid var(--u2-line-2);border-radius:9px;background:transparent;color:var(--u2-text);font:11px var(--u2-sans);cursor:pointer}#view-profile .u2-reward-btn.is-active{border-color:var(--u2-amber);color:var(--u2-amber-hi);background:rgba(226,190,125,.1)}#view-profile .u2-fox-avatar{display:block;width:68px;height:68px;padding:7px;border-radius:14px;background:linear-gradient(145deg,#201b31,#6f4a89);box-sizing:border-box}.u2-fox-avatar svg{width:100%;height:100%}",
        "  border:1px solid rgba(226,190,125,.35)!important;filter:sepia(.3) contrast(1.05) brightness(.9);}",
        "#view-profile #prof-name{font-family:var(--u2-sans)!important;font-size:19px!important;font-weight:600!important;",
        "  line-height:1.3!important;letter-spacing:.01em!important;color:var(--u2-text)!important;text-transform:none!important;}",
        "#view-profile #prof-archetype{font-family:var(--u2-sans)!important;font-size:11.5px!important;line-height:1.5!important;",
        "  color:var(--u2-muted)!important;margin-top:3px!important;text-transform:none!important;}",
        "#view-profile #sub-badge{display:inline-flex;align-items:center;padding:4px 9px;border-radius:999px;",
        "  border:1px solid var(--u2-line);background:rgba(255,255,255,.025);font-family:var(--u2-sans);",
        "  font-size:9px;letter-spacing:.04em;color:var(--u2-muted)!important;text-transform:none;}",
        "#view-profile #sub-body{font-family:var(--u2-sans);font-size:11.5px;line-height:1.55;color:var(--u2-muted);}",
         "#view-profile #skills-list{font-family:var(--u2-sans);font-size:11.5px;line-height:1.6;color:var(--u2-muted);}",
         "#view-profile .u2-prof-hero{box-shadow:0 12px 34px rgba(0,0,0,.3);}",
         "#view-profile .u2-prof-id > div:last-child{min-width:0;}",
         "#view-profile .u2-prof-id #prof-name{overflow-wrap:anywhere;}",
         "#view-profile .u2-prof-hero .t-btn{min-height:44px;margin-top:4px;}",
        "#view-profile .u2-profile-foot{position:relative;margin:6px 0 24px;height:170px;border-radius:18px;overflow:hidden;",
        "  border:1px solid var(--u2-line);background:",
        "  radial-gradient(80% 120% at 50% 120%,rgba(226,190,125,.12),transparent 70%),",
        "  radial-gradient(60% 90% at 85% -10%,rgba(226,190,125,.06),transparent 60%),",
        "  linear-gradient(180deg,#101116,#0b0c0f);}",
        "#view-profile .u2-profile-foot .orn{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;",
        "  color:rgba(226,190,125,.28);}",
        "#view-profile .u2-profile-foot .orn svg{width:min(230px,60%);height:auto;}",
         "#view-profile .u2-profile-foot .cap{position:absolute;left:0;right:0;bottom:14px;text-align:center;",
         "  font-family:var(--u2-mono);font-size:9px;letter-spacing:.18em;text-transform:uppercase;color:rgba(139,133,122,.6);}",
         "@media (max-width:520px){#view-profile .u2-prof-hero{padding:15px;}#view-profile .u2-prof-id{gap:11px;}#view-profile .u2-prof-ava{width:58px;height:58px;flex-basis:58px;border-radius:13px;}#view-profile #prof-name{font-size:17px!important;}#view-profile .u2-profile-foot{height:140px;}}",

        "/* ---- motion ---- */",
        "@keyframes u2In{from{opacity:0;transform:translateY(8px);}to{opacity:1;transform:translateY(0);}}",
        ".u2-root.view.active{animation:u2In .28s var(--u2-ease) both;}",
        ".u2-root .u2-anim{animation:u2In .26s var(--u2-ease) both;}",
        "@media (prefers-reduced-motion:reduce){",
        "  .u2-root.view.active,.u2-root .u2-anim{animation:none!important;}",
        "  .u2-root *{transition-duration:0s!important;animation-duration:0s!important;}",
        "}",

        "/* ---- narrow screens ---- */",
        "@media (max-width:379px){",
        "  #view-records #records-grid{grid-template-columns:1fr;}",
        "  #view-finance .fin-tiles{grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:6px;}",
        "  #view-finance .fin-tile{min-height:0!important;padding:12px 8px!important;}",
        "  #view-finance .fin-tile .k{font-size:8px!important;letter-spacing:.03em!important;}",
        "  #view-finance .fin-tile .v{font-size:19px!important;}",
        "  #view-finance .fin-tile .s{font-size:9px!important;}",
        "  #view-finance .fin-tile .ic{display:none;}",
        "  #view-finance .fin-tabs{gap:4px!important;}",
        "  #view-finance .fin-tab{font-size:8px!important;letter-spacing:.02em!important;padding:6px 2px!important;}",
        "  #view-reports .rp-kpis{grid-template-columns:1fr 1fr;}",
        "  #view-health .h2-hstats{grid-template-columns:1fr 1fr;}",
        "  #view-health .h2-tab{grid-template-columns:20px minmax(0,1fr);min-height:58px;padding:10px;column-gap:8px;}",
        "  #view-health .h2-tab-l{font-size:12px!important;}",
        "  #view-health .h2-tab-d{display:none!important;}",
        "  #view-vocab .vx-tabs{grid-template-columns:repeat(2,minmax(0,1fr));}",
        "}",
        "@media (min-width:380px){",
        "  #view-reports .u2-kpi-grid{grid-template-columns:repeat(3,minmax(0,1fr));}",
        "  #view-reports .u2-kpi{padding:12px 12px 11px;min-height:74px;}",
        "  #view-reports .u2-kpi-k{font-size:8.5px!important;letter-spacing:.04em!important;}",
        "}",
        "/* нечётный последний показатель — широкой строкой, без осиротевшей плитки */",
        "#view-health .h2-hstats > .h2-hd-num:last-child:nth-child(3n+1){",
        "  grid-column:1/-1;display:flex;align-items:baseline;gap:8px;justify-content:flex-start;",
        "  text-align:left;min-height:0;padding:11px 14px;}",
        "#view-health .h2-hstats > .h2-hd-num:last-child:nth-child(3n+1) .v{order:1;}",
        "#view-health .h2-hstats > .h2-hd-num:last-child:nth-child(3n+1) .k{order:2;margin-top:0!important;}",
        "#view-health .h2-hstats > .h2-hd-num:last-child:nth-child(3n+1) .s{order:3;margin-top:0!important;margin-left:auto;}",
        "}"
    ].join("\n");

    function injectCSS() {
        if (document.getElementById("u2-screens-css")) return;
        var st = document.createElement("style");
        st.id = "u2-screens-css";
        st.textContent = CSS;
        document.body.appendChild(st);
    }

    /* ------------------------------------------------------------ helpers -- */

    function qs(root, sel) { return root ? root.querySelector(sel) : null; }
    function qsa(root, sel) {
        if (!root) return [];
        return Array.prototype.slice.call(root.querySelectorAll(sel));
    }
    function esc(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    function isUpperRu(t) {
        if (!t || t.length > 60) return false;
        if (/[A-Za-z]/.test(t)) return false;
        if (!/[А-ЯЁ]/.test(t)) return false;
        if (/[а-яё]/.test(t)) return false;
        return t === t.toUpperCase();
    }

    function sentenceCase(t) {
        var s = t.toLowerCase().replace(/\s+/g, " ").trim();
        var m = s.match(/[а-яё0-9]/);
        if (!m) return t;
        var i = s.indexOf(m[0]);
        return s.slice(0, i) + s.charAt(i).toUpperCase() + s.slice(i + 1);
    }

    /* Меняем регистр только у чисто кириллических капсовых подписей.
       Латиница (PDF, XP, S.O.) не трогается. Смысл и data-тексты сохраняются. */
    function refine(el) {
        if (!el || el.nodeType !== 1) return;
        if (el.closest && el.closest("input,textarea,select,[contenteditable='true']")) return;
        var txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (!txt || !isUpperRu(txt)) {
            /* Текст уже в обычном регистре. Снимаем только наш класс —
               и то лишь если он не изменит уже нормальный текст. */
            if (el.classList && el.classList.contains("u2-sc")) el.classList.remove("u2-sc");
            return;
        }
        var kids = el.childNodes;
        if (kids.length === 1 && kids[0].nodeType === 3) {
            /* Чистый текстовый узел: нормализуем один раз в данных, чтобы
               текст не зависел от каскада и не «мигал» при перерисовке.
               data-u2t больше не блокирует повторную обработку: если модуль
               перерисовал подпись капсом заново, её снова приведём к норме. */
            var fixed = sentenceCase(txt);
            if (kids[0].data !== fixed) kids[0].data = fixed;
            if (el.classList && el.classList.contains("u2-sc")) el.classList.remove("u2-sc");
            if (el.getAttribute("data-u2t") !== "1") el.setAttribute("data-u2t", "1");
        } else {
            /* Смешанные дети (иконка + текст): текст не трогаем, работает
               CSS-класс .u2-sc. Его правило помечено !important, чтобы
               собственные text-transform:uppercase модулей не показывали
               ту же подпись капсом в обход нормализации. */
            if (el.getAttribute("data-u2t") !== "1") el.setAttribute("data-u2t", "1");
            if (el.classList && !el.classList.contains("u2-sc")) el.classList.add("u2-sc");
        }
    }

    var SC_SELECTORS = [
        ".t-btn", ".rp-brand", ".rp-pdf", ".rp-sw",
        ".fin-head-k span", ".fin-tab", ".fin-btn", ".fin-addbig", ".fin-more",
        ".h2-title", ".h2-tab-l", ".h2-grp", ".h2-btn",
        ".en-h", ".en-btn",
        ".c2-tag", ".c2-tab-l", ".c2-wide", ".c2-mini",
        ".ar-btn", ".ar-offline .t", ".ar-tab",
        ".rec-name", ".vx-btn", ".goals-title", ".goals-head-main",
        ".d-title", ".hb-title"
    ].join(",");

    function refineAll(view) {
        qsa(view, SC_SELECTORS).forEach(refine);
    }

    /* Убираем декоративные буллеты (■ ◆ ● ◑ …) в начале служебных строк,
       чтобы не читалось как терминальная разметка. Смысл текста не меняется. */
    var GLYPH_RE = /^([\s\u00a0]*)[\u25A0\u25A1\u25AA\u25AB\u25C6\u25C7\u25CF\u25CB\u25C9\u25CE\u2022\u25E6\u2023\u2043\u25C8\u25D0\u25D1\u25D2\u25D3]+\s*(?=[A-Za-zА-Яа-яЁё0-9])/;
    function stripGlyphs(view) {
        if (!view || !document.createTreeWalker) return;
        var walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT, null, false);
        var node;
        while ((node = walker.nextNode())) {
            var val = node.nodeValue;
            if (val && GLYPH_RE.test(val)) node.nodeValue = val.replace(GLYPH_RE, "$1");
        }
    }

    /* --------------------------------------------------------- SVG art -- */

    var ART = {
        reports:
            '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M8 38V10"/><path d="M8 38h32"/>' +
            '<rect x="14" y="24" width="5" height="10" rx="1"/>' +
            '<rect x="23" y="18" width="5" height="16" rx="1"/>' +
            '<rect x="32" y="27" width="5" height="7" rx="1"/>' +
            '<path d="M8 15c6 0 8-5 14-5s8 4 13 2" stroke-dasharray="2 3" opacity=".6"/></svg>',
        finance:
            '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' +
            '<rect x="7" y="13" width="34" height="24" rx="4"/>' +
            '<path d="M7 20h34"/><path d="M13 30h8"/>' +
            '<circle cx="34" cy="30" r="2.4"/></svg>',
        health:
            '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M24 40S9 31 9 20a8 8 0 0 1 15-4 8 8 0 0 1 15 4c0 11-15 20-15 20Z"/>' +
            '<path d="M16 25h5l2.5-4 3 7 2.5-3h5" opacity=".7"/></svg>',
        arena:
            '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' +
            '<circle cx="16" cy="18" r="7"/><circle cx="32" cy="18" r="7"/>' +
            '<path d="M6 38c1-6 5-9 10-9s9 3 10 9"/><path d="M26 38c1-6 5-9 10-9s8 3 9 9"/>' +
            '<path d="M24 24v.01" opacity=".6"/></svg>',
        goals:
            '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' +
            '<circle cx="24" cy="24" r="15"/><circle cx="24" cy="24" r="8" opacity=".7"/>' +
            '<circle cx="24" cy="24" r="1.6" fill="currentColor" stroke="none"/>' +
            '<path d="M24 4v6M24 38v6M4 24h6M38 24h6" opacity=".5"/></svg>',
        diary:
            '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M12 7h20a3 3 0 0 1 3 3v28a3 3 0 0 1-3 3H12z"/>' +
            '<path d="M12 7v34"/><path d="M18 17h11M18 23h11M18 29h7" opacity=".7"/>' +
            '<path d="M32 14l5-5 3 3-5 5" opacity=".5"/></svg>',
        habits:
            '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' +
            '<circle cx="24" cy="24" r="13"/><path d="M24 11a13 13 0 0 1 0 26" opacity=".45"/>' +
            '<circle cx="24" cy="11" r="2"/><circle cx="35" cy="31" r="2"/><circle cx="13" cy="31" r="2"/></svg>',
        generic:
            '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' +
            '<circle cx="24" cy="24" r="15" stroke-dasharray="3 4" opacity=".8"/>' +
            '<circle cx="24" cy="24" r="6"/><path d="M24 3v6M24 39v6M3 24h6M39 24h6" opacity=".5"/></svg>'
    };

    function addArt(box, kind) {
        if (!box || box.getAttribute("data-u2art") === "1") return;
        if (!box.textContent || !box.textContent.trim()) return;
        box.setAttribute("data-u2art", "1");
        box.classList.add("u2-empty");
        box.insertAdjacentHTML("afterbegin",
            '<div class="u2-empty-art" aria-hidden="true">' + (ART[kind] || ART.generic) + "</div>");
    }

    /* ------------------------------------------------------ reports -- */

    function enhanceReports(view) {
        var table = qs(view, ".rp-table");
        if (table && !table.getAttribute("data-u2kpi")) {
            table.setAttribute("data-u2kpi", "1");
            var grid = document.createElement("div");
            grid.className = "u2-kpi-grid";
            var rows = qsa(table, "tbody tr");
            for (var i = 0; i < rows.length; i++) {
                var cells = rows[i].children;
                var key = cells[0] ? cells[0].textContent.replace(/\s+/g, " ").trim() : "";
                var cur = cells[1] ? cells[1].textContent.replace(/\s+/g, " ").trim() : "";
                var prev = cells[2] ? cells[2].textContent.replace(/\s+/g, " ").trim() : "";
                var delta = cells[3] ? cells[3].textContent.replace(/\s+/g, " ").trim() : "";
                var na = /^нет$/i.test(cur) || !cur;
                var note = "";
                if (!na) {
                    if (prev && !/^нет$/i.test(prev)) note = "было " + prev;
                    else note = "новое за период";
                    if (delta && !/^(нет|—|–|-)$/i.test(delta)) note += " · " + delta;
                }

                var card = document.createElement("div");
                card.className = "u2-kpi" + (na ? " is-na" : "");
                card.innerHTML =
                    '<div class="u2-kpi-k">' + esc(key) + "</div>" +
                    '<div class="u2-kpi-v">' + (na ? '<span class="u2-na">нет данных</span>' : esc(cur)) + "</div>" +
                    (note ? '<div class="u2-kpi-n">' + esc(note) + "</div>" : "");
                grid.appendChild(card);
            }
            if (grid.children.length && table.parentNode) {
                table.parentNode.insertBefore(grid, table.nextSibling);
                table.classList.add("u2-hide");
            }
        }
        qsa(view, ".rp-empty").forEach(function (b) { addArt(b, "reports"); });
    }

    /* ------------------------------------------------------ finance -- */

    function enhanceFinance(view) {
        qsa(view, ".fin-empty").forEach(function (b) { addArt(b, "finance"); });
        var head = qs(view, ".fin-head");
        if (head && qs(head, ".fin-head-k")) head.classList.add("u2-head-clean");
        qsa(view, ".fin-tile").forEach(function (tile) {
            var v = qs(tile, ".v");
            if (v && /^нет$/i.test((v.textContent || "").trim().replace(/\./g, ""))) {
                if (!qs(v, ".u2-na")) v.innerHTML = '<span class="u2-na">нет данных</span>';
            }
        });
    }

    /* ------------------------------------------------------- health -- */

    function enhanceHealth(view) {
        var hub = qs(view, ".h2-hub");
        if (hub) hub.classList.add("u2-hub-clean");
        qsa(view, ".h2-empty").forEach(function (b) { addArt(b, "health"); });
        qsa(view, ".h2-hd-num .v").forEach(function (v) {
            if (/^нет$/i.test((v.textContent || "").trim())) {
                if (!qs(v, ".u2-na")) v.innerHTML = '<span class="u2-na">нет</span>';
            }
        });
    }

    /* -------------------------------------------------------- energy -- */

    function enhanceEnergy(view) {
        qsa(view, ".en-card svg text").forEach(function (t) {
            var s = (t.textContent || "").trim();
            if (/^пусто$/i.test(s)) t.setAttribute("fill", "rgba(236,231,220,.32)");
        });
        /* пустой график: вместо большой мёртвой области — тонкая иллюстрация + строка */
        qsa(view, ".en-card").forEach(function (card) {
            var h = qs(card, ".en-h");
            var head = h ? (h.textContent || "") : "";
            var isLine = /линия/i.test(head);
            var isBars = /карта суток/i.test(head);
            if (!isLine && !isBars) return;
            if (qs(card, ".u2-chart-empty")) return;
            if (isLine && qs(card, ".en-line")) return;
            if (isBars) {
                var hasData = qsa(card, "rect.en-bar").some(function (r) {
                    return parseFloat(r.getAttribute("height")) > 3;
                });
                if (hasData) return;
            }
            var svg = qs(card, "svg");
            if (svg) svg.classList.add("u2-hide");
            var legend = qs(card, ".en-legend");
            var box = document.createElement("div");
            box.className = "u2-chart-empty";
            box.innerHTML = '<div class="u2-empty-art" aria-hidden="true">' + ART.generic + "</div>" +
                '<div class="t">' + (isLine
                    ? "Пока пусто — отметь энергию, и здесь появится линия дня."
                    : "Пока нет записей по часам — карта суток соберётся из отметок.") + "</div>";
            if (legend && legend.parentNode) legend.parentNode.insertBefore(box, legend);
            else card.appendChild(box);
        });
    }

    /* ------------------------------------------------------- courses -- */

    function enhanceCourses(view) {
        qsa(view, ".course-mini-bar").forEach(function (bar) {
            var fill = qs(bar, "i");
            var pct = 0;
            if (fill && fill.style && fill.style.width) {
                pct = parseFloat(fill.style.width);
                if (isNaN(pct)) pct = 0;
            }
            if (!fill || !fill.style.width) {
                var w = (fill && fill.getAttribute("style")) || "";
                var m = w.match(/width:\s*([\d.]+)%/);
                if (m) pct = parseFloat(m[1]);
            }
            bar.setAttribute("data-u2pct", Math.max(0, Math.min(100, Math.round(pct))) + "%");
        });
    }

    /* --------------------------------------------------------- arena -- */

    function enhanceArena(view) {
        qsa(view, ".ar-empty,.ar-empty-friendly").forEach(function (b) { addArt(b, "arena"); });
        qsa(view, ".ar-offline .t").forEach(refine);
    }

    /* --------------------------------------------------------- coach -- */

    function enhanceCoach(view) {
        /* классы уже описаны в CSS; здесь только мягкие пустые состояния */
        qsa(view, ".c2-empty").forEach(function (b) { addArt(b, "generic"); });

        /* Пустой слот заданий: одна спокойная строка вместо «мёртвой» карточки. */
        qsa(view, '[data-c2tab-slot="quests"],[data-c2tab-panel="quest-list"]').forEach(function (slot) {
            if (slot.children.length) return;
            var hint = document.createElement("div");
            hint.className = "u2-empty-line";
            hint.textContent = "На сегодня заданий нет — загляни позже.";
            slot.appendChild(hint);
        });
    }

    /* --------------------------------------------------------- records -- */

    function enhanceRecords(view) {
        qsa(view, ".rec-card").forEach(function (card) {
            var empty = qs(card, ".rec-empty");
            if (empty && /^нет данных$/i.test((empty.textContent || "").trim())) {
                empty.textContent = "нет данных";
            }
        });
    }

    /* --------------------------------------------------------- profile -- */

    function enhanceProfile(view) {
        if (view.querySelector(".sp[data-sp-root]")) return;
        var panels = qsa(view, ".t-panel");
        if (panels.length) {
            var hero = panels[0];
            hero.classList.add("u2-prof-hero");
            var idRow = hero.firstElementChild;
            if (idRow && !idRow.classList.contains("micro-row")) {
                idRow.classList.add("u2-prof-id");
                var img = qs(idRow, "img");
                if (img) img.classList.add("u2-prof-ava");
            }
        }
        var badge = qs(view, "#sub-badge");
        if (badge && !badge.getAttribute("data-u2b")) badge.setAttribute("data-u2b", "1");

        /* Streak gifts: earned cosmetics are local, selectable, and survive reloads. */
        var st = window.state && typeof window.state === "object" ? window.state : {};
        var sr = st.home && st.home.streak_rewards;
        var unlocked = sr && Array.isArray(sr.unlocked) ? sr.unlocked : [];
        var gifts = [{ id: "fox", day: 7, label: "Лиса · 7 дней" }, { id: "frame", day: 14, label: "Рамка · 14 дней" }, { id: "aura", day: 30, label: "Аура · 30 дней" }];
        var rewardBox = qs(view, ".u2-reward-box");
        if (!rewardBox) {
            rewardBox = document.createElement("div"); rewardBox.className = "u2-reward-box";
            rewardBox.innerHTML = '<div class="u2-reward-title">ПОДАРКИ ЗА СЕРИЮ</div><div class="u2-reward-list"></div>';
            var heroPanel = panels && panels[0]; if (heroPanel) heroPanel.appendChild(rewardBox);
        }
        var list = qs(rewardBox, ".u2-reward-list");
        if (list) {
            list.innerHTML = "";
            gifts.forEach(function (gift) {
                var b = document.createElement("button"); b.type = "button"; b.className = "u2-reward-btn";
                var earned = unlocked.indexOf(gift.day) >= 0; b.disabled = !earned;
                b.textContent = earned ? "✓ " + gift.label : "🔒 " + gift.label;
                if (!earned) b.title = "Продолжай серию ещё " + gift.day + " дней";
                if (st.profile && st.profile.cosmetic === gift.id) b.classList.add("is-active");
                b.addEventListener("click", function () {
                    if (!earned) return;
                    st.profile = st.profile && typeof st.profile === "object" ? st.profile : {};
                    st.profile.cosmetic = gift.id;
                    st.profile.avatarId = gift.id === "fox" ? "streak-fox" : (st.profile.avatarId || "ember");
                    try { if (typeof window.saveState === "function") window.saveState(); } catch (e) {}
                    enhanceProfile(view);
                });
                list.appendChild(b);
            });
        }
        var avatarHost = qs(view, "#prof-avatar");
        if (avatarHost && st.profile && st.profile.cosmetic === "fox" && unlocked.indexOf(7) >= 0) {
            avatarHost.innerHTML = '<span class="u2-fox-avatar" aria-label="Лиса-спутник"><svg viewBox="0 0 48 48" fill="none"><path d="M10 19 9 7l10 7c3-1 7-1 10 0l10-7-1 12c2 3 2 8 0 12-3 7-9 10-15 10S11 38 8 31c-2-4-2-9 2-12Z" fill="#d86b43" stroke="#f7e3b6" stroke-width="1.5"/><path d="M17 25h.5M31 25h.5" stroke="#352719" stroke-width="3" stroke-linecap="round"/><path d="M21 31c2 2 4 2 6 0" stroke="#6b4524" stroke-width="1.5" stroke-linecap="round"/></svg></span>';
        }

        if (!qs(view, ".u2-profile-foot")) {
            var foot = document.createElement("div");
            foot.className = "u2-profile-foot";
            foot.setAttribute("aria-hidden", "true");
            foot.innerHTML =
                '<div class="orn">' +
                '<svg viewBox="0 0 240 120" fill="none" stroke="currentColor" stroke-width="1">' +
                '<circle cx="120" cy="60" r="46"/><circle cx="120" cy="60" r="30" stroke-dasharray="2 5"/>' +
                '<path d="M120 4v14M120 102v14M64 60H50M190 60h-14"/>' +
                '<path d="M120 60l34-20M120 60L86 40M120 60v44" opacity=".5"/>' +
                '<circle cx="154" cy="40" r="2.5" fill="currentColor" stroke="none"/>' +
                '<circle cx="86" cy="40" r="2.5" fill="currentColor" stroke="none"/>' +
                '<circle cx="120" cy="104" r="2.5" fill="currentColor" stroke="none"/>' +
                "</svg></div>" +
                '<div class="cap">s.o. 939 · личное дело</div>';
            view.appendChild(foot);
        }
    }

    /* -------------------------------------------------- goals/diary -- */

    function enhanceSimple(view, kind) {
        qsa(view, ".goals-empty,.d-empty,.hb-empty,.d-entry-empty").forEach(function (b) { addArt(b, kind); });
        var sub = qs(view, ".goals-head-main");
        if (sub) refine(sub);
    }

    /* --------------------------------------------------------- stagger -- */

    var STAGGER_SEL = [
        ".t-panel", ".course-card", ".fin-tile", ".fin-card", ".rp-sec",
        ".h2-card", ".en-card", ".c2-card", ".vx-card", ".rec-card",
        ".u2-kpi", ".goals-block", ".hb-card", ".d-stat"
    ].join(",");

    function addStagger(view) {
        /* Анимацию появления вешаем только на СКРЫТЫЕ сейчас экраны: она
           стартует в момент показа вкладки. Если навешивать её на активный
           экран, то каждый renderAll() (а его зовут десятки действий)
           пересоздаёт карточки и заново запускает въезд — UI «дёргается».
           Сам показ вкладки уже анимирует .u2-root.view.active (u2In). */
        if (view.classList && view.classList.contains("active")) return;
        var els = qsa(view, STAGGER_SEL);
        for (var i = 0; i < els.length; i++) {
            var el = els[i];
            if (el.getAttribute("data-u2anim") === "1") continue;
            var an = "";
            try { an = window.getComputedStyle(el).animationName; } catch (e) { an = "none"; }
            if (an && an !== "none") continue;
            el.setAttribute("data-u2anim", "1");
            el.classList.add("u2-anim");
            el.style.animationDelay = Math.min(i * 30, 240) + "ms";
        }
    }

    /* ------------------------------------------------------------ run -- */

    var enhancing = false;
    var scheduled = false;
    var observer = null;

    function ensureRoots() {
        for (var i = 0; i < VIEW_IDS.length; i++) {
            var v = document.getElementById(VIEW_IDS[i]);
            if (v && !v.classList.contains("u2-root")) v.classList.add("u2-root");
        }
    }

    /* Каждый шаг украшения изолирован: ошибка в декоре (новый класс, иконка,
       неожиданная разметка модуля) не должна оставлять экран с сырыми
       КАПСОВЫМИ подписями — раньше один throw в enhanceX() отменял весь
       refineAll() этого экрана, и регистр «прыгал» от перерисовки к
       перерисовке. Нормализацию текста делаем самой первой. */
    function safely(label, fn) {
        try { fn(); } catch (err) {
            if (window.console && console.warn) console.warn("[ui_screens]", label, err);
        }
    }

    function enhanceView(v) {
        if (!v) return;
        var name = VIEW_NAMES[v.id];
        safely("refineAll", function () { refineAll(v); });
        safely("stripGlyphs", function () { stripGlyphs(v); });
        safely("decor", function () {
            if (name === "reports") enhanceReports(v);
            else if (name === "finance") enhanceFinance(v);
            else if (name === "health") enhanceHealth(v);
            else if (name === "energy") enhanceEnergy(v);
            else if (name === "courses") enhanceCourses(v);
            else if (name === "arena") enhanceArena(v);
            else if (name === "coach") enhanceCoach(v);
            else if (name === "records") enhanceRecords(v);
            else if (name === "profile") enhanceProfile(v);
            else if (name === "goals") enhanceSimple(v, "goals");
            else if (name === "diary") enhanceSimple(v, "diary");
            else if (name === "habits") enhanceSimple(v, "habits");
        });
        safely("compactEmpty", function () { compactEmpty(v); });
        safely("stagger", function () { addStagger(v); });
    }

    /* Пустые графики не должны занимать пол-экрана пустоты. */
    function compactEmpty(view) {
        if (view.id !== "view-health") return;
        qsa(view, ".cal-card").forEach(function (card) {
            var hint = qs(card, ".cal-hint");
            if (hint && /пусто/i.test(hint.textContent || "")) card.classList.add("u2-quiet");
        });
    }

    function run() {
        if (enhancing) return;
        enhancing = true;
        if (observer) observer.disconnect();
        try {
            safely("ensureRoots", ensureRoots);
            for (var i = 0; i < VIEW_IDS.length; i++) {
                (function (id) {
                    safely("enhanceView:" + id, function () {
                        enhanceView(document.getElementById(id));
                    });
                })(VIEW_IDS[i]);
            }
        } finally {
            enhancing = false;
            if (observer) {
                observer.observe(document.body, { childList: true, subtree: true });
            }
        }
    }

    /* Пока запланированный микрозадачный проход ещё не выполнен, его можно
       «погасить»: flushSync() сделает ту же работу прямо сейчас. */
    function schedule() {
        if (scheduled) return;
        scheduled = true;
        /* Нормализацию делаем в той же очереди микрозадач, что и
           MutationObserver, а не через 60мс: иначе после каждого renderAll()
           модули на 1-3 кадра успевали показать старую разметку КАПСОМ
           (пользователь видел «то капсом, то нормально»). */
        var runNow = function () {
            if (!scheduled) return; /* уже выполнено синхронно из flushSync */
            scheduled = false;
            run();
        };
        if (typeof window.queueMicrotask === "function") {
            window.queueMicrotask(runNow);
        } else if (typeof Promise === "function") {
            Promise.resolve().then(runNow);
        } else {
            window.setTimeout(runNow, 0);
        }
    }

    /* Синхронный проход сразу после renderAll(): нормализация происходит в
       том же вызове, до отрисовки кадра, а не в следующей микрозадаче.
       Наблюдатель отключается внутри run(), поэтому его отложенные записи
       не приводят ко второму проходу. */
    function flushSync() {
        if (enhancing) return;
        scheduled = false;
        run();
    }

    /* renderAll() — главный источник «сырых» капсов: модули перерисовывают
       свои панели innerHTML'ом, и до нормализации старая разметка успевала
       мелькнуть. Оборачиваем глобальную функцию один раз. */
    var renderAllHookTries = 0;
    function hookRenderAll() {
        if (window.__u2RenderAllHook) return true;
        if (typeof window.renderAll !== "function") return false;
        var orig = window.renderAll;
        var wrapped = function () {
            var out = orig.apply(this, arguments);
            flushSync();
            return out;
        };
        try {
            window.renderAll = wrapped;
            window.__u2RenderAllHook = wrapped;
            return window.renderAll === wrapped;
        } catch (e) {
            return false;
        }
    }

    function boot() {
        injectCSS();
        ensureRoots();
        run();
        if (window.MutationObserver && document.body) {
            observer = new MutationObserver(function () { schedule(); });
            observer.observe(document.body, { childList: true, subtree: true });
        }
        window.addEventListener("load", schedule);
        /* renderAll мог ещё не существовать в момент DOMContentLoaded
           (порядок загрузки модулей) — пробуем до 6 секунд. */
        (function tryHook() {
            if (hookRenderAll()) return;
            if (++renderAllHookTries < 30) window.setTimeout(tryHook, 200);
        })();
        window.addEventListener("load", function () { hookRenderAll(); });
        window.addEventListener("resize", function () {
            /* пересчитать проценты курсов после смены ширины — без лишних мутаций */
        });
    }

    window.__U2_SCREENS = { refresh: run, flush: flushSync };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }
})();
