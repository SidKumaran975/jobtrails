import sys
import unittest
from pathlib import Path


DEMO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEMO_ROOT))

import server  # noqa: E402


class IBMConnectorTests(unittest.TestCase):
    def test_search_payload_targets_experience_level(self) -> None:
        payload = server.ibm_search_payload("Entry Level", 100)
        self.assertEqual(payload["from"], 100)
        self.assertEqual(payload["size"], 100)
        self.assertEqual(
            payload["query"]["bool"]["must"][0],
            {"match": {"field_keyword_18": "Entry Level"}},
        )

    def test_search_normalization_preserves_ibm_metadata(self) -> None:
        payload = {"hits": {"total": {"value": 1}, "hits": [{
            "_id": "record-id",
            "_source": {
                "title": "Associate Data Engineer",
                "url": "https://careers.ibm.com/careers/JobDetail?jobId=141129",
                "description": "Build cloud data platforms.",
                "field_keyword_08": "Data & Analytics",
                "field_keyword_17": "Hybrid",
                "field_keyword_18": "Entry Level",
                "field_keyword_19": "Baton Rouge, US",
            },
        }]}}
        jobs, total = server.normalize_ibm_search(payload)
        self.assertEqual(total, 1)
        self.assertEqual(jobs[0]["external_id"], "141129")
        self.assertEqual(jobs[0]["company"], "IBM")
        self.assertEqual(jobs[0]["workplace_type"], "Hybrid")
        self.assertIn("Experience level: Entry Level", jobs[0]["description"])

    def test_internships_are_typed_as_internships(self) -> None:
        payload = {"hits": {"total": 1, "hits": [{
            "_source": {
                "title": "Research Intern",
                "url": "https://careers.ibm.com/careers/JobDetail?jobId=100",
                "field_keyword_18": "Internship",
                "field_keyword_19": "Yorktown Heights, US",
            },
        }]}}
        jobs, _ = server.normalize_ibm_search(payload)
        self.assertEqual(jobs[0]["employment_type"], "Internship")


if __name__ == "__main__":
    unittest.main()
