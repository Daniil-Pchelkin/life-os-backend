import io
p = "check_bot_commands.py"
s = io.open(p, encoding="utf-8").read()
old = '''precheckout = len(bot.router.pre_checkout_query.handlers)
print(f"pre_checkout_query handlers: {precheckout}")
if precheckout < 1:
    errors.append("\u043d\u0435\u0442 \u043e\u0431\u0440\u0430\u0431\u043e\u0442\u0447\u0438\u043a\u0430 pre_checkout_query \u2014 \u043e\u043f\u043b\u0430\u0442\u0430 \u043d\u0435 \u043f\u0440\u043e\u0439\u0434\u0451\u0442")
'''
assert old in s, "old block not found"
new = '''# \u041e\u043f\u043b\u0430\u0442\u0430 \u0442\u043e\u043b\u044c\u043a\u043e \u0421\u0411\u041f: \u0441\u0447\u0451\u0442 \u0432\u044b\u0441\u0442\u0430\u0432\u043b\u044f\u0435\u0442 \u0431\u044d\u043a\u0435\u043d\u0434, \u0430 \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043d\u0438\u0435 \u043f\u0440\u0438\u0445\u043e\u0434\u0438\u0442 \u0432\u0435\u0431\u0445\u0443\u043a\u043e\u043c.
# \u041e\u0431\u0440\u0430\u0431\u043e\u0442\u0447\u0438\u043a\u0438 pre_checkout_query/successful_payment \u043e\u0442 Telegram Stars \u0443\u0434\u0430\u043b\u0435\u043d\u044b \u043d\u0430\u043c\u0435\u0440\u0435\u043d\u043d\u043e.
print("pre_checkout_query handlers: %d (Stars \u0443\u0431\u0440\u0430\u043d\u044b, \u043e\u043f\u043b\u0430\u0442\u0430 \u0447\u0435\u0440\u0435\u0437 \u0421\u0411\u041f)" % len(bot.router.pre_checkout_query.handlers))
sbp_handlers = [h for h in bot.router.callback_query.handlers if "sbp" in str(getattr(h, "callback", "")) or "sbp" in str(h.filters)]
if not sbp_handlers:
    print("\u0412\u041d\u0418\u041c\u0410\u041d\u0418\u0415: callback \u0434\u043b\u044f \u0421\u0411\u041f \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d \u043f\u043e \u0444\u0438\u043b\u044c\u0442\u0440\u0430\u043c (\u043f\u0440\u043e\u0432\u0435\u0440\u044c\u0442\u0435 buy)")
'''
s = s.replace(old, new, 1)
io.open(p, "w", encoding="utf-8", newline="").write(s)
print("patched check_bot_commands")
