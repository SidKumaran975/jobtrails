import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch


DEMO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEMO_ROOT))

import server  # noqa: E402


class CatalogReliabilityTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.old_db, self.old_data = server.DB_PATH, server.DATA_DIR
        server.DATA_DIR = Path(self.temp_dir.name)
        server.DB_PATH = server.DATA_DIR / "test.db"
        server.init_db()

    def tearDown(self) -> None:
        server.DB_PATH, server.DATA_DIR = self.old_db, self.old_data
        self.temp_dir.cleanup()

    def test_normalized_hash_and_canonical_url_are_stable(self) -> None:
        self.assertEqual(server.normalized_text_hash("Hello   World"), server.normalized_text_hash(" hello world "))
        self.assertEqual(
            server.canonicalize_job_url("HTTPS://Example.com/jobs/123/?utm_source=test#apply"),
            "https://example.com/jobs/123",
        )
        self.assertEqual(
            server.canonicalize_job_url("https://example.com/apply?job=123&utm_campaign=test"),
            "https://example.com/apply?job=123",
        )

    def test_freshness_penalty_uses_source_posting_date(self) -> None:
        now = datetime(2027, 1, 1, tzinfo=timezone.utc)
        self.assertEqual(server.freshness_penalty({"source_updated_at": (now - timedelta(days=5)).isoformat()}, now), (0, "current"))
        self.assertEqual(server.freshness_penalty({"source_updated_at": (now - timedelta(days=75)).isoformat()}, now), (15, "very_stale"))

    def test_unchanged_inline_description_is_not_rewritten(self) -> None:
        payload = {"jobs": [{
            "id": 101, "title": "Data Analyst", "updated_at": "2027-01-01T00:00:00Z",
            "absolute_url": "https://boards.greenhouse.io/example/jobs/101",
            "location": {"name": "Arlington, VA"},
            "content": "<p>Analyze data with Python.</p>",
        }]}
        with server.connect_db() as db:
            source = db.execute("SELECT * FROM sources WHERE provider='greenhouse' LIMIT 1").fetchone()
            with patch.object(server, "fetch_json", return_value=payload):
                first = server.collect_source(source, db)
                second = server.collect_source(source, db)
            row = db.execute("SELECT content_hash,description_hash FROM jobs WHERE source_id=?", (source["id"],)).fetchone()
        self.assertEqual(first["added"], 1)
        self.assertEqual(second["changed"], 0)
        self.assertEqual(second["skipped"], 1)
        self.assertTrue(row["content_hash"] and row["description_hash"])

    def test_duplicate_canonical_urls_are_merged(self) -> None:
        with server.connect_db() as db:
            sources = db.execute("SELECT id FROM sources ORDER BY id LIMIT 2").fetchall()
            now = server.iso_now()
            for index, source in enumerate(sources):
                db.execute(
                    """INSERT INTO jobs(source_id,external_id,title,company,description,url,apply_url,
                       first_seen_at,last_seen_at,active) VALUES(?,?,?,?,?,?,?,?,?,1)""",
                    (source["id"], f"REQ-{index}", "Analyst", "Example", "Long description" if index else "Short",
                     f"https://example.test/jobs/44?source={index}", "https://example.test/jobs/44", now, now),
                )
            merged = server.reconcile_job_duplicates(db)
            active = db.execute("SELECT COUNT(*) FROM jobs WHERE company='Example' AND active=1").fetchone()[0]
            duplicate = db.execute("SELECT COUNT(*) FROM jobs WHERE company='Example' AND duplicate_of_job_id IS NOT NULL").fetchone()[0]
        self.assertEqual(merged, 1)
        self.assertEqual(active, 1)
        self.assertEqual(duplicate, 1)


if __name__ == "__main__":
    unittest.main()
