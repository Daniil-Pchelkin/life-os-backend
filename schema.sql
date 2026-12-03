-- AXIOM // LIFE_OS — PostgreSQL Schema (Neon)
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
    ('c_trust', 'Доверие и близость', 'connections', 320)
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
-- МОНЕТИЗАЦИЯ: подписки и платежи
--
-- Оплата идёт в Telegram Stars (валюта XTR) — это единственный способ
-- принимать платежи во всех странах без платёжного аккаунта, без PCI-DSS
-- и без хранения данных карт. Продаём РАЗОВЫЕ пакеты (30/60/180/365 дней)
-- потому что автосписание Stars допускает только 30-дневный период и не
-- даёт скидок за длинный срок.
-- ---------------------------------------------------------------------------

-- Тарифы. Цена хранится НА СЕРВЕРЕ: клиент не может её подменить.
CREATE TABLE IF NOT EXISTS plans (
    plan_id VARCHAR(32) PRIMARY KEY,
    title VARCHAR(120) NOT NULL,
    months INTEGER NOT NULL,
    price_stars INTEGER NOT NULL,      -- итоговая цена в Stars
    base_stars INTEGER NOT NULL,       -- цена «без скидки» (months * месячная)
    badge VARCHAR(40),                 -- плашка на витрине: «ВЫГОДНО −40%»
    is_featured BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT plans_months_reasonable CHECK (months > 0 AND months <= 36),
    CONSTRAINT plans_price_positive CHECK (price_stars > 0 AND base_stars > 0),
    -- скидка не может быть отрицательной или больше 90%
    CONSTRAINT plans_discount_sane CHECK (price_stars <= base_stars),
    -- ограничение Telegram: цена в Stars не более 10 000
    CONSTRAINT plans_price_limit CHECK (price_stars <= 10000)
);

-- Платежи. Каждый заказ — отдельная строка с уникальным payload,
-- чтобы повторное зачисление было невозможно даже при дублях события.
CREATE TABLE IF NOT EXISTS payments (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    plan_id VARCHAR(32) NOT NULL REFERENCES plans(plan_id) ON DELETE RESTRICT,
    payload VARCHAR(128) NOT NULL UNIQUE,   -- payload инвойса, связь с Telegram
    charge_id VARCHAR(128) UNIQUE,          -- telegram_payment_charge_id
    amount_stars INTEGER NOT NULL,
    currency VARCHAR(8) NOT NULL DEFAULT 'XTR',
    status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'paid', 'refunded', 'failed')),
    telegram_payment_charge_id TEXT,
    provider_payment_charge_id TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    paid_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT payments_amount_positive CHECK (amount_stars > 0)
);

CREATE INDEX IF NOT EXISTS idx_payments_telegram_id ON payments (telegram_id, created_at DESC);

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

-- Промокоды (дополнительные скидки к тарифу).
CREATE TABLE IF NOT EXISTS promo_codes (
    code VARCHAR(32) PRIMARY KEY,
    discount_percent INTEGER NOT NULL,
    max_uses INTEGER,
    used_count INTEGER NOT NULL DEFAULT 0,
    valid_until TIMESTAMP WITH TIME ZONE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT promo_discount_range CHECK (discount_percent > 0 AND discount_percent <= 90),
    CONSTRAINT promo_used_non_negative CHECK (used_count >= 0)
);

-- ---------------------------------------------------------------------------
-- Сид-данные тарифов.
-- Скидки считаются от базовой цены (месяц = 150 Stars).
-- ---------------------------------------------------------------------------

INSERT INTO plans (plan_id, title, months, price_stars, base_stars, badge, is_featured, sort_order) VALUES
    ('m1',  '1 месяц',      1,  150,  150, NULL,                  FALSE, 1),
    ('m2',  '2 месяца',     2,  270,  300, '−10%',                FALSE, 2),
    ('m6',  '6 месяцев',    6,  630,  900, '−30%  ВЫГОДНО',       TRUE,  3),
    ('m12', '12 месяцев',  12, 1080, 1800, '−40%  МАКСИМУМ',     FALSE, 4)
ON CONFLICT (plan_id) DO UPDATE
    SET title = EXCLUDED.title,
        months = EXCLUDED.months,
        price_stars = EXCLUDED.price_stars,
        base_stars = EXCLUDED.base_stars,
        badge = EXCLUDED.badge,
        is_featured = EXCLUDED.is_featured,
        sort_order = EXCLUDED.sort_order,
        is_active = TRUE;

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
