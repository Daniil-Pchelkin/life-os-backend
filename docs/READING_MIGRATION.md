# Миграция «Книги» + «Граф мыслей»

Разделы «Книги» и «Граф мыслей» добавили в `schema.sql` пять новых таблиц:

| Таблица | Назначение |
| --- | --- |
| `books` | библиотека книг и прогресс чтения |
| `reading_logs` | сессии чтения (страницы/минуты по дням) |
| `book_notes` | заметки и цитаты к книгам |
| `reading_goal` | годовая цель (одна строка на пользователя) |
| `graph_notes` | заметки графа мыслей с тегами |

Все операторы идемпотентны (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX
IF NOT EXISTS`), чужие таблицы не изменяются, данные не удаляются.
Применять миграцию можно на живой базе, останавливать бота не обязательно.

---

## Вариант A — Neon SQL Editor (самый быстрый)

1. Откройте [console.neon.tech](https://console.neon.tech) → ваш проект →
   **SQL Editor**.
2. Откройте `life-os-backend/schema.sql`, скопируйте **весь** файл
   (он начинается с `BEGIN;` и заканчивается `COMMIT;`).
3. Вставьте в SQL Editor и нажмите **Run**.
4. Должно быть `Success`. Если видите `already exists` — это нормально:
   значит оператор уже был применён раньше.

## Вариант B — скрипт из репозитория

Из папки `life-os-backend`, где лежит `.env` с `DATABASE_URL`:

```powershell
cd C:\Users\Daniil\Games\TelegramProject\life-os-backend
python apply_schema.py
```

Скрипт разбивает `schema.sql` на отдельные выражения, применяет их по
одному с таймаутом 15 секунд и печатает `OK` / `SKIP` / `FAIL` для каждого.
`SKIP` означает «уже существует» — это ожидаемо при повторном запуске.
Код возврата `0` при отсутствии `FAIL`.

> Если `apply_schema.py` не подключается, проверьте `DATABASE_URL` в
> `life-os-backend/.env` (строка из Neon вида
> `postgresql://user:pass@host/db?sslmode=require`) и запустите
> `python check_db.py`.

---

## Проверка, что миграция применилась

```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN
      ('books', 'reading_logs', 'book_notes', 'reading_goal', 'graph_notes')
ORDER BY table_name;
```

Ожидается пять строк. Быстрая проверка ограничений и индексов:

```sql
\d books
\d reading_logs
\d book_notes
\d graph_notes
```

Статическая проверка самого файла схемы (без подключения к БД):

```powershell
cd C:\Users\Daniil\Games\TelegramProject\life-os-backend
python check_schema.py
```

Ожидаемый вывод — `ALL SCHEMA CHECKS PASSED`.

---

## Импорт файлов и скрытые таймеры (обновление 2)

Встроенная читалка (PDF/TXT/EPUB/FB2) хранит сам файл в **IndexedDB**
браузера: сервер не принимает и не отдаёт книги-файлы. В `books`
появились только метаданные:

| Колонка | Тип | Назначение |
| --- | --- | --- |
| `format` | `VARCHAR(8)` | `pdf` / `txt` / `epub` / `fb2` / `''` |
| `page_count` | `INTEGER` | число страниц файла |
| `page_timings` | `JSONB` | скрытые таймеры: `[{"page": 1, "seconds": 42}, ...]` |
| `file_size` | `BIGINT` | размер файла в байтах (для UI) |
| `cover_seed` | `VARCHAR(32)` | seed обложки, чтобы карточка не «прыгала» |

Миграция идемпотентна и выполняется тем же `schema.sql`:

```sql
ALTER TABLE books ADD COLUMN IF NOT EXISTS format VARCHAR(8) NOT NULL DEFAULT '';
ALTER TABLE books ADD COLUMN IF NOT EXISTS page_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE books ADD COLUMN IF NOT EXISTS page_timings JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE books ADD COLUMN IF NOT EXISTS file_size BIGINT NOT NULL DEFAULT 0;
ALTER TABLE books ADD COLUMN IF NOT EXISTS cover_seed VARCHAR(32) NOT NULL DEFAULT '';
```

Проверка после применения:

```sql
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'books'
  AND column_name IN
      ('format', 'page_count', 'page_timings', 'file_size', 'cover_seed');
```

Новые API-ручки (под тем же `require_active_access`):

```
POST /books/import            — метаданные импортированного файла
POST /books/{id}/progress     — страница + minutes + pageTimings (слияние)
PUT  /books/{id}/timings      — только тайминги, без смены страницы
GET  /books/stats?days=30     — добавился блок "tempo"
```

`pageTimings` сливается по страницам: один визит ограничен 5 минутами
(остальное — AFK), накопленное по странице — сутками, вся история — 2000
записей (старые вытесняются). Темп в `/books/stats.tempo`:
`secondsPerPage`, `pagesPerHour`, `medianSeconds`, `samplePages`.

> Ограничение переносимости: PDF/EPUB/TXT-файлы **не** синхронизируются
> между устройствами — только метаданные и прогресс. На новом устройстве
> книга откроется с сохранённой страницы, но файл нужно импортировать
> заново (или он будет помечен «файл не найден на этом устройстве»).

---

## После миграции

1. Перезапустите бэкенд (`uvicorn main:app` / деплой), чтобы новые роуты
   попали в работающий процесс. Роуты уже в `main.py`, отдельного флага
   включения нет.
2. Проверьте API (нужен валидный Telegram `initData`):

   ```
   GET /books
   GET /books/stats?days=30
   GET /books/goal
   GET /graph/notes
   ```

   Без авторизации эти ручки отвечают `401`, с неактивным доступом —
   `402`. Это ожидаемо.
3. Если ранее уже создавались таблицы из этого набора (например, ручным
   SQL), `CREATE TABLE IF NOT EXISTS` их не тронет. Если структура
   отличается от контракта — сверьтесь с `docs/reading-graph-spec.md` и
   при необходимости пересоздайте таблицу вручную (данные удалятся).

---

## Откат (только если разделы не нужны)

Осторожно: удалит все книги, логи, заметки и цели пользователей.

```sql
DROP TABLE IF EXISTS graph_notes;
DROP TABLE IF EXISTS book_notes;
DROP TABLE IF EXISTS reading_logs;
DROP TABLE IF EXISTS reading_goal;
DROP TABLE IF EXISTS books;
```

Порядок важен: `reading_logs` и `book_notes` ссылаются на `books`
(`ON DELETE CASCADE`), поэтому удаляются первыми.
