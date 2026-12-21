# JobTrail Demo

Local full-stack application for the JobTrail privacy-first job-search workspace.

## Run locally

Install the one PDF dependency and run the local server:

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python server.py --port 4173 --collect-now
```

Then open `http://127.0.0.1:4173`.

The server collects published jobs from supported ATS and direct-career connectors,
normalizes and scores them, then stores them in `data/jobtrail.db`.
Collection runs on startup and on the persisted schedule configured in the UI.

The local server can also read a LinkedIn profile export and/or CV in PDF,
DOCX, HTML, JSON, CSV, Markdown, or plain text. It extracts profile suggestions
in memory and does not save the uploaded files.

The dedicated profile workspace separates candidate facts ("Who I am") from
search intent ("What I want"). Both persist in SQLite and drive explainable
role-family, skill, domain, seniority, location, employment-type, and exclusion
scoring.

Job experience is extracted separately from the general match score. Explicit
required-year ranges are compared with the profile's relevant-experience years;
preferred experience is informative rather than disqualifying. Entry-level,
new-grad, and internship language is recorded, while ambiguous, missing, and
seniority-only requirements remain in the default review queue. The dashboard
can show confirmed fits, unclear roles, confirmed gaps, or every experience
level. Digest generation excludes only confirmed required-experience gaps.

The matcher also stores a structured qualification assessment. Required and
preferred skills, responsibilities, education, clearance, authorization, and
supporting posting text are kept separate. Relevance, mandatory eligibility,
interest alignment, confidence, and recommendation category are displayed
independently so a high conceptual match cannot hide a confirmed requirement gap.
Scoring weights are persisted and configurable through `POST /api/scoring-weights`.
Recommendation feedback is stored through `POST /api/jobs/{id}/feedback`; only
repeated patterns make a small, capped adjustment.

Each job card also has a **Tailor resume** workflow. It ranks actual work history,
projects, accomplishments, skills, coursework, and certifications against the full
posting; maps requirements to supporting evidence; compares an uploaded resume;
and saves a separate job-specific version. Individual suggestions can be accepted,
edited, regenerated, rejected, or copied. Approved versions can be linked to a
tracked application and exported as DOCX or PDF without overwriting the original.

Profile documents are analyzed locally with Ollama's `qwen2.5:7b` model. The
structured result includes contact details, summary, work history, education,
projects, certifications, languages, accomplishments, authorization, clearance,
skills, and suggested role families. Users review the result before saving it;
raw files and extracted document text are not persisted. If Ollama is stopped,
the importer explicitly reports that it used the simpler rule-based fallback.

`nomic-embed-text` is detected for a later semantic-ranking phase. Qdrant is not
required for document extraction and is not currently configured.

LinkedIn, Glassdoor, and Handshake job-alert messages can be saved as `.eml`
and imported from the profile workspace. JobTrail extracts real job links,
deduplicates them, stores them in SQLite, and scores them without scraping those
platforms. Optional Gmail synchronization uses read-only OAuth; JobTrail never asks
for or stores a mailbox password.

The dashboard contains no sample jobs. Saved, dismissed, and applied states,
the search profile, collection schedule, job listings, source health, collection
runs, and generated morning/evening digest snapshots persist in SQLite.

The scheduler runs only while `server.py` is running. Email delivery is not yet
configured; the morning and evening digest records are generated locally.
