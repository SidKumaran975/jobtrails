# LinkedIn launch-post template

I built **JobTrail**, a privacy-first local job-search workspace designed around one
goal: helping a qualified candidate respond to a relevant posting within 30 minutes.

Instead of sending personal data to a centralized service, JobTrail runs locally. It
collects public jobs from employer career systems such as Workday, Greenhouse, Lever,
Eightfold, Ashby, and Oracle Recruiting, then normalizes and ranks them against a
user-controlled profile.

What I implemented:

- explainable matching with hard eligibility constraints separated from preferences;
- multi-select location and experience filtering;
- content hashing, deduplication, freshness scoring, and connector telemetry;
- evidence-grounded résumé and application-packet assistance;
- reviewed ATS field mappings without automatic submission;
- application funnel, outcome, and time-saved reporting; and
- local backup/export for profile and application history.

One design decision I care about: preference learning is capped and can never override
a failed hard requirement. The user also performs every final employer submission.

Built with Python, SQLite, HTML, CSS, and JavaScript, with automated regression tests
covering connectors, matching, qualification, application workflows, and reliability.

Repository: https://github.com/SidKumaran975/jobtrails

#Python #SQLite #JavaScript #SoftwareEngineering #JobSearch #PrivacyEngineering
