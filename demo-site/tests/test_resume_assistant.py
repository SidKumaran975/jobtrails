import importlib.util
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path


DEMO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEMO_ROOT))

import server  # noqa: E402
from test_hybrid_matching import candidate_profile, deloitte_job  # noqa: E402

EXPORT_DEPENDENCIES = bool(importlib.util.find_spec("docx") and importlib.util.find_spec("reportlab"))
if EXPORT_DEPENDENCIES:
    from docx import Document


def repository() -> list[dict[str, object]]:
    common = {
        "organization": "Syracuse University", "startDate": "2025", "endDate": "2026",
        "accomplishments": [], "quantifiableResults": [], "coursework": [], "certifications": [],
        "source": "manual",
    }
    return [
        {**common, "id": 1, "type": "academic_project", "title": "AI Oral Examiner",
         "description": "Built a backend application for automated oral examinations.",
         "responsibilities": ["Developed API endpoints and database integration", "Created automated tests"],
         "bullets": ["Built a FastAPI backend with database integration and automated tests"],
         "skills": ["Python", "FastAPI", "SQL"], "technologies": ["Python", "FastAPI", "SQL"],
         "evidence": ["Capstone repository and project report"]},
        {**common, "id": 2, "type": "employment", "title": "Government Technology Consultant",
         "organization": "Consulting engagement", "description": "Supported public-sector analytics work.",
         "responsibilities": ["Collaborated with stakeholders", "Documented requirements"],
         "bullets": ["Collaborated with government stakeholders on data analytics requirements"],
         "skills": ["Power BI", "Stakeholder Management"], "technologies": ["Power BI"],
         "evidence": ["Employment history"]},
        {**common, "id": 3, "type": "leadership", "title": "Marketing Club Lead",
         "description": "Planned social media campaigns.", "responsibilities": ["Created campaign calendars"],
         "bullets": ["Planned social media campaigns for student events"], "skills": ["Marketing"],
         "technologies": [], "evidence": ["Club record"]},
    ]


class ResumeRecommendationTests(unittest.TestCase):
    def test_different_jobs_change_experience_order(self) -> None:
        data_ranked = server.rank_resume_experiences(deloitte_job(), repository())
        marketing_job = {
            "title": "Marketing Coordinator", "description": "Required qualifications: create social media campaigns.",
            "location": "", "workplace_type": "Unspecified", "employment_type": "Full-time",
        }
        marketing_ranked = server.rank_resume_experiences(marketing_job, repository())
        self.assertEqual(data_ranked[0]["title"], "AI Oral Examiner")
        self.assertEqual(marketing_ranked[0]["title"], "Marketing Club Lead")

    def test_deloitte_maps_actual_evidence_and_keeps_power_apps_unverified(self) -> None:
        result = server.build_tailored_resume(deloitte_job(), candidate_profile(), repository())
        mappings = {item["requirement"]: item for item in result["content"]["requirementMappings"]}
        self.assertEqual(mappings["python"]["state"], "demonstrated")
        self.assertEqual(mappings["sql"]["state"], "demonstrated")
        self.assertEqual(mappings["power apps"]["state"], "unverified")
        self.assertTrue(any(item["title"] == "AI Oral Examiner" for item in result["content"]["recommendedExperiences"]))

    def test_suggestions_use_source_text_and_do_not_invent_numbers(self) -> None:
        result = server.build_tailored_resume(deloitte_job(), candidate_profile(), repository())
        bullets = [item for item in result["suggestions"] if item["kind"] == "bullet"]
        self.assertTrue(bullets)
        for item in bullets:
            self.assertIn(item["original"], item["evidence"])
            if not any(character.isdigit() for character in item["original"]):
                self.assertFalse(any(character.isdigit() for character in item["recommended"]))
                self.assertTrue(item["question"])

    def test_job_specific_alternatives_remain_evidence_cited(self) -> None:
        result = server.build_tailored_resume(deloitte_job(), candidate_profile(), repository())
        bullets = [item for item in result["suggestions"] if item["kind"] == "bullet"]
        self.assertTrue(any(item["supportedJobTerms"] for item in bullets))
        for item in bullets:
            self.assertGreaterEqual(len(item["alternatives"]), 1)
            self.assertIn(item["original"], item["evidence"])
            self.assertEqual(item["targetJob"]["company"], "Deloitte")

    def test_resume_validation_reports_one_page_and_ats_checks(self) -> None:
        result = server.build_tailored_resume(deloitte_job(), candidate_profile(), repository())
        validation = result["content"]["validation"]
        self.assertIn(validation["status"], {"ready", "needs_review"})
        self.assertGreaterEqual(validation["estimatedPages"], 1)
        self.assertIn("Experience", validation["standardHeadings"])
        self.assertEqual(validation["unsupportedNumbers"], [])

    def test_existing_resume_analysis_is_actionable(self) -> None:
        result = server.build_tailored_resume(
            deloitte_job(), candidate_profile(), repository(),
            "Experience\nMarketing Club Lead\nResponsible for things\nResponsible for things",
        )
        analysis = result["content"]["resumeAnalysis"]
        self.assertIn("AI Oral Examiner", analysis["missingRelevantExperiences"])
        self.assertIn("Responsible for things", analysis["weakOrGenericDescriptions"])
        self.assertIn("Responsible for things", analysis["redundantDescriptions"])


class ResumePersistenceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.old_db, self.old_data = server.DB_PATH, server.DATA_DIR
        server.DATA_DIR = Path(self.temp_dir.name)
        server.DB_PATH = server.DATA_DIR / "test.db"
        server.init_db()

    def tearDown(self) -> None:
        server.DB_PATH, server.DATA_DIR = self.old_db, self.old_data
        self.temp_dir.cleanup()

    def test_repository_and_versions_are_separate_from_original_resume(self) -> None:
        with server.connect_db() as db:
            now = server.iso_now()
            experience_id = db.execute(
                """INSERT INTO experiences(experience_type,title,created_at,updated_at)
                   VALUES('academic_project','Capstone',?,?)""", (now, now),
            ).lastrowid
            document_id = db.execute(
                "INSERT INTO resume_documents(name,extracted_text,created_at) VALUES('original.docx','Original text',?)",
                (now,),
            ).lastrowid
            source_id = db.execute("SELECT id FROM sources LIMIT 1").fetchone()[0]
            job_id = db.execute(
                """INSERT INTO jobs(source_id,external_id,title,company,description,url,first_seen_at,last_seen_at)
                   VALUES(?,?,?,?,?,?,?,?)""",
                (source_id, "resume-job", "Data Engineer", "Example", "Python and SQL", "https://x", now, now),
            ).lastrowid
            version_id = db.execute(
                """INSERT INTO resume_versions(job_id,source_resume_id,name,content_json,suggestions_json,created_at,updated_at)
                   VALUES(?,?,?,?,?,?,?)""",
                (job_id, document_id, "Tailored", json.dumps({}), json.dumps([]), now, now),
            ).lastrowid
            version = server.load_resume_version(db, version_id)
            original = db.execute("SELECT extracted_text FROM resume_documents WHERE id=?", (document_id,)).fetchone()[0]
        self.assertEqual(experience_id, 1)
        self.assertEqual(version["sourceResumeId"], document_id)
        self.assertEqual(original, "Original text")



class ResumeExportTests(unittest.TestCase):
    @unittest.skipUnless(EXPORT_DEPENDENCIES, "Export dependencies are not installed in this environment")
    def test_docx_and_pdf_exports_reopen(self) -> None:
        result = server.build_tailored_resume(deloitte_job(), candidate_profile(), repository())
        version = {"content": result["content"], "suggestions": [dict(item, action="accepted", editedText="")
                                                                 for item in result["suggestions"]]}
        docx_bytes = server.create_resume_docx(version, candidate_profile())
        pdf_bytes = server.create_resume_pdf(version, candidate_profile())
        doc = Document(io.BytesIO(docx_bytes))
        self.assertIn("AI Oral Examiner", "\n".join(paragraph.text for paragraph in doc.paragraphs))
        self.assertTrue(pdf_bytes.startswith(b"%PDF-"))
        self.assertGreater(len(pdf_bytes), 1_000)
        validation = server.finalized_resume_validation(version, candidate_profile())
        self.assertGreaterEqual(validation["actualPdfPages"], 1)


if __name__ == "__main__":
    unittest.main()
