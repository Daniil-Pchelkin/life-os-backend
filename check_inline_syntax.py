"""Синтаксис inline-скрипта life-os-frontend/index.html через node --check."""

import io
import os
import re
import subprocess
import sys
import tempfile

NODE = r"C:\Users\Daniil\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
HERE = os.path.dirname(os.path.abspath(__file__))
HTML = os.path.join(HERE, "..", "life-os-frontend", "index.html")

with io.open(HTML, "r", encoding="utf-8") as fh:
    html = fh.read()

blocks = re.findall(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", html, re.S)
if not blocks:
    print("FAIL: не найден inline-скрипт")
    sys.exit(1)
script = max(blocks, key=len)
print(f"inline-скрипт: {len(script)} символов, блоков {len(blocks)}")

path = os.path.join(tempfile.mkdtemp(), "app.js")
with io.open(path, "w", encoding="utf-8", newline="") as fh:
    fh.write(script)

res = subprocess.run([NODE, "--check", path], capture_output=True, text=True,
                     encoding="utf-8", errors="replace")
print((res.stdout or "").rstrip())
print((res.stderr or "").rstrip())
if res.returncode == 0:
    print("СИНТАКСИС INLINE-СКРИПТА OK")
    sys.exit(0)
print("FAIL: синтаксическая ошибка в inline-скрипте")
sys.exit(1)
