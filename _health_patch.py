import io
p = "main.py"
text = io.open(p, encoding="utf-8").read()
old = '''        "commit": (os.getenv("RENDER_GIT_COMMIT") or "")[:7] or None,
    }'''
new = '''        "commit": (os.getenv("RENDER_GIT_COMMIT") or "")[:7] or None,
        # Сколько раз реально взяли соединение из пула и сколько раз
        # пришлось открывать новое: видно, работает ли переиспользование.
        "db_pool": dict(subscriptions.POOL_STATS),
    }'''
assert text.count(old) == 1
text = text.replace(old, new)
io.open(p, "w", encoding="utf-8", newline="").write(text)
print("health patched")
