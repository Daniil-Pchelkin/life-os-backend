-- AXIOM // LIFE_OS — PostgreSQL Schema (Neon)

CREATE TABLE IF NOT EXISTS users (
    telegram_id BIGINT PRIMARY KEY,
    username VARCHAR(64) NOT NULL DEFAULT 'ОПЕРАТОР_01',
    total_xp INTEGER NOT NULL DEFAULT 0,
    streak_days INTEGER NOT NULL DEFAULT 1,
    duel_wins INTEGER NOT NULL DEFAULT 0,
    duel_losses INTEGER NOT NULL DEFAULT 0,
    last_active DATE DEFAULT CURRENT_DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_pillars (
    id SERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    pillar_name VARCHAR(32) NOT NULL CHECK (pillar_name IN ('mind', 'body', 'inner_state', 'career', 'connections')),
    level INTEGER NOT NULL DEFAULT 1,
    xp INTEGER NOT NULL DEFAULT 0,
    UNIQUE (telegram_id, pillar_name)
);

CREATE TABLE IF NOT EXISTS course_completions (
    id SERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    course_id VARCHAR(64) NOT NULL,
    skill_name VARCHAR(120) NOT NULL,
    pillar_name VARCHAR(32) NOT NULL,
    quiz_score INTEGER NOT NULL,
    xp_awarded INTEGER NOT NULL,
    completed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE (telegram_id, course_id)
);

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
    reviewed_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE IF NOT EXISTS duels (
    id SERIAL PRIMARY KEY,
    challenger_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    opponent_id BIGINT REFERENCES users(telegram_id) ON DELETE SET NULL,
    opponent_username VARCHAR(64) NOT NULL,
    pillar_name VARCHAR(32) NOT NULL,
    stake_xp INTEGER NOT NULL DEFAULT 250,
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    ends_at TIMESTAMP WITH TIME ZONE DEFAULT (NOW() + INTERVAL '7 days'),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
