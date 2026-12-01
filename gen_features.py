"""Добавляет в приложение новые модули:

  * ИИ-коуч — план на день по правилам (без внешних API);
  * сон и циркадные ритмы — журнал сна, регулярность, индекс;
  * аналитика организма в профиле — сводный индекс по всем данным;
  * ежедневные задания и достижения — удержание;
  * арена — сравнение по векторам, дуэли со ставкой XP,
    просмотр профилей соперников.

Скрипт идемпотентен: повторный запуск ничего не дублирует
(проверяет маркеры вставки).

    cd life-os-backend
    python gen_features.py
"""

from __future__ import annotations

from pathlib import Path

HTML = Path(__file__).parent.parent / "life-os-frontend" / "index.html"

MARK = "// === FEATURES_V1 ==="


# ---------------------------------------------------------------------------
# HTML
# ---------------------------------------------------------------------------

COACH_VIEW = """
        <!-- ВКЛАДКА: ИИ-КОУЧ -->
        <section id="view-coach" class="view">
            <div class="t-panel">
                <div class="micro-row">
                    <span>ИИ-КОУЧ // ПЛАН НА ДЕНЬ</span>
                    <span style="color:var(--amber);" id="coach-date">—</span>
                </div>
                <div id="coach-plan"></div>
                <button class="t-btn t-btn-amber" style="width:100%; margin-top:10px;"
                        onclick="refreshCoach()">ПЕРЕСОБРАТЬ ПЛАН</button>
            </div>

            <div class="t-panel">
                <div class="micro-row">
                    <span>ЧТО ВАЖНО ДЛЯ ВАС</span>
                    <span>ВЛИЯЕТ НА СОВЕТЫ</span>
                </div>
                <div style="font-size:10px; color:var(--ash); margin-bottom:8px;">
                    Выберите интересы и укажите сферу работы — коуч будет
                    подбирать рекомендации под них.
                </div>
                <div id="coach-interests" class="interest-grid"></div>
                <label class="fld" style="margin-top:10px;"><span>РАБОТА / ДЕЯТЕЛЬНОСТЬ</span>
                    <input id="inp-work" class="t-input" placeholder="например: разработчик"
                           oninput="saveWork(this.value)">
                </label>
                <div style="font-size:9px; color:var(--ash); margin-top:6px;">
                    Данные хранятся с вашим прогрессом и никому не показываются.
                </div>
            </div>

            <div class="t-panel">
                <div class="micro-row">
                    <span>ЗАДАНИЯ НА ДЕНЬ</span>
                    <span id="quest-count">0 / 3</span>
                </div>
                <div id="quest-list"></div>
            </div>

            <div class="t-panel">
                <div class="micro-row">
                    <span>ДОСТИЖЕНИЯ</span>
                    <span id="ach-count">0</span>
                </div>
                <div id="ach-list"></div>
            </div>
        </section>
"""

SLEEP_PANEL = """
            <div class="t-panel">
                <div class="micro-row">
                    <span>СОН // ЦИРКАДНЫЕ РИТМЫ</span>
                    <span style="color:var(--amber);" id="sleep-score">—</span>
                </div>
                <div class="field-grid">
                    <label class="fld"><span>ЛЁГ</span>
                        <input id="sleep-bed" class="t-input" type="time" value="23:30">
                    </label>
                    <label class="fld"><span>ВСТАЛ</span>
                        <input id="sleep-wake" class="t-input" type="time" value="07:00">
                    </label>
                    <label class="fld"><span>КАЧЕСТВО</span>
                        <select id="sleep-quality" class="t-input">
                            <option value="5">5 — выспался</option>
                            <option value="4" selected>4 — хороший</option>
                            <option value="3">3 — средний</option>
                            <option value="2">2 — плохой</option>
                            <option value="1">1 — почти не спал</option>
                        </select>
                    </label>
                </div>
                <button class="t-btn t-btn-amber" style="width:100%; margin-top:8px;"
                        onclick="addSleepEntry()">ЗАПИСАТЬ НОЧЬ</button>
                <div id="sleep-readout" style="margin-top:10px;"></div>
                <div id="sleep-list" style="margin-top:8px;"></div>
            </div>
"""

PROFILE_EXTRA = """
            <div class="t-panel">
                <div class="micro-row">
                    <span>АНАЛИТИКА ОРГАНИЗМА</span>
                    <span>ПО ВСЕМ ДАННЫМ</span>
                </div>
                <div id="body-analytics"></div>
            </div>
"""

ARENA_EXTRA = """
            <div class="t-panel">
                <div class="micro-row">
                    <span>ДУЭЛИ // СРАВНЕНИЕ СИЛЫ</span>
                    <span>СТАВКА XP</span>
                </div>
                <div style="display:flex; gap:8px; align-items:center; margin-bottom:8px;">
                    <span style="font-size:9px; color:var(--ash);">ВЕКТОР:</span>
                    <select id="duel-pillar" class="t-input" style="flex:1; margin:0;">
                        <option value="total">ОБЩИЙ УРОВЕНЬ</option>
                    </select>
                </div>
                <div id="duel-list"></div>
                <div style="font-size:9px; color:var(--ash); margin-top:8px;">
                    Победа зависит от вашего опыта в выбранном векторе.
                    Проигрыш отнимает ставку — думайте перед вызовом.
                </div>
            </div>
"""

DOCK_BUTTON = """
        <button class="dock-btn" data-view="coach" onclick="switchView('coach')"><span class="dock-num">07</span>КОУЧ</button>
"""

SETTINGS_EXTRA = """
                <div class="module-sub" style="margin-top:8px;">ИНТЕРЕСЫ И РАБОТА</div>
                <div style="font-size:9px; color:var(--ash); margin-bottom:6px;">
                    Коуч подбирает рекомендации под эти данные.
                </div>
                <input id="inp-work-settings" class="t-input" placeholder="сфера работы"
                       oninput="saveWork(this.value)">
                <div id="settings-interests" class="interest-grid" style="margin-top:8px;"></div>
"""


# ---------------------------------------------------------------------------
# JS
# ---------------------------------------------------------------------------

JS = r"""
        // === FEATURES_V1 ===
        /* ===== НОВЫЕ МОДУЛИ =====
           Всё работает локально, без внешних API: коуч и аналитика —
           детерминированные алгоритмы над уже сохранёнными данными.
           Так нет расходов, задержек и передачи персональных данных
           на чужой сервер. */

        const INTERESTS = [
            { id: "sport", label: "СПОРТ", pillar: "body" },
            { id: "science", label: "НАУКА", pillar: "mind" },
            { id: "languages", label: "ЯЗЫКИ", pillar: "mind" },
            { id: "business", label: "БИЗНЕС", pillar: "career" },
            { id: "psychology", label: "ПСИХОЛОГИЯ", pillar: "inner_state" },
            { id: "creative", label: "ТВОРЧЕСТВО", pillar: "mind" },
            { id: "tech", label: "ТЕХНОЛОГИИ", pillar: "career" },
            { id: "money", label: "ФИНАНСЫ", pillar: "career" },
            { id: "social", label: "ОБЩЕНИЕ", pillar: "connections" }
        ];

        const PILLAR_RU = {
            mind: "РАЗУМ", body: "ТЕЛО", inner_state: "ПСИХИКА",
            career: "КАПИТАЛ", connections: "СОЦИУМ"
        };

        function todayKey() {
            const d = new Date();
            return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
        }

        function pillarXp(id) {
            return (state.stats && state.stats[id] && Number(state.stats[id].xp)) || 0;
        }

        function weakestPillar() {
            let best = PILLARS[0].id;
            PILLARS.forEach(p => { if (pillarXp(p.id) < pillarXp(best)) best = p.id; });
            return best;
        }

        function strongestPillar() {
            let best = PILLARS[0].id;
            PILLARS.forEach(p => { if (pillarXp(p.id) > pillarXp(best)) best = p.id; });
            return best;
        }

        /* ---------- ИНТЕРЕСЫ И РАБОТА ---------- */

        function toggleInterest(id) {
            const list = Array.isArray(state.interests) ? state.interests.slice() : [];
            const i = list.indexOf(id);
            if (i === -1) list.push(id); else list.splice(i, 1);
            state.interests = list.slice(0, 12);
            playSoftClick(520);
            saveState();
            renderInterests();
            renderCoach();
        }

        function saveWork(val) {
            state.work = sanitizeText(val, "", 60);
            saveState();
            renderCoach();
        }

        function renderInterests() {
            const chosen = new Set(Array.isArray(state.interests) ? state.interests : []);
            const html = INTERESTS.map(it => `
                <button class="interest-chip ${chosen.has(it.id) ? "on" : ""}"
                        onclick="toggleInterest('${it.id}')">${escHtml(it.label)}</button>
            `).join("");
            ["coach-interests", "settings-interests"].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.innerHTML = html;
            });
            const w1 = document.getElementById("inp-work");
            const w2 = document.getElementById("inp-work-settings");
            if (w1 && document.activeElement !== w1) w1.value = state.work || "";
            if (w2 && document.activeElement !== w2) w2.value = state.work || "";
        }

        /* ---------- СОН И ЦИРКАДНЫЕ РИТМЫ ---------- */

        function minutesOf(hhmm) {
            const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ""));
            if (!m) return null;
            const h = parseInt(m[1], 10), mi = parseInt(m[2], 10);
            if (h > 23 || mi > 59) return null;
            return h * 60 + mi;
        }

        function sleepDuration(bed, wake) {
            const b = minutesOf(bed), w = minutesOf(wake);
            if (b == null || w == null) return null;
            let d = w - b;
            if (d <= 0) d += 24 * 60;           // уснул до полуночи, встал после
            if (d > 20 * 60) return null;        // явно некорректно
            return d / 60;                       // в часах
        }

        function addSleepEntry() {
            const bed = document.getElementById("sleep-bed").value;
            const wake = document.getElementById("sleep-wake").value;
            const q = parseInt(document.getElementById("sleep-quality").value, 10) || 3;
            const dur = sleepDuration(bed, wake);
            if (dur == null) { showToast("ПРОВЕРЬТЕ ВРЕМЯ СНА"); playGentleError(); return; }
            if (dur < 2 || dur > 16) { showToast("НЕПРАВДОПОДОБНАЯ ДЛИТЕЛЬНОСТЬ"); playGentleError(); return; }

            if (!Array.isArray(state.sleepLog)) state.sleepLog = [];
            state.sleepLog.unshift({
                bed, wake, quality: q,
                hours: Math.round(dur * 10) / 10,
                date: todayKey()
            });
            state.sleepLog = state.sleepLog.slice(0, 60);
            // повторная запись за сегодня заменяет предыдущую
            const seen = new Set();
            state.sleepLog = state.sleepLog.filter(e => {
                if (seen.has(e.date)) return false;
                seen.add(e.date);
                return true;
            });

            playSuccessChord();
            saveState();
            renderSleep();
            renderBodyAnalytics();
            renderCoach();
            showToast("НОЧЬ ЗАПИСАНА: " + state.sleepLog[0].hours + " Ч");
        }

        function sleepStats() {
            const log = Array.isArray(state.sleepLog) ? state.sleepLog : [];
            if (!log.length) return null;
            const recent = log.slice(0, 14);
            const hours = recent.map(e => Number(e.hours) || 0);
            const avg = hours.reduce((a, b) => a + b, 0) / hours.length;

            // регулярность: разброс времени отхода ко сну
            const beds = recent.map(e => minutesOf(e.bed)).filter(v => v != null);
            let spread = 0;
            if (beds.length > 1) {
                // приводим к «ночному» диапазону: 20:00-04:00
                const norm = beds.map(m => (m < 12 * 60 ? m + 24 * 60 : m));
                const mean = norm.reduce((a, b) => a + b, 0) / norm.length;
                const variance = norm.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / norm.length;
                spread = Math.sqrt(variance);   // минуты
            }
            const quality = recent.reduce((a, e) => a + (Number(e.quality) || 3), 0) / recent.length;

            // индекс сна 0-100: длительность (50) + регулярность (30) + качество (20)
            const durScore = Math.max(0, 50 - Math.abs(avg - 8) * 18);
            const regScore = Math.max(0, 30 - spread * 0.8);
            const qScore = ((quality - 1) / 4) * 20;
            const index = Math.round(Math.min(100, Math.max(0, durScore + regScore + qScore)));

            return { avg, spread, quality, index, count: recent.length };
        }

        function renderSleep() {
            const el = document.getElementById("sleep-readout");
            const listEl = document.getElementById("sleep-list");
            const badge = document.getElementById("sleep-score");
            const st = sleepStats();
            if (!el) return;

            if (!st) {
                if (badge) badge.innerText = "НЕТ ДАННЫХ";
                el.innerHTML = `<div style="font-size:10px; color:var(--ash);">
                    Запишите ночь — появятся длительность, регулярность и индекс сна.</div>`;
                if (listEl) listEl.innerHTML = "";
                return;
            }

            if (badge) badge.innerText = "ИНДЕКС " + st.index;
            const color = st.index >= 75 ? "#8fd6b4" : st.index >= 50 ? "#e8c66a" : "#d96b43";
            const verdict = st.index >= 75 ? "ХОРОШО" : st.index >= 50 ? "СРЕДНЕ" : "ПЛОХО";

            const durNote = st.avg < 6.5 ? "мало сна" : st.avg > 9.5 ? "много сна" : "в норме";
            const regNote = st.spread > 45 ? "время сна скачет" : "режим стабильный";

            el.innerHTML = `
                <div class="bmi-row">
                    <div>
                        <div class="bmi-val" style="color:${color};">${st.index}<span style="font-size:13px; color:var(--ash);">/100</span></div>
                        <div class="bmi-cat" style="color:${color};">${verdict}</div>
                    </div>
                    <div style="text-align:right; font-size:9px; color:var(--ash); line-height:1.7;">
                        <div>СРЕДНИЙ СОН: <b style="color:var(--amber);">${st.avg.toFixed(1)} Ч</b></div>
                        <div>РАЗБРОС: <b style="color:var(--amber);">±${Math.round(st.spread)} МИН</b></div>
                        <div>НОЧЕЙ УЧТЕНО: <b style="color:var(--amber);">${st.count}</b></div>
                    </div>
                </div>
                <div class="xp-track"><div class="xp-fill" style="width:${st.index}%; background:${color};"></div></div>
                <div style="font-size:9px; color:var(--ash); margin-top:6px;">
                    ${escHtml(durNote)} · ${escHtml(regNote)}
                </div>`;

            if (listEl) {
                const log = (state.sleepLog || []).slice(0, 6);
                listEl.innerHTML = log.map(e => `
                    <div class="tele-row" style="grid-template-columns:1fr 70px 60px;">
                        <span style="color:var(--ash);">${escHtml(e.date)}</span>
                        <span style="text-align:right; color:var(--amber-bright);">${escHtml(e.hours)} ч</span>
                        <span style="text-align:right; color:var(--ash);">${escHtml(e.quality)}/5</span>
                    </div>`).join("");
            }
        }

        /* ---------- АНАЛИТИКА ОРГАНИЗМА ---------- */

        function bodyAnalytics() {
            const h = state.health || {};
            const w = hnum(h.weight), ht = hnum(h.height), age = hnum(h.age);
            const parts = [];
            let total = 0, weightSum = 0;

            // 1. ИМТ
            const bmi = calcBmi(w, ht);
            if (bmi != null) {
                let s;
                if (bmi < 18.5) s = 45;
                else if (bmi < 25) s = 95;
                else if (bmi < 30) s = 60;
                else s = 35;
                parts.push({ name: "ИМТ", value: bmi.toFixed(1), score: s, note: bmiCategory(bmi).label });
                total += s; weightSum += 1;
            }

            // 2. Давление (среднее по журналу)
            const log = Array.isArray(state.bpLog) ? state.bpLog : [];
            if (log.length) {
                const avgSys = Math.round(log.reduce((a, e) => a + e.sys, 0) / log.length);
                const avgDia = Math.round(log.reduce((a, e) => a + e.dia, 0) / log.length);
                const cat = bpCategory(avgSys, avgDia);
                let s;
                if (avgSys < 120 && avgDia < 80) s = 95;
                else if (avgSys < 130 && avgDia < 85) s = 80;
                else if (avgSys < 140 && avgDia < 90) s = 60;
                else s = 35;
                parts.push({ name: "ДАВЛЕНИЕ", value: avgSys + "/" + avgDia, score: s, note: cat.label });
                total += s; weightSum += 1;
            }

            // 3. Пульс покоя
            if (log.length) {
                const avgPulse = Math.round(log.reduce((a, e) => a + e.pulse, 0) / log.length);
                let s;
                if (avgPulse >= 55 && avgPulse <= 70) s = 95;
                else if (avgPulse <= 80) s = 75;
                else if (avgPulse <= 90) s = 50;
                else s = 30;
                parts.push({ name: "ПУЛЬС", value: avgPulse + " УД", score: s, note: pulseCategory(avgPulse).label });
                total += s; weightSum += 1;
            }

            // 4. ЖЁЛ относительно нормы
            if (h.lung != null && ht != null) {
                const expected = expectedLungCapacity(ht, age, h.sex);
                if (expected) {
                    const pct = Math.round((h.lung / expected) * 100);
                    const s = Math.max(0, Math.min(100, pct));
                    parts.push({ name: "ЖЁЛ", value: pct + "%", note: "от нормы", score: s });
                    total += s; weightSum += 1;
                }
            }

            // 5. Сила (индекс рекордов)
            const si = strengthIndex();
            if (si && si.max > 0) {
                const s = Math.round((si.sum / si.max) * 100);
                parts.push({ name: "СИЛА", value: s + "%", note: "рекорды", score: s });
                total += s; weightSum += 1;
            }

            // 6. Сон
            const sl = sleepStats();
            if (sl) {
                parts.push({ name: "СОН", value: sl.index + "", note: "индекс", score: sl.index });
                total += sl.index; weightSum += 1;
            }

            // 7. Активность (серия дней)
            const streakScore = Math.min(100, (state.streak || 0) * 8 + 20);
            parts.push({ name: "РЕГУЛЯРНОСТЬ", value: (state.streak || 0) + " ДН", note: "серия", score: Math.round(streakScore) });
            total += streakScore; weightSum += 1;

            if (!weightSum) return null;
            return { parts, index: Math.round(total / weightSum) };
        }

        function renderBodyAnalytics() {
            const el = document.getElementById("body-analytics");
            if (!el) return;
            const a = bodyAnalytics();
            if (!a) {
                el.innerHTML = `<div style="font-size:10px; color:var(--ash);">
                    Заполните рост, вес и давление — появится сводный индекс организма.</div>`;
                return;
            }
            const color = a.index >= 75 ? "#8fd6b4" : a.index >= 50 ? "#e8c66a" : "#d96b43";
            const label = a.index >= 75 ? "ХОРОШЕЕ СОСТОЯНИЕ" : a.index >= 50 ? "СРЕДНЕЕ СОСТОЯНИЕ" : "ТРЕБУЕТ ВНИМАНИЯ";
            el.innerHTML = `
                <div class="bmi-row" style="margin-bottom:8px;">
                    <div>
                        <div class="bmi-val" style="color:${color};">${a.index}<span style="font-size:14px; color:var(--ash);">/100</span></div>
                        <div class="bmi-cat" style="color:${color};">${label}</div>
                    </div>
                </div>
                <div class="xp-track"><div class="xp-fill" style="width:${a.index}%; background:${color};"></div></div>
                <div style="margin-top:10px;">
                    ${a.parts.map(p => `
                        <div class="tele-row" style="grid-template-columns:1fr 64px 76px;">
                            <span>${escHtml(p.name)}</span>
                            <span style="text-align:right; color:var(--amber-bright);">${escHtml(p.value)}</span>
                            <span style="text-align:right; color:${p.score >= 75 ? "#8fd6b4" : p.score >= 50 ? "#e8c66a" : "#d96b43"};">
                                ${escHtml(p.note)}
                            </span>
                        </div>`).join("")}
                </div>`;
        }

        /* ---------- ЕЖЕДНЕВНЫЕ ЗАДАНИЯ ---------- */

        function questDefs() {
            const weak = weakestPillar();
            const hasHealth = !!(state.health && (state.health.weight || state.health.height));
            return [
                { id: "course", text: "Пройти один урок: " + PILLAR_RU[weak] },
                { id: "sleep", text: "Записать ночной сон" },
                { id: "health", text: hasHealth ? "Записать давление или пульс" : "Заполнить рост и вес" },
            ];
        }

        function ensureQuests() {
            const key = todayKey();
            if (!state.quests || state.quests.date !== key) {
                state.quests = { date: key, done: [], claimed: false };
                saveState();
            }
        }

        function toggleQuest(id) {
            ensureQuests();
            const done = new Set(state.quests.done || []);
            if (done.has(id)) done.delete(id); else done.add(id);
            state.quests.done = [...done];
            playSoftClick(560);

            const all = questDefs();
            if (state.quests.done.length >= all.length && !state.quests.claimed) {
                state.quests.claimed = true;
                state.streak = (state.streak || 0) + 1;
                burstParticles();
                floatXp(50);
                levelUpBurst("СЕРИЯ " + state.streak + " ДН");
                showToast("ВСЕ ЗАДАНИЯ ВЫПОЛНЕНЫ! СЕРИЯ +1");
            } else if (state.quests.claimed && state.quests.done.length < all.length) {
                state.quests.claimed = false;
            }
            saveState();
            renderQuests();
            renderHeader();
        }

        function renderQuests() {
            ensureQuests();
            const list = document.getElementById("quest-list");
            const counter = document.getElementById("quest-count");
            if (!list) return;
            const defs = questDefs();
            const done = new Set(state.quests.done || []);
            if (counter) counter.innerText = `${done.size} / ${defs.length}`;
            list.innerHTML = defs.map(q => `
                <div class="quest-row ${done.has(q.id) ? "done" : ""}" onclick="toggleQuest('${q.id}')">
                    <span class="quest-mark">${done.has(q.id) ? "✓" : "○"}</span>
                    <span class="quest-text">${escHtml(q.text)}</span>
                </div>`).join("");
        }

        /* ---------- ДОСТИЖЕНИЯ ---------- */

        const ACHIEVEMENTS = [
            { id: "first_course", name: "Первый шаг", hint: "пройти первый курс", cond: () => (state.completedCourses || []).length >= 1 },
            { id: "five_courses", name: "Пять курсов", hint: "пройти 5 курсов", cond: () => (state.completedCourses || []).length >= 5 },
            { id: "ten_courses", name: "Десятка", hint: "пройти 10 курсов", cond: () => (state.completedCourses || []).length >= 10 },
            { id: "streak3", name: "Три дня подряд", hint: "серия 3 дня", cond: () => (state.streak || 0) >= 3 },
            { id: "streak7", name: "Неделя", hint: "серия 7 дней", cond: () => (state.streak || 0) >= 7 },
            { id: "sleep5", name: "Сомнолог", hint: "5 записей сна", cond: () => (state.sleepLog || []).length >= 5 },
            { id: "bp10", name: "Под контролем", hint: "10 замеров давления", cond: () => (state.bpLog || []).length >= 10 },
            { id: "records5", name: "Спортсмен", hint: "5 личных рекордов", cond: () => Object.keys(state.records || {}).length >= 5 },
            { id: "xp1000", name: "Тысячник", hint: "1000 XP", cond: () => getTotalXp() >= 1000 },
            { id: "xp5000", name: "Пятитысячник", hint: "5000 XP", cond: () => getTotalXp() >= 5000 },
            { id: "lungs", name: "Глубокий вдох", hint: "пройти замер ЖЁЛ", cond: () => (state.health || {}).lung != null },
            { id: "interests", name: "Осознанный", hint: "выбрать интересы", cond: () => (state.interests || []).length >= 1 },
        ];

        function checkAchievements() {
            const owned = new Set(Array.isArray(state.achievements) ? state.achievements : []);
            let changed = false;
            ACHIEVEMENTS.forEach(a => {
                if (owned.has(a.id)) return;
                let ok = false;
                try { ok = !!a.cond(); } catch (e) { ok = false; }
                if (ok) { owned.add(a.id); changed = true; showToast("ДОСТИЖЕНИЕ: " + a.name.toUpperCase()); }
            });
            if (changed) {
                state.achievements = [...owned];
                saveState();
            }
            return owned;
        }

        function renderAchievements() {
            const el = document.getElementById("ach-list");
            const counter = document.getElementById("ach-count");
            if (!el) return;
            const owned = checkAchievements();
            if (counter) counter.innerText = owned.size + " / " + ACHIEVEMENTS.length;
            el.innerHTML = ACHIEVEMENTS.map(a => `
                <div class="tele-row ${owned.has(a.id) ? "" : "locked"}"
                     style="grid-template-columns:1fr 90px; ${owned.has(a.id) ? "" : "opacity:0.45;"}">
                    <span style="color:${owned.has(a.id) ? "var(--amber-bright)" : "var(--ash)"};">
                        ${owned.has(a.id) ? "🏅" : "○"} ${escHtml(a.name)}
                    </span>
                    <span style="text-align:right; font-size:9px; color:var(--ash);">
                        ${owned.has(a.id) ? "ПОЛУЧЕНО" : escHtml(a.hint)}
                    </span>
                </div>`).join("");
        }

        /* ---------- ИИ-КОУЧ ---------- */

        function coachAdvice() {
            const items = [];
            const total = getTotalXp();
            const weak = weakestPillar();
            const strong = strongestPillar();

            // 1. Курс по слабому вектору
            const done = new Set(state.completedCourses || []);
            const candidate = COURSES.find(c => c.pillar === weak && !done.has(c.id));
            if (candidate) {
                items.push({
                    icon: "📚", title: "Подтянуть " + PILLAR_RU[weak],
                    text: `Слабый вектор — ${PILLAR_RU[weak]} (${pillarXp(weak)} XP). `
                        + `Начните курс «${candidate.title}».`,
                    action: `openCourse('${candidate.id}')`, actionLabel: "ОТКРЫТЬ КУРС"
                });
            }

            // 2. Сон
            const sl = sleepStats();
            if (!sl) {
                items.push({
                    icon: "🌙", title: "Записать сон",
                    text: "Без данных о сне нельзя оценить восстановление. "
                        + "Запишите прошлую ночь в разделе «Здоровье».",
                    action: "switchView('health')", actionLabel: "ЗАПИСАТЬ"
                });
            } else if (sl.avg < 7) {
                items.push({
                    icon: "🌙", title: "Сон на 30 минут раньше",
                    text: `Сейчас в среднем ${sl.avg.toFixed(1)} ч. Недостаток сна `
                        + "снижает волю и концентрацию сильнее любой мотивации.",
                    action: "switchView('health')", actionLabel: "ПОДРОБНЕЕ"
                });
            } else if (sl.spread > 45) {
                items.push({
                    icon: "🌙", title: "Стабилизировать режим",
                    text: `Время отхода ко сну скачет на ±${Math.round(sl.spread)} мин. `
                        + "Ровное время засыпания даёт больше, чем лишний час сна.",
                    action: "switchView('health')", actionLabel: "ПОДРОБНЕЕ"
                });
            }

            // 3. Давление из журнала
            const log = Array.isArray(state.bpLog) ? state.bpLog : [];
            if (log.length) {
                const avgSys = Math.round(log.reduce((a, e) => a + e.sys, 0) / log.length);
                if (avgSys >= 135) {
                    items.push({
                        icon: "🩺", title: "Давление повышено",
                        text: `Среднее систолическое ${avgSys}. Это повод к врачу, `
                            + "а не только к тренировкам.",
                        action: "switchView('health')", actionLabel: "ЖУРНАЛ"
                    });
                }
            }

            // 4. Интересы и работа
            const interests = Array.isArray(state.interests) ? state.interests : [];
            if (interests.length) {
                const wanted = new Set();
                interests.forEach(id => {
                    const it = INTERESTS.find(x => x.id === id);
                    if (it) wanted.add(it.pillar);
                });
                const pick = COURSES.find(c => wanted.has(c.pillar) && !done.has(c.id));
                if (pick) {
                    items.push({
                        icon: "🎯", title: "Под ваши интересы",
                        text: `Учитывая выбранные интересы, логично идти в `
                            + `«${pick.title}».`,
                        action: `openCourse('${pick.id}')`, actionLabel: "ОТКРЫТЬ"
                    });
                }
            } else {
                items.push({
                    icon: "🎯", title: "Укажите интересы",
                    text: "Выберите сферы ниже — коуч начнёт подбирать курсы под них.",
                    action: null
                });
            }

            // 5. Работа
            const work = (state.work || "").trim();
            if (work) {
                const w = work.toLowerCase();
                const map = [
                    { re: /(разраб|программ|ит|инженер|информат|айти)/, pillar: "career", tip: "Курс «Управление временем» и «Глубокая работа» помогут держать темп без выгорания." },
                    { re: /(маркет|продаж|клиент|менедж|бизнес)/, pillar: "connections", tip: "Усильте «Переговоры» и «Деловую переписку» — это прямо влияет на доход." },
                    { re: /(учё|студент|школ|наук|исслед)/, pillar: "mind", tip: "«Наука обучения» и «Дворец памяти» дадут больше, чем лишние часы конспектов." },
                    { re: /(врач|медиц|тренер|спорт|фитнес)/, pillar: "body", tip: "Врачам и тренерам важно своим примером: «Сон и циркадные ритмы» плюс «Сила дома»." },
                ];
                const hit = map.find(m => m.re.test(w));
                if (hit) {
                    items.push({
                        icon: "💼", title: "Про вашу работу",
                        text: hit.tip,
                        action: `switchView('courses')`, actionLabel: "К КУРСАМ"
                    });
                }
            }

            // 6. Серия и задания
            ensureQuests();
            const doneQ = (state.quests.done || []).length;
            if (doneQ < 3) {
                items.push({
                    icon: "🔥", title: "Закрыть задания дня",
                    text: `Выполнено ${doneQ} из 3. Все три задания дают +1 к серии.`,
                    action: null
                });
            }

            return { items: items.slice(0, 6), weak, strong, total };
        }

        function renderCoach() {
            const el = document.getElementById("coach-plan");
            const dateEl = document.getElementById("coach-date");
            if (!el) return;
            if (dateEl) dateEl.innerText = todayKey();

            const { items, weak, strong, total } = coachAdvice();
            el.innerHTML = `
                <div style="font-size:10px; color:var(--ash); margin-bottom:10px;">
                    Всего ${total} XP · сильный вектор: ${PILLAR_RU[strong]} ·
                    слабый: ${PILLAR_RU[weak]}
                </div>
                ${items.map((it, i) => `
                    <div class="coach-card">
                        <div class="coach-head">
                            <span class="coach-icon">${it.icon}</span>
                            <span class="coach-title">${escHtml(it.title)}</span>
                        </div>
                        <div class="coach-text">${escHtml(it.text)}</div>
                        ${it.action ? `<button class="t-btn" style="margin-top:6px; font-size:9px; padding:7px 10px;"
                                onclick="${it.action}">${escHtml(it.actionLabel || "ОТКРЫТЬ")}</button>` : ""}
                    </div>`).join("")}`;
        }

        function refreshCoach() {
            playSoftClick(600);
            renderCoach();
            showToast("ПЛАН ОБНОВЛЁН");
        }

        /* ---------- АРЕНА: ДУЭЛИ И ПРОФИЛИ ---------- */

        function duelScore(user, pillar) {
            if (pillar === "total") {
                return (user.mind || 0) + (user.body || 0) + (user.inner_state || 0)
                    + (user.career || 0) + (user.connections || 0);
            }
            return Number(user[pillar]) || 0;
        }

        function myScores() {
            return {
                mind: pillarXp("mind"), body: pillarXp("body"),
                inner_state: pillarXp("inner_state"), career: pillarXp("career"),
                connections: pillarXp("connections"),
            };
        }

        function renderDuelList() {
            const sel = document.getElementById("duel-pillar");
            const list = document.getElementById("duel-list");
            // sel.options может отсутствовать, если разметка ещё не отрисована
            if (!sel || !list || !sel.options) return;

            if (sel.options.length <= 1) {
                PILLARS.forEach(p => {
                    const o = document.createElement("option");
                    o.value = p.id; o.textContent = p.short;
                    sel.appendChild(o);
                });
                sel.onchange = renderDuelList;
            }

            const pillar = sel.value || "total";
            const mine = duelScore(myScores(), pillar);
            const rivals = Array.isArray(state.rivals) ? state.rivals : [];

            list.innerHTML = rivals.map((r, idx) => {
                const theirs = duelScore(r, pillar);
                const win = mine >= theirs;
                const gap = Math.abs(mine - theirs);
                return `
                    <div class="duel-row">
                        <div class="duel-top">
                            <span class="duel-name" onclick="openRivalProfile(${idx})">
                                ${escHtml(r.username || "СОПЕРНИК")} <small>(профиль)</small>
                            </span>
                            <span class="duel-score">
                                <b style="color:${win ? "#8fd6b4" : "#d96b43"};">${mine}</b>
                                <span style="color:var(--ash);"> : </span>
                                <b style="color:${win ? "#d96b43" : "#8fd6b4"};">${theirs}</b>
                            </span>
                        </div>
                        <div class="duel-bar">
                            <div class="duel-fill" style="width:${Math.min(100, (mine / Math.max(1, mine + theirs)) * 100)}%;"></div>
                        </div>
                        <div class="duel-actions">
                            <span style="font-size:9px; color:var(--ash);">
                                ${win ? "вы сильнее на " + gap : "отстаёте на " + gap}
                            </span>
                            <button class="t-btn" style="font-size:9px; padding:6px 9px;"
                                    onclick="startDuel(${idx}, '${pillar}')">ВЫЗВАТЬ · 50 XP</button>
                        </div>
                    </div>`;
            }).join("");
        }

        /* Дуэль: ставка 50 XP, шанс победы зависит от разницы сил.
           Реализовано локально — это игровая механика, а не денежная. */
        function startDuel(idx, pillar) {
            const rivals = Array.isArray(state.rivals) ? state.rivals : [];
            const r = rivals[idx];
            if (!r) return;
            const mine = duelScore(myScores(), pillar);
            const theirs = duelScore(r, pillar);
            const total = Math.max(1, mine + theirs);
            const chance = Math.min(0.85, Math.max(0.15, mine / total));

            const stake = 50;
            const realPillar = pillar === "total" ? weakestPillar() : pillar;
            if (pillar !== "total" && pillarXp(pillar) < stake) {
                showToast("НЕДОСТАТОЧНО XP В ЭТОМ ВЕКТОРЕ");
                playGentleError();
                return;
            }
            if (pillar === "total" && getTotalXp() < stake) {
                showToast("НЕДОСТАТОЧНО XP");
                playGentleError();
                return;
            }

            const win = Math.random() < chance;
            if (win) {
                state.stats[realPillar].xp += stake;
                burstParticles();
                floatXp(stake);
                showToast(`ПОБЕДА НАД ${r.username}! +${stake} XP`);
                playSuccessChord();
            } else {
                state.stats[realPillar].xp = Math.max(0, state.stats[realPillar].xp - stake);
                playGentleError();
                showToast(`ПОРАЖЕНИЕ ОТ ${r.username}. −${stake} XP`);
            }
            saveState();
            renderAll();
        }

        function openRivalProfile(idx) {
            const rivals = Array.isArray(state.rivals) ? state.rivals : [];
            const r = rivals[idx];
            if (!r) return;
            const mine = myScores();
            const modal = document.getElementById("modal-rival");
            const title = document.getElementById("rival-title");
            const body = document.getElementById("rival-body");
            if (!modal || !body) return;

            if (title) title.innerText = "ПРОФИЛЬ: " + String(r.username || "СОПЕРНИК").toUpperCase();
            body.innerHTML = PILLARS.map(p => {
                const m = mine[p.id] || 0;
                const t = Number(r[p.id]) || 0;
                const diff = m - t;
                const color = diff >= 0 ? "#8fd6b4" : "#d96b43";
                return `
                    <div class="tele-row" style="grid-template-columns:1fr 60px 60px 64px;">
                        <span>${escHtml(p.short)}</span>
                        <span style="text-align:right; color:var(--amber-bright);">${t}</span>
                        <span style="text-align:right; color:var(--amber);">${m}</span>
                        <span style="text-align:right; color:${color}; font-weight:700;">
                            ${diff >= 0 ? "+" : ""}${diff}
                        </span>
                    </div>`;
            }).join("") + `
                <div style="font-size:9px; color:var(--ash); margin-top:8px;">
                    Соперник · ваш результат · разница
                </div>`;

            playOpenModal();
            modal.classList.add("open");
        }
"""

MODAL_HTML = """
    <!-- Профиль соперника -->
    <div class="modal-backdrop" id="modal-rival" onclick="if(event.target===this)closeModals()">
        <div class="modal-panel">
            <div class="micro-row">
                <span id="rival-title">ПРОФИЛЬ СОПЕРНИКА</span>
                <button class="t-btn" onclick="closeModals()">✕</button>
            </div>
            <div id="rival-body"></div>
        </div>
    </div>
"""

STYLE = """
        /* ===== НОВЫЕ МОДУЛИ ===== */
        .interest-grid {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
        }
        .interest-chip {
            font-family: 'JetBrains Mono', monospace;
            font-size: 9px;
            letter-spacing: 0.04em;
            padding: 7px 9px;
            background: var(--bg-panel-2);
            color: var(--ash);
            border: 1px solid var(--line);
            cursor: pointer;
            transition: all 0.16s ease;
        }
        .interest-chip.on {
            color: #0b0b0d;
            background: var(--amber);
            border-color: var(--amber-bright);
            font-weight: 700;
        }

        .coach-card {
            border: 1px solid var(--line);
            background: var(--bg-panel-2);
            padding: 10px 11px;
            margin-bottom: 8px;
            animation: cardIn 0.35s ease backwards;
        }
        .coach-head { display: flex; align-items: center; gap: 8px; margin-bottom: 5px; }
        .coach-icon { font-size: 15px; }
        .coach-title {
            font-size: 11px; font-weight: 700; color: var(--amber-bright);
            letter-spacing: 0.03em;
        }
        .coach-text { font-size: 10px; color: var(--text); line-height: 1.5; }

        .quest-row {
            display: flex; align-items: center; gap: 9px;
            padding: 9px 4px;
            border-bottom: 1px solid var(--line);
            cursor: pointer;
            font-size: 11px;
            transition: background-color 0.16s ease;
        }
        .quest-row:active { background: rgba(226, 190, 125, 0.06); }
        .quest-row.done .quest-text { color: var(--ash); text-decoration: line-through; }
        .quest-mark { color: var(--amber); font-size: 13px; width: 14px; }
        .quest-text { flex: 1; }

        .duel-row {
            border: 1px solid var(--line);
            background: var(--bg-panel-2);
            padding: 9px 10px;
            margin-bottom: 7px;
        }
        .duel-top { display: flex; justify-content: space-between; align-items: center; }
        .duel-name { font-size: 11px; color: var(--amber-bright); cursor: pointer; }
        .duel-name small { color: var(--ash); font-size: 8px; }
        .duel-score { font-size: 12px; font-family: 'Rajdhani', sans-serif; }
        .duel-bar {
            height: 4px; background: var(--line); margin: 6px 0; overflow: hidden;
        }
        .duel-fill {
            height: 100%;
            background: linear-gradient(90deg, var(--amber-dim), var(--amber-bright));
            transition: width 0.6s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .duel-actions { display: flex; justify-content: space-between; align-items: center; }
"""


def insert_before(text: str, anchor: str, payload: str, label: str) -> str:
    pos = text.find(anchor)
    if pos == -1:
        print(f"  ЯКОРЬ НЕ НАЙДЕН: {label}")
        return text
    return text[:pos] + payload + text[pos:]


def main() -> int:
    if not HTML.is_file():
        print(f"Не найден {HTML}")
        return 1

    html = HTML.read_text(encoding="utf-8")

    if MARK in html:
        print("Модули уже добавлены — ничего не меняю.")
        return 0

    # --- стили -------------------------------------------------------------
    html = insert_before(html, "    </style>", STYLE, "style")

    # --- кнопка в доке -----------------------------------------------------
    anchor_dock = ('<button class="dock-btn" data-view="records" onclick="switchView(\'records\')">'
                   '<span class="dock-num">06</span>РЕКОРДЫ</button>')
    html = insert_before(html, anchor_dock, DOCK_BUTTON, "dock")
    # кнопка должна идти ПОСЛЕ records — поправим: вставка была до анкера,
    # переносим её в конец
    html = html.replace(DOCK_BUTTON + anchor_dock, anchor_dock + DOCK_BUTTON, 1)

    # --- экран коуча -------------------------------------------------------
    html = insert_before(html, '        <section id="view-records" class="view">',
                         COACH_VIEW, "coach view")

    # --- сон в разделе здоровья -------------------------------------------
    pos = html.find('        <section id="view-health" class="view">')
    if pos != -1:
        end = pos + len('        <section id="view-health" class="view">') + 1
        html = html[:end] + SLEEP_PANEL + html[end:]

    # --- аналитика в профиле ----------------------------------------------
    anchor_skills = "ПОДТВЕРЖДЁННЫЕ УМЕНИЯ И НАВЫКИ"
    pos = html.find(anchor_skills)
    if pos != -1:
        panel_start = html.rfind('            <div class="t-panel">', 0, pos)
        if panel_start != -1:
            html = html[:panel_start] + PROFILE_EXTRA + html[panel_start:]

    # --- арена -------------------------------------------------------------
    pos = html.find('        <section id="view-arena" class="view">')
    if pos != -1:
        end = pos + len('        <section id="view-arena" class="view">') + 1
        html = html[:end] + ARENA_EXTRA + html[end:]

    # --- настройки: интересы ----------------------------------------------
    # Вставляем СТРОГО после строки с полем имени, не полагаясь на </label>:
    # этот input может быть не обёрнут в label, и поиск закрывающего тега
    # увёл бы вставку далеко вперёд.
    pos = html.find('id="inp-username"')
    if pos != -1:
        line_end = html.find("\n", pos)
        if line_end != -1:
            html = html[:line_end + 1] + SETTINGS_EXTRA + html[line_end + 1:]

    # --- модальное окно профиля соперника ---------------------------------
    # ВАЖНО: вставлять нужно ПОСЛЕ </script>, а не перед ним — иначе HTML
    # окажется внутри JS-блока и скрипт перестанет разбираться.
    html = insert_before(html, "</body>", MODAL_HTML, "rival modal")

    # --- состояние ---------------------------------------------------------
    anchor_rivals = "            rivals: ["
    state_extra = (
        "            interests: [],\n"
        "            work: \"\",\n"
        "            sleepLog: [],\n"
        "            quests: { date: \"\", done: [], claimed: false },\n"
        "            achievements: [],\n"
    )
    html = insert_before(html, anchor_rivals, state_extra, "state fields")

    # --- renderAll ---------------------------------------------------------
    anchor_render = "            renderRecords();\n            syncSettingsUI();"
    render_extra = ("            renderRecords();\n"
                    "            renderCoach();\n"
                    "            renderSleep();\n"
                    "            renderBodyAnalytics();\n"
                    "            renderQuests();\n"
                    "            renderAchievements();\n"
                    "            renderInterests();\n"
                    "            renderDuelList();\n"
                    "            syncSettingsUI();")
    html = html.replace(anchor_render, render_extra, 1)

    # --- JS ----------------------------------------------------------------
    html = insert_before(html, "        (function init() {", JS, "js")

    # --- switchView: добавить coach в порядок ------------------------------
    html = html.replace(
        'const order = ["home", "courses", "arena", "profile"];',
        'const order = ["home", "courses", "arena", "profile", "health", "records", "coach"];',
        1,
    )

    HTML.write_text(html, encoding="utf-8")
    print("Готово: добавлены коуч, сон, аналитика, задания, достижения, дуэли.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
