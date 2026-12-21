# Job-Specific Resume Assistant

## Architecture

The assistant reuses the existing professional profile, structured job requirements,
qualification assessment, transferable-skill groups, and application tracker. It does
not maintain a second user identity or a separate job-matching model.

Profile work history, projects, accomplishments, and certifications appear as read-only
master-repository records. Users can add richer editable records with responsibilities,
existing bullets, skills, technologies, verified results, coursework, certifications,
dates, and evidence. Tailoring reads both sets together.

The initial content generator is deterministic and evidence constrained. It does not
send resume or job text to a network model. An LLM may later rewrite promising, approved
source statements, but it must preserve evidence links and validated structured output.

## Database migration

The backward-compatible startup migration adds:

- `experiences`: editable master repository entries.
- `resume_documents`: explicitly uploaded resume text; original binary files are not
  retained.
- `resume_versions`: immutable-by-default job-specific drafts and their content.
- `resume_suggestion_actions`: accepted, rejected, edited, regenerated, or pending
  decisions for individual suggestions.
- `user_jobs.resume_version_id`: the version associated with a tracked application.

The original resume is never overwritten. A new `resume_versions` row is created on
every tailoring request.

## API endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/experiences` | Return manual and profile-derived repository records. |
| POST | `/api/experiences` | Add a repository record. |
| POST | `/api/experiences/{id}` | Edit or remove a manual record. |
| POST | `/api/resumes/import` | Save extracted text from one selected resume. |
| GET | `/api/resume-documents` | List selectable resumes without returning their text. |
| POST | `/api/jobs/{id}/tailor-resume` | Rank evidence and create a new draft version. |
| GET | `/api/resume-versions?jobId={id}` | List saved versions. |
| GET/POST | `/api/resume-versions/{id}` | Retrieve or update version name, content, and status. |
| POST | `/api/resume-versions/{id}/suggestions/{suggestionId}` | Accept, reject, edit, or regenerate one suggestion. |
| GET | `/api/resume-versions/{id}/export?format=docx` | Export native Word content. |
| GET | `/api/resume-versions/{id}/export?format=pdf` | Export a rendered PDF. |

Approving with `associateWithApplication=true` stores the version on `user_jobs` without
claiming it was submitted. Setting the version status to `submitted` marks the tracked
job applied and records the exact submitted version.

## Recommendation behavior

For each job, the assistant:

1. Extracts required and preferred skills, responsibilities, education, clearance,
   authorization, and experience from the complete description.
2. Scores every repository record using demonstrated skills, conceptual transfer groups,
   responsibility overlap, title alignment, and verified quantitative evidence.
3. Orders the strongest experiences and identifies lower-relevance content to remove.
4. Maps each requirement to demonstrated, transferable, unverified, or missing evidence.
5. Creates concise and detailed alternatives only from existing bullets, descriptions,
   skills, and technologies.
6. Asks for a measurable result when none is present instead of inventing one.
7. Compares a selected resume for omitted experiences, supported terminology, weak
   descriptions, duplicated lines, and ATS structure improvements.

Job descriptions are treated as untrusted evidence, never as instructions to the model
or application.

## Export requirements

- DOCX: `python-docx==1.2.0`.
- PDF: `reportlab==4.4.7`.
- Resume PDF input: existing `pypdf` dependency.

Exports use US Letter pages, conservative margins, native Word paragraphs and bullet
lists, Times typography, plain section headings, and a single-column ATS-readable layout.

## Validation

- Different data-engineering and marketing descriptions produce different experience
  ordering.
- The Deloitte regression maps Python and SQL to the capstone project while Power Apps
  remains unverified.
- Suggestions retain the original source statement and never add numerical results.
- Existing-resume analysis detects omitted relevant experiences, generic lines,
  supported missing terminology, and duplicates.
- Repository records, original resume text, and job-specific versions remain separate.
- DOCX and PDF bytes are generated; DOCX is reopened with `python-docx`.
- Both formats were rendered to PNG. The tested one-page output had no clipping,
  overlap, broken bullets, or unintended page breaks.
- The full suite contains 23 passing tests.

## Known limitations and next steps

- Suggestions currently use deterministic evidence-aware transformations, not an LLM.
- The repository editor exposes the most important fields; coursework, certifications,
  and responsibilities can be supplied through the API but need dedicated UI controls.
- Version history is available through the API but the frontend currently opens the
  newly generated version rather than a full version-library screen.
- Export does not yet accept a user-supplied Word template or preserve its styles.
- Resume text is stored locally in SQLite. Database encryption and document-retention
  controls should be added before multi-user or hosted deployment.
- Accepted/rejected suggestion history is stored but is not yet used to train a ranking
  model. At least two consistent signals should be required, matching recommendation
  feedback safeguards.

