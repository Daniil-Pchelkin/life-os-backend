import os, json, psycopg2
c=psycopg2.connect(os.environ['DATABASE_URL']); cur=c.cursor()
cur.execute("UPDATE app_settings SET value=%s WHERE key='latest_version'", ('1.5.7',))
notes=json.dumps(["Synapse теперь бесплатный: подписки и сроки отключены", "Добровольная поддержка проекта через СБП в боте — /donate", "Новый сдержанный стальной акцент вместо оранжевого", "Огонёк серии вместо лисы"], ensure_ascii=False)
cur.execute("UPDATE app_settings SET value=%s WHERE key='release_notes'", (notes,))
c.commit(); print('settings updated'); c.close()
