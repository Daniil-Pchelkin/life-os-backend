"""Регрессия: ЮKassa для СБП отдаёт confirmation_data без поля url."""

from __future__ import annotations

import os
import unittest
from unittest import mock

import testconfig  # noqa: F401
import sbp

TOKEN = "a" * 32
QR_URL = "https://qr.nspk.ru/AS1A0000000000000000000000000000"


class SbpQrResponseTest(unittest.TestCase):
    def test_qr_confirmation_without_url_field(self):
        fake = {
            "id": "pay-1",
            "status": "pending",
            "confirmation": {"type": "qr", "confirmation_data": QR_URL},
        }
        env = {
            "SBP_YOOKASSA_SHOP_ID": "123",
            "SBP_YOOKASSA_SECRET": "live_test",
            "SBP_METHOD": "sbp",
            "PUBLIC_BASE_URL": "https://example.com",
        }
        with mock.patch.dict(os.environ, env), mock.patch.object(
            sbp, "_http_json", return_value=fake
        ):
            res = sbp.create_payment(24900, "Synapse: 1 месяц", TOKEN)

        self.assertEqual(res["payment_id"], "pay-1")
        self.assertEqual(res["qr_text"], QR_URL)
        self.assertEqual(res["url"], QR_URL)


if __name__ == "__main__":
    unittest.main()
