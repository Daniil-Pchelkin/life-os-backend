-- Synapse — PostgreSQL Schema (Neon)
--
-- Изменения по безопасности относительно v1:
--   * добавлена таблица `courses` — награда за курс теперь живёт на сервере,
--     а не приходит от клиента (см. main.py, /courses/complete);
--   * CHECK-ограничения запрещают отрицательный/абсурдный XP даже при ошибке
--     в коде приложения (defence in depth);
--   * `workout_submissions.xp_reward` фиксирован на 90 через CHECK:
--     награда не зависит от того, что прислал клиент;
--   * индексы под запросы лидерборда и модерации.
--
-- Скрипт идемпотентный: его можно прогонять повторно.

BEGIN;

-- ---------------------------------------------------------------------------
-- Пользователи
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS users (
    telegram_id BIGINT PRIMARY KEY,
    username VARCHAR(64) NOT NULL DEFAULT 'ОПЕРАТОР_01',
    total_xp INTEGER NOT NULL DEFAULT 0,
    streak_days INTEGER NOT NULL DEFAULT 1,
    duel_wins INTEGER NOT NULL DEFAULT 0,
    duel_losses INTEGER NOT NULL DEFAULT 0,
    last_active DATE DEFAULT CURRENT_DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT users_total_xp_non_negative CHECK (total_xp >= 0),
    CONSTRAINT users_streak_non_negative CHECK (streak_days >= 0),
    CONSTRAINT users_duel_wins_non_negative CHECK (duel_wins >= 0),
    CONSTRAINT users_duel_losses_non_negative CHECK (duel_losses >= 0)
);

-- ---------------------------------------------------------------------------
-- Столпы (векторы) и каталог курсов
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS user_pillars (
    id SERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    pillar_name VARCHAR(32) NOT NULL CHECK (pillar_name IN ('mind', 'body', 'inner_state', 'career', 'connections')),
    level INTEGER NOT NULL DEFAULT 1,
    xp INTEGER NOT NULL DEFAULT 0,
    UNIQUE (telegram_id, pillar_name),
    CONSTRAINT user_pillars_xp_non_negative CHECK (xp >= 0),
    CONSTRAINT user_pillars_level_positive CHECK (level >= 1)
);

-- Каталог курсов = источник истины о награде.
-- Исправить: раньше `xp_awarded` приходил из тела запроса, то есть клиент
-- мог написать 500 и получить максимум.
CREATE TABLE IF NOT EXISTS courses (
    course_id VARCHAR(64) PRIMARY KEY,
    title VARCHAR(160) NOT NULL,
    pillar_name VARCHAR(32) NOT NULL CHECK (pillar_name IN ('mind', 'body', 'inner_state', 'career', 'connections')),
    xp_reward INTEGER NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT courses_xp_reward_range CHECK (xp_reward > 0 AND xp_reward <= 500)
);

-- ---------------------------------------------------------------------------
-- Прохождения курсов
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS course_completions (
    id SERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    course_id VARCHAR(64) NOT NULL REFERENCES courses(course_id) ON DELETE RESTRICT,
    skill_name VARCHAR(120) NOT NULL,
    pillar_name VARCHAR(32) NOT NULL CHECK (pillar_name IN ('mind', 'body', 'inner_state', 'career', 'connections')),
    quiz_score INTEGER NOT NULL,
    xp_awarded INTEGER NOT NULL,
    completed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    -- Один курс — один раз на человека. Это второй рубеж после
    -- ON CONFLICT DO NOTHING: повторная награда невозможна и на уровне БД.
    UNIQUE (telegram_id, course_id),
    CONSTRAINT course_completions_quiz_score_range CHECK (quiz_score >= 0),
    CONSTRAINT course_completions_xp_awarded_range CHECK (xp_awarded >= 0 AND xp_awarded <= 500)
);

-- ---------------------------------------------------------------------------
-- Тренировки на модерацию
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS workout_submissions (
    id SERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    workout_title VARCHAR(160) NOT NULL,
    video_file_id TEXT NOT NULL,
    xp_reward INTEGER NOT NULL DEFAULT 90,
    note TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    moderator_reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    reviewed_at TIMESTAMP WITH TIME ZONE,
    -- Награда за тренировку фиксирована. Если продукт потребует диапазон,
    -- поменяйте константу здесь И в main.WORKOUT_XP_REWARD — но не давайте
    -- клиенту задавать её напрямую.
    CONSTRAINT workout_xp_reward_fixed CHECK (xp_reward = 90)
);

-- Ускоряет выборку ожидающих модерации и подсчёты по пользователю.
CREATE INDEX IF NOT EXISTS idx_workout_submissions_pending
    ON workout_submissions (status, created_at DESC)
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_workout_submissions_telegram_id
    ON workout_submissions (telegram_id);

-- Защита от спама на уровне БД: не больше 20 заявок в сутки на человека.
-- (Приложение тоже ограничивает rate limit — это независимый слой.)
CREATE OR REPLACE FUNCTION enforce_workout_daily_quota() RETURNS TRIGGER AS $$
BEGIN
    IF (SELECT COUNT(*) FROM workout_submissions
        WHERE telegram_id = NEW.telegram_id
          AND created_at > NOW() - INTERVAL '24 hours') >= 20 THEN
        RAISE EXCEPTION 'daily workout submission quota exceeded'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_workout_daily_quota ON workout_submissions;
CREATE TRIGGER trg_workout_daily_quota
    BEFORE INSERT ON workout_submissions
    FOR EACH ROW EXECUTE FUNCTION enforce_workout_daily_quota();

-- ---------------------------------------------------------------------------
-- Дуэли
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS duels (
    id SERIAL PRIMARY KEY,
    challenger_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    opponent_id BIGINT REFERENCES users(telegram_id) ON DELETE SET NULL,
    opponent_username VARCHAR(64) NOT NULL,
    pillar_name VARCHAR(32) NOT NULL CHECK (pillar_name IN ('mind', 'body', 'inner_state', 'career', 'connections')),
    stake_xp INTEGER NOT NULL DEFAULT 250,
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'FINISHED', 'CANCELLED')),
    ends_at TIMESTAMP WITH TIME ZONE DEFAULT (NOW() + INTERVAL '7 days'),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT duels_stake_range CHECK (stake_xp > 0 AND stake_xp <= 1000),
    CONSTRAINT duels_no_self_duel CHECK (opponent_id IS NULL OR opponent_id <> challenger_id)
);

CREATE INDEX IF NOT EXISTS idx_duels_challenger ON duels (challenger_id);
CREATE INDEX IF NOT EXISTS idx_duels_opponent ON duels (opponent_id);

-- ---------------------------------------------------------------------------
-- Индексы лидерборда
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_users_total_xp ON users (total_xp DESC);
CREATE INDEX IF NOT EXISTS idx_user_pillars_leaderboard ON user_pillars (pillar_name, xp DESC);

-- ---------------------------------------------------------------------------
-- Сид-данные курсов (ДОЛЖНЫ совпадать с COURSES во фронтенде)
-- ---------------------------------------------------------------------------

-- === COURSES_SEED_START ===
-- Сид-данные курсов. Сгенерировано sync_courses.py из COURSES
-- во фронтенде. Вручную не править: значения должны совпадать,
-- иначе награда на сервере разойдётся с приложением.

INSERT INTO courses (course_id, title, pillar_name, xp_reward) VALUES
    ('c_english', 'Английский язык: 30 дней', 'mind', 400),
    ('c_meditation', 'Медитация и управление стрессом', 'inner_state', 460),
    ('c_psycho', 'Психоанализ и личные границы', 'connections', 460),
    ('c_body', 'Биомеханика и восстановление', 'body', 460),
    ('c_mnemonics', 'Мнемотехники: как запоминать всё', 'mind', 340),
    ('c_memory_palace', 'Дворец памяти (скворешник памяти)', 'mind', 420),
    ('c_reading', 'Скорочтение и понимание текста', 'mind', 320),
    ('c_deep_focus', 'Глубокая работа и фокус', 'mind', 360),
    ('c_logic', 'Логика и критическое мышление', 'mind', 380),
    ('c_learning', 'Как учиться: наука обучения', 'mind', 330),
    ('c_notes', 'Система заметок: второй мозг', 'mind', 300),
    ('c_posture', 'Осанка и здоровая спина', 'body', 300),
    ('c_strength', 'Сила дома без зала', 'body', 340),
    ('c_mobility', 'Мобильность и растяжка', 'body', 280),
    ('c_running', 'Бег с нуля до 5 км', 'body', 360),
    ('c_nutrition', 'Питание без диет', 'body', 320),
    ('c_breath', 'Дыхательные практики', 'body', 260),
    ('c_stress', 'Управление стрессом', 'inner_state', 340),
    ('c_anxiety', 'Тревога: рабочие инструменты', 'inner_state', 350),
    ('c_emotions', 'Эмоциональный интеллект', 'inner_state', 330),
    ('c_habits', 'Формирование привычек', 'inner_state', 340),
    ('c_sleep_hygiene', 'Сон и циркадные ритмы', 'inner_state', 360),
    ('c_meditation_skeptic', 'Медитация для скептиков', 'inner_state', 260),
    ('c_boundaries', 'Личные границы', 'inner_state', 300),
    ('c_vision', 'Здоровье глаз и экраны', 'body', 260),
    ('c_time', 'Управление временем', 'career', 330),
    ('c_finance', 'Личные финансы и бюджет', 'career', 340),
    ('c_invest', 'Базовые инвестиции', 'career', 380),
    ('c_negotiation', 'Переговоры', 'career', 350),
    ('c_writing', 'Деловая переписка', 'career', 280),
    ('c_career_growth', 'Карьерный рост', 'career', 350),
    ('c_personal_brand', 'Личный бренд', 'career', 330),
    ('c_smalltalk', 'Светская беседа', 'connections', 280),
    ('c_listening', 'Активное слушание', 'connections', 300),
    ('c_conflict', 'Конфликты без потерь', 'connections', 320),
    ('c_networking', 'Нетворкинг без фальши', 'connections', 300),
    ('c_public', 'Публичные выступления', 'connections', 340),
    ('c_requests', 'Просьбы и отказы', 'connections', 280),
    ('c_trust', 'Доверие и близость', 'connections', 320),
    ('c_nlp_anchoring', 'НЛП-ловушки и якорение', 'connections', 380),
    ('c_covert_provocation', 'Искусство скрытой провокации', 'connections', 420),
    ('c_recruitment_trust', 'Психология вербовки и доверия', 'connections', 400),
    ('c_toxic_patterns', 'Детектор токсичных сценариев', 'connections', 380),
    ('c_group_dynamics', 'Управление групповой динамикой', 'connections', 440),
    ('c_scarcity_manipulation', 'Манипуляции через дефицит и неопределённость', 'connections', 360),
    ('c_cold_rage', 'Холодная ярость: топливо из злости', 'inner_state', 400),
    ('c_antifragility', 'Антихрупкость: закалка ударами', 'inner_state', 420),
    ('c_perfectionism', 'Убийство перфекционизма и синдрома самозванца', 'inner_state', 380),
    ('c_solitude_power', 'Одиночество как полигон силы', 'inner_state', 360),
    ('c_self_sabotage', 'Психоанализ собственных срывов', 'inner_state', 440),
    ('c_skill_hacking', 'Скоростной взлом сложных навыков', 'mind', 380),
    ('c_mental_models', 'Ментальные модели для решений', 'mind', 400),
    ('c_probabilistic_thinking', 'Вероятностное мышление и риски', 'mind', 420),
    ('c_nonverbal_dominance', 'Невербальное доминирование', 'connections', 360),
    ('c_voice_power', 'Голос власти: тембр и тяжёлые паузы', 'connections', 370),
    ('c_relationship_dynamics', 'Динамика отношений без розовых очков', 'connections', 440),
    ('c_financial_audit', 'Жёсткий аудит личных финансов', 'career', 410),
    ('c_solopreneur', 'Мышление предпринимателя-одиночки', 'career', 460),
    ('c_hormones_drive', 'Тестостерон, кортизол и драйв', 'body', 430),
    ('c_hormesis', 'Холод, голод и гормезис', 'body', 450)
ON CONFLICT (course_id) DO UPDATE
    SET title = EXCLUDED.title,
        pillar_name = EXCLUDED.pillar_name,
        xp_reward = EXCLUDED.xp_reward,
        is_active = TRUE;
-- === COURSES_SEED_END ===

-- Согласие на рассылку. DEFAULT TRUE — пользователь явно запустил бота,
-- а /stop выключает. Это «opt-out», т.к. рассылка служебная и тематическая;
-- для маркетинговых требований другого рынка сделайте DEFAULT FALSE.
ALTER TABLE users ADD COLUMN IF NOT EXISTS broadcast_opt_in BOOLEAN NOT NULL DEFAULT TRUE;

-- Пробный период. Дата первого входа фиксируется, когда пользователь впервые
-- открыл Mini App; от неё отсчитываются 3 бесплатных дня.
-- Не даём задним числом: DEFAULT заполняется при создании записи.
ALTER TABLE users ADD COLUMN IF NOT EXISTS trial_started_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS first_seen_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_users_broadcast ON users (telegram_id) WHERE broadcast_opt_in;

-- ---------------------------------------------------------------------------
-- Сохранение прогресса пользователя
--
-- Раньше состояние жило только в localStorage браузера: смена устройства или
-- очистка кэша стирали всё, а «Сбросить прогресс» не работало, потому что
-- сервер не знал о прогрессе. Теперь это основной источник истины.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS user_state (
    telegram_id BIGINT PRIMARY KEY REFERENCES users(telegram_id) ON DELETE CASCADE,
    state JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_state_updated ON user_state (updated_at DESC);

-- Защита от раздувания состояния.
-- Раньше лимит был 64 КБ прямо в CREATE TABLE. С появлением дневника,
-- целей, настроения и привычек этого стало мало: сервер отвечал 413 и
-- НЕ сохранял ничего, пользователь терял прогресс. Поднимаем до 256 КБ
-- и пересоздаём ограничение на уже существующих базах (ALTER работает
-- идемпотентно через DROP IF EXISTS).
ALTER TABLE user_state
    DROP CONSTRAINT IF EXISTS user_state_size_limit;

ALTER TABLE user_state
    ADD CONSTRAINT user_state_size_limit CHECK (octet_length(state::text) <= 262144);

-- ---------------------------------------------------------------------------
-- МОНЕТИЗАЦИЯ: подписки и заказы СБП
--
-- Оплата идёт ТОЛЬКО по СБП через ЮKassa: человек сканирует QR-код в
-- приложении своего банка. Никаких Telegram Stars — их комиссия (~30 %)
-- съедала выручку, а нам важно оставлять людям цену ниже.
-- Продаём РАЗОВЫЕ пакеты (30/60/180/365 дней): списаний «сами собой» нет,
-- поэтому человек не боится забыть отменить подписку.
-- ---------------------------------------------------------------------------

-- Тарифы. Цена хранится НА СЕРВЕРЕ: клиент не может её подменить.
-- Все суммы — В КОПЕЙКАХ (целое): никаких ошибок округления.
CREATE TABLE IF NOT EXISTS plans (
    plan_id VARCHAR(32) PRIMARY KEY,
    title VARCHAR(120) NOT NULL,
    months INTEGER NOT NULL,
    price_kop INTEGER NOT NULL,        -- итоговая цена в копейках
    base_kop INTEGER NOT NULL,         -- цена «без скидки» (months * месячная)
    badge VARCHAR(40),                 -- плашка на витрине: «ВЫГОДНО −46%»
    is_featured BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_lifetime BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT plans_months_reasonable CHECK (
        (is_lifetime AND months = 0) OR (NOT is_lifetime AND months > 0 AND months <= 36)
    ),
    -- минимум ЮKassa — 1 ₽, скидка не может быть больше 90 %
    CONSTRAINT plans_price_positive CHECK (price_kop >= 100 AND base_kop >= price_kop)
);

-- Миграция со старых звёздных цен: колонки в Stars больше не нужны.
ALTER TABLE plans ADD COLUMN IF NOT EXISTS price_kop INTEGER;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS base_kop INTEGER;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS is_lifetime BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE plans DROP COLUMN IF EXISTS price_stars;
ALTER TABLE plans DROP COLUMN IF EXISTS base_stars;
ALTER TABLE plans DROP CONSTRAINT IF EXISTS plans_discount_sane;
ALTER TABLE plans DROP CONSTRAINT IF EXISTS plans_price_limit;
ALTER TABLE plans DROP CONSTRAINT IF EXISTS plans_months_reasonable;
ALTER TABLE plans
    ADD CONSTRAINT plans_months_reasonable CHECK (
        (is_lifetime AND months = 0) OR (NOT is_lifetime AND months > 0 AND months <= 36)
    );

-- Старая таблица платежей в Stars: код её больше не использует, но
-- историю покупок не выбрасываем — переименовываем в архив.
ALTER TABLE IF EXISTS payments RENAME TO stars_payments_legacy;

-- Заказы СБП. token — случайная строка, которая уходит в QR и вебхук;
-- по ней мы находим заказ. Сумма и план записаны ДО оплаты и сверяются
-- с ответом ЮKassa, поэтому заменить цену на «1 рубль» нельзя.
CREATE TABLE IF NOT EXISTS sbp_orders (
    token VARCHAR(64) PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    username VARCHAR(64),
    plan_id VARCHAR(32) NOT NULL REFERENCES plans(plan_id) ON DELETE RESTRICT,
    amount_kop INTEGER NOT NULL,
    promo_code VARCHAR(32),
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'paid', 'failed', 'canceled', 'expired')),
    payment_id VARCHAR(64) UNIQUE,     -- id платежа в ЮKassa
    charge_id VARCHAR(128),            -- id операции/чека
    qr_text TEXT,                      -- строка для QR (СБП) со стороны ЮKassa
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    paid_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT sbp_orders_amount_positive CHECK (amount_kop > 0)
);

CREATE INDEX IF NOT EXISTS idx_sbp_orders_telegram_id
    ON sbp_orders (telegram_id, created_at DESC);

ALTER TABLE sbp_orders ADD COLUMN IF NOT EXISTS qr_text TEXT;

-- Активные подписки. Хранится не «булево», а дата окончания:
-- продление просто увеличивает expires_at.
CREATE TABLE IF NOT EXISTS subscriptions (
    telegram_id BIGINT PRIMARY KEY REFERENCES users(telegram_id) ON DELETE CASCADE,
    plan_id VARCHAR(32) NOT NULL REFERENCES plans(plan_id) ON DELETE RESTRICT,
    started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT subscriptions_dates_ordered CHECK (expires_at > started_at)
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_expiry ON subscriptions (expires_at) WHERE is_active;

-- Промокоды.
--   bonus_days       — сколько дней доступа даёт активация (новый тип кода).
--   discount_percent — старая скидка на тариф (может быть NULL).
-- Один код может быть либо «дни доступа», либо «скидка», либо и то и то.
CREATE TABLE IF NOT EXISTS promo_codes (
    code VARCHAR(32) PRIMARY KEY,
    bonus_days INTEGER NOT NULL DEFAULT 0,
    discount_percent INTEGER NOT NULL DEFAULT 0,
    max_uses INTEGER,
    used_count INTEGER NOT NULL DEFAULT 0,
    valid_until TIMESTAMP WITH TIME ZONE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    lifetime BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT promo_discount_range CHECK (discount_percent >= 0 AND discount_percent <= 90),
    CONSTRAINT promo_used_non_negative CHECK (used_count >= 0),
    CONSTRAINT promo_bonus_days_range CHECK (bonus_days >= 0 AND bonus_days <= 365)
);

-- Кто уже активировал код: один и тот же код одним человеком — один раз.
CREATE TABLE IF NOT EXISTS promo_redemptions (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    code VARCHAR(32) NOT NULL REFERENCES promo_codes(code) ON DELETE CASCADE,
    days_granted INTEGER NOT NULL,
    redeemed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    UNIQUE (telegram_id, code)
);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_code ON promo_redemptions (code);

-- ---------------------------------------------------------------------------
-- Сид-данные тарифов.
-- Базовая цена месяца — 299 ₽; скидки за длинный срок считаются от неё.
-- Цены снижены на ~30% в декабре 2026: 174 / 314 / 623 / 1043 ₽.
-- «Навсегда» — разовый платёж 2 690 ₽ без срока (is_lifetime = TRUE).
-- ---------------------------------------------------------------------------

INSERT INTO plans (plan_id, title, months, price_kop, base_kop, badge, is_featured, sort_order, is_lifetime) VALUES
    ('m1',  '1 месяц',      1,  17400,  29900, NULL,                  FALSE, 1, FALSE),
    ('m2',  '2 месяца',     2,  31400,  59800, '−47%',                FALSE, 2, FALSE),
    ('m6',  '6 месяцев',    6,  62300, 179400, '−65%  ВЫГОДНО',       TRUE,  3, FALSE),
    ('m12', '12 месяцев',  12, 104300, 358800, '−71%  МАКСИМУМ',     FALSE, 4, FALSE),
    ('forever', 'Навсегда', 0, 269000, 269000, '∞ НАВСЕГДА',          FALSE, 5, TRUE)
ON CONFLICT (plan_id) DO UPDATE
    SET title = EXCLUDED.title,
        months = EXCLUDED.months,
        price_kop = EXCLUDED.price_kop,
        base_kop = EXCLUDED.base_kop,
        badge = EXCLUDED.badge,
        is_featured = EXCLUDED.is_featured,
        sort_order = EXCLUDED.sort_order,
        is_lifetime = EXCLUDED.is_lifetime,
        is_active = TRUE;

-- Теперь, когда старые строки заполнены, цены можно объявить обязательными.
ALTER TABLE plans ALTER COLUMN price_kop SET NOT NULL;
ALTER TABLE plans ALTER COLUMN base_kop SET NOT NULL;
ALTER TABLE plans DROP CONSTRAINT IF EXISTS plans_price_positive;
ALTER TABLE plans
    ADD CONSTRAINT plans_price_positive CHECK (price_kop >= 100 AND base_kop >= price_kop);

COMMIT;

-- ===========================================================================
-- РЕФЕРАЛЫ: награды за приглашённых друзей
--
-- Пригласивший получает 3 дня доступа, приглашённый — 2 дня.
-- Дни храним отдельным счётчиком `bonus_days`, а НЕ сдвигом
-- trial_started_at: сдвиг ломает логику «осталось дней пробного периода»
-- и не работает для оплаченной подписки. access.check_access()
-- прибавляет bonus_days и к пробному периоду, и к дате окончания подписки.
--
-- Блок идемпотентный: его можно применять повторно (как и весь файл).
-- ===========================================================================

BEGIN;

-- Бонусные дни пользователя. Накапливаются: 3 + 2 + 3 ... = столько дней.
-- NOT NULL DEFAULT 0 — существующие строки получают 0 автоматически.
ALTER TABLE users ADD COLUMN IF NOT EXISTS bonus_days INTEGER NOT NULL DEFAULT 0;

-- Защита «в глубину»: бонус не может уйти в минус даже при ошибке в коде.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_bonus_days_non_negative;
ALTER TABLE users ADD CONSTRAINT users_bonus_days_non_negative CHECK (bonus_days >= 0);

-- Сколько дней доступа человек уже получил ПРОМОКОДАМИ. Отдельная колонка,
-- чтобы работал предел накопления по кодам и чтобы дни за друзей не
-- считались промо-днями.
ALTER TABLE users ADD COLUMN IF NOT EXISTS promo_bonus_days INTEGER NOT NULL DEFAULT 0;

-- --- Промокоды, дающие дни доступа ------------------------------------------
-- Раньше код давал только скидку на тариф. Теперь он может выдавать дни
-- доступа напрямую (см. `bonus_days` в promo_codes).
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS bonus_days INTEGER NOT NULL DEFAULT 0;

-- Старое ограничение требовало discount_percent > 0. Коду «только дни
-- доступа» скидка не нужна, поэтому правило ослаблено до >= 0.
ALTER TABLE promo_codes DROP CONSTRAINT IF EXISTS promo_discount_range;
ALTER TABLE promo_codes ADD CONSTRAINT promo_discount_range
    CHECK (discount_percent >= 0 AND discount_percent <= 90);

ALTER TABLE promo_codes DROP CONSTRAINT IF EXISTS promo_bonus_days_range;
ALTER TABLE promo_codes ADD CONSTRAINT promo_bonus_days_range
    CHECK (bonus_days >= 0 AND bonus_days <= 365);

-- Кто уже активировал код. UNIQUE(telegram_id, code) — та же защита,
-- что и у referrals: повторное нажатие не начислит дни второй раз.
CREATE TABLE IF NOT EXISTS promo_redemptions (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    code VARCHAR(32) NOT NULL REFERENCES promo_codes(code) ON DELETE CASCADE,
    days_granted INTEGER NOT NULL,
    redeemed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    UNIQUE (telegram_id, code)
);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_code ON promo_redemptions (code);

-- Кто кого пригласил. Строка создаётся в момент ПЕРВОГО запуска
-- приглашённого — награду задним числом получить нельзя.
--
-- invitee_id UNIQUE — ключевая защита идемпотентности: /start по той же
-- ссылке (или любой другой) во второй раз уже не вставит строку, поэтому
-- бонус не начислится повторно. Один приглашённый = одно начисление.
CREATE TABLE IF NOT EXISTS referrals (
    id BIGSERIAL PRIMARY KEY,
    referrer_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    invitee_id BIGINT NOT NULL UNIQUE REFERENCES users(telegram_id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    -- TRUE выставляется только после фактического начисления дней.
    -- Если транзакция упала, строка откатывается целиком — «полунаград» нет.
    rewarded BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT referrals_no_self_invite CHECK (referrer_id <> invitee_id)
);

-- Подсчёт «сколько друзей привел пользователь» для /invite и статистики.
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals (referrer_id, created_at DESC);

COMMIT;

-- ===========================================================================
-- АРЕНА «ПОЛИГОН»: блиц, споры, рейтинг
--
-- Почему это в БД, а не в localStorage
-- ------------------------------------
-- Раньше «арена» была выдумкой фронтенда: соперники — из state.rivals,
-- рейтинг — в localStorage. С реальными людьми так нельзя: если исход боя
-- считает клиент, победитель определяется тем, кто откроет DevTools.
-- Поэтому матчи, ответы, рейтинг и решения судьи живут здесь.
--
-- Инварианты, которые держит СХЕМА (второй рубеж после кода):
--   * один исход нельзя записать дважды  -> UNIQUE(match_id, telegram_id, q_index);
--     плюс ON CONFLICT DO NOTHING в arena.submit_answer;
--   * нельзя играть с самим собой        -> CHECK (host_id <> guest_id);
--   * нельзя заблокировать самого себя   -> CHECK (a_id <> b_id) + нормализация пары;
--   * спор не принимает дубль раунда     -> UNIQUE(match_id, author_id, round);
--   * спор судится ровно один раз        -> UNIQUE на arena_judgements.match_id;
--   * зритель голосует один раз          -> UNIQUE(match_id, voter_id).
--
-- Блок идемпотентный: CREATE TABLE IF NOT EXISTS, ADD COLUMN IF NOT EXISTS,
-- DROP CONSTRAINT IF EXISTS + ADD. Таблица users создана ВЫШЕ, как и
-- user_pillars и last_active — арена их только дополняет.
-- ===========================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Расширение users: рейтинг и статистика арены.
--
-- Рейтинг живёт В users, а не в отдельной таблице: он нужен в каждом
-- запросе лидерборда и в профиле, а JOIN на каждое чтение — лишний.
-- NOT NULL DEFAULT 1200 — существующие строки получают стартовый рейтинг.
-- ---------------------------------------------------------------------------
ALTER TABLE users ADD COLUMN IF NOT EXISTS arena_rating INTEGER NOT NULL DEFAULT 1200;
ALTER TABLE users ADD COLUMN IF NOT EXISTS arena_wins INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS arena_losses INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS arena_draws INTEGER NOT NULL DEFAULT 0;

-- Диапазон рейтинга дублирует arena.MIN_RATING / arena.MAX_RATING
-- (check_arena_schema.py сверяет числа). Это защита «в глубину»: даже при
-- ошибке в коде абсурдный рейтинг в таблицу не попадёт.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_arena_rating_range;
ALTER TABLE users ADD CONSTRAINT users_arena_rating_range
    CHECK (arena_rating >= 100 AND arena_rating <= 5000);

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_arena_stats_non_negative;
ALTER TABLE users ADD CONSTRAINT users_arena_stats_non_negative
    CHECK (arena_wins >= 0 AND arena_losses >= 0 AND arena_draws >= 0);

-- ---------------------------------------------------------------------------
-- Матчи: и блиц, и спор живут в одной таблице.
--
-- Почему одна таблица, а не две: общие поля (участники, статус, дедлайны,
-- рейтинговые дельты, флаги награды и модерации) совпадают, а различие —
-- в kind. Две таблицы удвоили бы весь код модерации и отката рейтинга.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS arena_matches (
    id BIGSERIAL PRIMARY KEY,
    kind VARCHAR(8) NOT NULL CHECK (kind IN ('blitz', 'spar')),
    pillar VARCHAR(32) CHECK (pillar IS NULL OR pillar IN
        ('mind', 'body', 'inner_state', 'career', 'connections')),
    -- Тема спора: topic_id — из банка SPAR_TOPICS, topic_text — снимок
    -- текста на момент создания. Снимок нужен, чтобы правка контента не
    -- меняла уже открытые споры.
    topic_id VARCHAR(32),
    topic_text VARCHAR(200),
    status VARCHAR(12) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'finished', 'cancelled', 'voided')),
    host_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    -- guest_id NULL, пока соперник не найден: очередь блица — это строки
    -- со status='pending' и guest_id IS NULL (отдельная таблица очереди не
    -- нужна и не должна появиться: две сущности разошлись бы).
    guest_id BIGINT REFERENCES users(telegram_id) ON DELETE SET NULL,
    host_name VARCHAR(64) NOT NULL,
    guest_name VARCHAR(64),
    host_score INTEGER NOT NULL DEFAULT 0,
    guest_score INTEGER NOT NULL DEFAULT 0,
    -- NULL в winner_id = ничья.
    winner_id BIGINT,
    round_ends_at TIMESTAMP WITH TIME ZONE,
    round_started_at TIMESTAMP WITH TIME ZONE,
    host_deadline TIMESTAMP WITH TIME ZONE,
    guest_deadline TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    started_at TIMESTAMP WITH TIME ZONE,
    finished_at TIMESTAMP WITH TIME ZONE,
    -- Рейтинговые дельты сохраняются, чтобы модератор мог откатить ровно
    -- начисленное. Обратный пересчёт испортил бы другие матчи: за время
    -- между матчем и решением рейтинг успевает измениться.
    host_delta INTEGER NOT NULL DEFAULT 0,
    guest_delta INTEGER NOT NULL DEFAULT 0,
    rating_counted BOOLEAN NOT NULL DEFAULT FALSE,
    xp_awarded BOOLEAN NOT NULL DEFAULT FALSE,
    flagged BOOLEAN NOT NULL DEFAULT FALSE,
    suspicion INTEGER NOT NULL DEFAULT 0,
    void_reason VARCHAR(300),
    voided_at TIMESTAMP WITH TIME ZONE,
    -- План вопросов блица фиксируется при создании: если контент обновится
    -- посреди матча, игроки всё равно доиграют те же вопросы.
    question_plan JSONB,
    match_seed VARCHAR(32),
    rounds_total INTEGER NOT NULL DEFAULT 6,
    -- Суммарное время ответов: тай-брейк при равном счёте (§2.1).
    host_ms INTEGER NOT NULL DEFAULT 0,
    guest_ms INTEGER NOT NULL DEFAULT 0,
    -- Сколько матчей было сыграно КАЖДОЙ стороной до этого: от этого зависит
    -- K в Эло (новичок 32 / ветеран 24), и он должен быть зафиксирован,
    -- чтобы результат не менялся от порядка пересчёта.
    host_played INTEGER NOT NULL DEFAULT 0,
    guest_played INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT arena_matches_no_self_play CHECK (guest_id IS NULL OR guest_id <> host_id),
    CONSTRAINT arena_matches_scores_non_negative CHECK (host_score >= 0 AND guest_score >= 0),
    CONSTRAINT arena_matches_suspicion_non_negative CHECK (suspicion >= 0),
    CONSTRAINT arena_matches_guest_needs_name
        CHECK (guest_id IS NULL OR guest_name IS NOT NULL),
    CONSTRAINT arena_matches_kind_has_pillar
        CHECK (kind <> 'blitz' OR pillar IS NOT NULL)
);

-- Индексы под конкретные запросы (список — из §8).
CREATE INDEX IF NOT EXISTS idx_arena_matches_status_kind
    ON arena_matches (status, kind);
CREATE INDEX IF NOT EXISTS idx_arena_matches_host ON arena_matches (host_id);
CREATE INDEX IF NOT EXISTS idx_arena_matches_guest ON arena_matches (guest_id);
CREATE INDEX IF NOT EXISTS idx_arena_matches_created ON arena_matches (created_at DESC);
-- Очередь: поиск соперника идёт по (kind, pillar, created_at) среди pending.
CREATE INDEX IF NOT EXISTS idx_arena_matches_queue
    ON arena_matches (kind, pillar, created_at)
    WHERE status = 'pending';
-- Квота матчей в час (§5 п.7) и «арена за 30 дней» для лидерборда.
CREATE INDEX IF NOT EXISTS idx_arena_matches_recent
    ON arena_matches (created_at DESC)
    WHERE status IN ('pending', 'active');

-- ---------------------------------------------------------------------------
-- Ответы на вопросы блица.
--
-- UNIQUE(match_id, telegram_id, q_index) — это защита §5 п.3: один ответ
-- на вопрос, второй физически вставить нельзя. В коде к этому добавлен
-- ON CONFLICT DO NOTHING: повторный запрос получает 409, а не 500.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS arena_answers (
    id BIGSERIAL PRIMARY KEY,
    match_id BIGINT NOT NULL REFERENCES arena_matches(id) ON DELETE CASCADE,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    q_index INTEGER NOT NULL,
    choice_index INTEGER NOT NULL,
    -- Миллисекунды от НАЧАЛА раунда. Быстрее MIN_ANSWER_MS (350) ответ не
    -- засчитывается и повышает suspicion матча.
    ms INTEGER NOT NULL,
    correct BOOLEAN NOT NULL DEFAULT FALSE,
    points INTEGER NOT NULL DEFAULT 0,
    submitted_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    UNIQUE (match_id, telegram_id, q_index),
    CONSTRAINT arena_answers_q_index_non_negative CHECK (q_index >= 0),
    CONSTRAINT arena_answers_choice_range CHECK (choice_index >= 0 AND choice_index <= 3),
    CONSTRAINT arena_answers_ms_range CHECK (ms >= 0),
    CONSTRAINT arena_answers_points_range CHECK (points >= 0 AND points <= 150)
);

CREATE INDEX IF NOT EXISTS idx_arena_answers_match ON arena_answers (match_id);

-- ---------------------------------------------------------------------------
-- Сообщения спора: тезис (round = 0), контр-тезис (round = 0 другой стороны)
-- и до трёх раундов аргументов (1..3).
--
-- UNIQUE(match_id, author_id, round) — «не больше одного сообщения в раунд
-- от стороны» держится местом в таблице, а не только проверкой в коде.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS arena_messages (
    id BIGSERIAL PRIMARY KEY,
    match_id BIGINT NOT NULL REFERENCES arena_matches(id) ON DELETE CASCADE,
    author_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    round INTEGER NOT NULL DEFAULT 0,
    body TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    UNIQUE (match_id, author_id, round),
    CONSTRAINT arena_messages_round_range CHECK (round >= 0 AND round <= 3),
    -- Тезис до 1000 символов; ограничение в БД — «в глубину».
    CONSTRAINT arena_messages_body_length CHECK (length(body) > 0 AND length(body) <= 1000)
);

CREATE INDEX IF NOT EXISTS idx_arena_messages_match ON arena_messages (match_id, round);

-- ---------------------------------------------------------------------------
-- Разбор спора: баллы, победитель и текстовое объяснение судьи.
--
-- Результат хранится ЦЕЛИКОМ (JSONB), а не пересчитывается при каждом
-- чтении: если после суда поправить движок, уже сданные споры не должны
-- «передумывать» исход. UNIQUE(match_id) — спор судится ровно один раз.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS arena_judgements (
    id BIGSERIAL PRIMARY KEY,
    match_id BIGINT NOT NULL UNIQUE REFERENCES arena_matches(id) ON DELETE CASCADE,
    result JSONB NOT NULL,
    judged_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- Голоса зрителей (§2.3). Исход НЕ решают — дают XP автору и влияют на
-- репутацию. UNIQUE(match_id, voter_id): один зритель — один голос.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS arena_votes (
    id BIGSERIAL PRIMARY KEY,
    match_id BIGINT NOT NULL REFERENCES arena_matches(id) ON DELETE CASCADE,
    voter_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    side VARCHAR(8) NOT NULL CHECK (side IN ('host', 'guest')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    UNIQUE (match_id, voter_id)
);

CREATE INDEX IF NOT EXISTS idx_arena_votes_match ON arena_votes (match_id, side);
CREATE INDEX IF NOT EXISTS idx_arena_votes_voter ON arena_votes (voter_id);

-- ---------------------------------------------------------------------------
-- Жалобы и блокировки.
--
-- UNIQUE(match_id, reporter_id) — один человек не может «накрутить» матч
-- жалобами до пометки flagged; в коде это превращается в 409, а не в 500.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS arena_reports (
    id BIGSERIAL PRIMARY KEY,
    match_id BIGINT NOT NULL REFERENCES arena_matches(id) ON DELETE CASCADE,
    reporter_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    reason VARCHAR(300) NOT NULL DEFAULT '',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    UNIQUE (match_id, reporter_id)
);

CREATE INDEX IF NOT EXISTS idx_arena_reports_match ON arena_reports (match_id);

-- Пара «не показывать друг другу» (§6). Хранится НОРМАЛИЗОВАННОЙ:
-- a_id < b_id. Так одно направление блокировки исключает взаимный подбор
-- соперника без проверки обоих порядков. Второй рубеж после кода:
-- связь по идентификаторам + запрет самоблокировки.
CREATE TABLE IF NOT EXISTS arena_blocks (
    a_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    b_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    reason VARCHAR(200),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (a_id, b_id),
    CONSTRAINT arena_blocks_normalized CHECK (a_id < b_id)
);

-- Модули курсов: проверка «объясни своими словами» (§courses/module).
-- best_pct — лучший процент по модулю, passed_at — момент первого
-- зачёта (порог 60%). Заменить лучший результат нельзя: GREATEST в
-- апдейте оставляет максимум, поэтому одну и ту же награду за модуль
-- нельзя получить повторно.
CREATE TABLE IF NOT EXISTS course_module_progress (
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    course_id VARCHAR(64) NOT NULL REFERENCES courses(course_id) ON DELETE CASCADE,
    module_no INTEGER NOT NULL CHECK (module_no >= 1),
    best_pct INTEGER NOT NULL DEFAULT 0 CHECK (best_pct >= 0 AND best_pct <= 100),
    passed_at TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (telegram_id, course_id, module_no)
);

-- Журнал попыток: по нему считается часовая квота и видно, что человек
-- упорно не попадает в понятия. Сам текст объяснения НЕ храним: это
-- личные слова, а для проверки хватает хэша и процента.
CREATE TABLE IF NOT EXISTS course_module_attempts (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    course_id VARCHAR(64) NOT NULL,
    module_no INTEGER NOT NULL CHECK (module_no >= 1),
    attempt_hash CHAR(64) NOT NULL,
    pct INTEGER NOT NULL CHECK (pct >= 0 AND pct <= 100),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_course_module_attempts_recent
    ON course_module_attempts (telegram_id, created_at);

-- ---------------------------------------------------------------------------
-- «Книги»: библиотека, прогресс чтения, сессии, заметки и годовая цель.
--
-- Контракт: docs/reading-graph-spec.md. Все строки привязаны к владельцу
-- (telegram_id), поэтому чужую книгу нельзя ни прочитать, ни изменить:
-- каждый запрос в reading.py фильтруется по telegram_id.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS books (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    author VARCHAR(200) NOT NULL DEFAULT '',
    cover_url TEXT NOT NULL DEFAULT '',
    category VARCHAR(32) NOT NULL DEFAULT 'Другое'
        CHECK (category IN ('Психология', 'Бизнес', 'Дисциплина', 'Философия', 'Художественная', 'Другое')),
    status VARCHAR(16) NOT NULL DEFAULT 'planned'
        CHECK (status IN ('reading', 'planned', 'done', 'dropped')),
    total_pages INTEGER NOT NULL DEFAULT 0
        CHECK (total_pages >= 0 AND total_pages <= 10000),
    current_page INTEGER NOT NULL DEFAULT 0
        CHECK (current_page >= 0 AND current_page <= 10000),
    rating INTEGER
        CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
    started_at DATE,
    finished_at DATE,
    -- Файлы книг (PDF/TXT/EPUB/FB2): сам файл лежит в IndexedDB клиента,
    -- в БД — только метаданные. page_timings — скрытые таймеры страниц
    -- ([{"page": 1, "seconds": 42}, ...], максимум 2000 записей).
    format VARCHAR(8) NOT NULL DEFAULT ''
        CHECK (format IN ('', 'pdf', 'txt', 'epub', 'fb2')),
    page_count INTEGER NOT NULL DEFAULT 0
        CHECK (page_count >= 0 AND page_count <= 10000),
    page_timings JSONB NOT NULL DEFAULT '[]'::jsonb,
    file_size BIGINT NOT NULL DEFAULT 0
        CHECK (file_size >= 0),
    cover_seed VARCHAR(32) NOT NULL DEFAULT '',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    -- Если total_pages = 0, постраничный прогресс не ведётся. Иначе
    -- текущая страница не может перескочить книгу.
    CONSTRAINT books_current_page_le_total CHECK (total_pages = 0 OR current_page <= total_pages)
);

CREATE INDEX IF NOT EXISTS idx_books_telegram_status
    ON books (telegram_id, status);

-- Миграция для уже существующих баз (таблица выше не изменится).
-- Все ALTER идемпотентны: повторный запуск безопасен.
ALTER TABLE books ADD COLUMN IF NOT EXISTS format VARCHAR(8) NOT NULL DEFAULT '';
ALTER TABLE books ADD COLUMN IF NOT EXISTS page_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE books ADD COLUMN IF NOT EXISTS page_timings JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE books ADD COLUMN IF NOT EXISTS file_size BIGINT NOT NULL DEFAULT 0;
ALTER TABLE books ADD COLUMN IF NOT EXISTS cover_seed VARCHAR(32) NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS reading_logs (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    book_id BIGINT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    pages INTEGER NOT NULL DEFAULT 0
        CHECK (pages >= 0 AND pages <= 10000),
    minutes INTEGER NOT NULL DEFAULT 0
        CHECK (minutes >= 0 AND minutes <= 10000),
    page_end INTEGER
        CHECK (page_end IS NULL OR (page_end >= 0 AND page_end <= 10000)),
    logged_on DATE NOT NULL DEFAULT CURRENT_DATE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reading_logs_telegram_date
    ON reading_logs (telegram_id, logged_on);

CREATE TABLE IF NOT EXISTS book_notes (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    book_id BIGINT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    page INTEGER
        CHECK (page IS NULL OR (page >= 0 AND page <= 10000)),
    text TEXT NOT NULL
        CHECK (length(btrim(text)) > 0 AND length(text) <= 4000),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_book_notes_telegram_book
    ON book_notes (telegram_id, book_id);

-- Годовая цель: одна строка на пользователя. При смене года фронт
-- обновляет year/target_books, историю целей не храним (по контракту).
CREATE TABLE IF NOT EXISTS reading_goal (
    telegram_id BIGINT PRIMARY KEY REFERENCES users(telegram_id) ON DELETE CASCADE,
    year INTEGER NOT NULL
        CHECK (year >= 2000 AND year <= 2100),
    target_books INTEGER NOT NULL DEFAULT 0
        CHECK (target_books >= 0 AND target_books <= 10000)
);

-- ---------------------------------------------------------------------------
-- «Граф мыслей»: заметки с тегами. uid — идентификатор, который генерирует
-- клиент (в т.ч. для merge локальных и серверных заметок), уникален в
-- пределах пользователя.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS graph_notes (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    uid VARCHAR(64) NOT NULL CHECK (length(btrim(uid)) > 0),
    title VARCHAR(200) NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 4000),
    tags TEXT[] NOT NULL DEFAULT '{}'
        CHECK (cardinality(tags) <= 10),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    UNIQUE (telegram_id, uid)
);

CREATE INDEX IF NOT EXISTS idx_graph_notes_telegram
    ON graph_notes (telegram_id, updated_at);


COMMIT;

-- ---------------------------------------------------------------------------
-- Настройки приложения: версия, ссылки на APK и кеш Telegram file_id.
--
-- Публичный эндпоинт /api/app/version и бот (/start get_apk, /set_version)
-- читают отсюда. Блок идемпотентный: таблица создаётся IF NOT EXISTS,
-- стартовые значения вставляются ON CONFLICT DO NOTHING — выставленные
-- админом значения при повторном прогоне схемы не перетираются.
-- ATTENTION: env-значения APP_* применяются при инициализации приложения
-- (app_version.ensure_defaults) только для ОТСУТСТВУЮЩИХ ключей.
-- ---------------------------------------------------------------------------
BEGIN;

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

INSERT INTO app_settings (key, value) VALUES
    ('latest_version', '1.0.0'),
    ('min_supported_version', '1.0.0'),
    ('release_notes', '["Первый релиз: стабильная сборка."]'),
    ('apk_url', 'https://life-os-backend-mthw.onrender.com/api/app/apk'),
    ('bot_apk_url', 'https://t.me/Obsession_Learn_Bot?start=get_apk')
ON CONFLICT (key) DO NOTHING;

COMMIT;

-- ---------------------------------------------------------------------------
-- APK-файл, который раздаёт наш бэкенд (GET /api/app/apk).
--
-- GitHub Releases больше не годятся: репозиторий фронтенда приватный и
-- отдаёт файлы только с авторизацией. CI заливает APK в эту таблицу
-- админ-эндпоинтом POST /api/admin/apk. Строка всегда одна (id = 1):
-- новая сборка перезаписывает предыдущую, «вечная» ссылка не меняется.
-- Блок идемпотентный; рабочую копию таблицы на старте создаёт
-- apk_store.ensure_table_safe, здесь она нужна для полного schema.sql.
-- ---------------------------------------------------------------------------
BEGIN;

CREATE TABLE IF NOT EXISTS app_apk (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version TEXT NOT NULL,
    filename TEXT NOT NULL,
    size BIGINT NOT NULL,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    data BYTEA NOT NULL
);

COMMIT;

-- ---------------------------------------------------------------------------
-- Вход в приложение по коду из Telegram-бота (device link).
--
-- В APK нет Telegram WebApp, поэтому initData взять неоткуда. Приложение
-- просит код, бот подтверждает его своим telegram_id, приложение меняет
-- код на токен. Код одноразовый и живёт 10 минут; токен хранится только
-- как SHA-256 — утечка дампа не даёт войти под пользователем.
-- Блок идемпотентный: таблицы создаются IF NOT EXISTS, код их также
-- создаёт лениво при первом обращении (device_auth.ensure_schema).
-- ---------------------------------------------------------------------------
BEGIN;

CREATE TABLE IF NOT EXISTS app_login_codes (
    code TEXT PRIMARY KEY,
    telegram_id BIGINT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    consumed_at TIMESTAMP WITH TIME ZONE NULL
);

CREATE TABLE IF NOT EXISTS app_tokens (
    token_hash TEXT PRIMARY KEY,
    telegram_id BIGINT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMP WITH TIME ZONE NULL
);

COMMIT;





-- ---------------------------------------------------------------------------
-- RELATIONSHIPS V1: сфера «Отношения» (пары, банка записок, задания).
--
-- Пара — две строки users, связанные строкой pairs. Пока второй участник
-- не принял приглашение, pairs.user2_id IS NULL: это приглашение, а не
-- пара. Все выборки активной пары требуют user2_id IS NOT NULL.
-- Кулдаун импульса (15 минут) считается по pair_impulses на пару;
-- XP за совместное задание начисляет только сервер после подтверждения
-- партнёром (+40 каждому в users.total_xp, +80 в pairs.pair_xp).
-- Блок идемпотентный: таблицы и индексы создаются через IF NOT EXISTS,
-- ленивую копию делает relationships._ensure_schema при первом запросе.
-- ---------------------------------------------------------------------------
BEGIN;

CREATE TABLE IF NOT EXISTS pairs (
    id SERIAL PRIMARY KEY,
    user1_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    user2_id BIGINT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    pair_xp INTEGER NOT NULL DEFAULT 0 CHECK (pair_xp >= 0),
    pair_streak INTEGER NOT NULL DEFAULT 0 CHECK (pair_streak >= 0),
    invite_code VARCHAR(6) NULL,
    relationship_start_date DATE NULL,
    user1_mood VARCHAR(16) NULL,
    user2_mood VARCHAR(16) NULL,
    notifications_on BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT pairs_not_self CHECK (user2_id IS NULL OR user2_id <> user1_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS pairs_invite_code_uniq
    ON pairs (invite_code) WHERE invite_code IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS pairs_one_active_user1
    ON pairs (user1_id) WHERE user2_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS pairs_one_active_user2
    ON pairs (user2_id) WHERE user2_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS pairs_pending_invite_idx
    ON pairs (user1_id) WHERE user2_id IS NULL;

CREATE TABLE IF NOT EXISTS pair_tasks (
    id SERIAL PRIMARY KEY,
    pair_id INTEGER NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
    task_id VARCHAR(32) NOT NULL,
    title VARCHAR(200) NOT NULL DEFAULT '',
    category VARCHAR(32) NOT NULL DEFAULT 'custom',
    kind VARCHAR(16) NOT NULL DEFAULT 'common',
    status VARCHAR(20) NOT NULL DEFAULT 'new',
    initiator_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    picked_at TIMESTAMP WITH TIME ZONE NULL,
    done_at TIMESTAMP WITH TIME ZONE NULL,
    completed_by BIGINT NULL REFERENCES users(telegram_id) ON DELETE SET NULL,
    CONSTRAINT pair_tasks_status_check
        CHECK (status IN ('new', 'picked', 'pending_confirm', 'done')),
    CONSTRAINT pair_tasks_kind_check CHECK (kind IN ('common', 'cute'))
);

CREATE INDEX IF NOT EXISTS pair_tasks_pair_idx ON pair_tasks (pair_id, status);

-- Для баз, где таблица уже создана прошлой версией блока.
ALTER TABLE pair_tasks
    ADD COLUMN IF NOT EXISTS completed_by BIGINT
    REFERENCES users(telegram_id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS warm_notes (
    id SERIAL PRIMARY KEY,
    pair_id INTEGER NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
    author_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    text VARCHAR(500) NOT NULL,
    unlock_evening BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    unlocked_at TIMESTAMP WITH TIME ZONE NULL,
    drawn_at TIMESTAMP WITH TIME ZONE NULL,
    drawn_by BIGINT NULL
);

CREATE INDEX IF NOT EXISTS warm_notes_pair_idx ON warm_notes (pair_id, created_at DESC);

CREATE TABLE IF NOT EXISTS pair_impulses (
    id SERIAL PRIMARY KEY,
    pair_id INTEGER NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
    from_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS pair_impulses_pair_idx ON pair_impulses (pair_id, created_at DESC);

COMMIT;

-- ===========================================================================
-- SOCIAL FRIENDS V1
-- Друзья, личные сообщения и шеринг результатов (life-os-backend/social.py).
-- Дружба хранится двумя зеркальными строками accepted; заявка — одной pending.
-- ===========================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS social_friends (
    owner_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    friend_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (owner_id, friend_id),
    CONSTRAINT social_friends_status_check
        CHECK (status IN ('pending', 'accepted')),
    CONSTRAINT social_friends_not_self CHECK (owner_id <> friend_id)
);

CREATE INDEX IF NOT EXISTS social_friends_owner_status_idx
    ON social_friends (owner_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS social_friends_friend_status_idx
    ON social_friends (friend_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS social_messages (
    id BIGSERIAL PRIMARY KEY,
    from_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    to_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    text TEXT NOT NULL DEFAULT '',
    card_json JSONB NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    read_at TIMESTAMP WITH TIME ZONE NULL,
    CONSTRAINT social_messages_not_self CHECK (from_id <> to_id),
    CONSTRAINT social_messages_has_content
        CHECK (length(text) > 0 OR card_json IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS social_messages_pair_idx
    ON social_messages (from_id, to_id, id DESC);
CREATE INDEX IF NOT EXISTS social_messages_inbox_idx
    ON social_messages (to_id, read_at, id DESC);
CREATE INDEX IF NOT EXISTS social_messages_thread_idx
    ON social_messages (from_id, to_id, created_at DESC);

COMMIT;

-- ---------------------------------------------------------------------------
-- ARENA DEBATE V2: дебаты по теме «на интерес».
--
-- Отдельный слой, а не arena_matches: у дебатов своя механика (скрытая до
-- матча тема, независимый выбор победителя каждым участником, очередь
-- «Проверка», четыре голоса зрителей). Матчи блица и споры не затронуты,
-- старые API-маршруты продолжают работать как раньше.
--
-- Блок идемпотентный: всё создаётся через IF NOT EXISTS, ленивую копию
-- таблиц делает arena.ensure_debate_schema при первом обращении.
-- ---------------------------------------------------------------------------
BEGIN;

CREATE TABLE IF NOT EXISTS arena_debates (
    id BIGSERIAL PRIMARY KEY,
    category TEXT NOT NULL,
    topic TEXT NOT NULL,
    host_id BIGINT NOT NULL,
    host_name TEXT NOT NULL,
    guest_id BIGINT NULL,
    guest_name TEXT NULL,
    host_topic TEXT NOT NULL,
    guest_topic TEXT NULL,
    -- Поиск собеседника: 'topic' — со своей темой, 'general' — без темы.
    -- topic_source — чья тема выбрана в матч: 'host' | 'guest' | NULL.
    search_mode TEXT NOT NULL DEFAULT 'topic',
    guest_search_mode TEXT NULL,
    topic_source TEXT NULL,
    status TEXT NOT NULL DEFAULT 'waiting',
    host_pick TEXT NULL,
    guest_pick TEXT NULL,
    host_pick_at TIMESTAMPTZ NULL,
    guest_pick_at TIMESTAMPTZ NULL,
    result TEXT NULL,
    resolution TEXT NULL,
    winner_id BIGINT NULL,
    host_delta INTEGER NOT NULL DEFAULT 0,
    guest_delta INTEGER NOT NULL DEFAULT 0,
    rating_counted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    matched_at TIMESTAMPTZ NULL,
    picked_at TIMESTAMPTZ NULL,
    finished_at TIMESTAMPTZ NULL,
    CONSTRAINT arena_debates_status_check CHECK (
        status IN ('waiting', 'active', 'picking', 'verification',
                   'finished', 'cancelled')
    ),
    CONSTRAINT arena_debates_pick_check CHECK (
        (host_pick IS NULL OR host_pick IN ('me', 'opponent', 'draw'))
        AND (guest_pick IS NULL OR guest_pick IN ('me', 'opponent', 'draw'))
    ),
    CONSTRAINT arena_debates_result_check CHECK (
        result IS NULL OR result IN ('host', 'guest', 'draw')
    ),
    CONSTRAINT arena_debates_resolution_check CHECK (
        resolution IS NULL OR resolution IN ('agreement', 'vote', 'cancelled')
    ),
    CONSTRAINT arena_debates_self_check CHECK (
        guest_id IS NULL OR guest_id <> host_id
    ),
    CONSTRAINT arena_debates_search_mode_check CHECK (
        search_mode IN ('topic', 'general')
    )
);

-- Миграция уже существующих таблиц (лениво то же делает arena.ensure_debate_schema).
ALTER TABLE arena_debates
    ADD COLUMN IF NOT EXISTS search_mode TEXT NOT NULL DEFAULT 'topic';
ALTER TABLE arena_debates
    ADD COLUMN IF NOT EXISTS guest_search_mode TEXT NULL;
ALTER TABLE arena_debates
    ADD COLUMN IF NOT EXISTS topic_source TEXT NULL;

CREATE TABLE IF NOT EXISTS arena_debate_messages (
    id BIGSERIAL PRIMARY KEY,
    debate_id BIGINT NOT NULL REFERENCES arena_debates(id) ON DELETE CASCADE,
    author_id BIGINT NOT NULL,
    author_role TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT arena_debate_messages_role_check CHECK (
        author_role IN ('host', 'guest')
    )
);

CREATE TABLE IF NOT EXISTS arena_debate_votes (
    id BIGSERIAL PRIMARY KEY,
    debate_id BIGINT NOT NULL REFERENCES arena_debates(id) ON DELETE CASCADE,
    voter_id BIGINT NOT NULL,
    side TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT arena_debate_votes_side_check CHECK (side IN ('host', 'guest')),
    CONSTRAINT arena_debate_votes_one_per_person UNIQUE (debate_id, voter_id)
);

CREATE INDEX IF NOT EXISTS idx_arena_debates_waiting
    ON arena_debates (category, created_at)
    WHERE status = 'waiting';

CREATE INDEX IF NOT EXISTS idx_arena_debates_waiting_fifo
    ON arena_debates (created_at, id)
    WHERE status = 'waiting';

CREATE INDEX IF NOT EXISTS idx_arena_debates_host
    ON arena_debates (host_id, status);

CREATE INDEX IF NOT EXISTS idx_arena_debates_guest
    ON arena_debates (guest_id, status);

CREATE INDEX IF NOT EXISTS idx_arena_debate_messages_debate
    ON arena_debate_messages (debate_id, id);

CREATE INDEX IF NOT EXISTS idx_arena_debate_votes_debate
    ON arena_debate_votes (debate_id, id);

-- ===========================================================================
-- RELEASE SCHEMA V1 (аудит 2026-12-13)
-- Таблицы носимых устройств (пульс/сон/голос) раньше создавались
-- только кодом при первом запросе. На чистой базе это работало, но не
-- было видно в schema.sql и могло разъехаться с кодом. Здесь — истина.
-- ===========================================================================

CREATE TABLE IF NOT EXISTS health_pulse (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL,
    bpm INTEGER NOT NULL CHECK (bpm BETWEEN 30 AND 220),
    rmssd DOUBLE PRECISION NOT NULL CHECK (rmssd >= 0),
    stress_index INTEGER NOT NULL CHECK (stress_index BETWEEN 0 AND 100),
    quality INTEGER NOT NULL CHECK (quality BETWEEN 0 AND 100),
    measured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_health_pulse_user_time
    ON health_pulse (telegram_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sleep_sessions (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ NOT NULL,
    duration_min INTEGER NOT NULL,
    deep_pct DOUBLE PRECISION NOT NULL,
    light_pct DOUBLE PRECISION NOT NULL,
    rem_pct DOUBLE PRECISION NOT NULL,
    wake_pct DOUBLE PRECISION NOT NULL,
    recovery_score INTEGER,
    alarm_start TEXT NOT NULL,
    alarm_end TEXT NOT NULL,
    epochs JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sleep_sessions_user_time
    ON sleep_sessions (telegram_id, created_at DESC);

CREATE TABLE IF NOT EXISTS speech_voice_sessions (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL,
    exercise_id TEXT NOT NULL,
    scores JSONB NOT NULL,
    metrics JSONB NOT NULL,
    duration_sec INTEGER NOT NULL CHECK (duration_sec BETWEEN 10 AND 120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS speech_voice_sessions_owner_created_idx
    ON speech_voice_sessions (telegram_id, created_at DESC);

-- Колонки, которые раньше добавлялись только из кода: на старой базе
-- они могли отсутствовать, и синхронизация/сфера пары падала на первом
-- же SELECT. ADD COLUMN IF NOT EXISTS безопасен и на свежей базе.
ALTER TABLE pairs
    ADD COLUMN IF NOT EXISTS user1_mood VARCHAR(16) NULL;
ALTER TABLE pairs
    ADD COLUMN IF NOT EXISTS user2_mood VARCHAR(16) NULL;
ALTER TABLE pairs
    ADD COLUMN IF NOT EXISTS notifications_on BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE warm_notes
    ADD COLUMN IF NOT EXISTS drawn_at TIMESTAMP WITH TIME ZONE NULL;
ALTER TABLE warm_notes
    ADD COLUMN IF NOT EXISTS drawn_by BIGINT NULL;
ALTER TABLE social_friends
    ADD COLUMN IF NOT EXISTS status VARCHAR(16) NOT NULL DEFAULT 'pending';
ALTER TABLE social_messages
    ADD COLUMN IF NOT EXISTS card_json JSONB NULL;
ALTER TABLE social_messages
    ADD COLUMN IF NOT EXISTS read_at TIMESTAMP WITH TIME ZONE NULL;

-- Индекс под GET /api/sync/state: непрочитанные сообщения пользователя.
CREATE INDEX IF NOT EXISTS social_messages_unread_idx
    ON social_messages (to_id, id DESC) WHERE read_at IS NULL;

COMMIT;

-- SOCIAL FEED V1
BEGIN;
CREATE TABLE IF NOT EXISTS social_feed_posts (
    id BIGSERIAL PRIMARY KEY,
    author_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    title VARCHAR(120) NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    tags TEXT[] NOT NULL DEFAULT '{}',
    style_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT social_feed_posts_title_len CHECK (char_length(title) <= 120),
    CONSTRAINT social_feed_posts_body_len CHECK (char_length(body) <= 4000)
);
CREATE INDEX IF NOT EXISTS social_feed_posts_created_idx
    ON social_feed_posts (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS social_feed_posts_author_idx
    ON social_feed_posts (author_id, created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS social_post_media (
    post_id BIGINT PRIMARY KEY REFERENCES social_feed_posts(id) ON DELETE CASCADE,
    token VARCHAR(64) NOT NULL UNIQUE,
    mime VARCHAR(64) NOT NULL,
    filename TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    data BYTEA NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT social_post_media_size_check CHECK (size >= 0 AND size <= 12582912),
    CONSTRAINT social_post_media_mime_check
        CHECK (mime IN ('video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'))
);
CREATE INDEX IF NOT EXISTS social_post_media_created_idx
    ON social_post_media (created_at DESC);
CREATE TABLE IF NOT EXISTS social_post_reactions (
    post_id BIGINT NOT NULL REFERENCES social_feed_posts(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    reaction VARCHAR(16) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, user_id),
    CONSTRAINT social_post_reactions_type_check
        CHECK (reaction IN ('like', 'heart', 'fire', 'strong', 'insight', 'support',
                            'laugh', 'wow', 'sad', 'angry', 'dislike', 'sick'))
);
CREATE INDEX IF NOT EXISTS social_post_reactions_user_idx
    ON social_post_reactions (user_id, post_id);
CREATE TABLE IF NOT EXISTS social_post_comments (
    id BIGSERIAL PRIMARY KEY,
    post_id BIGINT NOT NULL REFERENCES social_feed_posts(id) ON DELETE CASCADE,
    author_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT social_post_comments_text_len
        CHECK (char_length(text) BETWEEN 1 AND 1000)
);
CREATE INDEX IF NOT EXISTS social_post_comments_post_idx
    ON social_post_comments (post_id, created_at ASC, id ASC);
CREATE TABLE IF NOT EXISTS social_post_reposts (
    post_id BIGINT NOT NULL REFERENCES social_feed_posts(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS social_post_reposts_user_idx
    ON social_post_reposts (user_id, created_at DESC);
ALTER TABLE social_feed_posts
    ADD COLUMN IF NOT EXISTS content_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS avatar_url TEXT NULL;
ALTER TABLE social_post_reactions
    DROP CONSTRAINT IF EXISTS social_post_reactions_type_check;
ALTER TABLE social_post_reactions
    ADD CONSTRAINT social_post_reactions_type_check
        CHECK (reaction IN ('like', 'heart', 'fire', 'strong', 'insight', 'support',
                            'laugh', 'wow', 'sad', 'angry', 'dislike', 'sick'));
CREATE TABLE IF NOT EXISTS social_media_assets (
    id BIGSERIAL PRIMARY KEY,
    token VARCHAR(64) NOT NULL UNIQUE,
    owner_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    kind VARCHAR(16) NOT NULL,
    mime VARCHAR(64) NOT NULL,
    filename TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    data BYTEA NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT social_media_assets_kind_check CHECK (kind IN ('image', 'video')),
    CONSTRAINT social_media_assets_mime_check
        CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif',
                        'video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v')),
    CONSTRAINT social_media_assets_size_check CHECK (size >= 0 AND size <= 12582912)
);
CREATE INDEX IF NOT EXISTS social_media_assets_owner_idx
    ON social_media_assets (owner_id, created_at DESC);
CREATE TABLE IF NOT EXISTS social_profile_photos (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    token VARCHAR(64) NOT NULL UNIQUE,
    mime VARCHAR(64) NOT NULL,
    data BYTEA NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT social_profile_photos_mime_check
        CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
    CONSTRAINT social_profile_photos_size_check
        CHECK (octet_length(data) > 0 AND octet_length(data) <= 2097152)
);
CREATE INDEX IF NOT EXISTS social_profile_photos_user_idx
    ON social_profile_photos (user_id, created_at DESC, id DESC);
COMMIT;
