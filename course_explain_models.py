"""Модели запросов «объясни своими словами» (модули курсов).

Pydantic-модели живут отдельно от main.py, чтобы их могли использовать
и маршруты, и тесты. База `Strict` объявлена здесь же и повторяет
политику main.Strict (`extra="forbid"`, обрезка пробелов): импорт
`main` из этого модуля был бы кольцевым — main.py импортирует нас.

Граница MAX_LIMIT продублирована значением из main.py (100): это же
число стоит в Query(le=...) маршруты, так что расхождения не будет.
"""
from __future__ import annotations

import re
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_LIMIT = 100

_COURSE_ID_RE = re.compile(r"[a-z0-9_]{1,64}")


class Strict(BaseModel):
    """Лишние поля от клиента — повод отказать, а не молча проглотить."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def module_count(raw: Any, default: int = 1) -> int:
    """Сколько всего модулей в курсе (для сетки прогресса)."""
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return int(default)
    if value < 1:
        return int(default)
    if value > MAX_LIMIT:
        return int(MAX_LIMIT)
    return value


class ModuleProgressQuery(Strict):
    """Параметры GET /courses/module/progress."""

    course_id: str = Field(..., description="Идентификатор курса")
    modules: int = Field(default=1, ge=1, le=MAX_LIMIT,
                         description="Сколько модулей в курсе")

    @field_validator("course_id")
    @classmethod
    def _cid(cls, value: str) -> str:
        if not _COURSE_ID_RE.fullmatch(value or ""):
            raise ValueError("invalid course_id")
        return value


class ExplainAnswer(Strict):
    """Тело POST /courses/module/explain."""

    course_id: str = Field(..., description="Идентификатор курса")
    module_no: int = Field(..., ge=1, le=MAX_LIMIT, description="Номер модуля, с 1")
    text: str = Field(..., min_length=1, max_length=600,
                      description="Объяснение своими словами, до 600 символов")
    modules: int = Field(default=1, ge=1, le=MAX_LIMIT,
                         description="Сколько всего модулей в курсе")
    # Индекс модуля с нуля — клиент присылает его вместе с module_no.
    # На оценку он не влияет (ключи берутся по module_no), но принимаем,
    # чтобы прототип, приславший оба поля, не получал 422.
    module_index: int | None = Field(default=None, ge=0, le=MAX_LIMIT,
                                     description="Индекс модуля с нуля")
    module_title: str = Field(default="", max_length=200,
                              description="Название модуля (необязательно)")

    @field_validator("course_id")
    @classmethod
    def _cid(cls, value: str) -> str:
        if not _COURSE_ID_RE.fullmatch(value or ""):
            raise ValueError("invalid course_id")
        return value

    @field_validator("text")
    @classmethod
    def _text_clean(cls, value: str) -> str:
        """Оставляем видимые символы, перевод строки и табуляцию.

        Управляющие символы (в том числе NUL) режутся до сохранения в БД:
        пятнадцать невидимых байтов — не объяснение.
        """
        cleaned = "".join(
            ch for ch in (value or "")
            if ch in "\n\t" or (ord(ch) >= 32 and ord(ch) != 127)
        )
        if not cleaned.strip():
            raise ValueError("text is empty")
        return cleaned

    @field_validator("module_title")
    @classmethod
    def _title_clean(cls, value: str) -> str:
        return "".join(
            ch for ch in (value or "")
            if ch in "\n\t" or (ord(ch) >= 32 and ord(ch) != 127)
        ).strip()[:200]
