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

INSERT INTO courses (course_id, title, pillar_name, xp_reward) VALUES
    ('c_english',    'Английский язык: 30 дней', 'mind',        400),
    ('c_meditation', 'Медитация и баланс',       'inner_state', 460),
    ('c_psycho',     'Психология',               'connections', 460),
    ('c_body',       'Тело и энергия',           'body',        460)
ON CONFLICT (course_id) DO UPDATE
    SET title = EXCLUDED.title,
        pillar_name = EXCLUDED.pillar_name,
        xp_reward = EXCLUDED.xp_reward;

COMMIT;
