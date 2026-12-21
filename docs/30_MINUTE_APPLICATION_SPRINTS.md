# JobTrail: 30-Minute Qualified Application Plan

## Product objective

A local JobTrail user can move from opening a genuinely qualified job to a truthful,
reviewed, ready-to-submit application in 30 minutes or less. JobTrail prepares and
prefills; the user reviews and performs the final submission.

## Success measures

- Median time from `started` to `submitted`: 30 minutes or less.
- 90th percentile time: 45 minutes or less.
- No unsupported résumé or application claims.
- Every hard requirement is confirmed, rejected, or explicitly marked unknown.
- At least 80% of common screening fields are reusable from the local answer vault.

## Sprint 1 — Application workspace and measurement

**Goal:** Give every qualified job a measurable, persistent path from review to submission.

- [x] Add a persistent application session per job.
- [x] Record workflow stage timestamps and elapsed time.
- [x] Add a 30-minute application workspace and countdown.
- [x] Show strict qualification checks before application preparation.
- [x] Add a local reusable answer vault.
- [x] Generate a grounded starter application packet.
- [x] Use the direct application URL when a connector provides one.
- [x] Add dashboard reporting for median and 90th-percentile completion time.

## Sprint 2 — Résumé quality and application packet

**Goal:** Produce a truthful, ATS-safe, one-page application package that is ready for human review.

- [x] Produce genuinely job-specific, evidence-cited bullet alternatives.
- [x] Add one-page résumé preview and page-count validation.
- [x] Validate ATS structure, repeated bullets, unsupported terminology, and gaps.
- [x] Generate optional cover letter, why-role, why-company, recruiter message,
      and short qualification summary from verified evidence.
- [x] Add a single-click packet export containing résumé and prepared answers.

## Sprint 3 — Qualification reliability

**Goal:** Prevent wasted applications by making hard eligibility decisions explicit and dependable.

- [x] Separate hard constraints from ranked preferences in the scoring model.
- [x] Add user confirmation for unresolved authorization, clearance, education,
      required experience, travel, and location constraints.
- [x] Prevent `qualified` status while a hard constraint is unresolved.
- [x] Add canonical location, seniority, salary, and employment-type classifiers.
- [x] Add regression fixtures for representative entry-level and cleared roles.

## Sprint 4 — Assisted ATS completion

**Goal:** Reduce repetitive form entry while keeping the user in control of every external submission.

- [x] Build reviewed field mappings for Workday.
- [x] Build reviewed field mappings for Greenhouse.
- [x] Build reviewed field mappings for Lever and Eightfold.
- [x] Show a field-by-field preview before filling anything.
- [x] Require the user to review and perform final submission.
- [x] Detect duplicate applications and already-used requisition IDs.

## Sprint 5 — Catalog freshness and reliability

**Goal:** Keep the local catalog fresh, deduplicated, observable, and inexpensive to update.

- [x] Store normalized content hashes and skip unchanged descriptions.
- [x] Merge duplicate jobs across connectors and canonical URLs.
- [x] Penalize stale postings and expose freshness in ranking.
- [x] Add connector coverage, full-description, latency, and error telemetry.
- [x] Fetch full descriptions only for new or changed jobs.

## Sprint 6 — Learning and operating metrics

**Goal:** Improve recommendations from outcomes and show whether JobTrail is saving time and producing interviews.

- [x] Measure funnel conversion: opened, qualified, résumé ready, application
      opened, submitted, interview, rejected, and offer.
- [x] Learn from explicit user feedback without overriding hard constraints.
- [x] Add weekly local reports for time saved and application outcomes.
- [x] Add backup/export of the local profile, answer vault, and application history.

## Definition of done for every sprint item

- Stored locally in SQLite where persistence is required.
- Covered by Python or JavaScript validation and relevant automated tests.
- Tested through the local dashboard at `http://127.0.0.1:4173/`.
- Does not automate final submission or invent candidate information.
- Keeps `./start.sh` working.
