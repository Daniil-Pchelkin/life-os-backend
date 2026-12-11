"""HTML-страница оплаты по СБП.

Страница нужна в двух сценариях:
* человек оплачивает с компьютера — видит тот же QR, что и в боте;
* банк возвращает его сюда после оплаты (`return_url`), и страница сама
  проверяет платёж и показывает «подписка активна».

Важно: страница НЕ содержит telegram_id и username — только сумму, тариф
и состояние заказа. token случайный и неугадываемый, этого достаточно.
"""

from __future__ import annotations

import datetime as dt
import html
from typing import Optional

import payments
import sbp


def _esc(value: object, limit: int = 80) -> str:
    return html.escape(str(value or "")[:limit], quote=True)


def _when(value: object) -> str:
    if not isinstance(value, dt.datetime):
        return ""
    when = value if value.tzinfo else value.replace(tzinfo=dt.timezone.utc)
    return when.astimezone(dt.timezone.utc).strftime("%d.%m.%Y %H:%M")


_STYLE = """
:root{--bg:#07080d;--card:#0f1420;--line:#1d2636;--txt:#e8edf6;
--dim:#8a97ab;--neon:#37f5a0;--accent:#7c5cff;--warn:#ffb545;--bad:#ff5d6c}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:
radial-gradient(1000px 500px at 50% -10%,#141c2e 0%,transparent 60%),var(--bg);
color:var(--txt);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",
Roboto,Arial,sans-serif;display:flex;align-items:center;justify-content:center;
padding:24px 16px}
.card{width:100%;max-width:420px;background:var(--card);border:1px solid var(--line);
border-radius:20px;padding:26px 22px;box-shadow:0 24px 80px rgba(0,0,0,.55)}
.brand{font:600 12px/1.4 ui-monospace,"SF Mono",Consolas,monospace;
letter-spacing:.28em;color:var(--dim);text-transform:uppercase}
h1{font-size:22px;margin:14px 0 2px;letter-spacing:.01em}
.plan{color:var(--dim);font-size:14px}
.amount{font-size:44px;font-weight:700;margin:14px 0 0;letter-spacing:-.02em}
.amount small{font-size:20px;color:var(--dim);font-weight:500;margin-left:4px}
.qr{margin:18px auto 0;width:100%;max-width:260px;background:#fff;border-radius:14px;
padding:10px}
.qr img{display:block;width:100%;height:auto;border-radius:6px}
.steps{margin:16px 0 0;padding:0;list-style:none;color:var(--dim);font-size:14px}
.steps li{display:flex;gap:10px;margin:7px 0}
.steps b{color:var(--neon);font-weight:600}
.btn{display:block;width:100%;margin-top:18px;padding:14px 16px;border:0;
border-radius:12px;background:var(--neon);color:#05210f;font-size:16px;font-weight:700;
cursor:pointer;text-align:center;text-decoration:none}
.btn[disabled]{opacity:.5;cursor:default}
.btn.ghost{background:transparent;color:var(--txt);border:1px solid var(--line);
margin-top:10px}
.note{margin-top:14px;color:var(--dim);font-size:13px;text-align:center}
.timer{margin-top:12px;font:600 13px/1 ui-monospace,Consolas,monospace;
color:var(--warn);text-align:center;letter-spacing:.08em}
.state{margin-top:16px;padding:14px;border-radius:12px;text-align:center;
font-weight:600;display:none}
.state.ok{display:block;background:rgba(55,245,160,.1);border:1px solid rgba(55,245,160,.4);
color:var(--neon)}
.state.bad{display:block;background:rgba(255,93,108,.1);border:1px solid rgba(255,93,108,.4);
color:var(--bad)}
.state.wait{display:block;background:rgba(255,181,69,.08);border:1px solid rgba(255,181,69,.35);
color:var(--warn)}
.hide{display:none!important}
a{color:var(--neon)}
"""


def page_html(token: str, order: dict, plan: Optional[payments.Plan], state: str) -> str:
    amount = int(order.get("amount_kop") or 0)
    title = plan.title if plan else "Подписка AXIOM // LIFE_OS"
    state = str(state or "pending").lower()

    paid = state == "paid"
    dead = state in ("expired", "canceled", "failed")
    has_qr = bool(order.get("qr_text"))

    if paid:
        banner = '<div class="state ok">✅ Оплата получена — подписка активирована</div>'
    elif dead:
        banner = ('<div class="state bad">⌛ Этот QR больше не действует — '
                  'вернись в бота и выбери тариф заново</div>')
    else:
        banner = '<div class="state wait" id="wait">Ожидаю оплату…</div>'

    qr_block = ""
    if has_qr and not paid:
        qr_block = (
            '<div class="qr"><img id="qr" src="./qr.png?token=%s" '
            'alt="QR-код для оплаты по СБП" width="260" height="260"></div>'
            % _esc(token, 64)
        )

    pay_btn = ""
    if not paid and not dead:
        pay_btn = (
            '<button class="btn" id="check" type="button">✅ Я оплатил</button>'
            '<div class="note" id="checknote">Проверю платёж у ЮKassa — '
            'обычно это 3–5 секунд</div>'
        )
    elif dead:
        pay_btn = ('<a class="btn ghost" href="https://t.me" rel="noreferrer">'
                   'Вернуться в Telegram</a>')

    timer = ""
    if not paid and not dead:
        timer = '<div class="timer" id="timer">—</div>'

    created = order.get("created_at")
    expires_at = None
    if isinstance(created, dt.datetime):
        when = created if created.tzinfo else created.replace(tzinfo=dt.timezone.utc)
        expires_at = when + dt.timedelta(minutes=sbp.order_ttl_minutes())

    return f"""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<title>Оплата — AXIOM // LIFE_OS</title>
<style>{_STYLE}</style>
</head>
<body>
<main class="card">
  <div class="brand">AXIOM // LIFE_OS</div>
  <h1>Оплата подписки</h1>
  <div class="plan">{_esc(title, 60)}</div>
  <div class="amount">{sbp.format_rub(amount)}<small>СБП</small></div>
  {banner}
  {qr_block}
  <ul class="steps">
    <li><b>1</b><span>Открой приложение банка → «Оплата по QR»</span></li>
    <li><b>2</b><span>Отсканируй код и подтверди платёж на {sbp.format_rub(amount)}</span></li>
    <li><b>3</b><span>Подписка включится автоматически</span></li>
  </ul>
  {timer}
  {pay_btn}
  <div class="note">Оплата проходит через ЮKassa. Карта не нужна —<br>
  деньги списываются со счёта в банке.</div>
</main>
<script>
(function(){{
  var token = {_json(token)};
  var state = {_json(state)};
  var expiresAt = {_json(expires_at.isoformat() if expires_at else "")};
  var checkBtn = document.getElementById('check');
  var timerEl = document.getElementById('timer');
  var waitEl = document.getElementById('wait');

  function money(ms){{
    if (ms <= 0) return 'QR истёк';
    var m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000);
    return 'QR действует ещё ' + m + ':' + (s < 10 ? '0' : '') + s;
  }}
  function tick(){{
    if (!timerEl || !expiresAt) return;
    var left = new Date(expiresAt).getTime() - Date.now();
    timerEl.textContent = money(left);
    if (left <= 0) {{
      timerEl.textContent = 'QR истёк';
      if (waitEl) {{
        waitEl.className = 'state bad';
        waitEl.textContent = '⌛ Время оплаты истекло. Вернись в бота и выбери тариф заново.';
      }}
      if (checkBtn) checkBtn.disabled = true;
    }}
  }}
  tick(); setInterval(tick, 1000);

  function done(paid){{
    if (!paid) return;
    document.querySelectorAll('.state').forEach(function(el) {{ el.className = 'state ok'; }});
    var s = document.getElementById('wait');
    if (s) {{ s.textContent = '✅ Оплата получена — подписка активирована'; }}
    if (checkBtn) checkBtn.classList.add('hide');
    var note = document.getElementById('checknote');
    if (note) note.classList.add('hide');
    document.querySelectorAll('.qr,.timer').forEach(function(el) {{ el.classList.add('hide'); }});
    setTimeout(function() {{ location.reload(); }}, 4000);
  }}

  function pollStatus(){{
    fetch('./status', {{headers: {{'Accept': 'application/json'}}}})
      .then(function(r) {{ return r.json(); }})
      .then(function(d) {{
        if (d && (d.state === 'paid' || d.paid === true)) done(true);
      }})
      .catch(function() {{}});
  }}
  if (state === 'pending') {{
    setInterval(pollStatus, 4000);
    pollStatus();
  }}

  function check(){{
    if (!checkBtn) return;
    checkBtn.disabled = true;
    var note = document.getElementById('checknote');
    if (note) note.textContent = 'Проверяю платёж…';
    fetch('./check', {{method: 'POST', headers: {{'Accept': 'application/json'}}}})
      .then(function(r) {{ return r.json(); }})
      .then(function(d) {{
        if (d && (d.paid || d.state === 'paid')) {{ done(true); return; }}
        if (note) note.textContent = (d && d.message) || 'Платёж пока не поступил.';
        if (note) setTimeout(function() {{
          note.textContent = 'Проверю платёж у ЮKassa — обычно это 3–5 секунд';
        }}, 6000);
      }})
      .catch(function() {{
        if (note) note.textContent = 'Не получилось проверить. Попробуй ещё раз.';
      }})
      .then(function() {{ setTimeout(function() {{ checkBtn.disabled = false; }}, 2500); }});
  }}
  if (checkBtn) checkBtn.addEventListener('click', check);

  // Вернулись с оплаты (return_url) — сразу проверим, не заплатил ли человек.
  if (state === 'pending' && /YooMoney|yoomoney|return/i.test(document.referrer || '')) {{
    check();
  }}
}})();
</script>
</body>
</html>
"""


def _json(value: object) -> str:
    import json
    return json.dumps(value, ensure_ascii=False)


def status_payload(token: str, order: dict, plan: Optional[payments.Plan],
                   state: str) -> dict:
    return {
        "status": "success",
        "token": token,
        "state": state,
        "paid": state == "paid",
        "amount_kop": int(order.get("amount_kop") or 0),
        "plan": order.get("plan_id"),
        "title": plan.title if plan else None,
        "when": _when(order.get("created_at")),
    }
