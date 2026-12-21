import sys
import unittest
from pathlib import Path


DEMO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEMO_ROOT))

import server  # noqa: E402


class WorkdayConnectorTests(unittest.TestCase):
    def test_token_parsing(self) -> None:
        self.assertEqual(
            server.parse_workday_token("guidehouse.wd1.myworkdayjobs.com|guidehouse|External"),
            ("guidehouse.wd1.myworkdayjobs.com", "guidehouse", "External"),
        )
        with self.assertRaises(ValueError):
            server.parse_workday_token("broken-token")

    def test_detail_normalization(self) -> None:
        source = {
            "name": "Guidehouse",
            "token": "guidehouse.wd1.myworkdayjobs.com|guidehouse|External",
        }
        candidate = {
            "title": "Project Analyst",
            "externalPath": "/job/US---VA-McLean/Project-Analyst_46380",
            "locationsText": "US - VA, McLean",
        }
        payload = {"jobPostingInfo": {
            "title": "Project Analyst",
            "jobDescription": "<p>Two years of experience; internships count.</p>",
            "location": "US - VA, McLean",
            "additionalLocations": ["US - Remote"],
            "timeType": "Full time",
            "startDate": "2026-12-01",
            "externalUrl": "https://guidehouse.example/job/46380",
        }}
        result = server.normalize_workday_detail(source, candidate, payload)
        self.assertEqual(result["company"], "Guidehouse")
        self.assertEqual(result["location"], "US - VA, McLean; US - Remote")
        self.assertEqual(result["employment_type"], "Full time")
        self.assertIn("internships count", result["description"])


if __name__ == "__main__":
    unittest.main()
