import sys
import tempfile
import unittest
import io
import json
import zipfile
from pathlib import Path


DEMO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEMO_ROOT))

import server  # noqa: E402
from test_hybrid_matching import candidate_profile, deloitte_job  # noqa: E402


class ApplicationWorkspaceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.old_db, self.old_data = server.DB_PATH, server.DATA_DIR
        server.DATA_DIR = Path(self.temp_dir.name)
        server.DB_PATH = server.DATA_DIR / "test.db"
        server.init_db()

    def tearDown(self) -> None:
        server.DB_PATH, server.DATA_DIR = self.old_db, self.old_data
        self.temp_dir.cleanup()

    def test_answer_vault_is_local_and_has_stable_fields(self) -> None:
        with server.connect_db() as db:
            db.execute(
                "INSERT INTO application_answers(answer_key,answer_value,updated_at) VALUES(?,?,?)",
                ("work_authorization", "Authorized to work in the United States", server.iso_now()),
            )
            answers = server.application_answer_vault(db)
        self.assertEqual(answers["work_authorization"], "Authorized to work in the United States")
        self.assertIn("security_clearance", answers)
        self.assertIn("salary", answers)

    def test_qualification_gate_surfaces_unresolved_requirements(self) -> None:
        gate = server.build_qualification_gate(deloitte_job(), candidate_profile())
        self.assertIn(gate["status"], {"needs_confirmation", "not_qualified", "qualified"})
        self.assertTrue(gate["checks"])
        self.assertIn("score", gate)

    def test_packet_uses_profile_evidence_and_saved_answers(self) -> None:
        profile = candidate_profile()
        packet = server.build_application_packet(
            deloitte_job(), profile, {"sponsorship": "No sponsorship required"}
        )
        self.assertIn("Deloitte", packet["whyCompany"])
        self.assertEqual(packet["answers"]["sponsorship"], "No sponsorship required")
        self.assertIn("python", packet["grounding"]["matchedSkills"])
        self.assertIn("sql", packet["grounding"]["matchedSkills"])

    def test_workspace_uses_direct_application_url(self) -> None:
        with server.connect_db() as db:
            source_id = db.execute("SELECT id FROM sources LIMIT 1").fetchone()[0]
            now = server.iso_now()
            job_id = db.execute(
                """INSERT INTO jobs(source_id,external_id,title,company,description,url,apply_url,
                   first_seen_at,last_seen_at) VALUES(?,?,?,?,?,?,?,?,?)""",
                (source_id, "apply-1", "Data Engineer", "Example", "Python and SQL",
                 "https://example.test/posting", "https://example.test/apply", now, now),
            ).lastrowid
            workspace = server.load_application_workspace(db, job_id)
        self.assertEqual(workspace["job"]["applyUrl"], "https://example.test/apply")

    def test_complete_packet_export_contains_reviewable_files(self) -> None:
        with server.connect_db() as db:
            source_id = db.execute("SELECT id FROM sources LIMIT 1").fetchone()[0]
            now = server.iso_now()
            job_id = db.execute(
                """INSERT INTO jobs(source_id,external_id,title,company,description,url,
                   first_seen_at,last_seen_at) VALUES(?,?,?,?,?,?,?,?)""",
                (source_id, "packet-1", "Data Engineer", "Example", "Python and SQL",
                 "https://example.test/job", now, now),
            ).lastrowid
            packet = server.build_application_packet(
                dict(db.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()),
                server.load_profile(db), {"availability": "Two weeks"},
            )
            db.execute(
                """INSERT INTO application_sessions(job_id,stage,started_at,packet_json,updated_at)
                   VALUES(?,'answers',?,?,?)""", (job_id, now, json.dumps(packet), now),
            )
            payload, filename = server.create_application_packet_zip(db, job_id)
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            names = set(archive.namelist())
            self.assertIn("cover-letter.txt", names)
            self.assertIn("prepared-responses.txt", names)
            self.assertIn("application-answers.txt", names)
            self.assertIn("README.txt", names)
        self.assertTrue(filename.endswith("application-packet.zip"))


if __name__ == "__main__":
    unittest.main()
