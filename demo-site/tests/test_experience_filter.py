import json
import sys
import tempfile
import unittest
from pathlib import Path


DEMO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEMO_ROOT))

import server  # noqa: E402


def job(title: str, description: str, employment_type: str = "Full-time") -> dict[str, object]:
    return {
        "title": title,
        "description": description,
        "employment_type": employment_type,
        "location": "",
        "workplace_type": "Unspecified",
    }


class ExperienceExtractionTests(unittest.TestCase):
    def test_required_range_uses_minimum_for_fit(self) -> None:
        requirement = server.extract_experience_requirement(
            job("Data Analyst", "Requirements: 3-5 years of relevant experience in analytics.")
        )
        self.assertEqual(requirement["requiredMin"], 3)
        self.assertEqual(requirement["requiredMax"], 5)
        self.assertEqual(server.experience_fit(requirement, 3), "meets")
        self.assertEqual(server.experience_fit(requirement, 2), "below")

    def test_preferred_years_never_become_a_hard_rejection(self) -> None:
        requirement = server.extract_experience_requirement(
            job("Solutions Engineer", "Two years is preferred. Ideally, 4+ years of experience is a plus.")
        )
        self.assertEqual(requirement["basis"], "preferred")
        self.assertEqual(requirement["preferredMin"], 4)
        self.assertEqual(server.experience_fit(requirement, 0), "uncertain")

    def test_entry_internship_missing_and_seniority_are_reviewable(self) -> None:
        entry = server.extract_experience_requirement(job("New Grad Engineer", "Join our early career program."))
        internship = server.extract_experience_requirement(job("Software Engineer Intern", "Summer role.", "Internship"))
        senior = server.extract_experience_requirement(job("Senior Platform Engineer", "Build reliable systems."))
        missing = server.extract_experience_requirement(job("Cloud Engineer", "Build reliable systems."))
        self.assertEqual(entry["basis"], "entry_level")
        self.assertEqual(internship["basis"], "internship")
        self.assertEqual(senior["basis"], "seniority")
        self.assertEqual(senior["fallbackYears"], 5)
        self.assertEqual(missing["basis"], "missing")
        for requirement in (entry, internship, senior, missing):
            self.assertEqual(server.experience_fit(requirement, 0), "uncertain")

    def test_explicit_required_years_override_entry_level_wording(self) -> None:
        requirement = server.extract_experience_requirement(
            job("Entry-level Consultant", "Candidates must have at least 3 years of experience.")
        )
        self.assertTrue(requirement["entryLevel"])
        self.assertEqual(requirement["basis"], "required")
        self.assertEqual(server.experience_fit(requirement, 1), "below")

    def test_written_numbers_and_required_preferred_clauses_are_separate(self) -> None:
        requirement = server.extract_experience_requirement(job(
            "Engineer",
            "Three years' experience is required; five years of experience is preferred.",
        ))
        self.assertEqual(requirement["requiredMin"], 3)
        self.assertEqual(requirement["preferredMin"], 5)


class ExperienceScoringTests(unittest.TestCase):
    def setUp(self) -> None:
        self.profile = {
            "targetRole": "Data Analyst", "roleTitles": [], "skills": [], "workExperience": [],
            "certifications": [], "languages": [], "desiredKeywords": [], "industries": [],
            "location": "", "seniority": "Entry level", "experienceYears": 3,
            "employmentTypes": ["Full-time"], "excludedKeywords": [], "securityClearance": "",
        }

    def test_confirmed_experience_fit_has_material_score_weight(self) -> None:
        fitting_score, _ = server.score_job(
            job("Data Analyst", "Requires 2+ years of relevant experience."), self.profile
        )
        gap_score, _ = server.score_job(
            job("Data Analyst", "Requires 7+ years of relevant experience."), self.profile
        )
        self.assertGreaterEqual(fitting_score - gap_score, 50)

    def test_relevant_role_history_adds_twelve_points(self) -> None:
        listing = job("Customer Solutions Engineer", "Experience requirements are not stated.")
        without_history, _ = server.score_job(listing, self.profile)
        self.profile["workExperience"] = [{"title": "Solutions Engineer"}]
        with_history, _ = server.score_job(listing, self.profile)
        self.assertEqual(with_history - without_history, 12)


class RoleRelevanceTests(unittest.TestCase):
    def test_keeps_target_role_family(self) -> None:
        for title in (
            "Technology Risk Analyst", "Cybersecurity Analyst", "Data Engineer",
            "Software Engineer Intern", "IT Support Specialist", "Risk Advisory Associate",
        ):
            self.assertTrue(server.is_role_relevant_title(title), title)

    def test_excludes_unrelated_legal_recruiting_and_sales_titles(self) -> None:
        for title in (
            "Paralegal", "Legal Assistant", "Technical Recruiter",
            "Talent Acquisition Specialist", "Account Executive", "Marketing Analyst",
        ):
            self.assertFalse(server.is_role_relevant_title(title), title)


class ProfileAnalysisJobTests(unittest.TestCase):
    def test_background_analysis_publishes_completed_result(self) -> None:
        original = server.analyze_profile
        server.analyze_profile = lambda text: ({"fullName": "Test User"}, None)
        try:
            server.run_profile_analysis("test-job", "profile text", [{"name": "profile.pdf", "characters": 12}])
            result = server.PROFILE_ANALYSIS_JOBS.pop("test-job")
        finally:
            server.analyze_profile = original
        self.assertEqual(result["status"], "complete")
        self.assertEqual(result["profile"]["fullName"], "Test User")
        self.assertEqual(result["profile"]["documentSources"], ["profile.pdf"])


class ExperienceBackendFilterTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.original_db_path = server.DB_PATH
        self.original_data_dir = server.DATA_DIR
        server.DATA_DIR = Path(self.temp_dir.name)
        server.DB_PATH = server.DATA_DIR / "test.db"
        server.init_db()
        with server.connect_db() as db:
            db.execute("UPDATE profile SET experience_years=2 WHERE id=1")
            source_id = db.execute("SELECT id FROM sources ORDER BY id LIMIT 1").fetchone()[0]
            now = server.iso_now()
            rows = [
                ("fit", "Requires 1+ years of experience. Active Secret security clearance required."),
                ("gap", "Requires 5+ years of experience."),
                ("unknown", "Experience collaborating with customers."),
            ]
            for external_id, description in rows:
                db.execute(
                    """INSERT INTO jobs
                       (source_id,external_id,title,company,description,url,first_seen_at,last_seen_at)
                       VALUES(?,?,?,?,?,?,?,?)""",
                    (source_id, external_id, "Solutions Engineer", "Example", description,
                     f"https://example.com/{external_id}", now, now),
                )
            server.rescore_all(db)
            db.execute("UPDATE jobs SET location='Washington, DC' WHERE external_id='fit'")
            db.execute("UPDATE jobs SET location='Fairfax, VA' WHERE external_id='gap'")
            db.execute("UPDATE jobs SET location='Remote',workplace_type='Remote' WHERE external_id='unknown'")
            db.execute("UPDATE jobs SET internship_indicator=1 WHERE external_id='unknown'")

    def tearDown(self) -> None:
        server.DB_PATH = self.original_db_path
        server.DATA_DIR = self.original_data_dir
        self.temp_dir.cleanup()

    def test_default_review_filter_keeps_uncertain_and_excludes_confirmed_gap(self) -> None:
        payload = server.dashboard_payload("review")
        fits = {item["experience"]["fit"] for item in payload["jobs"]}
        self.assertEqual(fits, {"meets", "uncertain"})

    def test_each_backend_filter_mode(self) -> None:
        self.assertEqual(len(server.dashboard_payload("confirmed")["jobs"]), 1)
        self.assertEqual(len(server.dashboard_payload("gap")["jobs"]), 1)
        self.assertEqual(len(server.dashboard_payload("uncertain")["jobs"]), 1)
        self.assertEqual(len(server.dashboard_payload("all")["jobs"]), 3)

    def test_location_filters_match_selected_values_with_or_logic(self) -> None:
        dc_jobs = server.dashboard_payload("all", ["washington-dc"])["jobs"]
        virginia_jobs = server.dashboard_payload("all", ["virginia"])["jobs"]
        combined = server.dashboard_payload("all", ["washington-dc", "virginia"])["jobs"]
        self.assertEqual({job["location"] for job in dc_jobs}, {"Washington, DC"})
        self.assertEqual({job["location"] for job in virginia_jobs}, {"Fairfax, VA"})
        self.assertEqual({job["location"] for job in combined}, {"Washington, DC", "Fairfax, VA"})

    def test_virginia_filter_does_not_include_west_virginia(self) -> None:
        with server.connect_db() as db:
            source_id = db.execute("SELECT id FROM sources ORDER BY id LIMIT 1").fetchone()[0]
            now = server.iso_now()
            db.execute(
                """INSERT INTO jobs
                   (source_id,external_id,title,company,location,description,url,first_seen_at,last_seen_at)
                   VALUES(?,?,?,?,?,?,?,?,?)""",
                (source_id, "west-virginia", "Data Analyst", "Example", "West Virginia-Rocket Center",
                 "Requires 1+ years of experience.", "https://example.com/wv", now, now),
            )
            server.rescore_all(db)
        jobs = server.dashboard_payload("all", ["virginia"])["jobs"]
        self.assertNotIn("West Virginia-Rocket Center", {job["location"] for job in jobs})

    def test_required_year_filters_match_selected_ranges_with_or_logic(self) -> None:
        early = server.dashboard_payload("all", [], ["0-1"])["jobs"]
        combined = server.dashboard_payload("all", [], ["0-1", "4-5"])["jobs"]
        self.assertEqual({job["experience"]["requiredMin"] for job in early}, {1.0})
        self.assertEqual({job["experience"]["requiredMin"] for job in combined}, {1.0, 5.0})

    def test_early_career_and_clearance_filters(self) -> None:
        early = server.dashboard_payload("all", [], ["early-career"])["jobs"]
        cleared = server.dashboard_payload("all", [], [], True)["jobs"]
        self.assertEqual({job["location"] for job in early}, {"Remote"})
        self.assertEqual({job["location"] for job in cleared}, {"Washington, DC"})
        self.assertTrue(cleared[0]["clearanceMentioned"])

    def test_digest_keeps_uncertain_jobs_but_excludes_confirmed_gaps(self) -> None:
        with server.connect_db() as db:
            db.execute("UPDATE profile SET minimum_score=0 WHERE id=1")
        server.generate_digest("morning", "2099-01-01")
        with server.connect_db() as db:
            ids = set(json.loads(db.execute(
                "SELECT job_ids FROM digest_runs WHERE local_date='2099-01-01' AND period='morning'"
            ).fetchone()[0]))
            by_fit = {row["experience_fit"]: row["id"] for row in db.execute("SELECT id,experience_fit FROM jobs")}
        self.assertIn(by_fit["meets"], ids)
        self.assertIn(by_fit["uncertain"], ids)
        self.assertNotIn(by_fit["below"], ids)


if __name__ == "__main__":
    unittest.main()
