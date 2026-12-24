import os, json, psycopg2
c=psycopg2.connect(os.environ['DATABASE_URL']); cur=c.cursor()
cur.execute("UPDATE app_settings SET value=%s WHERE key='latest_version'", ('1.5.9',))
notes=json.dumps(["Курсы: убраны лишние заголовки — текст стал короче и чище", "Огонёк серии теперь горит: сила пламени растёт вместе с длиной серии", "Телеграм-бот: только добровольная поддержка, подписки убраны", "Светлая тема: исправлен бледный текст и контраст"], ensure_ascii=False)
cur.execute("UPDATE app_settings SET value=%s WHERE key='release_notes'", (notes,))
c.commit(); print('settings updated'); c.close()
