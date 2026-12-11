# Что осталось сделать (актуально)

Проверка состояния: `python check_deploy.py`

---

## ✅ Уже работает

| Что | Статус |
|---|---|
| Код на GitHub | ✅ загружен (коммит `3044900`) |
| API на Render | ✅ `https://life-os-backend-mthw.onrender.com` |
| Новая версия кода на Render | ✅ `/access` отвечает 401 |
| Тарифы на API | ✅ 4 тарифа в рублях, скидки до −58%, оплата по СБП |
| База Neon | ✅ все таблицы (планы и заказы СБП — после применения `schema.sql`) |
| Пробный период + блокировка | ✅ логика написана, 155 тестов проходят |
| Бот локально | ✅ работает через прокси |

---

## ❌ Осталось 2 действия

### 1. Разрешить вашему сайту обращаться к API (CORS)

**Без этого приложение не сможет проверить доступ** — браузер заблокирует запрос.

Я проверил: сейчас API отвечает `400` на предварительный запрос с вашего
домена, то есть переменная `ALLOWED_ORIGINS` на Render пуста.

**Что сделать:**
1. https://dashboard.render.com → ваш веб-сервис (API)
2. Вкладка **Environment**
3. **Add Environment Variable**:
   - Key: `ALLOWED_ORIGINS`
   - Value: `https://life-os-frontend-hazel.vercel.app`
4. **Save Changes** (сервис перезапустится сам, ~2 минуты)

Пока добавляете, проверьте там же, что есть:
- `DATABASE_URL`
- `BOT_TOKEN`
- `WEBAPP_URL` = `https://life-os-frontend-hazel.vercel.app`
- `MODERATOR_IDS` = `1243113299`
- `SBP_YOOKASSA_SHOP_ID` и `SBP_YOOKASSA_SECRET` — ключи ЮKassa для оплаты по СБП
- `PUBLIC_BASE_URL` = `https://life-os-backend-mthw.onrender.com` (для страницы оплаты и вебхука)

> Если какая-то из них пуста — добавьте. Без `DATABASE_URL` блокировка
> работать не будет (сервер не сможет проверить подписку).

---

### 2. Выложить обновлённое приложение на Vercel

Я вписал адрес API в `index.html`. Нужно отправить это на Vercel:

```powershell
cd life-os-frontend
git add index.html
git commit -m "Подключить API, блокировка по подписке"
git push
```

Vercel обновит сайт за минуту.

---

## Проверка после обоих шагов

```powershell
cd life-os-backend
python check_deploy.py
```

Должно быть всё `OK`, включая строку **«CORS разрешает ваш домен»**.

Затем:
1. Откройте бота → `/start`
2. `/sub` — увидите, сколько дней пробного периода осталось
3. Откройте приложение — должно работать

---

## Как проверить блокировку уже сейчас

Локально, на реальной базе:

```powershell
cd life-os-backend
python verify_access_live.py
```

Результат последнего запуска — все 5 проверок прошли:

```
1. Новый пользователь: allowed=True reason=trial trial_days_left=3
2. Повторные входы: дата старта не сдвинута
3. Пробный истёк: allowed=False reason=trial_expired
4. Подписка: allowed=True reason=paid days_left=30
5. Подписка отключена: allowed=False
ИТОГ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ
```

---

## Важно понимать

**Экран блокировки** во фронтенде — это удобство. Его можно убрать
через DevTools, и это нормально.

**Настоящая защита** — на сервере: `POST /courses/complete` и
`POST /workouts/submit` требуют действующий доступ и отвечают `402`
без него. Даже обойдя экран, пользователь не завершит курс, не получит
XP и не попадёт в рейтинг.

Это проверено тестами:
```
TestAccessEnforcement::test_course_complete_requires_access   OK
TestAccessEnforcement::test_valid_but_expired_user_cannot_complete OK
```

---

## Изменения в схеме базы

Добавлены колонки `users.trial_started_at` и `users.first_seen_at`.
Они **уже созданы** в вашей базе.

Если будете разворачивать на новой БД:

```powershell
cd life-os-backend
python apply_schema.py
```
