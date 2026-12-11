"""Проверка QR: узоры, коды Рида-Соломона, чтение модулей обратно.

Проверяем не «на глаз», а по существу: карта занятости строится только из
функциональных узоров (как требует стандарт), данные читаются тем же
двухфазным обходом, что и писались, результат должен совпасть с кодом
данных + ECC. Это и есть критерий того, что банковское приложение
восстановит строку оплаты.
"""
import sys

import sbp

FAILS = []


def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (("  -> " + str(detail)) if detail else ""))
    if not cond:
        FAILS.append(name)


def build_codewords(text):
    payload = text.encode("utf-8")
    bits = [int(x) for x in format(0b0100, "04b")]
    bits += [int(x) for x in format(len(payload), "016b")]
    for b in payload:
        bits += [int(x) for x in format(b, "08b")]
    bits += [0] * min(4, sbp._QR_DATA_CW * 8 - len(bits))
    while len(bits) % 8:
        bits.append(0)
    cw = [int("".join(str(x) for x in bits[i:i + 8]), 2) for i in range(0, len(bits), 8)]
    pad = 0xEC
    while len(cw) < sbp._QR_DATA_CW:
        cw.append(pad)
        pad = 0x11 if pad == 0xEC else 0xEC
    return cw


def functional_map(size):
    """Занятые функциональные модули (без форматных полос — их исключает запись)."""
    keep = [[False] * size for _ in range(size)]

    def finder(tlx, tly):
        for dy in range(-1, 8):
            for dx in range(-1, 8):
                x, y = tlx + dx, tly + dy
                if 0 <= x < size and 0 <= y < size:
                    keep[y][x] = True

    finder(0, 0)
    finder(size - 7, 0)
    finder(0, size - 7)
    for i in range(size):
        keep[6][i] = True
        keep[i][6] = True
    for cy in (6, 28, 50):
        for cx in (6, 28, 50):
            if keep[cy][cx]:
                continue
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    keep[cy + dy][cx + dx] = True
    # данные не пишутся в поля формата — при чтении их тоже пропускаем
    fmt = [(8, i) for i in range(9) if i != 6] + [(i, 8) for i in range(9) if i != 6]
    fmt += [(8, size - 1 - i) for i in range(8)] + [(size - 1 - i, 8) for i in range(8)]
    fmt += [(8, size - 8)]
    for (x, y) in fmt:
        keep[y][x] = True
    return keep


def read_bits(mat, keep):
    size = len(mat)
    # Порядок чтения — «зеркально» к записи: правая колонка пары даёт
    # решение, поэтому читаем с паузой на занятости: клетки читаются по
    # порядку записи (сначала левая, потом правая).
    order = []
    x = size - 1
    upward = True
    while x > 0:
        if x == 6:
            x -= 1
        ys = range(size - 1, -1, -1) if upward else range(size)
        for yy in ys:
            for xx in (x, x - 1):
                if keep[yy][xx]:
                    continue
                order.append((xx, yy))
        upward = not upward
        x -= 2
    out = []
    for (cx, cy) in order:
        bg = (cy + cx) % 2 == 0
        out.append(1 if mat[cy][cx] != bg else 0)
    return out, order


text = "https://qr.nspk.ru/AS1A0000000000000000000000000?phone=%2B79991234567&amount=150.00&comment=Synapse"
mat = sbp.qr_encode(text)
check("матрица собрана", mat is not None)
size = len(mat)
check("размер 57x57 (версия 10)", size == 57, size)

for (ox, oy) in ((0, 0), (size - 7, 0), (0, size - 7)):
    outer = all(mat[oy][ox + i] == 1 for i in range(7)) and all(mat[oy + 6][ox + i] == 1 for i in range(7))
    outer = outer and all(mat[oy + i][ox] == 1 for i in range(7)) and all(mat[oy + i][ox + 6] == 1 for i in range(7))
    ring = all(mat[oy + 1][ox + i] == 0 for i in range(1, 6)) and all(mat[oy + 5][ox + i] == 0 for i in range(1, 6))
    ring = ring and all(mat[oy + i][ox + 1] == 0 for i in range(1, 6)) and all(mat[oy + i][ox + 5] == 0 for i in range(1, 6))
    core = all(mat[oy + 2 + r][ox + 2 + c] == 1 for r in range(3) for c in range(3))
    check("глаз поиска (%d,%d)" % (ox, oy), outer and ring and core)

check("синхрополоса строки 6", all(mat[6][i] == (1 if i % 2 == 0 else 0) for i in range(8, size - 8)))
check("синхрополоса столбца 6", all(mat[i][6] == (1 if i % 2 == 0 else 0) for i in range(8, size - 8)))
check("выравнивающий узор в центре", mat[28][28] == 1 and mat[26][26] == 1 and mat[27][27] == 0)

cw = build_codewords(text)
check("кодовых слов данных 174", len(cw) == sbp._QR_DATA_CW, len(cw))
ecc = sbp._rs_ecc(bytes(cw), sbp._QR_ECC_CW)
check("ECC 72 байта", len(ecc) == 72, len(ecc))

gen = sbp._rs_generator(sbp._QR_ECC_CW)
poly = list(cw) + list(ecc)
for i in range(len(cw)):
    f = poly[i]
    if not f:
        continue
    for j, g in enumerate(gen):
        poly[i + j] ^= sbp._gf_mul(g, f)
check("код Рида-Соломона корректен (остаток 0)", all(v == 0 for v in poly[len(cw):]))

keep = functional_map(size)
bits_read, order = read_bits(mat, keep)
data_cells = len(order)
check("модулей данных версии 10 — 274", data_cells == 274, data_cells)

expected = []
for b in cw + list(ecc):
    expected += [int(v) for v in format(b, "08b")]
check("обратное чтение совпало с кодом", bits_read[:len(expected)] == expected,
      "различий %d из %d" % (sum(1 for a, b in zip(bits_read, expected) if a != b), len(expected)))

words = [int("".join(str(b) for b in bits_read[i:i + 8]), 2) for i in range(0, len(expected), 8)]
data = words[: sbp._QR_DATA_CW]
ecc_read = words[sbp._QR_DATA_CW: sbp._QR_DATA_CW + sbp._QR_ECC_CW]

chk = list(data) + list(ecc_read)
for i in range(len(data)):
    f = chk[i]
    if not f:
        continue
    for j, g in enumerate(gen):
        chk[i + j] ^= sbp._gf_mul(g, f)
check("декодер: код целый (остаток 0)", all(v == 0 for v in chk[len(data):]))

s = "".join(format(b, "08b") for b in data)
mode = s[:4]
length = int(s[4:20], 2)
check("декодер: режим байтовый", mode == "0100", mode)
check("декодер: длина совпадает", length == len(text.encode()), length)
payload = bytes(int(s[20 + 8 * i: 28 + 8 * i], 2) for i in range(length))
check("декодер: строка восстановлена", payload.decode("utf-8") == text, payload.decode("utf-8")[:40])

# Форматные биты: уровень L + маска 0, оба экземпляра совпадают.
fb = sbp._qr_format_bits(0)
fmt_bits = [(fb >> (14 - i)) & 1 for i in range(15)]
a1 = [mat[8][i] for i in range(6)] + [mat[8][7], mat[8][8], mat[7][8]] + [mat[14 - i][8] for i in range(9, 15)]
a2 = [mat[size - 1 - i][8] for i in range(8)] + [mat[8][size - 15 + i] for i in range(8, 15)]
check("формат: копия при левом глазе", a1 == fmt_bits, a1)
check("формат: копия при правом/нижнем", a2 == fmt_bits, a2)
check("тёмный модуль на месте", mat[size - 8][8] == 1)

png = sbp.render_png(text)
check("PNG собран", png is not None and png[:8] == b"\x89PNG\r\n\x1a\n")
dim = int.from_bytes(png[16:20], "big")
check("ширина PNG = (57+8)*6 = 390", dim == (57 + 8) * 6, dim)
check("data-url для приложения", sbp.qr_data_url(text).startswith("data:image/png;base64,"))

order_text = "https://qr.nspk.ru/AS1A0000000000000000000000000?srv=010112&phone=%2B79991234567&amount=150.00&comment=%D0%97%D0%B0%D0%BA%D0%B0%D0%B7123&order=abcd1234"
check("строка заказа кодируется", sbp.qr_encode(order_text) is not None, len(order_text.encode()))
check("171 байт влезает", sbp.qr_encode("x" * 171) is not None)
check("175 байт отвергнуты", sbp.qr_encode("x" * 175) is None)

print("-" * 50)
print("QR: ПРОВАЛОВ %d" % len(FAILS))
sys.exit(1 if FAILS else 0)
