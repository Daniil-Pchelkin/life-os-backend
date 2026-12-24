import os, json, psycopg2
c=psycopg2.connect(os.environ['DATABASE_URL']); cur=c.cursor()
cur.execute("UPDATE app_settings SET value=%s WHERE key='latest_version'", ('1.5.10',))
notes=json.dumps(["Поддержка: сумму пожертвования теперь указывает сам пользователь — от 10 до 100 000 ₽", "Главная: огонёк серии стал заметно живее — сильнее колышется, мерцает и пускает искры", "Светлая и тёмная темы: контраст и аккуратность сохранены"], ensure_ascii=False)
cur.execute("UPDATE app_settings SET value=%s WHERE key='release_notes'", (notes,))
c.commit(); print('settings updated'); c.close()
