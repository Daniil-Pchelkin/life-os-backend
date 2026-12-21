"""Сценарии подтверждения ЮKassa для СБП: redirect (выбор банка) и qr."""

from __future__ import annotations

import os
import unittest
from unittest import mock

import testconfig  # noqa: F401
import sbp

TOKEN = "a" * 32
QR_URL = "https://qr.nspk.ru/AS1A0000000000000000000000000000"


class SbpQrResponseTest(unittest.TestCase):
    def _env(self, **extra):
        base = {
            "SBP_YOOKASSA_SHOP_ID": "123",
            "SBP_YOOKASSA_SECRET": "live_test",
            "SBP_METHOD": "sbp",
            "PUBLIC_BASE_URL": "https://example.com",
        }
        base.update(extra)
        return base

    def test_redirect_confirmation_returns_yookassa_page(self):
        pay_url = "https://yookassa.ru/checkout/payments/abc"
        fake = {
            "id": "pay-1",
            "status": "pending",
            "confirmation": {"type": "redirect", "confirmation_url": pay_url},
        }
        with mock.patch.dict(os.environ, self._env()), mock.patch.object(
            sbp, "_http_json", return_value=fake
        ) as http:
            res = sbp.create_payment(24900, "Synapse: 1 месяц", TOKEN)

        self.assertEqual(res["payment_id"], "pay-1")
        self.assertEqual(res["url"], pay_url)
        self.assertIsNone(res["qr_text"])
        self.assertEqual(res["confirmation_type"], "redirect")
        sent = http.call_args.args[2]
        self.assertEqual(sent["confirmation"]["type"], "redirect")

    def test_qr_confirmation_without_url_field(self):
        fake = {
            "id": "pay-1",
            "status": "pending",
            "confirmation": {"type": "qr", "confirmation_data": QR_URL},
        }
        with mock.patch.dict(os.environ, self._env(SBP_CONFIRMATION="qr")), mock.patch.object(
            sbp, "_http_json", return_value=fake
        ):
            res = sbp.create_payment(24900, "Synapse: 1 месяц", TOKEN)

        self.assertEqual(res["payment_id"], "pay-1")
        self.assertEqual(res["qr_text"], QR_URL)
        self.assertEqual(res["url"], QR_URL)
        self.assertEqual(res["confirmation_type"], "qr")


if __name__ == "__main__":
    unittest.main()
