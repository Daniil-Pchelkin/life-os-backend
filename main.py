import os
import psycopg2
from psycopg2.extras import RealDictCursor
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import Optional

app = FastAPI(title="AXIOM // LIFE_OS API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DATABASE_URL = os.getenv("DATABASE_URL")
VALID_PILLARS = ("mind", "body", "inner_state", "career", "connections")


def get_conn():
    if not DATABASE_URL:
        raise HTTPException(status_code=500, detail="DATABASE_URL is not configured")
    return psycopg2.connect(DATABASE_URL)


class CoursePass(BaseModel):
    telegram_id: int
    username: str = "ОПЕРАТОР_01"
    course_id: str
    skill_name: str
    pillar_name: str
    quiz_score: int
    xp_awarded: int = Field(gt=0, le=500)


class WorkoutSubmit(BaseModel):
    telegram_id: int
    username: str = "ОПЕРАТОР_01"
    workout_title: str
    video_file_id: str
    xp_reward: int = Field(gt=0, le=300)
    note: Optional[str] = ""


class WorkoutModerate(BaseModel):
    submission_id: int
    approve: bool
    reason: Optional[str] = ""


def _award_xp(cur, telegram_id: int, username: str, pillar_name: str, xp_gained: int):
    cur.execute(
        """
        INSERT INTO users (telegram_id, username)
        VALUES (%s, %s)
        ON CONFLICT (telegram_id) DO UPDATE SET username = EXCLUDED.username;
        """,
        (telegram_id, username),
    )
    cur.execute(
        """
        INSERT INTO user_pillars (telegram_id, pillar_name, level, xp)
        VALUES (%s, %s, 1, %s)
        ON CONFLICT (telegram_id, pillar_name)
        DO UPDATE SET xp = user_pillars.xp + %s
        RETURNING level, xp;
        """,
        (telegram_id, pillar_name, xp_gained, xp_gained),
    )
    lvl, xp = cur.fetchone()
    new_lvl = (xp // 100) + 1
    if new_lvl > lvl:
        cur.execute(
            "UPDATE user_pillars SET level = %s WHERE telegram_id = %s AND pillar_name = %s;",
            (new_lvl, telegram_id, pillar_name),
        )
    cur.execute(
        "UPDATE users SET total_xp = total_xp + %s, last_active = CURRENT_DATE WHERE telegram_id = %s;",
        (xp_gained, telegram_id),
    )


@app.get("/")
def read_root():
    return {"status": "ok", "system": "AXIOM // LIFE_OS"}


@app.post("/courses/complete")
def complete_course(data: CoursePass):
    if data.pillar_name not in VALID_PILLARS:
        raise HTTPException(status_code=400, detail="Invalid pillar")
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            """
            INSERT INTO course_completions (telegram_id, course_id, skill_name, pillar_name, quiz_score, xp_awarded)
            VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (telegram_id, course_id) DO NOTHING
            RETURNING id;
            """,
            (data.telegram_id, data.course_id, data.skill_name, data.pillar_name, data.quiz_score, data.xp_awarded),
        )
        inserted = cur.fetchone()
        if inserted:
            _award_xp(cur, data.telegram_id, data.username, data.pillar_name, data.xp_awarded)
        conn.commit()
        return {"status": "success", "first_completion": bool(inserted)}
    finally:
        cur.close()
        conn.close()


@app.post("/workouts/submit")
def submit_workout(data: WorkoutSubmit):
    conn = get_conn()
    cur = conn.cursor(cursor_factory=RealDictCursor)
    try:
        cur.execute(
            """
            INSERT INTO users (telegram_id, username) VALUES (%s, %s)
            ON CONFLICT (telegram_id) DO NOTHING;
            """,
            (data.telegram_id, data.username),
        )
        cur.execute(
            """
            INSERT INTO workout_submissions (telegram_id, workout_title, video_file_id, xp_reward, note, status)
            VALUES (%s, %s, %s, %s, %s, 'pending')
            RETURNING *;
            """,
            (data.telegram_id, data.workout_title, data.video_file_id, data.xp_reward, data.note),
        )
        row = cur.fetchone()
        conn.commit()
        return {"status": "success", "submission": row}
    finally:
        cur.close()
        conn.close()


@app.post("/workouts/moderate")
def moderate_workout(data: WorkoutModerate):
    conn = get_conn()
    cur = conn.cursor(cursor_factory=RealDictCursor)
    try:
        cur.execute("SELECT * FROM workout_submissions WHERE id = %s;", (data.submission_id,))
        sub = cur.fetchone()
        if not sub or sub["status"] != "pending":
            raise HTTPException(status_code=404, detail="Pending submission not found")

        new_status = "approved" if data.approve else "rejected"
        cur.execute(
            """
            UPDATE workout_submissions
            SET status = %s, moderator_reason = %s, reviewed_at = NOW()
            WHERE id = %s;
            """,
            (new_status, data.reason, data.submission_id),
        )
        if data.approve:
            _award_xp(cur, sub["telegram_id"], "ОПЕРАТОР", "body", sub["xp_reward"])
        conn.commit()
        return {"status": "success", "moderation": new_status}
    finally:
        cur.close()
        conn.close()


@app.get("/leaderboard")
def get_leaderboard(pillar: str = "total", limit: int = 20):
    conn = get_conn()
    cur = conn.cursor(cursor_factory=RealDictCursor)
    try:
        if pillar == "total":
            cur.execute("SELECT telegram_id, username, total_xp AS score FROM users ORDER BY total_xp DESC LIMIT %s;", (limit,))
        elif pillar in VALID_PILLARS:
            cur.execute(
                """
                SELECT u.telegram_id, u.username, up.xp AS score, up.level
                FROM user_pillars up JOIN users u ON u.telegram_id = up.telegram_id
                WHERE up.pillar_name = %s ORDER BY up.xp DESC LIMIT %s;
                """,
                (pillar, limit),
            )
        else:
            raise HTTPException(status_code=400, detail="Invalid pillar")
        return {"status": "success", "leaderboard": cur.fetchall()}
    finally:
        cur.close()
        conn.close()
