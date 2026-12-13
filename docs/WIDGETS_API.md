# Widgets API

`GET /api/widgets/state` — один ответ для Android-виджетов. Авторизация как у остального API: `X-App-Token` или `X-Telegram-Init-Data`; без них — 401.

Поля: `self{name,username}`, `xp`, `level`, `xp_in_level`, `xp_per_level` (250), `streak`, `completion{done,total}` по плану коуча, `top_task{title,is_pair}` (первый незакрытый блок или `null`), `pair` (`partner_name`, `partner_username`, `is_paired`, `days_together`, `partner_mood`, `has_unread_warm_note`) или `null`, `updated_at` (ISO 8601). `telegram_id` не отдаётся.

XP: формула клиента — `level = 1 + xp // 250`, `xp_in_level = xp % 250`. Источник: `user_state.state.stats[*].xp` (как на главном экране), иначе сумма `user_pillars.xp`, иначе `users.total_xp`. Серия — `state.streak`, иначе `users.streak_days`.

Пример: `{"self":{"name":"Даниил","username":"danya"},"xp":698,"level":3,"xp_in_level":198,"xp_per_level":250,"streak":12,"completion":{"done":1,"total":4},"top_task":{"title":"Продолжить курс: Английский язык: 30 дней","is_pair":false},"pair":{"partner_name":"Саша","partner_username":"sasha","is_paired":true,"days_together":214,"partner_mood":"Хочу обнимашек","has_unread_warm_note":true},"updated_at":"2026-12-13T13:00:00+03:00"}`

`partner_mood` — подпись из `relationship_content.js` (для `hug` это «Хочу обнимашек»), пустая строка, если партнёр не выбрал настроение. Нет пары/плана/состояния — соответствующие поля `null` или нули, без 500.
