import json
import sys
import tempfile
import unittest
from pathlib import Path


DEMO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEMO_ROOT))

import server  # noqa: E402


def candidate_profile() -> dict[str, object]:
    return {
        "targetRole": "Data Management Engineer",
        "roleTitles": ["Data Engineer", "Technology Consultant"],
        "skills": ["Python", "SQL", "Power BI", "FastAPI", "Database Design", "Workflow Automation"],
        "professionalSummary": "Government technology consultant interested in data engineering.",
        "workExperience": [{
            "title": "Technology Consultant", "company": "Public sector consulting",
            "bullets": ["Collaborated with stakeholders", "Built Python data ingestion workflows"],
        }],
        "projects": [{"name": "Analytics platform", "technologies": ["Python", "SQL", "Power BI"]}],
        "education": "B.S. Information Systems, expected 2027",
        "educationEntries": [{"degree": "Bachelor of Science", "field": "Information Systems"}],
        "certifications": [], "skillEvidence": [], "experienceYears": 1,
        "seniority": "Entry level", "desiredKeywords": ["government", "data engineering"],
        "industries": ["public sector"], "location": "Remote or New York",
        "remotePreference": "Remote", "employmentTypes": ["Full-time"],
        "excludedKeywords": [], "securityClearance": "Eligible for Secret clearance",
        "workAuthorization": "U.S. citizen; authorized without sponsorship", "sponsorshipRequired": "no",
    }


def deloitte_job() -> dict[str, object]:
    return {
        "title": "Project - Data Management Engineer I", "company": "Deloitte",
        "location": "United States", "workplace_type": "Hybrid", "employment_type": "Full-time",
        "url": "https://example.test/deloitte", "apply_url": "https://example.test/deloitte/apply",
        "salary": None,
        "description": """
Practice: Government & Public Services, AI & Data.
Responsibilities:
Develop and maintain batch and streaming data pipelines.
Develop data ingestion, transformation, and storage solutions.
Implement data models, quality controls, and monitoring.
Collaborate with analysts, architects, developers, and stakeholders.
Support deployment, documentation, testing, and defect resolution.
Required qualifications:
Bachelor's degree.
1+ years of Power Apps experience.
1+ years of SQL and Python experience.
1+ years of data visualization and data mining experience.
Eligibility to obtain and maintain a Secret security clearance.
U.S. work authorization without employer sponsorship.
Preferred qualifications:
Backend application development. Database design and development. Workflow automation.
Systems integration. Dashboard development and reporting. Requirements management.
""",
    }


class StructuredExtractionTests(unittest.TestCase):
    def test_required_and_preferred_skills_keep_evidence(self) -> None:
        result = server.extract_job_requirements(deloitte_job())
        required = {item["name"] for item in result["requiredSkills"]}
        preferred = {item["name"] for item in result["preferredSkills"]}
        self.assertTrue({"power apps", "sql", "python"}.issubset(required))
        self.assertIn("workflow automation", preferred)
        self.assertTrue(all(item["evidence"] for item in result["requiredSkills"]))
        self.assertEqual(result["education"][0]["requirement"], "Bachelor's degree")
        self.assertEqual(result["clearance"], "Secret")

    def test_missing_information_stays_unknown(self) -> None:
        job = {"title": "Analyst", "description": "Help clients solve problems.", "location": "",
               "workplace_type": "Unspecified", "employment_type": "Full-time"}
        assessment = server.assess_job(job, candidate_profile())
        self.assertEqual(assessment["eligibility"], "unknown")
        self.assertNotEqual(assessment["category"], "Ineligible")


class HybridMatchingRegressionTests(unittest.TestCase):
    def test_deloitte_is_relevant_but_power_apps_is_unverified(self) -> None:
        assessment = server.assess_job(deloitte_job(), candidate_profile())
        self.assertGreaterEqual(assessment["score"], 65)
        self.assertIn("Power Apps".lower(), [item.lower() for item in assessment["missingRequired"]])
        self.assertEqual(assessment["eligibility"], "unknown")
        self.assertIn("python", assessment["matchedSkills"])
        self.assertIn("sql", assessment["matchedSkills"])

    def test_keywords_do_not_make_unrelated_senior_role_a_match(self) -> None:
        listing = {
            "title": "Senior Clinical Security Director", "company": "Example", "location": "On-site",
            "workplace_type": "On-site", "employment_type": "Full-time",
            "description": "Requires 10+ years of experience. Mention Python, SQL and AI in security policy reports.",
        }
        assessment = server.assess_job(listing, candidate_profile())
        self.assertEqual(assessment["eligibility"], "does_not_meet")
        self.assertEqual(assessment["category"], "Ineligible")
        self.assertLess(assessment["score"], 50)

    def test_related_skill_is_transferable_not_exact_proof(self) -> None:
        profile = candidate_profile()
        profile["skills"] = ["Tableau"]
        profile["projects"] = []
        profile["workExperience"] = []
        listing = {
            "title": "BI Analyst", "location": "Remote", "workplace_type": "Remote",
            "employment_type": "Full-time", "description": "Required qualifications: Power BI.",
        }
        assessment = server.assess_job(listing, profile)
        self.assertIn("power bi", assessment["missingRequired"])
        self.assertTrue(any(item["profile"] == "tableau" for item in assessment["relatedSkills"]))


class PersistenceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.old_db, self.old_data = server.DB_PATH, server.DATA_DIR
        server.DATA_DIR = Path(self.temp_dir.name)
        server.DB_PATH = server.DATA_DIR / "test.db"
        server.init_db()

    def tearDown(self) -> None:
        server.DB_PATH, server.DATA_DIR = self.old_db, self.old_data
        self.temp_dir.cleanup()

    def test_scoring_weights_are_normalized_and_feedback_needs_repetition(self) -> None:
        with server.connect_db() as db:
            db.execute("UPDATE scoring_config SET weights=? WHERE id=1", (json.dumps({"required_skills": 50}),))
            weights = server.load_scoring_weights(db)
            self.assertAlmostEqual(sum(weights.values()), 100, delta=2)
            source_id = db.execute("SELECT id FROM sources LIMIT 1").fetchone()[0]
            now = server.iso_now()
            db.execute(
                """INSERT INTO jobs(source_id,external_id,title,company,description,url,first_seen_at,last_seen_at)
                   VALUES(?,?,?,?,?,?,?,?)""",
                (source_id, "one", "Python Data Engineer", "Example", "Build Python pipelines", "https://x", now, now),
            )
            job_id = db.execute("SELECT id FROM jobs").fetchone()[0]
            db.execute("INSERT INTO recommendation_feedback(job_id,feedback_type,created_at) VALUES(?,?,?)",
                       (job_id, "interested", now))
            self.assertEqual(server.learned_feedback_terms(db), {})
            db.execute("INSERT INTO recommendation_feedback(job_id,feedback_type,created_at) VALUES(?,?,?)",
                       (job_id, "interested", now))
            self.assertTrue(server.learned_feedback_terms(db))


if __name__ == "__main__":
    unittest.main()
