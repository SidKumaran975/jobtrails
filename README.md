# JobTrail

JobTrail is a privacy-first, locally hosted job-search workspace. It collects public
postings from employer career systems, normalizes them into one SQLite catalog, ranks
them against a user-controlled profile, and supports a reviewed application workflow
designed to help a qualified candidate respond within 30 minutes.

The application runs entirely on the user's computer. Candidate data, application
answers, outcomes, and résumé evidence are not sent to a central JobTrail service.

## Highlights

- Collects public jobs from Workday, Greenhouse, Lever, Eightfold, Ashby, Oracle
  Recruiting, SuccessFactors, iCIMS, BrassRing, and direct employer career sites.
- Supports targeted connectors for consulting, banking, defense, technology, AI,
  cybersecurity, and healthcare companies.
- Provides multi-select location and required-experience filters with OR matching.
- Separates hard eligibility constraints from ranked preferences.
- Extracts explicit experience ranges, entry-level indicators, location, seniority,
  employment type, clearance language, and salary information.
- Uses content hashes and canonical URLs to avoid unnecessary processing and merge
  duplicate postings.
- Shows catalog freshness, connector latency, coverage, and error telemetry.
- Generates evidence-grounded, job-specific résumé and application-packet drafts.
- Provides reviewed ATS field mappings for Workday, Greenhouse, Lever, and Eightfold.
- Tracks the funnel from workspace opened through submission, interview, rejection,
  and offer.
- Learns only from explicit preference feedback, with capped soft-ranking changes
  that never override hard requirements.
- Exports a local JSON backup of the profile, answer vault, application history,
  outcomes, and weekly reports.

## Architecture

```mermaid
flowchart LR
    A[Public employer career sites] --> B[Connector layer]
    B --> C[Normalize, hash, and deduplicate]
    C --> D[(Local SQLite catalog)]
    E[Local candidate profile] --> F[Qualification and ranking engine]
    D --> F
    F --> G[Discover dashboard]
    G --> H[30-minute application workspace]
    H --> I[User-reviewed employer submission]
    I --> J[Local funnel and outcome reporting]
```

The backend uses Python and SQLite. The frontend is a responsive HTML, CSS, and
JavaScript dashboard served from the same local process. Connector collection and
digest scheduling run in background threads while the server is active.

## Run locally

Requirements: Python 3.11 or newer and Bash.

```bash
git clone https://github.com/SidKumaran975/jobtrails.git
cd jobtrails
./start.sh
```

Open [http://127.0.0.1:4173/](http://127.0.0.1:4173/).

`start.sh` creates the virtual environment, installs dependencies, initializes SQLite,
and launches the dashboard. Stop it with `Ctrl+C` in the terminal.

### Optional connector configuration

Some employer search services require a search-only browser key. Copy the example and
provide only keys you are authorized to use:

```bash
cp .env.example .env
```

The application works without optional connectors; an unconfigured connector reports
an isolated source error instead of stopping the catalog.

## Test

```bash
demo-site/.venv/bin/python -m unittest discover -s demo-site/tests -p 'test_*.py'
python3 -m py_compile demo-site/server.py
node --check demo-site/dist/app.js
```

The regression suite covers connector normalization, experience extraction,
qualification safeguards, résumé assistance, ATS mappings, content hashing,
deduplication, funnel reporting, backups, and preference learning.

## Privacy and repository boundary

JobTrail is designed so the public repository contains source code and documentation,
not an individual's job search.

Never commit:

- `demo-site/data/` or SQLite/WAL files
- `.env` files, OAuth clients, access tokens, or API keys
- résumés, LinkedIn exports, email files, generated packets, or screenshots containing
  candidate information
- private keys, logs, or local virtual environments

These paths are covered by `.gitignore`. Gmail integration uses read-only OAuth and
stores tokens in the operating-system keychain when available. JobTrail does not store
mailbox passwords, scrape authenticated job boards, or automatically submit external
applications.

## Product boundaries

- Final employer submission always remains a user action.
- Generated résumé text must map to saved candidate evidence.
- Unknown eligibility requirements remain visible for confirmation.
- Feedback can change soft ranking by at most five points and cannot change a failed
  hard requirement.
- The local server binds to `127.0.0.1` by default.

## Documentation

- [30-minute application roadmap](docs/30_MINUTE_APPLICATION_SPRINTS.md)
- [System design](docs/SYSTEM_DESIGN.md)
- [Résumé assistant design](docs/RESUME_ASSISTANT.md)
- [LinkedIn launch-post template](docs/LINKEDIN_POST.md)

## Current status

The six planned product sprints are implemented. The project includes a live local
dashboard, dozens of employer connectors, a persistent catalog, explainable matching,
reviewed application assistance, reliability telemetry, and local outcome reporting.

This is an independent portfolio project and is not affiliated with the employers or
ATS providers referenced by its public connectors.
