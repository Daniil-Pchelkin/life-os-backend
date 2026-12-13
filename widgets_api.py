"""Сводное состояние для Android-виджетов: ``GET /api/widgets/state``.

Виджетам нужен один дешёвый ответ, а не пять запросов и не открытие
приложения. Раньше Android ходил только в ``GET /relationships/state``:
пара в виджете появлялась, но XP, серия и задача дня оставались
устаревшими, пока человек не откроет приложение.

Источники данных — только существующие таблицы и хелперы:

* пользователь, XP и серия — ``users`` (``total_xp``, ``streak_days``);
  если клиент уже присылал состояние, берём ``state.stats[*].xp`` и
  ``state.streak`` — ровно то, что показывает главный экран приложения;
* XP по столпам — ``user_pillars.xp`` (запасной вариант, когда
  ``user_state`` ещё нет); итог — ``users.total_xp``;
* пара, партнёр, настроение и записки — хелперы ``relationships``
  (``_active_pair``, ``_pair_payload``, ``_partner_available_notes``);
* задача дня и прогресс — ``user_state.state.coachPlanCache.plan``,
  который сохраняет сам клиент (таблицы плана на сервере нет).

Допущение по XP (важно!): формула уровня взята с клиента —
``XP_PER_LEVEL = 250``, ``level = 1 + xp // 250``, ``xp_in_level = xp % 250``
(``life-os-frontend/js/home.js``, ``widget_sync.js``). Серверное
начисление XP в ``award_xp`` использует другой шаг (100 XP на уровень
столпа), поэтому в ответе намеренно отдаются и ``xp``, и ``level``:
виджет не пересчитывает уровень сам.

Приватность: в ответе нет ``telegram_id`` ни своего, ни партнёрского —
только имя/username и агрегаты.
"""

from __future__ import annotations

import datetime as dt
from typing import Any, Dict, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, status

import relationships
import subscriptions
import userstate

logger = relationships.logger

#: Та же константа, что на клиенте: 250 XP на уровень.
XP_PER_LEVEL = 250

#: Столпы, по которым клиент суммирует XP.
PILLARS = userstate.VALID_PILLARS

router = APIRouter(prefix="/api/widgets", tags=["widgets"])


# ---------------------------------------------------------------------------
# Чистые помощники (тестируются без БД)
# ---------------------------------------------------------------------------

def level_for(xp: int, per_level: int = XP_PER_LEVEL) -> int:
    """Уровень по клиентской формуле: первый уровень — с 0 XP."""
    return 1 + max(0, int(xp)) // per_level


def _xp_from_state(state: Optional[Dict[str, Any]]) -> Optional[int]:
    """Сумма ``state.stats[pillar].xp`` — то, что видит главный экран.

    ``None`` означает «состояния нет/в нём нет статистики»: тогда вызывающий
    берёт серверные источники. Ноль — валидное значение (новый пользователь).
    """
    if not isinstance(state, dict):
        return None
    payload = state.get("state")
    if not isinstance(payload, dict):
        return None
    stats = payload.get("stats")
    if not isinstance(stats, dict) or not stats:
        return None
    total = 0
    for pillar in PILLARS:
        entry = stats.get(pillar)
        if isinstance(entry, dict):
            try:
                total += max(0, int(entry.get("xp") or 0))
            except (TypeError, ValueError):
                continue
    return total


def _streak_from_state(state: Optional[Dict[str, Any]]) -> Optional[int]:
    if not isinstance(state, dict):
        return None
    payload = state.get("state")
    if not isinstance(payload, dict):
        return None
    value = payload.get("streak")
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return max(0, int(value))


def _plan_of(state: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """План дня из кэша коуча; дату намеренно не проверяем.

    Клиент показывает последний сохранённый план (``home.js:coachPlan``),
    поэтому виджет должен показывать тот же план, а не пустоту.
    """
    if not isinstance(state, dict):
        return None
    payload = state.get("state")
    if not isinstance(payload, dict):
        return None
    cache = payload.get("coachPlanCache")
    if not isinstance(cache, dict):
        return None
    plan = cache.get("plan")
    return plan if isinstance(plan, dict) else None


def _block_is_pair(block: Dict[str, Any]) -> bool:
    """Совместное задание в плане: флаг или «парный» вид/действие."""
    for key in ("is_pair", "isPair", "paired"):
        if block.get(key) is True:
            return True
    kind = str(block.get("kind") or "").strip().lower()
    action = str(block.get("action") or "").strip().lower()
    return kind in ("pair", "relationship") or action in (
        "pair",
        "relationships",
        "relationship",
    )


def _plan_summary(
    state: Optional[Dict[str, Any]]
) -> Tuple[Dict[str, int], Optional[Dict[str, Any]]]:
    """(completion, top_task) из плана коуча.

    ``completion`` — сколько блоков уже закрыто (``passed``) из всех.
    ``top_task`` — первый незакрытый блок с непустым заголовком; если план
    пуст или всё закрыто, задачи нет (``None``), и виджет показывает
    «на сегодня всё».
    """
    plan = _plan_of(state)
    if not plan:
        return {"done": 0, "total": 0}, None
    blocks = plan.get("blocks")
    if not isinstance(blocks, list):
        return {"done": 0, "total": 0}, None
    blocks = [block for block in blocks if isinstance(block, dict)]
    if not blocks:
        return {"done": 0, "total": 0}, None

    done = sum(1 for block in blocks if block.get("passed") is True)
    top_task: Optional[Dict[str, Any]] = None
    for block in blocks:
        if block.get("passed") is True:
            continue
        title = str(block.get("title") or "").strip()
        if not title:
            continue
        top_task = {
            "title": title[:120],
            "is_pair": _block_is_pair(block),
        }
        break
    return {"done": done, "total": len(blocks)}, top_task


def _as_int(value: Any, default: int = 0) -> int:
    if isinstance(value, bool) or value is None:
        return default
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return default


# ---------------------------------------------------------------------------
# Загрузка состояния (отдельная функция — её подменяют в тестах)
# ---------------------------------------------------------------------------

def _load_state(telegram_id: int) -> Optional[Dict[str, Any]]:
    """Состояние пользователя; сбой хранилища — 503, а не голый 500."""
    try:
        return userstate.get_state(telegram_id)
    except subscriptions.StorageError as exc:  # pragma: no cover - сеть/БД
        logger.error("виджеты: состояние недоступно: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Storage unavailable",
        ) from exc


# ---------------------------------------------------------------------------
# Эндпоинт
# ---------------------------------------------------------------------------

@router.get("/state")
def widgets_state(
    identity: Tuple[int, str] = Depends(relationships.require_identity),
) -> Dict[str, Any]:
    """Всё, что нужно виджетам, одним ответом."""
    telegram_id, username = identity

    # 1. Пользователь, пара, записки. Одно соединение, чужие данные не читаем.
    with relationships._cursor() as cur:
        self_user = relationships._public_user(cur, telegram_id, username)
        cur.execute(
            "SELECT total_xp, streak_days FROM users WHERE telegram_id = %s",
            (telegram_id,),
        )
        user_row = cur.fetchone() or {}
        cur.execute(
            "SELECT COALESCE(SUM(xp), 0) AS xp FROM user_pillars WHERE telegram_id = %s",
            (telegram_id,),
        )
        pillar_row = cur.fetchone() or {}

        pair = relationships._active_pair(cur, telegram_id)
        pair_block: Optional[Dict[str, Any]] = None
        if pair is not None:
            payload = relationships._pair_payload(cur, pair, telegram_id)
            partner = payload.get("partner") or {}
            moods = payload.get("moods") or {}
            partner_mood = str(moods.get("partner") or "")
            cur.execute(
                "SELECT * FROM warm_notes WHERE pair_id = %s ORDER BY created_at DESC",
                (pair["id"],),
            )
            notes = relationships._partner_available_notes(
                cur.fetchall(), telegram_id, relationships._now()
            )
            pair_block = {
                "partner_name": str(partner.get("name") or ""),
                "partner_username": str(partner.get("username") or ""),
                "is_paired": True,
                "days_together": _as_int(payload.get("together_days")),
                "partner_mood": (
                    relationships._mood_label(partner_mood) if partner_mood else ""
                ),
                "has_unread_warm_note": bool(notes),
            }

    # 2. Клиентское состояние: XP/серия/план. Без записи это не ошибка.
    state = _load_state(telegram_id)

    state_xp = _xp_from_state(state)
    if state_xp is not None:
        xp = state_xp
    else:
        pillars_xp = _as_int(pillar_row.get("xp"))
        xp = pillars_xp or _as_int(user_row.get("total_xp"))

    state_streak = _streak_from_state(state)
    streak = (
        state_streak
        if state_streak is not None
        else _as_int(user_row.get("streak_days"))
    )

    completion, top_task = _plan_summary(state)

    updated_at = None
    if isinstance(state, dict):
        updated_at = state.get("updated_at")
    if not updated_at:
        updated_at = dt.datetime.now(dt.timezone.utc).isoformat()

    return {
        "self": {
            "name": str(self_user.get("name") or username or ""),
            "username": str(self_user.get("username") or ""),
        },
        "xp": xp,
        "level": level_for(xp),
        "xp_in_level": xp % XP_PER_LEVEL,
        "xp_per_level": XP_PER_LEVEL,
        "streak": streak,
        "completion": completion,
        "top_task": top_task,
        "pair": pair_block,
        "updated_at": updated_at,
    }
