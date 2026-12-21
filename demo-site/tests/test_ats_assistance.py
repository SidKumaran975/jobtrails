import sys
import tempfile
import unittest
from pathlib import Path


DEMO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEMO_ROOT))

import server  # noqa: E402
from test_hybrid_matching import candidate_profile  # noqa: E402


def complete_profile() -> dict[str, object]:
    return {
        **candidate_profile(),
        "fullName": "Jordan Avery Lee", "email": "jordan@example.test", "phone": "555-0100",
        "links": ["https://linkedin.example/jordan"], "availability": "Two weeks",
        "compensationPreference": "$80,000", "sponsorshipRequired": "No",
    }


class AtsFieldMappingTests(unittest.TestCase):
    def test_provider_specific_target_fields(self) -> None:
        answers = {"work_authorization": "Authorized", "sponsorship": "No"}
        expected = {
            "workday": "legalNameSection.firstName",
            "greenhouse": "first_name",
            "lever": "name",
            "eightfold": "candidate.firstName",
        }
        for provider, target in expected.items():
            preview = server.build_ats_field_preview(provider, complete_profile(), answers)
            first = next(field for field in preview["fields"] if field["targetField"] == target)
            self.assertTrue(first["value"])
            self.assertFalse(preview["reviewComplete"])

    def test_review_requires_every_ready_value_and_invalidates_changed_values(self) -> None:
        preview = server.build_ats_field_preview("greenhouse", complete_profile(), {})
        reviews = {
            field["key"]: server._ats_value_hash(field["value"])
            for field in preview["fields"] if field["value"]
        }
        reviewed = server.build_ats_field_preview("greenhouse", complete_profile(), {}, reviews)
        self.assertTrue(reviewed["reviewComplete"])
        changed = complete_profile()
        changed["email"] = "new-address@example.test"
        invalidated = server.build_ats_field_preview("greenhouse", changed, {}, reviews)
        self.assertFalse(invalidated["reviewComplete"])
        self.assertFalse(next(field for field in invalidated["fields"] if field["key"] == "email")["reviewed"])


class DuplicateApplicationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.old_db, self.old_data = server.DB_PATH, server.DATA_DIR
        server.DATA_DIR = Path(self.temp_dir.name)
        server.DB_PATH = server.DATA_DIR / "test.db"
        server.init_db()

    def tearDown(self) -> None:
        server.DB_PATH, server.DATA_DIR = self.old_db, self.old_data
        self.temp_dir.cleanup()

    def test_requisition_key_detects_prior_submission(self) -> None:
        with server.connect_db() as db:
            source_id = db.execute("SELECT id FROM sources LIMIT 1").fetchone()[0]
            now = server.iso_now()
            job_id = db.execute(
                """INSERT INTO jobs(source_id,external_id,title,company,url,first_seen_at,last_seen_at)
                   VALUES(?,?,?,?,?,?,?)""",
                (source_id, "REQ-2027-10", "Data Analyst", "Example Co", "https://example.test/job", now, now),
            ).lastrowid
            job = dict(db.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone())
            key = server.canonical_requisition_key(job)
            db.execute(
                "INSERT INTO application_submissions(job_id,requisition_key,submitted_at) VALUES(?,?,?)",
                (job_id, key, now),
            )
            duplicate = server.duplicate_application(db, job)
        self.assertTrue(duplicate["isDuplicate"])
        self.assertEqual(duplicate["matchingJobId"], job_id)


if __name__ == "__main__":
    unittest.main()
