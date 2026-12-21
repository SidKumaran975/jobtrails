# Winter Break Recommendation Upgrade

## Baseline (2026-12-19)

The application is a local Python modular monolith. `demo-site/server.py` owns the
HTTP API, SQLite migrations, Greenhouse/Lever/email adapters, normalization,
deduplication, profile import, scheduling, and recommendation logic. The browser
client is static HTML/CSS/JavaScript in `demo-site/dist/`.

Before this change:

- 2,606 jobs were stored; 2,171 were active.
- Active-source contribution was 2,106 Greenhouse and 65 Lever jobs.
- There were 2,497 distinct normalized company/title/location signatures across
  all stored jobs.
- The existing 11 automated tests passed.
- The current saved profile produced no jobs above its configured match threshold.
  A manually labeled production set does not yet exist, so top-10/top-20 precision
  and recall cannot honestly be reported. The new regression fixtures are a start,
  not a substitute for that set.

The main ranking defect was an additive substring score. Generic title/skill hits
could dominate explicit gaps, required and preferred qualifications were not
separated, and eligibility/confidence/interest were not stored independently.

## Implemented phases

### Phase 1 — review and baseline

- Audited schema, ingestion, normalization, profile import, ranking, UI, scheduler,
  and tests.
- Recorded the quantity baseline above.
- Added positive, negative, borderline, missing-information, persistence, and
  transferable-skill regression coverage.

### Phase 2 — professional profile foundation

The backward-compatible SQLite migration adds skill evidence, availability,
compensation, remote preference, and sponsorship fields. Existing education,
employment, projects, certifications, clearance, authorization, interests, role,
seniority, and location fields remain intact. Profile saves continue to rescore
existing jobs without recollecting them. Resume imports still require review and
confirmation before saving.

The UI does not yet expose every new optional field. They are accepted and returned
by the API so the next profile-form iteration does not require another schema change.

### Phase 3 — structured requirements

Each active job now stores a conservative structured extraction with supporting
clauses for required/preferred skills, experience, education, certifications,
clearance, work authorization, responsibilities, employment type, location,
salary, and application URL. Missing facts remain unknown.

### Phase 4 — hybrid matching foundation

- Configurable weighted component scoring uses the requested 25/25/15/15/10/5/5
  defaults.
- Qualification checks use `meets`, `does_not_meet`, and `unknown`.
- Transferable skill groups contribute partial relevance but never prove an exact
  mandatory skill.
- Overall relevance, eligibility, interest alignment, confidence, category, matched
  skills, missing qualifications, and component scores are stored independently.
- The design has an explicit seam for embeddings/LLM reranking, but no network model
  call is enabled yet. This avoids cost and privacy claims before an evaluation set
  exists. Existing local Ollama profile extraction remains available.

### Phase 5 — explanations

Job cards show category and eligibility. The detail dialog shows relevance,
eligibility, interest alignment, confidence, verified skills, unverified mandatory
requirements, preferred gaps, reasons, and the original posting link.

### Phase 6 — feedback

Feedback supports excellent/interested/not interested, qualification and relevance
reasons, application, interview, rejection, and offer outcomes. Learning requires a
pattern to occur at least twice and is capped at five points, so one interaction or
rejection cannot dominate ranking. `POST /api/feedback/reset` clears learned signals.

## Source investigation

Existing Greenhouse and Lever sources remain enabled. Both are based on documented
public job-posting interfaces: [Greenhouse Job Board API](https://docs.greenhouse.io/job-board)
and [Lever Postings API](https://github.com/Lever/postings-api).

Runway integration is intentionally disabled. Runway's current
[Terms of Use](https://www.joinrunway.io/terms) prohibit robots, scrapers, or other
automated means from accessing or collecting job listings and prohibit using the
platform to populate another product or dataset. No authorized public listing API,
export, partnership, or licensed feed was found in the public product/legal pages.
Integration requires written authorization or a licensed feed from Runway.

Ashby's documented `jobPosting.list` endpoint requires `jobsRead` permission and
warns public consumers to request listed-only postings. Add it only with an authorized
credential and `listedOnly=true`: [Ashby API](https://developers.ashbyhq.com/reference/jobpostinglist).
USAJOBS and additional direct-employer adapters remain planned and should follow the
same source interface and attribution rules.

## Validation

- 17 automated tests pass.
- Python and browser JavaScript syntax checks pass.
- A migrated copy of the production SQLite database retained all 2,171 active jobs.
- Full structured rescoring of that copy took 16.525 seconds.
- Result categories on the current profile were: 1,113 ineligible, 902 low match,
  153 stretch opportunities, 2 requiring further review, and 1 strong match.
- Eligibility was separated as 1,113 does not meet, 929 unknown, and 129 meets.

These counts are diagnostic, not a quality claim. The current profile and extracted
requirements must be manually sampled before thresholds are tuned.

## Next phases

1. Label at least 50–100 representative stored jobs with relevance and qualification
   truth, including top-ranked and random samples. Report precision@10, precision@20,
   recall, eligibility accuracy, and inter-rater disagreements.
2. Move source adapters, profile services, extraction, and ranking out of the single
   server module without changing behavior.
3. Add local embeddings behind a cached interface and compare against the same labels.
4. Add LLM reranking only for promising jobs, validate JSON, cache by profile/job hash,
   and treat job text strictly as untrusted input.
5. Expose all profile evidence and scoring-weight controls in the UI.
6. Add canonical-URL and cross-source fingerprint deduplication, retry/backoff,
   per-source unique contribution metrics, and stale-listing reports.
7. Add authorized USAJOBS/Ashby/direct-employer adapters and leave Runway disabled
   until permission exists.

