import sys
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path


DEMO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEMO_ROOT))

import server  # noqa: E402


class SprintSixOperationsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.old_db, self.old_data = server.DB_PATH, server.DATA_DIR
        server.DATA_DIR = Path(self.temp_dir.name)
        server.DB_PATH = server.DATA_DIR / "test.db"
        server.init_db()
        with server.connect_db() as db:
            source_id = db.execute("SELECT id FROM sources LIMIT 1").fetchone()[0]
            now = server.iso_now()
            self.job_id = db.execute(
                """INSERT INTO jobs(source_id,external_id,title,company,description,url,
                   first_seen_at,last_seen_at) VALUES(?,?,?,?,?,?,?,?)""",
                (source_id, "SPRINT6-1", "Cybersecurity Analyst", "Example Co",
                 "Analyze security risk.", "https://example.test/jobs/1", now, now),
            ).lastrowid

    def tearDown(self) -> None:
        server.DB_PATH, server.DATA_DIR = self.old_db, self.old_data
        self.temp_dir.cleanup()

    def test_funnel_weekly_report_and_backup(self) -> None:
        now = server.utc_now()
        started = (now - timedelta(minutes=24)).isoformat(timespec="seconds")
        submitted = now.isoformat(timespec="seconds")
        with server.connect_db() as db:
            db.execute(
                """INSERT INTO application_sessions
                   (job_id,stage,started_at,qualified_at,resume_ready_at,answers_ready_at,
                    application_opened_at,submitted_at,updated_at)
                   VALUES(?,'submitted',?,?,?,?,?,?,?)""",
                (self.job_id, started, started, started, started, started, submitted, submitted),
            )
            db.execute(
                "INSERT INTO application_outcomes(job_id,outcome,occurred_at) VALUES(?,'interview',?)",
                (self.job_id, submitted),
            )
            funnel = server.application_funnel_metrics(db)
            weekly = server.weekly_operations_report(db, now)
            backup = server.local_backup_payload(db)
        self.assertEqual(funnel["submitted"], 1)
        self.assertEqual(funnel["interview"], 1)
        self.assertEqual(weekly["averageApplicationMinutes"], 24.0)
        self.assertEqual(weekly["estimatedMinutesSaved"], 36)
        self.assertEqual(len(backup["applicationSessions"]), 1)
        self.assertEqual(backup["applicationOutcomes"][0]["outcome"], "interview")
        self.assertEqual(backup["applicationHistory"][0]["title"], "Cybersecurity Analyst")

    def test_outcomes_do_not_become_preference_signals(self) -> None:
        with server.connect_db() as db:
            now = server.iso_now()
            db.executemany(
                "INSERT INTO recommendation_feedback(job_id,feedback_type,created_at) VALUES(?,?,?)",
                [(self.job_id, "interview_received", now), (self.job_id, "offer_received", now)],
            )
            learned = server.learned_feedback_terms(db)
        self.assertEqual(learned, {})

    def test_learning_never_overrides_hard_ineligibility(self) -> None:
        assessment = {
            "eligibility": "does_not_meet", "score": 55, "professionalRelevance": 60,
            "interestAlignment": 50, "reasons": [],
        }
        server.apply_feedback_adjustment(
            {"title": "Cybersecurity Analyst", "description": "Security analyst"},
            assessment, {"cybersecurity": 5},
        )
        self.assertEqual(assessment["score"], 55)
        self.assertIn("hard requirement", assessment["reasons"][0])


if __name__ == "__main__":
    unittest.main()
