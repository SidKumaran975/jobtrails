import html
import json
import sys
import unittest
from pathlib import Path


DEMO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEMO_ROOT))

import server  # noqa: E402


class CompanyConnectorTests(unittest.TestCase):
    def test_profile_collection_terms_are_customizable_and_deduplicated(self) -> None:
        terms = server.profile_collection_terms({
            "targetRole": "Solutions Architect",
            "roleTitles": ["Data Engineer", "solutions architect"],
            "desiredKeywords": ["Cybersecurity", "New grad", "data engineer"],
        })
        self.assertEqual(
            terms,
            ["Data Engineer", "solutions architect", "Cybersecurity", "New grad"],
        )

    def test_expanded_company_catalog(self) -> None:
        catalog = {name: (provider, token) for provider, token, name in server.DEFAULT_SOURCES}
        expected = {
            "FTI Consulting", "AlixPartners", "Wells Fargo", "Morgan Stanley",
            "Bank of America", "U.S. Bank", "OpenAI", "Anthropic", "Cohere",
            "Perplexity", "Scale AI", "Harvey", "Sierra", "Cerebras",
            "Together AI", "Figure AI", "Glean", "Lambda",
            "JPMorgan Chase", "Goldman Sachs", "CrowdStrike", "MITRE",
            "Palo Alto Networks", "AstraZeneca", "Philips", "Adobe",
            "Salesforce", "Intel", "NVIDIA",
            "ICF", "CACI", "In-Q-Tel (IQT)",
        }
        self.assertTrue(expected.issubset(catalog))
        self.assertEqual(catalog["OpenAI"], ("ashby_targeted", "openai"))
        self.assertEqual(catalog["Morgan Stanley"], ("workday", "ms.wd5.myworkdayjobs.com|ms|External"))
        self.assertEqual(catalog["JPMorgan Chase"], ("oraclecloud", "jpmc.fa.oraclecloud.com|CX_1002"))
        self.assertEqual(catalog["CACI"], ("eightfold", "searchcareers.caci.com|caci.com"))

    def test_icims_search_and_detail_normalization(self) -> None:
        page = '''<li class="iCIMS_JobCardItem"><a href="/jobs/1459/technology-architect-fellow/job">
        Technology Architect Fellow</a></li>'''
        rows = server.parse_icims_search(page, "careers-iqt.icims.com")
        self.assertEqual(rows[0]["external_id"], "1459")
        payload = {
            "@type": "JobPosting", "title": "Technology Architect Fellow",
            "description": "<p>Summer technology internship supporting national security.</p>",
            "identifier": {"value": "1459"}, "employmentType": "INTERN",
            "jobLocation": {"address": {"addressLocality": "McLean", "addressRegion": "VA"}},
            "datePosted": "2026-11-01",
        }
        job = server.normalize_icims_detail(
            {"name": "In-Q-Tel (IQT)"}, rows[0]["url"], payload
        )
        self.assertEqual(job["company"], "In-Q-Tel (IQT)")
        self.assertEqual(job["location"], "McLean, VA")
        self.assertEqual(job["employment_type"], "Intern")

    def test_oraclecloud_normalization(self) -> None:
        job = server.normalize_oraclecloud_job(
            {"name": "Goldman Sachs"}, "hdpc.fa.us2.oraclecloud.com", "CampusHiring",
            {"Id": "155572", "Title": "Technology Risk New Analyst", "PrimaryLocation": "New York, NY, United States"},
            {
                "Id": "155572", "Title": "Technology Risk New Analyst",
                "PrimaryLocation": "New York, NY, United States",
                "ExternalDescriptionStr": "<p>Early career risk role.</p>",
                "ExternalQualificationsStr": "<p>Up to two years of experience.</p>",
                "ExternalPostedStartDate": "2026-12-18T08:16:01+00:00",
            },
        )
        self.assertEqual(job["company"], "Goldman Sachs")
        self.assertEqual(job["description"], "Early career risk role. Up to two years of experience.")
        self.assertIn("/sites/CampusHiring/job/155572", job["url"])

    def test_dejobs_sitemap_and_detail_normalization(self) -> None:
        sitemap = """<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://cgi.jobs/arlington-va/business-analyst/ABCDEF0123456789ABCDEF0123456789/job/</loc></url>
        </urlset>"""
        candidates = server.parse_dejobs_sitemap(sitemap)
        self.assertEqual(candidates[0]["external_id"], "ABCDEF0123456789ABCDEF0123456789")
        job = server.normalize_dejobs_detail(
            {"name": "CGI"}, candidates[0], {
                "title_exact": "Business Analyst",
                "html_description": "<p>One year of experience.</p>",
                "city": "Arlington", "state": "VA", "date_new": "2026-12-18",
            },
        )
        self.assertEqual(job["location"], "Arlington, VA")
        self.assertEqual(job["company"], "CGI")
        self.assertEqual(job["description"], "One year of experience.")

    def test_jobposting_json_ld_and_kpmg_normalization(self) -> None:
        payload = {
            "@context": "https://schema.org", "@type": "JobPosting",
            "title": "Technology Assurance Associate",
            "description": "<p>Early career technology role.</p>",
            "datePosted": "2026-12-01",
            "identifier": {"value": "137264"},
            "jobLocation": {"address": {"addressLocality": "McLean", "addressRegion": "VA"}},
        }
        page = f'<script type="application/ld+json">{json.dumps(payload)}</script>'
        parsed = server.parse_jobposting_json_ld(page)
        job = server.normalize_kpmg_detail(
            "https://www.kpmguscareers.com/jobdetail/?jobId=137264", parsed
        )
        self.assertEqual(job["external_id"], "137264")
        self.assertEqual(job["location"], "McLean, VA")

    def test_brassring_embedded_results(self) -> None:
        payload = {"HotJobs": {"Job": [{
            "Questions": [
                {"QuestionName": "reqid", "Value": "623849"},
                {"QuestionName": "formtext4", "Value": "Sales Development Intern"},
                {"QuestionName": "formtext1", "Value": "US-Herndon-VA (Hybrid)"},
                {"QuestionName": "formtext5", "Value": "<p>Join our intern program.</p>"},
                {"QuestionName": "lastupdated", "Value": "17-Dec-2026"},
            ],
            "Link": "https://sjobs.brassring.com/job/623849",
        }]}}
        encoded = html.escape(json.dumps(payload), quote=True)
        page = f'<input id="searchResults" type="hidden" value="{encoded}" />'
        jobs = server.parse_brassring_search(page)
        self.assertEqual(jobs[0]["external_id"], "623849")
        self.assertEqual(jobs[0]["employment_type"], "Internship")
        self.assertEqual(jobs[0]["workplace_type"], "Hybrid")

    def test_amazon_normalization(self) -> None:
        payload = {"jobs": [{
            "id": "A1", "title": "Security Analyst Intern", "location": "Arlington, VA, USA",
            "description": "Protect cloud services.", "basic_qualifications": "Currently enrolled.",
            "preferred_qualifications": "", "job_path": "/en/jobs/A1/security-analyst-intern",
            "url_next_step": "https://www.amazon.jobs/apply/A1", "is_intern": True,
            "posted_date": "December 18, 2026",
        }]}
        jobs = server.normalize_amazon_jobs(payload)
        self.assertEqual(jobs[0]["company"], "Amazon")
        self.assertEqual(jobs[0]["employment_type"], "Internship")
        self.assertIn("Currently enrolled", jobs[0]["description"])

    def test_ashby_and_eightfold_normalization(self) -> None:
        ashby = server.normalize_ashby({"name": "Snowflake"}, {"jobs": [{
            "id": "sf-1", "title": "Software Engineer - New Grad",
            "location": "San Mateo, CA", "workplaceType": "Hybrid",
            "descriptionHtml": "<p>Early career role.</p>",
            "jobUrl": "https://jobs.ashbyhq.com/snowflake/sf-1",
            "applyUrl": "https://jobs.ashbyhq.com/snowflake/sf-1/application",
        }]})
        self.assertEqual(ashby[0]["company"], "Snowflake")
        self.assertEqual(ashby[0]["workplace_type"], "Hybrid")

        eightfold = server.normalize_eightfold_job(
            {"name": "Microsoft"}, "apply.careers.microsoft.com",
            {"id": "ms-1", "name": "Research Intern", "standardizedLocations": ["United States"],
             "positionUrl": "/careers/job/ms-1"}, {},
        )
        self.assertEqual(eightfold["employment_type"], "Internship")
        self.assertIn("apply.careers.microsoft.com", eightfold["url"])

    def test_apple_search_page_parser(self) -> None:
        page = """<div class="job-title job-list-item"><h3><a href="/en-us/details/2001/security-intern">Security Intern</a></h3>
        <span class="search-store-name">McLean</span><span class="team-name">Students</span>
        <span class="job-posted-date">Dec 18, 2026</span></div></div></div>"""
        jobs = server.parse_apple_search_page(page)
        self.assertEqual(jobs[0]["external_id"], "2001")
        self.assertEqual(jobs[0]["location"], "McLean")
        self.assertEqual(jobs[0]["employment_type"], "Internship")

    def test_google_search_page_parser(self) -> None:
        page = """<div jscontroller="snXUJb"><a href="jobs/results/123-security-intern"><h3>Security Intern</h3></a>
        <span class="r0wTof">Reston, VA, USA</span><span>Intern &amp; Apprentice</span>
        </div></div></div></div></div>"""
        jobs = server.parse_google_careers(page)
        self.assertEqual(jobs[0]["external_id"], "123")
        self.assertEqual(jobs[0]["location"], "Reston, VA, USA")

    def test_peraton_and_talentbrew_parsers(self) -> None:
        peraton = server.normalize_peraton({"name": "Peraton"}, {"hits": [{"document": {
            "id": "p-1", "name": "Cybersecurity Intern", "city-2": "Reston",
            "location-ref-txt": "Virginia", "schema-job-description-text": "<p>Internship.</p>",
            "slug": "cybersecurity-intern-p-1", "workplace-txt": "Hybrid",
        }}]})
        self.assertEqual(peraton[0]["location"], "Reston, Virginia")
        self.assertEqual(peraton[0]["workplace_type"], "Hybrid")

        page = """<li><a href="/en/job/melbourne/engineering-intern/4832/1" data-job-id="1">
        <h2>Engineering Intern</h2><span class="job-location">Melbourne, Florida</span></a></li>"""
        jobs = server.parse_talentbrew_search(page, "https://careers.l3harris.com/en")
        self.assertEqual(jobs[0]["title"], "Engineering Intern")
        self.assertEqual(jobs[0]["location"], "Melbourne, Florida")


if __name__ == "__main__":
    unittest.main()
