"""Р•РґРёРЅС‹Р№ РїСЂРѕРіРѕРЅ РІСЃРµС… РїСЂРѕРІРµСЂРѕРє Р±РµР·РѕРїР°СЃРЅРѕСЃС‚Рё.

    cd life-os-backend
    python run_security_checks.py

РљРѕРґ РІРѕР·РІСЂР°С‚Р° 0 = РІСЃС‘ Р·РµР»С‘РЅРѕРµ.
"""

import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).parent
PY = sys.executable

CHECKS = [
    # Р’РЎР• С‚РµСЃС‚С‹ РІРјРµСЃС‚Рµ: Р»РѕРІРёС‚ Р·Р°РіСЂСЏР·РЅРµРЅРёРµ РѕРєСЂСѓР¶РµРЅРёСЏ РјРµР¶РґСѓ РјРѕРґСѓР»СЏРјРё
    # (РЅР°РїСЂРёРјРµСЂ, РїРµСЂРµР·Р°РїРёСЃСЊ BOT_TOKEN РІ os.environ РґСЂСѓРіРёРј С‚РµСЃС‚РѕРІС‹Рј С„Р°Р№Р»РѕРј).
    ("Р’РЎР• С‚РµСЃС‚С‹ РІРјРµСЃС‚Рµ (РёР·РѕР»СЏС†РёСЏ РјРѕРґСѓР»РµР№)",
     [PY, "-m", "unittest", "test_security", "test_api", "test_bot",
      "test_payments_flow", "test_setup_env", "test_envload", "test_access", "test_userstate"]),
    ("Р‘СЌРєРµРЅРґ: РїРѕРґРїРёСЃСЊ initData, СЃС…РµРјС‹, РїСЂР°РІР°", [PY, "-m", "unittest", "test_security"]),
    ("Р‘СЌРєРµРЅРґ: HTTP-РјР°СЂС€СЂСѓС‚С‹, Р·Р°РіРѕР»РѕРІРєРё, CORS", [PY, "-m", "unittest", "test_api"]),
    ("Р‘РѕС‚: С‚Р°СЂРёС„С‹, СЃРєРёРґРєРё, РґРёР°Р»РѕРі, СЂРµС„РµСЂР°Р»С‹", [PY, "-m", "unittest", "test_bot"]),
    ("РџР»Р°С‚РµР¶Рё: РёРґРµРјРїРѕС‚РµРЅС‚РЅРѕСЃС‚СЊ Рё РїРѕРґРјРµРЅР° СЃСѓРјРјС‹", [PY, "-m", "unittest", "test_payments_flow"]),
    ("Р‘РѕС‚: РєРѕРјР°РЅРґС‹ Рё РєРЅРѕРїРєРё Р·Р°СЂРµРіРёСЃС‚СЂРёСЂРѕРІР°РЅС‹", [PY, "check_bot_commands.py"]),
    ("РЎС…РµРјР° Р‘Р”: С†РµР»РѕСЃС‚РЅРѕСЃС‚СЊ Рё СЃРѕРіР»Р°СЃРѕРІР°РЅРЅРѕСЃС‚СЊ", [PY, "check_schema.py"]),
    ("SQL: СЂР°Р·Р±РѕСЂ РЅР°СЃС‚РѕСЏС‰РёРј РїР°СЂСЃРµСЂРѕРј PostgreSQL", [PY, "check_sql.py"]),
    ("Р¤СЂРѕРЅС‚РµРЅРґ: СЃРёРЅС‚Р°РєСЃРёСЃ Рё XSS-РїРµР№Р»РѕР°РґС‹", [PY, "check_frontend.py"]),
    ("Р¤СЂРѕРЅС‚РµРЅРґ: РѕС‚СЂР°РІР»РµРЅРЅС‹Р№ localStorage", [PY, "check_loadstate.py"]),
    ("Р¤СЂРѕРЅС‚РµРЅРґ: С†РµР»РѕСЃС‚РЅРѕСЃС‚СЊ HTML Рё CSP", [PY, "check_html.py"]),
    ("Р¤СЂРѕРЅС‚РµРЅРґ: smoke-С‚РµСЃС‚ РёРЅРёС†РёР°Р»РёР·Р°С†РёРё", [PY, "check_smoke.py"]),
]

failed = []
for title, cmd in CHECKS:
    print("=" * 70)
    print(f"  {title}")
    print("=" * 70)
    r = subprocess.run(cmd, cwd=HERE, capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    # unittest РїРёС€РµС‚ РёС‚РѕРі РІ stderr, РѕСЃС‚Р°Р»СЊРЅС‹Рµ СЃРєСЂРёРїС‚С‹ вЂ” РІ stdout.
    # Р РµС€РµРЅРёРµ РїСЂРёРЅРёРјР°РµРј РўРћР›Р¬РљРћ РїРѕ РєРѕРґСѓ РІРѕР·РІСЂР°С‚Р°, Р° РІС‹РІРѕРґ РїРµС‡Р°С‚Р°РµРј
    # РєР°Рє РёРЅС„РѕСЂРјР°С†РёРѕРЅРЅСѓСЋ СЃРІРѕРґРєСѓ.
    combined = ((r.stdout or "") + "\n" + (r.stderr or ""))
    lines = [ln for ln in combined.splitlines() if ln.strip()]
    # РїСЂРѕРїСѓСЃРєР°РµРј СЃР»СѓР¶РµР±РЅС‹Рµ СЃС‚СЂРѕРєРё Р»РѕРіРіРµСЂР° РїСЂРё РІС‹РІРѕРґРµ
    quiet = [
        ln for ln in lines
        if not ln.startswith(("20", "[main]", "СЃС‚СЂРѕРєР°:"))
    ]
    summary = None
    for ln in quiet:
        if ln.startswith(("Ran ", "OK", "FAILED", "ALL ", "Р’РЎР•", "LOADSTATE",
                          "HTML INTEGRITY", "SMOKE TEST", "FAILURES", "РџР РћР’РђР›")):
            summary = ln
    if summary:
        print("  " + summary)
    else:
        for ln in quiet[-3:]:
            print("  " + ln)
    if r.returncode != 0:
        failed.append(title)
        for line in quiet[-15:]:
            print("  ! " + line)
    print()

print("=" * 70)
if failed:
    print("РџР РћР’РђР›Р«:")
    for f in failed:
        print("  - " + f)
    sys.exit(1)
print(f"Р’РЎР• {len(CHECKS)} РџР РћР’Р•Р РћРљ РџР РћР™Р”Р•РќР«")
