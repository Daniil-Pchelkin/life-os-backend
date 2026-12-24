import os, json, psycopg2
c=psycopg2.connect(os.environ['DATABASE_URL']); cur=c.cursor()
cur.execute("UPDATE app_settings SET value=%s WHERE key='latest_version'", ('1.5.8',))
notes=json.dumps(["Монохромный интерфейс: 90% чёрно-белая основа", "Оранжевый только в акцентах: кнопки, огонёк и активная линия", "SVG-анимации: живой огонёк серии и иконки вкладок", "Кнопка PDF и мелкие акценты без сиреневого"], ensure_ascii=False)
cur.execute("UPDATE app_settings SET value=%s WHERE key='release_notes'", (notes,))
c.commit(); print('settings updated'); c.close()
