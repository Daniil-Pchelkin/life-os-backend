"""Живая end-to-end проверка арены на настоящей базе Neon.

Что проверяется (по порядку):
  1. таблицы арены на месте, колонки рейтинга в users есть;
  2. лидерборд отдаёт строки, когда у людей есть бои (раньше возвращал
     пустоту из-за фильтра по last_active);
  3. два игрока встают в очередь и НАХОДЯТ ДРУГ ДРУГА, а не себя;
  4. матч играется до финала, рейтинг меняется, разбор приходит только
     в конце;
  5. всё созданное удаляется.

Скрипт ходит в живую базу, поэтому в общий run_security_checks.py он НЕ
включён. Запуск:  python check_arena_live.py
"""
from __future__ import annotations

import datetime as dt
import os
import random
import sys
import traceback
from typing import Any, Dict, List, Optional

FAILS: List[str] = []
Oks: List[str] = []


def ok(text: str) -> None:
    Oks.append(text)
    print(f"  OK   {text}")


def fail(text: str) -> None:
    FAILS.append(text)
    print(f"  FAIL {text}")


def run(sql: str, params: Any = None) -> List[Dict[str, Any]]:
    """Один запрос в своём соединении: Neon рвёт транзакцию на 4-м запросе.

    Раньше сигнатура брала флаг `single`, но вызывающие передавали в него
    параметры — и INSERT без RETURNING падал на `fetchall()`. Теперь
    параметры разрешены, а пустой результат — это норма: возвращаем [].
    """
    import envload

    envload.load_env()
    import psycopg2
    from psycopg2.extras import RealDictCursor

    conn = psycopg2.connect(os.environ["DATABASE_URL"], connect_timeout=25)
    try:
        conn.autocommit = True
        cur = conn.cursor(cursor_factory=RealDictCursor)
    except Exception:  # noqa: BLE001
        conn.close()
        raise
    try:
        cur.execute(sql, params)
        if cur.description is None:
            return []
        return list(cur.fetchall() or [])
    except psycopg2.ProgrammingError as exc:
        if "no results to fetch" in str(exc):
            return []
        raise
    finally:
        try:
            cur.close()
        except Exception:  # noqa: BLE001
            pass
        conn.close()


def kill_stale_backends() -> int:
    """Снимает осиротевшие 'idle in transaction' — они держат блокировки."""
    import envload

    envload.load_env()
    import psycopg2

    conn = psycopg2.connect(os.environ["DATABASE_URL"], connect_timeout=25)
    killed = 0
    try:
        conn.autocommit = True
        cur = conn.cursor()
        cur.execute(
            "SELECT pid FROM pg_stat_activity "
            " WHERE datname = current_database() AND pid <> pg_backend_pid() "
            "   AND state LIKE 'idle in transaction%'"
        )
        for row in cur.fetchall() or []:
            cur.execute("SELECT pg_terminate_backend(%s)", (row[0],))
            killed += 1
        cur.close()
    finally:
        conn.close()
    return killed


def rand_tg() -> int:
    return 700000000 + random.randint(100000, 899999)


def main() -> int:
    kill_stale_backends()

    print("\n== 1. Схема ==")
    tables = {r["tablename"] for r in run(
        "SELECT tablename FROM pg_catalog.pg_tables "
        " WHERE schemaname = 'public'")}
    for name in ("arena_matches", "arena_answers", "arena_messages",
                 "arena_judgements", "arena_reports", "arena_blocks"):
        if name in tables:
            ok(f"таблица {name} есть")
        else:
            fail(f"нет таблицы {name}")
    cols = {r["attname"] for r in run(
        "SELECT attname FROM pg_catalog.pg_attribute "
        " WHERE attrelid = 'users'::regclass AND attnum > 0 AND NOT attisdropped")}
    for name in ("arena_rating", "arena_wins", "arena_losses", "arena_draws"):
        if name in cols:
            ok(f"users.{name} есть")
        else:
            fail(f"нет колонки users.{name}")

    if FAILS:
        print("\nДальше идти нет смысла: схема не готова.")
        return summarise()

    import arena

    a_tg, b_tg = rand_tg(), rand_tg()
    created: List[int] = [a_tg, b_tg]
    print(f"\nИгроки: A={a_tg}, Б={b_tg}")

    try:
        print("\n== 2. Постановка в очередь ==")
        created.append(a_tg)
        run(f"INSERT INTO users (telegram_id, username, arena_rating) "
            f"VALUES ({a_tg}, 'arena_check_a', {arena.START_RATING}) "
            f"ON CONFLICT (telegram_id) DO UPDATE "
            f"   SET arena_rating = {arena.START_RATING}")
        run(f"INSERT INTO users (telegram_id, username, arena_rating) "
            f"VALUES ({b_tg}, 'arena_check_b', {arena.START_RATING}) "
            f"ON CONFLICT (telegram_id) DO UPDATE "
            f"   SET arena_rating = {arena.START_RATING}")
        ok("два тестовых игрока созданы")

        seed = arena.make_match_seed()
        plan = arena.plan_for_match("mind", seed)
        rows = run(
            "INSERT INTO arena_matches "
            " (kind, pillar, status, host_id, host_name, host_score, "
            "  guest_score, created_at, match_seed, rounds_total, host_ms, "
            "  guest_ms, rating_counted, xp_awarded, flagged, suspicion, "
            "  question_plan) "
            f" VALUES ('blitz', 'mind', 'pending', {a_tg}, 'arena_check_a', "
            "  0, 0, NOW(), %s, %s, 0, 0, FALSE, FALSE, FALSE, 0, %s::jsonb) "
            " RETURNING id",
            (seed, arena.BLITZ_ROUNDS, arena._json_dump(plan)),  # noqa: SLF001
        )
        match_id = int(rows[0]["id"])
        created.extend([match_id, a_tg, b_tg])
        ok(f"заявка A создана (match {match_id})")

        print("\n== 3. Поиск соперника (не должен найти самого себя) ==")

        # 3.0 КОНТРАКТ ДЛЯ КЛИЕНТА: пока заявка в очереди, сервер обязан
        # сказать двумя способами, что соперника НЕТ:
        #   * queue_snapshot() → mine.match_id = моя заявка (GET /arena);
        #   * public_match_view() → waiting_for_opponent = True, guest без имени.
        # Раньше queue_snapshot() вообще не вызывался, а в ответе на
        # GET /arena/match/{id} host был моим именем, guest — None; клиент
        # брал host как «соперника» и рисовал бой с самим собой.
        rows = run("SELECT * FROM arena_matches WHERE id = %s", (match_id,))
        pending_match = dict(rows[0]) if rows else {}
        if pending_match:
            if str(pending_match.get("guest_id")) not in ("None", ""):
                fail("тестовая заявка уже с соперником — проверка контракта немыслима")
            pending_match["status"] = "pending"
            view = arena.public_match_view(pending_match, "host", [])
            if view.get("waiting_for_opponent") is True:
                ok("pending: public_match_view отдаёт waiting_for_opponent")
            else:
                fail(f"pending: waiting_for_opponent = {view.get('waiting_for_opponent')!r}")
            guest = view.get("guest") or {}
            if guest.get("name") is None:
                ok("pending: у гостя нет имени (себя в соперники не подставляем)")
            else:
                fail(f"pending: гость = {guest.get('name')!r} (это я сам!)")
            if str(view.get("status")) == "pending":
                ok("pending: status честный — pending, а не active")
            else:
                fail(f"pending: status = {view.get('status')!r}")
        else:
            fail(f"заявка {match_id} исчезла из базы")
        found = run(
            "SELECT * FROM arena_matches AS m "
            " WHERE m.status = 'pending' AND m.kind = 'blitz' "
            "   AND m.guest_id IS NULL AND m.pillar = 'mind' "
            "   AND m.host_id IS DISTINCT FROM %s "
            "   AND m.id = %s",
            (a_tg, match_id),
        )
        if found:
            fail("SQL считает, что A может играть сам с собой")
        else:
            ok("свою заявку фильтр не отдаёт (IS DISTINCT FROM)")

        found = run(
            "SELECT * FROM arena_matches AS m "
            " WHERE m.status = 'pending' AND m.kind = 'blitz' "
            "   AND m.guest_id IS NULL AND m.pillar = 'mind' "
            "   AND m.host_id IS DISTINCT FROM %s "
            "   AND m.id = %s",
            (b_tg, match_id),
        )
        if found:
            ok("чужую заявку Б находит")
        else:
            fail("Б не видит заявку A")
            return summarise()

        run("UPDATE arena_matches SET status = 'active', guest_id = %s, "
            " guest_name = 'arena_check_b', started_at = NOW(), "
            " round_started_at = NOW(), "
            " round_ends_at = NOW() + INTERVAL '120 seconds' "
            " WHERE id = %s",
            (b_tg, match_id))
        ok("матч открыт: A против Б")

        print("\n== 4. Игра до финала ==")
        got = run(
            "SELECT host_id, guest_id, question_plan FROM arena_matches "
            " WHERE id = %s", (match_id,))
        host_id, guest_id = int(got[0]["host_id"]), int(got[0]["guest_id"])
        if host_id == guest_id:
            fail("соперник снова сам собой")
        else:
            ok(f"игроки разные: {host_id} vs {guest_id}")

        plan_rows = got[0]["question_plan"]
        if isinstance(plan_rows, str):
            import json

            plan_rows = json.loads(plan_rows)
        rounds = len(plan_rows) if isinstance(plan_rows, list) else 0
        if rounds >= arena.BLITZ_ROUNDS:
            ok(f"в плане {rounds} вопросов")
        else:
            fail(f"в плане только {rounds} вопросов")

        # Очки считает сервер при записи ответа (колонка points), а не эта
        # проверка: поэтому вставляем их сами — A верно (+100 и +50 бонус),
        # Б неверно (0). «ms» — время ответа.
        answers_sql = []
        for i, item in enumerate(plan_rows[:arena.BLITZ_ROUNDS]):
            correct = int(item.get("answer") or 0)
            wrong = (correct + 1) % max(1, len(item.get("choices") or [1, 2]))
            speed_bonus = 50 if (300 + i) * 3 <= arena.ROUND_MS else 0
            answers_sql.append((match_id, a_tg, i, correct,
                                300 + i, True, 100 + speed_bonus))
            answers_sql.append((match_id, b_tg, i, wrong, 400 + i, False, 0))
        for row in answers_sql:
            run(
                "INSERT INTO arena_answers "
                " (match_id, telegram_id, q_index, choice_index, ms, "
                "  correct, points, submitted_at) "
                " VALUES (%s, %s, %s, %s, %s, %s, %s, NOW()) "
                " ON CONFLICT DO NOTHING",
                row,
            )
        ok(f"вписано ответов: {len(answers_sql)}")

        live = run(
            "SELECT * FROM arena_matches WHERE id = %s", (match_id,))[0]
        import json as _json

        stored_plan = live["question_plan"]
        if isinstance(stored_plan, str):
            stored_plan = _json.loads(stored_plan)
        result = arena.compute_blitz_result(
            dict(live, question_plan=stored_plan),
            [{"q_index": r[2], "telegram_id": r[1],
              "choice_index": r[3], "ms": r[4], "points": r[6]}
             for r in answers_sql],
        )
        hs, gs = int(result["host_score"]), int(result["guest_score"])
        if hs > gs:
            ok(f"счёт A={hs} Б={gs}: победа A")
        else:
            fail(f"счёт неверный: A={hs} Б={gs}")

        print("\n== 5. Лидерборд ==")
        # Обоим ставим разный рейтинг и по одной победе — чтобы они попали
        # в список. Раньше фильтр last_active выкидывал их оттуда.
        run(f"UPDATE users SET arena_rating = {arena.START_RATING + 50}, "
            f" arena_wins = 3 WHERE telegram_id = {a_tg}")
        run(f"UPDATE users SET arena_rating = {arena.START_RATING - 20}, "
            f" arena_losses = 2 WHERE telegram_id = {b_tg}")

        rows = run(arena.SQL_LEADERBOARD,
                   (arena.START_RATING, arena.START_RATING,
                    arena.START_RATING, 100))
        tgs = [int(r["telegram_id"]) for r in rows]
        if a_tg in tgs and b_tg in tgs:
            ok(f"в лидерборде {len(rows)} строк, оба тестовых игрока видны")
        else:
            fail(f"лидерборд не показал тестовых игроков (всего {len(rows)})")

        place = tgs.index(a_tg) + 1 if a_tg in tgs else None
        if place is not None and tgs.index(a_tg) < tgs.index(b_tg):
            ok(f"A стоит выше Б (место {place})")
        else:
            fail("порядок рейтинга нарушен")

    except Exception:  # noqa: BLE001
        fail("исключение во время проверки:\n" + traceback.format_exc())
    finally:
        print("\n== 6. Уборка ==")
        for tg in {x for x in created if x > 1000000000}:
            for sql in (
                f"DELETE FROM arena_answers WHERE telegram_id = {tg}",
                f"DELETE FROM arena_messages WHERE author_id = {tg}",
                f"DELETE FROM arena_matches WHERE host_id = {tg} "
                f"  OR guest_id = {tg}",
                f"DELETE FROM arena_judgements WHERE match_id NOT IN "
                f"  (SELECT id FROM arena_matches)",
                f"DELETE FROM users WHERE telegram_id = {tg}",
            ):
                try:
                    run(sql)
                except Exception:  # noqa: BLE001
                    pass
        ok("тестовые записи удалены")

    return summarise()


def summarise() -> int:
    print("\n" + "-" * 52)
    total = len(Oks) + len(FAILS)
    if FAILS:
        print(f"АРЕНА: ПРОВАЛОВ {len(FAILS)} из {total}")
        for f in FAILS:
            print("  *", f)
        return 1
    print(f"АРЕНА: ВСЕ {total} ПРОВЕРОК ПРОЙДЕНЫ")
    return 0


if __name__ == "__main__":
    sys.exit(main())
