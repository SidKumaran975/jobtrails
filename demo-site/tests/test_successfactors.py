import sys
import unittest
from pathlib import Path


DEMO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEMO_ROOT))

import server  # noqa: E402


class SuccessFactorsParserTests(unittest.TestCase):
    def test_search_results_are_normalized(self) -> None:
        page = '''
        <tr class="data-row">
          <td><a href="/ey/job/McLean-Assurance-Analyst/1459046733/" class="jobTitle-link">
            Government and Infrastructure - Assurance - Analyst 1</a></td>
          <td><span class="jobLocation">McLean, VA, US, 22102</span></td>
        </tr>
        '''
        results = server.parse_successfactors_search(page, "https://careers.ey.com/ey")
        self.assertEqual(results[0]["external_id"], "1459046733")
        self.assertEqual(results[0]["location"], "McLean, VA, US, 22102")
        self.assertTrue(results[0]["url"].startswith("https://careers.ey.com/ey/job/"))

    def test_detail_page_extracts_description_and_all_locations(self) -> None:
        page = '''
        <meta property="og:title" content="Government Assurance Analyst 1">
        <meta itemprop="datePosted" content="Fri Dec 18 02:00:00 UTC 2026">
        <span itemprop="address"><meta itemprop="addressLocality" content="McLean">
          <meta itemprop="addressRegion" content="VA"></span>
        <span itemprop="description"><span class="jobdescription">
          <p>Approximately 1 year of related experience.</p>
          <p>Ability to obtain a security clearance.</p>
        </span></span>
        '''
        fallback = {"external_id": "1", "title": "Fallback", "location": "", "url": "https://example.com/1"}
        result = server.parse_successfactors_detail(page, fallback, "EY")
        self.assertEqual(result["title"], "Government Assurance Analyst 1")
        self.assertEqual(result["location"], "McLean, VA")
        self.assertIn("security clearance", result["description"])


if __name__ == "__main__":
    unittest.main()
