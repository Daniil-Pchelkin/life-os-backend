/* =====================================================================
   МОДУЛЬ «СОГЛАСИЕ НА ОБРАБОТКУ ПЕРСОНАЛЬНЫХ ДАННЫХ» (152-ФЗ)

   Зачем
   =====
   Приложение ведёт учёт медицинских сведений (давление, пульс, ЖЁЛ, сон,
   настроение) и получает данные Telegram (числовой id, имя). По закону
   такие данные можно обрабатывать только с явным согласием человека.
   Поэтому при первом входе показывается окно согласия, а до его принятия
   внутрь приложения попасть нельзя.

   Как устроено
   ============
   * Состояние лежит в основном состоянии приложения:
         state.consent = { accepted, version, acceptedAt }
     Оно сохраняется тем же saveState(), что и прогресс, поэтому не
     теряется при перезагрузке и синхронизируется между устройствами
     (сервер уже знает поле consent — см. userstate.py: sanitize_state).
   * Если у старого сохранения нет поля consent, модуль создаёт его
     на месте: «работать, если state.consent отсутствует».
   * Принято ли согласие, решает ОДНА функция isAccepted(). Если она
     ответила «да» — окно не показывается ни при каких условиях.
     Заблокировать приложение навсегда поэтому невозможно.
   * Отзыв — в настройках: собственная панель вставляется в конец уже
     существующей #modal-settings, чужие строки не трогаются.
   * Кнопка «ОТОЗВАТЬ» активируется через несколько секунд после открытия
     настроек — защита от случайного нажатия, которое снова закрыло бы
     приложение. Полное удаление данных — штатная кнопка сброса прогресса,
     она стирает и отметку о согласии.

   Чего здесь намеренно нет
   ========================
   eval, new Function, document.write и innerHTML с пользовательским
   вводом: текст согласия — статическая константа из наших собственных
   тегов, любые подставленные значения проходят через escHtml().
   ===================================================================== */
(function () {
    "use strict";

    var MODULE_KEY = "consent";

    /* Версия текста согласия. Если меняется суть (новые данные, новые
       получатели), версию надо поднять: у всех, кто согласился на старую
       редакцию, окно появится снова. */
    var ТЕКУЩАЯ_ВЕРСИЯ = 1;

    /* Дата редакции текста — меняется вместе с версией. */
    var ДАТА_РЕДАКЦИИ = "03.12.2026";

    /* Через сколько миллисекунд после открытия настроек становится доступна
       кнопка отзыва. */
    var ЗАДЕРЖКА_ОТЗЫВА_МС = 3000;

    var ТЕКСТ_ОКНА = "СОГЛАСИЕ НА ОБРАБОТКУ ПЕРСОНАЛЬНЫХ ДАННЫХ";

    /* Ключ «памятки» о согласии в localStorage.

       Зачем отдельно от state: loadFromServer()/mergeServerState() в
       index.html пересобирают state из DEFAULT_STATE и копируют поля по
       белому списку. Если сервер прислал состояние БЕЗ поля consent (старая
       запись, гонка сохранений, частичный ответ), согласие в state
       обнулялось — и окно вылезало снова при каждом запуске.

       Здесь лежит независимая отметка: раз пользователь согласился, окно
       больше не показывается, что бы ни случилось с state. Отзыв согласия
       (/отзыв старше) эту отметку тоже очищает. */
    var КЛЮЧ_ПАМЯТКИ = "axiom_consent_v1";

    /* ------------------------------------------------------------------
       ОБРАЩЕНИЯ К API index.html
       Всё через typeof: в старом Telegram WebView и в тестовом DOM-шиме
       часть функций может отсутствовать, а модуль падать не должен.
       ------------------------------------------------------------------ */
    function hasFn(имя) {
        return typeof window[имя] === "function";
    }

    function esc(s) {
        if (hasFn("escHtml")) {
            try { return window.escHtml(s); } catch (e) {}
        }
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;")
            .replace(/`/g, "&#96;");
    }

    function toast(сообщение) {
        if (hasFn("showToast")) {
            try { window.showToast(сообщение); return; } catch (e) {}
        }
        try { console.log("[consent]", сообщение); } catch (e) {}
    }

    function stateObj() {
        var st = window.state;
        if (st && typeof st === "object" && !Array.isArray(st)) return st;
        return null;
    }

    function saveNow() {
        if (hasFn("saveState")) {
            try { window.saveState(); return true; } catch (e) {}
        }
        /* Запасной путь: saveState недоступен — пишем хотя бы локально тем
           же ключом, что и приложение, чтобы отметка пережила перезапуск. */
        var st = stateObj();
        if (!st) return false;
        try {
            if (typeof localStorage !== "undefined" && localStorage && typeof localStorage.setItem === "function") {
                localStorage.setItem("so939_life_os_v5", JSON.stringify(st));
                return true;
            }
        } catch (e) {}
        return false;
    }

    function closeModalsSafely() {
        if (hasFn("closeModals")) {
            try { window.closeModals(); return; } catch (e) {}
        }
        try {
            if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
            var список = document.querySelectorAll(".modal-backdrop") || [];
            for (var i = 0; i < список.length; i++) {
                try { список[i].classList.remove("open"); } catch (e) {}
            }
        } catch (e) {}
    }

    /* ------------------------------------------------------------------
       СОСТОЯНИЕ СОГЛАСИЯ
       ------------------------------------------------------------------ */

    /* Приводит любую запись к известному виду. Мусор из localStorage или
       с сервера не должен превращаться в «согласие принято». */
    function normalizeConsent(raw) {
        var src = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
        var версия = Number(src.version);
        if (!isFinite(версия) || версия < 0) версия = 0;
        версия = Math.min(Math.floor(версия), 1000);
        var дата = (typeof src.acceptedAt === "string" && src.acceptedAt.length && src.acceptedAt.length <= 40)
            ? src.acceptedAt : null;
        return {
            accepted: src.accepted === true,
            version: версия,
            acceptedAt: дата
        };
    }

    /* Возвращает state.consent, создавая поле, если его нет. Совместим
       со старыми сохранениями, где о согласии ничего не записано. */
    function readConsent() {
        var st = stateObj();
        if (!st) return normalizeConsent(null);
        var было = (st.consent && typeof st.consent === "object" && !Array.isArray(st.consent))
            ? st.consent : null;
        var норм = normalizeConsent(было);
        var нужно = !было
            || typeof было.accepted !== "boolean"
            || typeof было.version !== "number"
            || !("acceptedAt" in было);
        if (нужно) st.consent = норм;
        return норм;
    }

    /* Единственный источник истины «согласие действует».

       Согласие считается действующим, если оно записано ЛИБО в state,
       ЛИБО в независимой памятке localStorage. Второе — страховка от
       потери поля consent при пересборке state (см. КЛЮЧ_ПАМЯТКИ).

       Правило для новой редакции текста сохраняется: если ТЕКУЩАЯ_ВЕРСИЯ
       выше той, на которую согласились, окно показывается снова. */
    function isAccepted() {
        var c = readConsent();
        if (c.accepted === true && c.version >= ТЕКУЩАЯ_ВЕРСИЯ) return true;
        var m = readMemo();
        if (m && m.accepted === true && m.version >= ТЕКУЩАЯ_ВЕРСИЯ) return true;
        return false;
    }

    /* Памятка о согласии в localStorage. Битое значение не ломает модуль:
       при любой ошибке считаем, что памятки нет. */
    function readMemo() {
        try {
            if (typeof localStorage === "undefined" || !localStorage
                || typeof localStorage.getItem !== "function") return null;
            var raw = localStorage.getItem(КЛЮЧ_ПАМЯТКИ);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
            var c = normalizeConsent(parsed);
            return (c.accepted === true && c.version > 0) ? c : null;
        } catch (e) {
            return null;
        }
    }

    function writeMemo(consent) {
        try {
            if (typeof localStorage === "undefined" || !localStorage
                || typeof localStorage.setItem !== "function") return;
            if (consent && consent.accepted === true) {
                localStorage.setItem(КЛЮЧ_ПАМЯТКИ, JSON.stringify({
                    accepted: true,
                    version: consent.version,
                    acceptedAt: consent.acceptedAt || null
                }));
            } else {
                localStorage.removeItem(КЛЮЧ_ПАМЯТКИ);
            }
        } catch (e) {}
    }

    /* Возвращает согласие в state принудительно (после пересборки state
       серверными данными), опираясь на памятку. Нужно, чтобы остальной код
       видел валидное state.consent, а не пустую заглушку. */
    function restoreFromMemo() {
        var st = stateObj();
        if (!st) return false;
        var m = readMemo();
        if (!m) return false;
        var cur = normalizeConsent(st.consent);
        if (cur.accepted === true && cur.version >= m.version) return false;
        st.consent = {
            accepted: true,
            version: m.version,
            acceptedAt: m.acceptedAt || cur.acceptedAt || null
        };
        return true;
    }

    /* Дата для человека в местном времени: ДД.ММ.ГГГГ ЧЧ:ММ.
       Без Intl — старые WebView его знают не всегда. */
    function humanDate(iso) {
        if (!iso || typeof iso !== "string") return "";
        var d = new Date(iso);
        if (isNaN(d.getTime())) return "";
        var два = function (n) { return (n < 10 ? "0" : "") + n; };
        return два(d.getDate()) + "." + два(d.getMonth() + 1) + "." + d.getFullYear()
            + " " + два(d.getHours()) + ":" + два(d.getMinutes());
    }

    /* ------------------------------------------------------------------
       ТЕКСТ СОГЛАСИЯ
       Структура: что собираем → зачем → где храним → кому передаём
       и кому НЕ передаём → права → отзыв и срок хранения → дисклеймер.
       Только наши собственные простые теги, пользовательских данных нет,
       обработчиков внутри нет — HTML-безопасно.
       ------------------------------------------------------------------ */
    var CONSENT_TEXT = [
        '<div class="consent-section">',
        '<p class="consent-lead">Здесь личная статистика здоровья и прогресса, ',
        'поэтому приложение хранит сведения о тебе. Ниже коротко: что именно сохраняется, ',
        'зачем, где лежит и как это остановить. По закону (152-ФЗ) без явного согласия ',
        'обрабатывать такие данные нельзя, поэтому окно показывается до начала работы.</p>',
        '</div>',

        '<div class="consent-section">',
        '<h4>1. Какие данные у нас появляются</h4>',
        '<p><b>Из Telegram</b>: числовой номер пользователя (Telegram ID) и имя профиля. ',
        'Номер нужен, чтобы узнавать тебя при входе и связывать записи с твоим аккаунтом. ',
        'Ни телефона, ни переписки мы не видим.</p>',
        '<p><b>Что ты вводишь сам:</b></p>',
        '<ul>',
        '<li>о здоровье: давление и пульс, ЖЁЛ (объём лёгких), пол, возраст, рост, вес, сон, настроение и уровень тревоги;</li>',
        '<li>личные записи: дневник, цели, привычки и их учёт, личные рекорды, интересы и сфера работы.</li>',
        '</ul>',
        '<p class="consent-note">Сведения о здоровье закон относит к особой категории. ',
        'Они защищены сильнее обычных, и мы это учитываем.</p>',
        '</div>',

        '<div class="consent-section">',
        '<h4>2. Зачем это нужно</h4>',
        '<ul>',
        '<li>вход в приложение и сохранение прогресса;</li>',
        '<li>расчёты и графики: личный индекс, нормы, статистика по дням;</li>',
        '<li>советы коуча и задания, подобранные под твои данные;</li>',
        '<li>твои результаты в разделах соревнований и рейтинга.</li>',
        '</ul>',
        '<p>Рекламу мы не показываем, профили не продаём и данные в маркетинговых целях не используем.</p>',
        '</div>',

        '<div class="consent-section">',
        '<h4>3. Где хранятся данные</h4>',
        '<ul>',
        '<li><b>на твоём устройстве</b>: в памяти браузера (localStorage), чтобы приложение открывалось мгновенно;</li>',
        '<li><b>на нашем сервере</b>: в базе данных PostgreSQL, размещённой на облачной платформе Render, ',
        'чтобы прогресс не пропадал при смене устройства или очистке кэша.</li>',
        '</ul>',
        '<p>Соединение идёт по https, а данные пользователя отдаются только после подтверждённого входа из Telegram.</p>',
        '</div>',

        '<div class="consent-section">',
        '<h4>4. Кому передаём</h4>',
        '<p>Третьим лицам твои данные не продаём и в открытом виде не отдаём. Технически участвуют три стороны:</p>',
        '<ul>',
        '<li><b>Telegram</b>: вход в приложение и поддержка;</li>',
        '<li><b>ЮKassa и банк</b>: приём оплаты по СБП;</li>',
        '<li><b>Render</b>: хостинг сервера и базы данных;</li>',
        '<li><b>YouTube</b>: встроенные видео в уроках.</li>',
        '</ul>',
        '<p><b>Оплата по СБП.</b> Подписка оплачивается по QR-коду через Систему быстрых платежей ',
        'в приложении твоего банка. Платёж принимает ЮKassa; мы получаем только сумму, статус ',
        'платежа и идентификатор операции. Номеров карт, банковских счетов и платёжных данных ',
        'мы не получаем и не храним.</p>',
        '<p><b>YouTube.</b> Видео встраивается в режиме без отслеживания (youtube-nocookie.com), но при запуске ',
        'плеер сообщает YouTube твой IP-адрес и технические данные браузера. Дальше действует политика ',
        'конфиденциальности YouTube; мы на неё не влияем. Если это не подходит, просто не включай видео: ',
        'остальные функции работают без него.</p>',
        '<p><b>Кому не передаём:</b> банкам, страховым и фармацевтическим компаниям, работодателям, ',
        'рекламным сетям и аналитическим сервисам. Никому и ни в каком виде. ',
        'Передачу правоохранительным органам допускаем только по законному официальному требованию.</p>',
        '</div>',

        '<div class="consent-section">',
        '<h4>5. Твои права</h4>',
        '<ul>',
        '<li><b>знать</b>, какие данные хранятся: они видны в разделах приложения;</li>',
        '<li><b>исправить</b>: изменить или удалить отдельную запись можно прямо в приложении;</li>',
        '<li><b>получить копию</b>: напиши поддержке бота;</li>',
        '<li><b>удалить всё</b>: кнопка сброса в настройках стирает данные и на устройстве, и на сервере;</li>',
        '<li><b>отказаться</b> от обработки: см. пункт 6.</li>',
        '</ul>',
        '<p>Вопросы и обращения по личным данным принимает поддержка бота. Отдельно твои записи она ',
        'не хранит и не передаёт.</p>',
        '</div>',

        '<div class="consent-section">',
        '<h4>6. Отзыв согласия и срок хранения</h4>',
        '<p>Согласие действует, пока ты его не отозвал. Отозвать можно в разделе «Настройки», ',
        'кнопкой «ОТОЗВАТЬ» в строке «СОГЛАСИЕ НА ОБРАБОТКУ».</p>',
        '<ul>',
        '<li>после отзыва вход снова закрывается окном согласия;</li>',
        '<li>сами записи при отзыве остаются, на случай если ты передумаешь и вернёшься. ',
        'Полное удаление делает кнопка сброса: она стирает историю и отметку о согласии;</li>',
        '<li>если просто перестать пользоваться приложением, данные лежат на сервере до твоего требования об удалении;</li>',
        '<li>копии в резервных копиях базы удаляются обычным сроком хранения на Render: до 30 дней.</li>',
        '</ul>',
        '</div>',

        '<div class="consent-section consent-med">',
        '<h4>7. О медицине</h4>',
        '<p>Всё, что приложение говорит о здоровье, справочное: арифметика по твоим же цифрам, ',
        'объяснения и графики для личного дневника. Это <b>не медицинское изделие</b>, не диагноз ',
        'и не назначение, и это <b>не заменяет консультацию врача</b>. Лечение назначает только врач.</p>',
        '<p>Плохое самочувствие, резкое или стойкое давление, боль: повод обратиться к врачу. ',
        'При угрозе жизни звони 112.</p>',
        '</div>',

        '<div class="consent-section consent-foot">',
        '<p>Редакция №' + ТЕКУЩАЯ_ВЕРСИЯ + ' от ' + ДАТА_РЕДАКЦИИ + '. ',
        'При существенном изменении текста согласие будет запрошено заново.</p>',
        '<p class="consent-note">Отметка в окне означает, что ты прочитал текст и по своей воле ',
        'соглашаешься на обработку перечисленных данных в указанных целях.</p>',
        '</div>'
    ].join("\n");

    /* ------------------------------------------------------------------
       СТИЛИ (вставляются инжектором, один раз)
       ------------------------------------------------------------------ */
    var CONSENT_CSS = [
        "#consent-gate.consent-gate{",
        "  position:fixed; inset:0; z-index:1000; display:none;",
        "  flex-direction:column; align-items:center; justify-content:center;",
        "  padding:14px; background:rgba(248,244,235,0.94);",
        "  font-family:'JetBrains Mono',monospace; color:var(--text,#2c2822);",
        "}",
        "#consent-gate.consent-gate.open{ display:flex; animation:consentFade .2s ease; }",
        /* Окно полного текста (#consent-reader) — такой же оверлей, но у него
           ДРУГОЙ id, поэтому правила выше (#consent-gate…) на него не
           действовали: элемент оставался обычным блоком в потоке документа и
           не скрывался после закрытия. Задаём ему ту же базовую геометрию,
           скрытие по умолчанию и показ через .open. */
        ".consent-gate{",
        "  position:fixed; inset:0; z-index:1000;",
        "  flex-direction:column; align-items:center; justify-content:center;",
        "  padding:14px; background:rgba(248,244,235,0.94);",
        "  font-family:'JetBrains Mono',monospace; color:var(--text,#2c2822);",
        "  display:none;",
        "}",
        ".consent-gate.open{ display:flex; animation:consentFade .2s ease; }",
        "@keyframes consentFade{ from{opacity:0;} to{opacity:1;} }",
        ".consent-box{",
        "  width:100%; max-width:480px; max-height:92vh; display:flex; flex-direction:column;",
        "  background:var(--bg-panel-2,#f1ebe0); border:1px solid var(--amber,#66819e);",
        "  box-shadow:0 18px 60px rgba(248,244,235,.75);",
        "}",
        ".consent-head{",
        "  display:flex; align-items:center; justify-content:space-between; gap:8px;",
        "  padding:10px 12px; border-bottom:1px solid var(--line,#e9e2d5);",
        "  font-size:10px; font-weight:700; letter-spacing:.08em; color:var(--amber-bright,#66819e);",
        "}",
        ".consent-ver{ font-size:8px; font-weight:400; color:var(--ash,#6b6357); letter-spacing:.05em; white-space:nowrap; }",
        ".consent-scroll{",
        "  height:50vh; overflow-y:auto; padding:12px 14px;",
        "  font-size:11px; line-height:1.55; -webkit-overflow-scrolling:touch;",
        "}",
        ".consent-scroll::-webkit-scrollbar{ width:6px; }",
        ".consent-scroll::-webkit-scrollbar-thumb{ background:var(--line,#e9e2d5); }",
        ".consent-section{ padding-bottom:10px; margin-bottom:10px; border-bottom:1px solid var(--line,#e9e2d5); }",
        ".consent-section:last-child{ border-bottom:none; margin-bottom:0; padding-bottom:0; }",
        ".consent-section h4{",
        "  margin:0 0 6px; font-size:10px; letter-spacing:.08em; text-transform:uppercase;",
        "  color:var(--amber,#66819e);",
        "}",
        ".consent-section p{ margin:0 0 6px; }",
        ".consent-section ul{ margin:0 0 6px; padding-left:16px; }",
        ".consent-section li{ margin-bottom:3px; }",
        ".consent-section b{ color:var(--amber-bright,#66819e); font-weight:700; }",
        ".consent-note{ font-size:10px; color:var(--ash,#6b6357); }",
        ".consent-med{",
        "  border:1px solid var(--line,#e9e2d5); border-left:3px solid var(--amber,#66819e);",
        "  background:rgba(49,82,106,.05); padding:8px 10px;",
        "}",
        ".consent-foot{ font-size:9px; color:var(--ash,#6b6357); }",
        ".consent-foot p{ margin:0 0 4px; }",
        ".consent-check{",
        "  display:flex; align-items:flex-start; gap:9px; cursor:pointer; -webkit-user-select:none; user-select:none;",
        "  padding:10px 12px; border-top:1px solid var(--line,#e9e2d5);",
        "  font-size:11px; line-height:1.4; color:var(--text,#2c2822);",
        "}",
        ".consent-check input{",
        "  -webkit-appearance:none; appearance:none; flex:0 0 16px; width:16px; height:16px;",
        "  margin:1px 0 0; border:1px solid var(--amber,#66819e); background:transparent;",
        "  cursor:pointer; position:relative;",
        "}",
        ".consent-check input:checked{ background:var(--amber,#66819e); }",
        ".consent-check input:checked::after{",
        "  content:'\\2713'; position:absolute; inset:0; display:flex; align-items:center;",
        "  justify-content:center; font-size:11px; font-weight:700; color:#f8f4eb; line-height:1;",
        "}",
        ".consent-check input:focus-visible{ outline:1px solid var(--amber-bright,#66819e); outline-offset:2px; }",
        ".consent-actions{ display:flex; gap:8px; padding:10px 12px 12px; border-top:1px solid var(--line,#e9e2d5); }",
        ".consent-actions .t-btn{ flex:1; }",
        ".consent-btn-accept{ background:var(--amber,#66819e); color:#f8f4eb; border-color:var(--amber,#66819e); font-weight:700; }",
        ".consent-btn-accept:hover:not(:disabled){ background:var(--amber-bright,#66819e); }",
        ".consent-btn-accept:disabled{",
        "  opacity:.38; cursor:not-allowed; background:transparent;",
        "  color:var(--ash,#6b6357); border-color:var(--line,#e9e2d5);",
        "}",
        ".consent-btn-decline{ color:var(--ash,#6b6357); }",
        ".consent-link{",
        "  display:inline-block; background:none; border:none; padding:0; cursor:pointer;",
        "  font-family:'JetBrains Mono',monospace; font-size:10px; letter-spacing:.05em;",
        "  color:var(--amber,#66819e); text-decoration:underline; text-underline-offset:2px;",
        "}",
        ".consent-hint{ font-size:9px; line-height:1.5; color:var(--ash,#6b6357); padding:0 12px 8px; }",
        ".consent-denied{ display:none; text-align:center; padding:18px 16px; }",
        ".consent-denied.show{ display:block; }",
        ".consent-denied-title{",
        "  font-size:11px; font-weight:700; letter-spacing:.08em;",
        "  color:var(--danger,#5f7285); margin-bottom:8px;",
        "}",
        ".consent-denied-text{ font-size:11px; line-height:1.55; color:var(--text,#2c2822); margin-bottom:10px; }",
        ".consent-denied-note{ font-size:9px; line-height:1.5; color:var(--ash,#6b6357); margin-bottom:12px; }",
        "#consent-reader .consent-scroll{ height:60vh; }",
        "#modal-settings .consent-row{",
        "  padding:10px 0; border-top:1px solid var(--line,#e9e2d5);",
        "  display:flex; align-items:center; justify-content:space-between; gap:10px;",
        "}",
        "#modal-settings .consent-row-title{ color:var(--amber-bright,#66819e); font-weight:600; font-size:10px; letter-spacing:.04em; }",
        "#modal-settings .consent-row-sub{ font-size:9px; line-height:1.45; color:var(--ash,#6b6357); margin-top:3px; }",
        "#modal-settings .consent-row-actions{ display:flex; flex-direction:column; gap:5px; align-items:flex-end; }",
        "#modal-settings .consent-row-btn{ font-size:9px; padding:5px 8px; white-space:nowrap; }",
        "#modal-settings .consent-row-btn:disabled{ opacity:.4; cursor:not-allowed; }",
        "@media (max-height:560px){ .consent-scroll{ height:40vh; } }"
    ].join("\n");

    /* ------------------------------------------------------------------
       DOM-ПОМОЩНИКИ
       Все создают/читают элементы максимально осторожно: в урезанном DOM
       (проверки проекта, старый WebView) модуль ничего не роняет.
       ------------------------------------------------------------------ */
    function el(тег, класс) {
        try {
            if (typeof document === "undefined" || !document.createElement) return null;
            var node = document.createElement(тег);
            if (!node) return null;
            if (класс) node.className = класс;
            return node;
        } catch (e) {
            return null;
        }
    }

    function byId(id) {
        try {
            if (typeof document === "undefined" || !document.getElementById) return null;
            return document.getElementById(id);
        } catch (e) {
            return null;
        }
    }

    function on(node, тип, обработчик) {
        if (!node) return false;
        try {
            if (typeof node.addEventListener !== "function") return false;
            node.addEventListener(тип, обработчик);
            return true;
        } catch (e) {
            return false;
        }
    }

    function paintStyle() {
        try {
            if (typeof document === "undefined" || !document.head) return;
            if (byId("consent-css")) return;
            var style = el("style");
            if (!style) return;
            style.id = "consent-css";
            style.textContent = CONSENT_CSS;
            document.head.appendChild(style);
        } catch (e) {}
    }

    function show(node, видно) {
        if (!node || !node.style) return;
        node.style.display = видно ? "" : "none";
    }

    /* ------------------------------------------------------------------
       ОКНО СОГЛАСИЯ
       ------------------------------------------------------------------ */
    var ГЕЙТ_ID = "consent-gate";
    var ЧИТАЛКА_ID = "consent-reader";
    var ПАНЕЛЬ_ID = "consent-settings";
    var КЛЮЧ_ЧТЕНИЯ = "consent:read";

    var ГЕЙТ = null;     // корневой элемент окна согласия
    var ПАНЕЛЬ = null;   // своя строка в настройках
    var ОТКАЗ = false;   // пользователь нажал «ОТКЛОНИТЬ»
    var таймерОтзыва = null;

    function boxOf(корень) {
        try {
            if (!корень || typeof корень.querySelector !== "function") return null;
            return корень.querySelector(".consent-box");
        } catch (e) {
            return null;
        }
    }

    function partOf(корень, selector) {
        try {
            if (!корень || typeof корень.querySelector !== "function") return null;
            return корень.querySelector(selector);
        } catch (e) {
            return null;
        }
    }

    /* Заполняет корень окна. Только наши теги и текст из CONSENT_TEXT, поэтому
       пользовательский ввод сюда попасть не может. */
    function fillGate(корень) {
        корень.innerHTML =
            '<div class="consent-box">' +
                '<div class="consent-head">' +
                    '<span>' + esc(ТЕКСТ_ОКНА) + '</span>' +
                    '<span class="consent-ver">' + esc("РЕД. " + ТЕКУЩАЯ_ВЕРСИЯ + " // " + ДАТА_РЕДАКЦИИ) + '</span>' +
                '</div>' +
                '<div class="consent-scroll" id="consent-gate-text">' + CONSENT_TEXT + '</div>' +
                '<div class="consent-hint" id="consent-gate-hint">' +
                    esc("Текст прокручивается. Если он обрезан на экране, открой ") +
                    '<button type="button" class="consent-link" data-consent-action="full">' + esc("ПОЛНЫЙ ТЕКСТ") + '</button>' +
                '</div>' +
                '<label class="consent-check" id="consent-gate-checkline">' +
                    '<input type="checkbox" id="consent-gate-check" data-consent-action="check">' +
                    '<span>' + esc("Я прочитал и согласен с условиями") + '</span>' +
                '</label>' +
                '<div class="consent-actions" id="consent-gate-actions">' +
                    '<button type="button" class="t-btn consent-btn-accept" id="consent-gate-accept" ' +
                        'data-consent-action="accept" disabled>' + esc("ПРИНЯТЬ") + '</button>' +
                    '<button type="button" class="t-btn consent-btn-decline" ' +
                        'data-consent-action="decline">' + esc("ОТКЛОНИТЬ") + '</button>' +
                '</div>' +
                '<div class="consent-denied" id="consent-gate-denied">' +
                    '<div class="consent-denied-title">' + esc("ПРИЛОЖЕНИЕ НЕ РАБОТАЕТ БЕЗ СОГЛАСИЯ") + '</div>' +
                    '<div class="consent-denied-text">' +
                        esc("Согласие обязательно: приложение ведёт учёт медицинских данных. " +
                            "Без согласия мы не показываем ни разделы, ни статистику.") +
                    '</div>' +
                    '<div class="consent-denied-note">' +
                        esc("Отказ ничего не удаляет: твои записи остаются, вернуться можно в любой момент. " +
                            "Полный отказ от обработки: кнопка сброса в настройках.") +
                    '</div>' +
                    '<button type="button" class="t-btn t-btn-amber" style="width:100%;" ' +
                        'data-consent-action="back">' + esc("ВЕРНУТЬСЯ К СОГЛАСИЮ") + '</button>' +
                '</div>' +
            '</div>';
    }

    /* Экран отказа: вместо текста и кнопок — объяснение и «ВЕРНУТЬСЯ
       К СОГЛАСИЮ». Насильно не выкидываем, но и внутрь не пускаем. */
    function setDeclined(да) {
        ОТКАЗ = !!да;
        if (!ГЕЙТ) return;
        show(byId("consent-gate-text"), !да);
        show(byId("consent-gate-hint"), !да);
        show(byId("consent-gate-checkline"), !да);
        show(byId("consent-gate-actions"), !да);
        var блок = byId("consent-gate-denied");
        if (блок && блок.classList) {
            if (да) блок.classList.add("show");
            else блок.classList.remove("show");
        }
    }

    function onClickInGate(событие) {
        try {
            var node = событие && событие.target;
            var действие = null;
            while (node && !действие) {
                if (node.getAttribute) действие = node.getAttribute("data-consent-action");
                node = node.parentNode;
            }
            if (действие === "accept") acceptConsent();
            else if (действие === "decline") setDeclined(true);
            else if (действие === "back") setDeclined(false);
            else if (действие === "full") openText();
        } catch (e) {}
    }

    function onChangeInGate(событие) {
        try {
            var цель = событие && событие.target;
            if (!цель || цель.id !== "consent-gate-check") return;
            var кнопка = byId("consent-gate-accept");
            if (кнопка) кнопка.disabled = цель.checked !== true;
        } catch (e) {}
    }

    function buildGate() {
        if (ГЕЙТ) return ГЕЙТ;
        if (typeof document === "undefined") return null;
        var существующий = byId(ГЕЙТ_ID);
        if (существующий) {
            ГЕЙТ = существующий;
            return ГЕЙТ;
        }
        var root = el("div", "consent-gate");
        if (!root) return null;
        root.id = ГЕЙТ_ID;
        try {
            fillGate(root);
        } catch (e) {}
        try {
            if (document.body) document.body.appendChild(root);
        } catch (e) {}
        ГЕЙТ = root;
        on(root, "click", onClickInGate);
        on(root, "change", onChangeInGate);
        return ГЕЙТ;
    }

    /* Блокировка интерфейса. Пока согласия нет, окно на первом плане
       (z-index 1000 — выше всех модалок приложения, у них максимум 900),
       HUD и модалки спрятаны: под окном ничего нельзя нажать. */
    function lock() {
        var гейт = buildGate();
        if (!гейт) return false;
        setDeclined(ОТКАЗ);
        var флажок = byId("consent-gate-check");
        if (флажок) флажок.checked = false;
        var кнопка = byId("consent-gate-accept");
        if (кнопка) кнопка.disabled = true;
        try { гейт.classList.add("open"); } catch (e) {}
        try {
            var shell = byId("hud-shell");
            if (shell && shell.style) shell.style.display = "none";
            if (typeof document !== "undefined" && document.querySelectorAll) {
                var модалки = document.querySelectorAll(".modal-backdrop") || [];
                for (var i = 0; i < модалки.length; i++) {
                    try { модалки[i].classList.remove("open"); } catch (e) {}
                }
            }
            if (typeof document !== "undefined" && document.body && document.body.classList) {
                document.body.classList.add("consent-locked");
            }
        } catch (e) {}
        return true;
    }

    function unlock() {
        if (ГЕЙТ && ГЕЙТ.classList) {
            try { ГЕЙТ.classList.remove("open"); } catch (e) {}
        }
        try {
            var shell = byId("hud-shell");
            if (shell && shell.style) shell.style.display = "";
            if (typeof document !== "undefined" && document.body && document.body.classList) {
                document.body.classList.remove("consent-locked");
            }
        } catch (e) {}
    }

    /* ------------------------------------------------------------------
       ПРИНЯТИЕ И ОТЗЫВ
       ------------------------------------------------------------------ */

    /* Принять согласие может только явная отметка флажка и нажатие
       «ПРИНЯТЬ»: разбуженная из консоли кнопка согласия не даёт. */
    function acceptConsent() {
        var st = stateObj();
        if (!st) return false;
        var флажок = byId("consent-gate-check");
        if (!флажок || флажок.checked !== true) return false;

        st.consent = {
            accepted: true,
            version: ТЕКУЩАЯ_ВЕРСИЯ,
            acceptedAt: new Date().toISOString()
        };
        // Памятка пишется ДО saveNow(): если сохранение состояния не удастся
        // (нет сети, ошибка сервера), окно всё равно больше не покажем.
        writeMemo(st.consent);
        saveNow();
        ОТКАЗ = false;
        unlock();
        refreshSettingsPanel();
        if (hasFn("renderAll")) {
            try { window.renderAll(); } catch (e) {}
        }
        // Окно полного текста закрываем ПОСЛЕДНИМ: unlock()/renderAll() не
        // должны вернуть его обратно на экран. И снимаем .open, и
        // прячем элемент явно — на случай, если CSS-правило не применилось.
        closeReader();
        toast("СОГЛАСИЕ ПРИНЯТО");
        return true;
    }

    /* Отзыв: отметка снимается, записи остаются. Приложение снова
       закрывается окном согласия.
       Отзыв — осознанное действие человека, поэтому памятка тоже стирается:
       иначе восстановление из памятки тут же «вернуло» бы согласие. */
    function revokeConsent() {
        var st = stateObj();
        if (!st) return false;
        st.consent = { accepted: false, version: 0, acceptedAt: null };
        writeMemo(null);
        saveNow();
        closeModalsSafely();
        refreshSettingsPanel();
        ОТКАЗ = false;
        sync();
        toast("СОГЛАСИЕ ОТОЗВАНО");
        return true;
    }

    /* ------------------------------------------------------------------
       ПОЛНЫЙ ТЕКСТ (отдельное окно чтения)
       ------------------------------------------------------------------ */
    function buildReader() {
        if (byId(ЧИТАЛКА_ID)) return;
        if (typeof document === "undefined") return;
        var root = el("div", "consent-gate");
        if (!root) return;
        root.id = ЧИТАЛКА_ID;
        root.innerHTML =
            '<div class="consent-box">' +
                '<div class="consent-head">' +
                    '<span>' + esc("ПОЛНЫЙ ТЕКСТ СОГЛАСИЯ") + '</span>' +
                    '<span class="consent-ver">' + esc("РЕД. " + ТЕКУЩАЯ_ВЕРСИЯ + " // " + ДАТА_РЕДАКЦИИ) + '</span>' +
                '</div>' +
                '<div class="consent-scroll">' + CONSENT_TEXT + '</div>' +
                '<div class="consent-actions">' +
                    '<button type="button" class="t-btn" data-consent-action="back">' + esc("НАЗАД") + '</button>' +
                '</div>' +
            '</div>';
        on(root, "click", function (событие) {
            try {
                var node = событие && событие.target;
                var действие = null;
                while (node && !действие) {
                    if (node.getAttribute) действие = node.getAttribute("data-consent-action");
                    node = node.parentNode;
                }
                if (действие === "back") closeReader();
            } catch (e) {}
        });
        try {
            if (document.body) document.body.appendChild(root);
        } catch (e) {}
    }

    function openText() {
        buildReader();
        var панель = byId(ЧИТАЛКА_ID);
        if (!панель) return;
        // Снимаем inline display:none, выставленный closeReader(), иначе
        // окно больше не откроется второй раз.
        try { if (панель.style) панель.style.display = ""; } catch (e) {}
        try { панель.classList.add("open"); } catch (e) {}
    }

    function closeReader() {
        var панель = byId(ЧИТАЛКА_ID);
        if (!панель) return;
        try { панель.classList.remove("open"); } catch (e) {}
        // Страховка: если стили почему-то не применились, .open сам по себе
        // ничего не скроет. Явно убираем элемент с экрана.
        try { if (панель.style) панель.style.display = "none"; } catch (e) {}
    }

    /* ------------------------------------------------------------------
       СТРОКА В НАСТРОЙКАХ
       Вставляется в конец #modal-settings. Чужие строки не изменяются
       и не удаляются.
       ------------------------------------------------------------------ */
    function statusInfo() {
        var c = readConsent();
        if (c.accepted === true && c.version >= ТЕКУЩАЯ_ВЕРСИЯ) {
            var дата = humanDate(c.acceptedAt);
            return {
                статус: "ПРИНЯТО",
                описание: "Действует" + (дата ? " с " + дата : "") + ". Редакция №" + ТЕКУЩАЯ_ВЕРСИЯ + ".",
                можно: true
            };
        }
        if (c.accepted === true && c.version > 0 && c.version < ТЕКУЩАЯ_ВЕРСИЯ) {
            return {
                статус: "ТРЕБУЕТ ПОДТВЕРЖДЕНИЯ",
                описание: "Текст обновился до редакции №" + ТЕКУЩАЯ_ВЕРСИЯ + ": подтверди его заново.",
                можно: false
            };
        }
        return {
            статус: "НЕ ПРИНЯТО",
            описание: "Без согласия приложение не показывает данные. Окно появится снова.",
            можно: false
        };
    }

    function refreshSettingsPanel() {
        if (!ПАНЕЛЬ) return;
        var сведения = statusInfo();
        var стат = partOf(ПАНЕЛЬ, "[data-consent-status]");
        var подп = partOf(ПАНЕЛЬ, "[data-consent-sub]");
        var кноп = partOf(ПАНЕЛЬ, "[data-consent-revoke]");
        var тайм = partOf(ПАНЕЛЬ, "[data-consent-timer]");
        if (стат) стат.textContent = сведения.статус;
        if (подп) подп.textContent = сведения.описание;
        if (кноп) кноп.disabled = true;
        if (тайм) тайм.textContent = "";
        if (!сведения.можно) {
            if (кноп) кноп.disabled = true;
            return;
        }
        armRevokeButton();
    }

    /* Кнопка отзыва «взводится» с задержкой: случайное нажатие в только что
       открытых настройках не должно закрыть приложение. */
    function armRevokeButton() {
        var сведения = statusInfo();
        var кноп = ПАНЕЛЬ ? partOf(ПАНЕЛЬ, "[data-consent-revoke]") : null;
        var тайм = ПАНЕЛЬ ? partOf(ПАНЕЛЬ, "[data-consent-timer]") : null;
        if (!сведения.можно) {
            if (кноп) кноп.disabled = true;
            if (тайм) тайм.textContent = "";
            return;
        }
        if (кноп) кноп.disabled = true;
        if (тайм) тайм.textContent = "Кнопка отзыва станет доступна через " + Math.round(ЗАДЕРЖКА_ОТЗЫВА_МС / 1000) + " с.";
        if (таймерОтзыва) {
            try { clearTimeout(таймерОтзыва); } catch (e) {}
            таймерОтзыва = null;
        }
        try {
            таймерОтзыва = setTimeout(function () {
                if (таймерОтзыва) { таймерОтзыва = null; }
                if (!statusInfo().можно) return;
                var к = ПАНЕЛЬ ? partOf(ПАНЕЛЬ, "[data-consent-revoke]") : null;
                var т = ПАНЕЛЬ ? partOf(ПАНЕЛЬ, "[data-consent-timer]") : null;
                if (к) к.disabled = false;
                if (т) т.textContent = "";
            }, ЗАДЕРЖКА_ОТЗЫВА_МС);
        } catch (e) {
            if (кноп) кноп.disabled = false;
            if (тайм) тайм.textContent = "";
        }
    }

    function askRevoke() {
        var кноп = ПАНЕЛЬ ? partOf(ПАНЕЛЬ, "[data-consent-revoke]") : null;
        if (кноп && кноп.disabled) return;
        /* В Telegram — нативное подтверждение, в браузере — штатный confirm. */
        try {
            var tg = window.Telegram && window.Telegram.WebApp;
            if (tg && typeof tg.showConfirm === "function") {
                tg.showConfirm(
                    "Отозвать согласие на обработку данных? Приложение снова закроется окном согласия. Записи останутся.",
                    function (ок) { if (ок) revokeConsent(); }
                );
                return;
            }
        } catch (e) {}
        var ок = false;
        try {
            ок = (typeof window.confirm === "function") ? window.confirm(
                "Отозвать согласие на обработку данных? Приложение снова закроется окном согласия. Записи останутся."
            ) : false;
        } catch (e) {
            ок = false;
        }
        if (ок) revokeConsent();
    }

    function injectSettingsPanel() {
        var настройки = byId("modal-settings");
        if (!настройки) return false;
        if (ПАНЕЛЬ && byId(ПАНЕЛЬ_ID)) {
            refreshSettingsPanel();
            return true;
        }
        var существующий = byId(ПАНЕЛЬ_ID);
        if (существующий) {
            ПАНЕЛЬ = существующий;
            refreshSettingsPanel();
            return true;
        }
        var панель = el("div", "consent-row");
        if (!панель) return false;
        панель.id = ПАНЕЛЬ_ID;

        var сведения = statusInfo();
        панель.innerHTML =
            '<div>' +
                '<div class="consent-row-title">' + esc("СОГЛАСИЕ НА ОБРАБОТКУ") + '</div>' +
                '<div class="consent-row-sub">' +
                    '<span data-consent-status>' + esc(сведения.статус) + '</span>. ' +
                    '<span data-consent-sub>' + esc(сведения.описание) + '</span>' +
                '</div>' +
                '<div class="consent-row-sub" data-consent-timer></div>' +
            '</div>' +
            '<div class="consent-row-actions">' +
                '<button type="button" class="t-btn consent-row-btn" data-consent-read>' + esc("ТЕКСТ") + '</button>' +
                '<button type="button" class="t-btn consent-row-btn" ' +
                    'style="color:var(--danger); border-color:var(--danger);" ' +
                    'data-consent-revoke disabled>' + esc("ОТОЗВАТЬ") + '</button>' +
            '</div>';

        on(панель, "click", function (событие) {
            try {
                var node = событие && событие.target;
                while (node && node !== панель) {
                    if (node.getAttribute) {
                        if (node.getAttribute("data-consent-read") !== null) { openText(); return; }
                        if (node.getAttribute("data-consent-revoke") !== null) { askRevoke(); return; }
                    }
                    node = node.parentNode;
                }
            } catch (e) {}
        });

        try {
            настройки.appendChild(панель);
        } catch (e) {
            return false;
        }
        ПАНЕЛЬ = панель;
        refreshSettingsPanel();
        return true;
    }

    /* ------------------------------------------------------------------
       ГЛАВНАЯ СИНХРОНИЗАЦИЯ
       ------------------------------------------------------------------ */

    /* Одно место, где решается, блокировать ли приложение. Принятого
       согласия достаточно, чтобы снять блокировку навсегда — «застрять»
       в окне нельзя.

       Перед проверкой восстанавливаем согласие из памятки: state могли
       только что пересобрать серверными данными (loadFromServer), и поле
       consent в нём пропало. Без этого окно появлялось бы повторно. */
    function sync() {
        try { restoreFromMemo(); } catch (e) {}
        if (isAccepted()) {
            ОТКАЗ = false;
            unlock();
            if (ПАНЕЛЬ) refreshSettingsPanel();
        } else {
            refreshSettingsPanel();
            lock();
        }
    }

    /* Нажатие «НАСТРОЙКИ» подхватываем на этапе перехвата: сама разметка
       настроек может быть создана позже модуля, а openSettings() ничего
       про нас не знает. */
    function watchSettings() {
        try {
            if (typeof document === "undefined" || typeof document.addEventListener !== "function") return;
            document.addEventListener("click", function (событие) {
                try {
                    var node = событие && событие.target;
                    while (node && node !== document) {
                        var onclick = (node.getAttribute && node.getAttribute("onclick")) || "";
                        if (onclick.indexOf("openSettings") >= 0) { injectSettingsPanel(); return; }
                        node = node.parentNode;
                    }
                } catch (e) {}
            }, true);
        } catch (e) {}
    }

    function install() {
        try { paintStyle(); } catch (e) {}
        try { buildGate(); } catch (e) {}
        try { buildReader(); } catch (e) {}
        try { injectSettingsPanel(); } catch (e) {}
        try { sync(); } catch (e) {}
    }

    /* ------------------------------------------------------------------
       ПУБЛИЧНЫЙ API
       Согласие — зона ответственности модуля, поэтому решение «пускать
       или нет» вынесено в isAccepted(): это единственная проверка,
       на которую стоит опираться остальному коду.
       ------------------------------------------------------------------ */
    var API = {
        ВЕРСИЯ: ТЕКУЩАЯ_ВЕРСИЯ,
        ДАТА_РЕДАКЦИИ: ДАТА_РЕДАКЦИИ,
        ТЕКСТ: CONSENT_TEXT,
        isAccepted: isAccepted,   // true — согласие текущей редакции получено
        getConsent: readConsent,  // { accepted, version, acceptedAt }
        install: install,
        show: function () {
            var гейт = buildGate();
            if (гейт && гейт.classList) гейт.classList.add("open");
        },
        openText: openText,
        accept: acceptConsent,
        revoke: revokeConsent,
        refresh: sync,
        /* Возвращает согласие в state, если оно сохранилось в памятке.
           Вызывается после подмены state серверными данными
           (loadFromServer -> renderAll). Возвращает true, если что-то
           восстановлено. */
        restore: restoreFromMemo,
        hasAcceptedMemo: function () { return readMemo() !== null; }
    };

    if (typeof window !== "undefined") window.__consent = API;

    /* ------------------------------------------------------------------
       ЗАПУСК
       Модуль подключается асинхронно и может выполниться из <head> раньше,
       чем появится <body>. Тогда ждём DOMContentLoaded; на всякий случай
       (а также если событие уже прошло) повторяем по таймеру.
       ------------------------------------------------------------------ */
    function boot() {
        if (typeof window !== "undefined") window.__consent = API;
        var готов = (typeof document !== "undefined" && document.body);
        if (готов) {
            install();
            watchSettings();
            return;
        }
        try {
            if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
                document.addEventListener("DOMContentLoaded", function () {
                    install();
                    watchSettings();
                });
            }
        } catch (e) {}
        try { setTimeout(function () { install(); }, 0); } catch (e) {}
    }

    try {
        boot();
    } catch (e) {
        try { console.warn("[consent] сбой инициализации", e); } catch (e2) {}
    }

    /* Флаг для загрузчика модулей (loadAppModules в index.html):
       ошибка загрузки одного файла не должна ломать остальные. */
    if (typeof window !== "undefined") {
        window.__MODULES = window.__MODULES || {};
        window.__MODULES[MODULE_KEY] = true;
    }
})();
