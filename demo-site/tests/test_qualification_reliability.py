import sys
import tempfile
import unittest
from pathlib import Path


DEMO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEMO_ROOT))

import server  # noqa: E402
from test_hybrid_matching import candidate_profile  # noqa: E402


def cleared_entry_role() -> dict[str, object]:
    return {
        "title": "Cybersecurity Analyst I",
        "company": "Federal Contractor",
        "location": "Reston, VA",
        "workplace_type": "Hybrid",
        "employment_type": "Full-time",
        "salary": "$72,000 - $91,000",
        "description": (
            "Required qualifications: Bachelor's degree. Active Secret clearance. "
            "U.S. citizenship required. Ability to travel up to 25%. "
            "Preferred qualifications: Python and SQL."
        ),
    }


class ClassifierTests(unittest.TestCase):
    def test_canonical_locations_cover_dmv_remote_and_avoid_west_virginia(self) -> None:
        self.assertEqual(server.canonical_location_tokens("Washington, DC"), ["washington-dc"])
        self.assertIn("virginia", server.canonical_location_tokens("McLean, VA"))
        self.assertIn("remote", server.canonical_location_tokens("Remote - United States"))
        self.assertNotIn("virginia", server.canonical_location_tokens("Charleston, West Virginia"))

    def test_seniority_employment_and_salary_classifiers(self) -> None:
        self.assertEqual(server.classify_seniority("Software Engineering Intern"), "internship")
        self.assertEqual(server.classify_seniority("New Grad Data Analyst"), "entry")
        self.assertEqual(server.classify_seniority("Senior Security Engineer"), "senior")
        self.assertEqual(server.normalize_employment_type("Full Time Regular"), "full-time")
        self.assertEqual(server.parse_salary_range("$72,000 - $91,000"), {"min": 72000, "max": 91000})

    def test_cleared_entry_fixture_separates_constraints_and_preferences(self) -> None:
        profile = candidate_profile()
        assessment = server.assess_job(cleared_entry_role(), profile)
        categories = {item["category"] for item in assessment["hardConstraints"]}
        self.assertTrue({"education", "clearance", "authorization", "travel"}.issubset(categories))
        self.assertTrue(all(item["kind"] == "preference" for item in assessment["preferenceChecks"]))
        self.assertEqual(assessment["classifiers"]["seniority"], "entry")
        self.assertEqual(assessment["classifiers"]["locations"], ["virginia"])

    def test_decisions_resolve_or_fail_unknown_constraints(self) -> None:
        profile = candidate_profile()
        gate = server.build_qualification_gate(cleared_entry_role(), profile)
        unknown_keys = {item["key"] for item in gate["unresolved"]}
        self.assertIn("travel", unknown_keys)
        self.assertTrue(any(key.startswith("clearance:") for key in unknown_keys))
        decisions = {key: "confirmed" for key in unknown_keys}
        qualified = server.qualification_with_confirmations(gate, decisions)
        self.assertEqual(qualified["status"], "qualified")
        failed = server.qualification_with_confirmations(gate, {"travel": "not_met"})
        self.assertEqual(failed["status"], "not_qualified")


class ConfirmationPersistenceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.old_db, self.old_data = server.DB_PATH, server.DATA_DIR
        server.DATA_DIR = Path(self.temp_dir.name)
        server.DB_PATH = server.DATA_DIR / "test.db"
        server.init_db()

    def tearDown(self) -> None:
        server.DB_PATH, server.DATA_DIR = self.old_db, self.old_data
        self.temp_dir.cleanup()

    def test_saved_confirmation_is_applied_when_workspace_reopens(self) -> None:
        with server.connect_db() as db:
            source_id = db.execute("SELECT id FROM sources LIMIT 1").fetchone()[0]
            now = server.iso_now()
            job = cleared_entry_role()
            job_id = db.execute(
                """INSERT INTO jobs(source_id,external_id,title,company,location,workplace_type,
                   employment_type,description,url,first_seen_at,last_seen_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                (source_id, "clearance-fixture", job["title"], job["company"], job["location"],
                 job["workplace_type"], job["employment_type"], job["description"], "https://example.test/job", now, now),
            ).lastrowid
            db.execute(
                """INSERT INTO application_requirement_confirmations
                   (job_id,requirement_key,decision,requirement_label,updated_at) VALUES(?,?,?,?,?)""",
                (job_id, "travel", "confirmed", "Travel availability up to 25%", now),
            )
            workspace = server.load_application_workspace(db, job_id)
        travel = next(item for item in workspace["qualification"]["checks"] if item["key"] == "travel")
        self.assertEqual(travel["state"], "meets")
        self.assertEqual(travel["decision"], "confirmed")


if __name__ == "__main__":
    unittest.main()
