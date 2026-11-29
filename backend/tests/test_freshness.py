"""Basic unit tests for data freshness helpers (age_seconds, is_stale, ISO UTC)."""

import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from mcp_server import STALE_THRESHOLD_SECONDS, compute_freshness  # noqa: E402


class TestFreshness(unittest.TestCase):
    def test_fresh_under_3_minutes(self) -> None:
        now = datetime(2026, 11, 29, 14, 35, 0, tzinfo=timezone.utc)
        fetched = now - timedelta(seconds=90)
        res = compute_freshness(fetched, now=now)
        self.assertEqual(res["data_as_of"], "2026-11-29T14:33:30Z")
        self.assertEqual(res["age_seconds"], 90)
        self.assertFalse(res["is_stale"])

    def test_aging_between_3_and_5_minutes_not_stale(self) -> None:
        now = datetime(2026, 11, 29, 14, 35, 0, tzinfo=timezone.utc)
        fetched = now - timedelta(seconds=STALE_THRESHOLD_SECONDS)
        res = compute_freshness(fetched, now=now)
        self.assertEqual(res["age_seconds"], 300)
        self.assertFalse(res["is_stale"])

    def test_stale_over_5_minutes(self) -> None:
        now = datetime(2026, 11, 29, 14, 35, 0, tzinfo=timezone.utc)
        fetched = now - timedelta(seconds=STALE_THRESHOLD_SECONDS + 1)
        res = compute_freshness(fetched, now=now)
        self.assertEqual(res["age_seconds"], 301)
        self.assertTrue(res["is_stale"])

    def test_none_timestamp_marks_stale(self) -> None:
        res = compute_freshness(None)
        self.assertIsNone(res["data_as_of"])
        self.assertIsNone(res["age_seconds"])
        self.assertTrue(res["is_stale"])

    def test_naive_datetime_treated_as_utc(self) -> None:
        now = datetime(2026, 11, 29, 14, 35, 0)
        fetched = datetime(2026, 11, 29, 14, 32, 0)
        res = compute_freshness(fetched, now=now)
        self.assertEqual(res["data_as_of"], "2026-11-29T14:32:00Z")
        self.assertEqual(res["age_seconds"], 180)
        self.assertFalse(res["is_stale"])


if __name__ == "__main__":
    unittest.main()
