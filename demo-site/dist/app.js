const state = {
  jobs: [],
  sources: [],
  profile: null,
  settings: null,
  metrics: {},
  applicationMetrics: {},
  catalogReliability: {},
  funnelMetrics: {},
  weeklyReport: {},
  learningMetrics: {},
  latestRun: null,
  view: "discover",
  query: "",
  locations: [],
  type: "all",
  experience: "review",
  experienceYears: [],
  highMatchOnly: false,
  clearanceOnly: false,
  relevantOnly: true,
  collecting: false,
  importedProfile: null,
  gmail: null,
  resumeVersion: null,
  resumeJobId: null,
  applicationWorkspace: null,
  applicationJobId: null,
  applicationTimer: null,
  experiences: []
};

let dashboardRequestSequence = 0;
let searchReloadTimer = null;

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  })[char]);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `Request failed: ${response.status}`);
  return payload;
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 3000);
}

function relativeTime(value) {
  if (!value) return "recently";
  const seconds = Math.max(1, Math.round((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
  return `${Math.round(seconds / 86400)}d ago`;
}

function filteredJobs() {
  return state.jobs.filter((job) => {
    const haystack = `${job.title} ${job.company} ${job.location} ${job.description}`.toLowerCase();
    const viewMatch = state.view === "discover" ? job.status !== "dismissed" : job.status === state.view;
    const query = state.query.trim().toLowerCase();
    const queryMatch = !query || (query.length <= 3
      ? new RegExp(`\\b${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(haystack)
      : haystack.includes(query));
    const jobLocation = job.location.toLowerCase();
    const washingtonDcMatch = /washington,?\s*d\.?c\.?|district of columbia|\bdc metro\b/.test(jobLocation);
    const virginiaMatch = ((/\bvirginia\b/.test(jobLocation) && !/\bwest virginia\b/.test(jobLocation))
      || /\bva\b|\barlington\b|\balexandria\b|\bmclean\b|\breston\b|\bherndon\b|\bfairfax\b|\btysons\b|\bfalls church\b/.test(jobLocation));
    const locationMatches = {
      remote: job.workplace.toLowerCase() === "remote",
      "new-york": jobLocation.includes("new york"),
      "washington-dc": washingtonDcMatch,
      virginia: virginiaMatch,
      boston: jobLocation.includes("boston")
    };
    const locationMatch = state.locations.length === 0
      || state.locations.some((location) => locationMatches[location]);
    const typeMatch = state.type === "all"
      || job.type.toLowerCase().replace(/\s+/g, "-").startsWith(state.type);
    const requiredYears = job.experience.requiredMin;
    const experienceYearsMatches = {
      "early-career": job.experience.entryLevel || job.experience.internship,
      unknown: requiredYears == null,
      "0-1": requiredYears != null && requiredYears >= 0 && requiredYears < 2,
      "2-3": requiredYears != null && requiredYears >= 2 && requiredYears <= 3,
      "4-5": requiredYears != null && requiredYears >= 4 && requiredYears <= 5,
      "6-plus": requiredYears != null && requiredYears >= 6
    };
    const experienceYearsMatch = state.experienceYears.length === 0
      || state.experienceYears.some((range) => experienceYearsMatches[range]);
    const scoreMatch = !state.highMatchOnly || job.score >= state.profile.minimumScore;
    const clearanceMatch = !state.clearanceOnly || job.clearanceMentioned;
    const relevanceMatch = !state.relevantOnly || job.roleRelevant;
    return viewMatch && queryMatch && locationMatch && typeMatch && experienceYearsMatch && scoreMatch && clearanceMatch && relevanceMatch;
  }).sort((a, b) => b.score - a.score);
}

function selectedFilterValues(filterId) {
  return $$(`#${filterId} input[type="checkbox"]:checked`).map((input) => input.value);
}

function updateMultiFilterSummary(filterId, emptyLabel) {
  const filter = $(`#${filterId}`);
  const selected = [...filter.querySelectorAll('input[type="checkbox"]:checked')];
  const summary = filter.querySelector("[data-filter-summary]");
  if (!selected.length) {
    summary.textContent = emptyLabel;
  } else if (selected.length <= 2) {
    summary.textContent = selected.map((input) => input.dataset.shortLabel).join(" or ");
  } else {
    summary.textContent = `${selected.length} selected`;
  }
}

function renderJobs() {
  const result = filteredJobs();
  $("#result-count").textContent = `${result.length} ${result.length === 1 ? "live role" : "live roles"} · ranked from SQLite`;
  if (!result.length) {
    const hint = state.highMatchOnly
      ? `No jobs in this selection reach your ${state.profile.minimumScore}+ match threshold. Turn off “${state.profile.minimumScore}+ only” to review lower-scoring opportunities.`
      : state.collecting ? "The live collection is still running." : "Try clearing one or more filters.";
    $("#job-list").innerHTML = `<div class="empty-state"><strong>No stored jobs match these filters.</strong><br>${escapeHTML(hint)}</div>`;
    return;
  }
  $("#job-list").innerHTML = result.map((job) => `
    <article class="job-card" data-id="${job.id}">
      <div class="company-logo">${escapeHTML(job.company.slice(0, 1))}</div>
      <div class="job-main">
        <div class="job-title-row">
          <button class="job-title" data-open="${job.id}">${escapeHTML(job.title)}</button>
          ${relativeTime(job.firstSeenAt).includes("h ago") || relativeTime(job.firstSeenAt).includes("m ago") ? '<span class="new-badge">NEW</span>' : ''}
        </div>
        <div class="job-company">${escapeHTML(job.company)} · ${escapeHTML(job.location || "Location not listed")}</div>
        <div class="job-meta"><span>${escapeHTML(job.category)}</span><span>Eligibility: ${escapeHTML(job.eligibility.replaceAll("_", " "))}</span><span>${escapeHTML(job.workplace)}</span><span>${escapeHTML(job.type)}</span>${job.applicationOutcome ? `<span class="outcome-badge">${escapeHTML(job.applicationOutcome)}</span>` : ""}${job.clearanceMentioned ? '<span class="clearance-badge">Clearance mentioned</span>' : ''}${job.salary ? `<span>${escapeHTML(job.salary)}</span>` : ""}<span class="experience-${escapeHTML(job.experience.fit)}">${escapeHTML(job.experience.summary)}</span></div>
        <div class="job-footer">
          <span class="job-source">${escapeHTML(({greenhouse: "Greenhouse", greenhouse_targeted: "Greenhouse", lever: "Lever", workday: "Workday", successfactors: "Direct career site", ibm: "IBM Careers", dejobs: "Direct career site", kpmg: "KPMG Careers", brassring: "BrassRing", amazon: "Amazon Jobs", eightfold: "Direct career site", apple: "Apple Careers", googlecareers: "Google Careers", peraton: "Peraton Careers", talentbrew: "Direct career site", ashby_targeted: "Ashby", email: "Email alert"})[job.provider] || job.source)} · ${escapeHTML(job.freshness.replaceAll("_", " "))}${job.stalePenalty ? ` · -${job.stalePenalty} freshness` : ""} · verified ${escapeHTML(relativeTime(job.lastSeenAt || job.firstSeenAt))}</span>
          <div class="job-actions">
            <button class="small-action application-start" data-application="${job.id}">Start application</button>
            <button class="small-action" data-tailor="${job.id}">Tailor résumé</button>
            <button class="small-action ${job.status === "saved" ? "saved" : ""}" data-save="${job.id}">${job.status === "saved" ? "♥ Saved" : "♡ Save"}</button>
            <button class="small-action" data-dismiss="${job.id}">Dismiss</button>
          </div>
        </div>
      </div>
      <div class="match-score"><div class="match-ring" style="--score:${job.score}"><strong>${job.score}%</strong></div><span>Match</span></div>
    </article>`).join("");
}

function renderMetrics() {
  const metrics = state.metrics;
  $("#metric-new").textContent = metrics.new_today || 0;
  $("#metric-saved").textContent = metrics.saved || 0;
  $("#metric-applied").textContent = metrics.applied || 0;
  $("#metric-sources").textContent = state.sources.filter((source) => source.enabled).length;
  $("#new-count").textContent = metrics.matches || 0;
  $("#saved-count").textContent = metrics.saved || 0;
  $("#applied-count").textContent = metrics.applied || 0;
  const topScore = state.jobs[0]?.score;
  $("#top-score").textContent = topScore ?? "—";
  $("#hero-title").textContent = `${metrics.matches || 0} live matches in your database`;
  const liveSources = state.sources.filter((source) => source.provider !== "email").length;
  $("#hero-description").textContent = `${metrics.active || 0} active listings from ${liveSources} ATS and direct-career sources plus your local email-alert inbox. No sample jobs are used.`;
  const application = state.applicationMetrics || {};
  $("#application-goal-status").textContent = application.completed
    ? `${application.completedWithin30}/${application.completed} under 30m` : "No completions yet";
  $("#application-metrics").innerHTML = [
    [application.active || 0, "Active"],
    [application.completed || 0, "Submitted"],
    [application.medianMinutes == null ? "—" : `${application.medianMinutes}m`, "Median"],
    [application.p90Minutes == null ? "—" : `${application.p90Minutes}m`, "P90"]
  ].map(([value, label]) => `<div><strong>${escapeHTML(value)}</strong><span>${escapeHTML(label)}</span></div>`).join("");
}

function renderSources() {
  const healthy = state.sources.filter((source) => source.last_status === "healthy").length;
  const reliability = state.catalogReliability || {};
  $("#source-health-label").textContent = `${healthy}/${state.sources.length} healthy`;
  $("#catalog-reliability").textContent = `${reliability.unique_active || 0} unique · ${reliability.duplicates_merged || 0} duplicates merged · ${reliability.with_description || 0} full descriptions`;
  $("#source-list").innerHTML = state.sources.map((source) => `
    <div class="source-row">
      <span class="source-logo ${escapeHTML(source.provider)}">${source.provider === "greenhouse" || source.provider === "greenhouse_targeted" ? "G" : source.provider === "lever" ? "L" : source.name.slice(0, 1).toUpperCase()}</span>
      <div><strong>${escapeHTML(source.name)}</strong><small>${source.job_count} jobs · ${escapeHTML(source.last_status)} · ${source.last_duration_ms || 0}ms</small><small>${source.last_descriptions_fetched || 0} descriptions fetched · ${source.last_descriptions_skipped || 0} unchanged skipped</small></div>
      <label class="source-toggle" title="${source.enabled ? "Disable" : "Enable"} ${escapeHTML(source.name)} collection">
        <input type="checkbox" data-source-id="${source.id}" ${source.enabled ? "checked" : ""}>
        <span></span>
      </label>
    </div>`).join("");
}

function renderOperations() {
  const weekly = state.weeklyReport || {};
  $("#weekly-report").innerHTML = [
    [weekly.started || 0, "Started"], [weekly.submitted || 0, "Submitted"],
    [weekly.interviews || 0, "Interviews"], [weekly.rejected || 0, "Rejected"], [weekly.offers || 0, "Offers"],
    [weekly.estimatedMinutesSaved || 0, "Minutes saved"],
    [weekly.averageApplicationMinutes == null ? "—" : `${weekly.averageApplicationMinutes}m`, "Average"]
  ].map(([value, label]) => `<div><strong>${escapeHTML(value)}</strong><span>${escapeHTML(label)}</span></div>`).join("");
  const funnel = state.funnelMetrics || {};
  const stages = [["opened", "Workspace"], ["qualified", "Qualified"], ["resume_ready", "Résumé"],
    ["application_opened", "Employer site"], ["submitted", "Submitted"], ["interview", "Interview"],
    ["rejected", "Rejected"], ["offer", "Offer"]];
  const maximum = Math.max(1, funnel.opened || 0);
  $("#funnel-report").innerHTML = stages.map(([key, label]) => `<div class="funnel-row"><span>${escapeHTML(label)}</span><i><b style="width:${Math.min(100, Math.round(((funnel[key] || 0) / maximum) * 100))}%"></b></i><strong>${funnel[key] || 0}</strong></div>`).join("");
  const learning = state.learningMetrics || {};
  $("#learning-status").textContent = `${learning.feedbackCount || 0} feedback · ±${learning.maxAdjustment || 5} max`;
}

function renderProfile() {
  const profile = state.profile;
  const firstName = profile.fullName?.trim().split(/\s+/)[0];
  $("#page-title").textContent = firstName && firstName !== "JobTrail" ? `Good morning, ${firstName}` : "Good morning";
  $(".profile-role").textContent = profile.targetRole.replace(/^Entry-level\s+/i, "");
  $(".tag-list").innerHTML = ["Full-time", ...profile.location.split(/\s+or\s+/i).slice(0, 2)].map((item) => `<span>${escapeHTML(item)}</span>`).join("");
  const skills = profile.skills.slice(0, 3).map((skill) => `<span>${escapeHTML(skill)}</span>`);
  if (profile.skills.length > 3) skills.push(`<span>+${profile.skills.length - 3}</span>`);
  $(".skill-row").innerHTML = skills.join("");
  $("#profile-role-input").value = profile.targetRole;
  $("#profile-titles-input").value = (profile.roleTitles.length ? profile.roleTitles : [profile.targetRole]).join(", ");
  const keywordOptions = [...document.querySelectorAll(".preference-chip-grid input")];
  const suggestedKeywords = new Set(keywordOptions.map((input) => input.value.toLowerCase()));
  keywordOptions.forEach((input) => {
    input.checked = profile.desiredKeywords.some((keyword) => keyword.toLowerCase() === input.value.toLowerCase());
  });
  const customKeywords = profile.desiredKeywords.filter((keyword) => !suggestedKeywords.has(keyword.toLowerCase())).join(", ");
  $("#profile-keywords-input").value = customKeywords;
  $("#profile-location-input").value = profile.location;
  $("#profile-skills-input").value = profile.skills.join(", ");
  $("#profile-score-input").value = String(profile.minimumScore);
  $("#match-filter").textContent = `${profile.minimumScore}+ only`;
  $("#identity-name").value = profile.fullName || "";
  $("#identity-headline").value = profile.headline || "";
  $("#identity-email").value = profile.email || "";
  $("#identity-phone").value = profile.phone || "";
  $("#identity-experience").value = profile.experienceYears ?? 0;
  $("#identity-education").value = profile.education || "";
  $("#identity-skills").value = profile.skills.join(", ");
  $("#identity-certifications").value = profile.certifications.join(", ");
  $("#identity-summary").value = profile.professionalSummary || "";
  $("#identity-authorization").value = profile.workAuthorization || "";
  $("#identity-clearance").value = profile.securityClearance || "";
  $("#identity-languages").value = profile.languages.join(", ");
  $("#identity-links").value = profile.links.join(", ");
  $("#intent-name").value = profile.targetRole;
  $("#intent-titles").value = (profile.roleTitles.length ? profile.roleTitles : [profile.targetRole]).join(", ");
  $("#intent-location").value = profile.location;
  $("#intent-seniority").value = profile.seniority;
  $("#intent-employment").value = profile.employmentTypes.join(", ");
  $("#intent-industries").value = profile.industries.join(", ");
  $("#intent-keywords").value = customKeywords;
  $("#intent-excluded").value = profile.excludedKeywords.join(", ");
  $("#intent-score").value = String(profile.minimumScore);
  $(".profile-mini strong").textContent = profile.fullName || "Local profile";
  $(".profile-mini .avatar").textContent = (profile.fullName || "JobTrail User")
    .split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  $(".profile-mini span").textContent = profile.seniority || "Job search";
  renderRichProfile(profile);
}

function entryHTML(primary, secondary, detail) {
  return `<div class="profile-entry"><strong>${escapeHTML(primary || "Untitled entry")}</strong>${secondary ? `<span>${escapeHTML(secondary)}</span>` : ""}${detail ? `<small>${escapeHTML(detail)}</small>` : ""}</div>`;
}

function renderEntryList(selector, countSelector, entries, formatter, emptyText) {
  $(countSelector).textContent = entries.length;
  $(selector).innerHTML = entries.length ? entries.map(formatter).join("") : `<div class="profile-entry-empty">${escapeHTML(emptyText)}</div>`;
}

function renderRichProfile(profile) {
  renderEntryList("#experience-list", "#experience-count", profile.workExperience, (item) => entryHTML(
    item.title, [item.company, item.location].filter(Boolean).join(" · "),
    [item.startDate && item.endDate ? `${item.startDate}–${item.endDate}` : item.startDate || item.endDate, ...(item.bullets || []).slice(0, 2)].filter(Boolean).join(" · ")
  ), "Upload a CV or LinkedIn PDF to extract your work history.");
  renderEntryList("#education-list", "#education-count", profile.educationEntries, (item) => entryHTML(
    item.degree || item.field, item.institution, [item.field, item.startDate && item.endDate ? `${item.startDate}–${item.endDate}` : "", item.details].filter(Boolean).join(" · ")
  ), "Education entries will appear here after local analysis.");
  renderEntryList("#projects-list", "#projects-count", profile.projects, (item) => entryHTML(
    item.name, (item.technologies || []).join(", "), item.description
  ), "Projects and their technologies will appear here.");
  renderEntryList("#accomplishments-list", "#accomplishments-count", profile.accomplishments, (item) => entryHTML(item, "", ""), "Awards, measurable results, and leadership evidence will appear here.");
  if (profile.aiModel) {
    $("#ai-profile-status").textContent = `Last analyzed locally with ${profile.aiModel}${profile.aiAnalyzedAt ? ` · ${relativeTime(profile.aiAnalyzedAt)}` : ""}`;
    $("#ai-profile-status").classList.remove("offline");
  }
}

async function loadAIStatus() {
  try {
    const status = await api("/api/ai/status");
    const element = $("#ai-profile-status");
    if (state.profile?.aiModel) return;
    element.textContent = status.available
      ? `${status.model} is ready locally · documents never leave this laptop`
      : `${status.model} is not available · imports will use basic extraction`;
    element.classList.toggle("offline", !status.available);
  } catch (_) {
    $("#ai-profile-status").textContent = "Local AI status unavailable";
    $("#ai-profile-status").classList.add("offline");
  }
}

function renderGmailStatus(status) {
  state.gmail = status;
  $("#gmail-query").value = status.searchQuery;
  $("#gmail-interval").value = String(status.intervalMinutes);
  $("#gmail-enabled").checked = status.enabled;
  $("#gmail-badge").textContent = status.connected ? "Connected" : status.credentialsConfigured ? "Ready to connect" : "Setup needed";
  $("#gmail-badge").classList.toggle("connected", status.connected);
  $("#gmail-account").textContent = status.connected
    ? status.connectedEmail
    : status.credentialsConfigured ? "Google connection file added" : "Not connected";
  $("#gmail-setup").hidden = status.credentialsConfigured;
  $("#gmail-connect").hidden = status.connected;
  $("#gmail-sync").disabled = !status.connected;
  $("#gmail-save").disabled = !status.connected;
  $("#gmail-help").textContent = status.connected
    ? "Read-only access is active. JobTrail searches matching alerts, then stores and scores their job links locally."
    : "Add a Desktop app OAuth JSON file, then approve read-only Gmail access once in Google.";
  $("#gmail-stats").innerHTML = [
    `${status.processedMessages} emails processed`,
    `${status.importedJobs} job links found`,
    status.lastSyncAt ? `Last sync ${relativeTime(status.lastSyncAt)}` : "Not synced yet",
    status.enabled ? `Every ${status.intervalMinutes} min` : "Automatic sync off"
  ].map((item) => `<span>${escapeHTML(item)}</span>`).join("");
  $("#gmail-status").textContent = status.dependencyError || status.lastError || "";
}

async function loadGmailStatus() {
  try {
    renderGmailStatus(await api("/api/gmail/status"));
  } catch (error) {
    $("#gmail-status").textContent = error.message;
  }
}

function renderSchedule() {
  const settings = state.settings;
  $("#schedule-enabled").checked = settings.enabled;
  $("#collection-interval").value = String(settings.intervalMinutes);
  $("#morning-time").value = settings.morningTime;
  $("#evening-time").value = settings.eveningTime;
  $("#schedule-timezone").value = settings.timezone;
  $(".digest-time").innerHTML = escapeHTML(settings.nextDigest.display).replace(" AM", " <span>AM</span>").replace(" PM", " <span>PM</span>");
  $(".next-digest p").textContent = `${settings.nextDigest.period === "morning" ? "Morning" : "Evening"} report · ${settings.timezone}`;
  const lastSync = settings.lastRunAt ? `Sources synced ${relativeTime(settings.lastRunAt)}` : "Waiting for first live sync";
  $(".sync-status").innerHTML = `<span class="pulse"></span> ${escapeHTML(lastSync)}`;
}

function renderAll() {
  renderMetrics();
  renderSources();
  renderOperations();
  renderProfile();
  renderSchedule();
  renderJobs();
  const button = $("#collect-button");
  button.disabled = state.collecting;
  button.textContent = state.collecting ? "Collecting live jobs…" : "↻ Collect new jobs";
}

async function loadDashboard({quiet = false} = {}) {
  const requestSequence = ++dashboardRequestSequence;
  try {
    const params = new URLSearchParams({experience: state.experience});
    state.locations.forEach((location) => params.append("location", location));
    state.experienceYears.forEach((range) => params.append("experienceYears", range));
    if (state.clearanceOnly) params.set("clearance", "true");
    if (state.relevantOnly) params.set("relevant", "true");
    if (state.query.trim()) params.set("search", state.query.trim());
    const data = await api(`/api/dashboard?${params.toString()}`);
    if (requestSequence !== dashboardRequestSequence) return data;
    Object.assign(state, {
      jobs: data.jobs,
      sources: data.sources,
      profile: data.profile,
      settings: data.settings,
      metrics: data.metrics,
      applicationMetrics: data.applicationMetrics,
      catalogReliability: data.catalogReliability,
      funnelMetrics: data.funnelMetrics,
      weeklyReport: data.weeklyReport,
      learningMetrics: data.learningMetrics,
      latestRun: data.latestRun,
      collecting: data.collecting
    });
    renderAll();
    return data;
  } catch (error) {
    if (!quiet) showToast(error.message);
    throw error;
  }
}

function openJob(id) {
  const job = state.jobs.find((item) => item.id === Number(id));
  if (!job) return;
  $("#detail-content").innerHTML = `
    <div class="detail-head"><div class="company-logo">${escapeHTML(job.company.slice(0, 1))}</div><div><h2>${escapeHTML(job.title)}</h2><p>${escapeHTML(job.company)} · ${escapeHTML(job.location)}</p></div></div>
    <div class="detail-meta"><span>${job.score}% overall match</span><span>${job.professionalRelevance}% professional relevance</span><span>${escapeHTML(job.category)}</span><span>Eligibility: ${escapeHTML(job.eligibility.replaceAll("_", " "))}</span><span>Interest: ${job.interestAlignment}%</span><span>Confidence: ${job.confidence}%</span>${job.applicationOutcome ? `<span class="outcome-badge">Latest outcome: ${escapeHTML(job.applicationOutcome)}</span>` : ""}</div>
    <div class="experience-detail experience-${escapeHTML(job.experience.fit)}"><strong>Experience check</strong><span>${escapeHTML(job.experience.summary)}</span><small>${job.experience.fit === "below" ? "The posting states more required experience than your profile currently shows." : job.experience.fit === "meets" ? "Your profile meets the explicit required years." : "Kept for review because the requirement is preferred, inferred, ambiguous, or missing."}</small></div>
    <div class="why-match"><h3>Why this matches you</h3><ul>${job.reasons.map((reason) => `<li>${escapeHTML(reason)}</li>`).join("")}</ul></div>
    <div class="why-match"><h3>Qualification details</h3>
      <p><strong>Matched skills:</strong> ${escapeHTML((job.assessment.matchedSkills || []).join(", ") || "None verified")}</p>
      <p><strong>Missing or unverified required:</strong> ${escapeHTML((job.assessment.missingRequired || []).join(", ") || "None identified")}</p>
      <p><strong>Missing preferred:</strong> ${escapeHTML((job.assessment.missingPreferred || []).join(", ") || "None identified")}</p>
    </div>
    <div class="why-match"><h3>Hard constraints</h3><ul>${(job.assessment.hardConstraints || job.assessment.qualificationChecks || []).map((item) => `<li>${escapeHTML(item.requirement)} — ${escapeHTML(item.state.replaceAll("_", " "))}</li>`).join("") || "<li>No explicit hard constraints extracted.</li>"}</ul></div>
    <div class="why-match"><h3>Ranked preferences</h3><ul>${(job.assessment.preferenceChecks || []).map((item) => `<li>${escapeHTML(item.requirement)} — ${escapeHTML(item.state.replaceAll("_", " "))}</li>`).join("") || "<li>Preferences will appear after the next rescore.</li>"}</ul></div>
    <p class="detail-description">${escapeHTML(job.description.slice(0, 1800))}${job.description.length > 1800 ? "…" : ""}</p>
    <div class="detail-actions"><a class="primary-button action-link" href="${escapeHTML(job.applyUrl || job.url)}" target="_blank" rel="noopener">Open application</a><a class="secondary-button action-link" href="${escapeHTML(job.url)}" target="_blank" rel="noopener">View posting</a><button class="secondary-button" data-application="${job.id}">30-minute workspace</button><button class="secondary-button" data-tailor="${job.id}">Tailor résumé</button><button class="secondary-button" data-apply="${job.id}">Mark as applied</button>
      <select data-feedback="${job.id}" aria-label="Recommendation feedback"><option value="">Improve recommendations…</option><option value="excellent_match">Excellent match</option><option value="interested">Interested</option><option value="not_interested">Not interested</option><option value="underqualified">Underqualified</option><option value="overqualified">Overqualified</option><option value="irrelevant_industry">Irrelevant industry</option><option value="irrelevant_responsibilities">Irrelevant responsibilities</option></select>
      <select data-outcome="${job.id}" aria-label="Application outcome"><option value="">Record application outcome…</option><option value="interview">Interview received</option><option value="rejected">Rejected</option><option value="offer">Offer received</option></select>
    </div>`;
  $("#detail-dialog").showModal();
}

async function openResumeAssistant(id) {
  const job = state.jobs.find((item) => item.id === Number(id));
  if (!job) return;
  state.resumeJobId = job.id;
  state.resumeVersion = null;
  $("#resume-dialog-title").textContent = `Tailor for ${job.title}`;
  $("#resume-start-view").hidden = false;
  $("#resume-review-view").hidden = true;
  $("#resume-error").textContent = "";
  $("#tailor-resume-file").value = "";
  $("#tailor-resume-file-name").textContent = "Choose file";
  try {
    const documents = await api("/api/resume-documents");
    $("#resume-document-select").innerHTML = '<option value="">No existing résumé</option>' + documents.documents.map(
      (item) => `<option value="${item.id}">${escapeHTML(item.name)}</option>`
    ).join("");
  } catch (error) { $("#resume-error").textContent = error.message; }
  $("#resume-dialog").showModal();
}

const applicationStages = ["qualification", "resume", "answers", "apply", "submitted"];

function applicationTime(seconds) {
  const remaining = Math.max(0, 1800 - seconds);
  return `${String(Math.floor(remaining / 60)).padStart(2, "0")}:${String(remaining % 60).padStart(2, "0")}`;
}

function renderApplicationWorkspace(workspace) {
  state.applicationWorkspace = workspace;
  const session = workspace.session;
  const stage = session?.stage || "qualification";
  const stageIndex = applicationStages.indexOf(stage);
  $("#application-title").textContent = `${workspace.job.title} · ${workspace.job.company}`;
  $("#application-progress").innerHTML = applicationStages.map((item, index) =>
    `<span class="application-step ${index < stageIndex ? "complete" : index === stageIndex ? "active" : ""}">${index + 1}. ${item}</span>`
  ).join("");

  const qualification = session?.qualification?.checks?.length ? session.qualification : workspace.qualification;
  $("#application-qualification").innerHTML = `${workspace.duplicateApplication?.isDuplicate ? `<div class="duplicate-warning"><strong>Possible duplicate application</strong><br>This requisition was marked submitted ${escapeHTML(relativeTime(workspace.duplicateApplication.submittedAt))}. Matching job ID: ${escapeHTML(workspace.duplicateApplication.matchingJobId)}.</div>` : ""}<h3>Qualification gate</h3>
    <span class="qualification-status ${escapeHTML(qualification.status)}">${escapeHTML(qualification.status.replaceAll("_", " "))}</span>
    <div class="qualification-checks">${qualification.checks.length ? qualification.checks.map((item) => `
      <div class="qualification-check"><div><strong>${escapeHTML(item.requirement)}</strong><small>${escapeHTML(item.category || "requirement")}${item.evidence ? ` · ${escapeHTML(item.evidence)}` : ""}</small></div>
      <span class="requirement-state ${escapeHTML(item.state)}">${escapeHTML(item.state.replaceAll("_", " "))}</span>
      ${item.state === "unknown" ? `<div class="qualification-decisions"><button class="small-action" data-qualification-key="${escapeHTML(item.key)}" data-qualification-decision="confirmed">I meet this</button><button class="small-action" data-qualification-key="${escapeHTML(item.key)}" data-qualification-decision="not_met">I don't</button></div>` : item.decision && item.decision !== "unknown" ? `<button class="small-action" data-qualification-key="${escapeHTML(item.key)}" data-qualification-decision="unknown">Reset</button>` : ""}</div>`).join("") : '<p>No explicit hard requirements were extracted. Review the original posting before continuing.</p>'}</div>
    <h3 class="preference-heading">Ranked preferences</h3><div class="preference-checks">${(qualification.preferences || []).map((item) => `<div><strong>${escapeHTML(item.requirement)}</strong><span class="requirement-state ${escapeHTML(item.state)}">${escapeHTML(item.state.replaceAll("_", " "))}</span><small>Job: ${escapeHTML(JSON.stringify(item.jobValue))} · You: ${escapeHTML(JSON.stringify(item.profileValue))}</small></div>`).join("")}</div>`;

  $("#application-resume").innerHTML = `<h3>Job-specific résumé</h3><p>${workspace.latestResume
    ? `Latest version: <strong>${escapeHTML(workspace.latestResume.name)}</strong> · ${escapeHTML(workspace.latestResume.status)}`
    : "No job-specific résumé has been created yet."}</p>`;

  $("#application-answers").innerHTML = `<h3>Local application-answer vault</h3><p>Saved once on this computer and reused for future applications.</p>
    <div class="answer-vault-grid">${workspace.answerFields.map((field) => `<label class="field-label">${escapeHTML(field.label)}
      <input data-answer-key="${escapeHTML(field.key)}" value="${escapeHTML(workspace.answers[field.key] || "")}"></label>`).join("")}</div>`;

  const ats = workspace.atsAssistance;
  $("#application-ats").innerHTML = `<div class="ats-heading"><h3>Reviewed ATS field mapping</h3><span class="ats-provider">${escapeHTML(ats.providerLabel)}</span></div>
    <p>${escapeHTML(ats.notice)}</p>
    ${ats.missingRequired.length ? `<div class="ats-warning"><strong>Missing required profile fields:</strong> ${escapeHTML(ats.missingRequired.join(", "))}</div>` : ""}
    ${ats.reviewComplete ? '<div class="ats-complete">All populated ATS fields have been reviewed. The employer application can now be opened.</div>' : ""}
    <div class="ats-fields">${ats.fields.map((field) => `<div class="ats-field ${field.status}">
      <input type="checkbox" data-ats-review="${escapeHTML(field.key)}" ${field.reviewed ? "checked" : ""} ${field.value ? "" : "disabled"} aria-label="Review ${escapeHTML(field.label)}">
      <div><strong>${escapeHTML(field.label)}${field.required ? " *" : ""}${field.sensitive ? " · sensitive" : ""}</strong><small>${escapeHTML(field.targetField)}</small><code>${escapeHTML(field.value || "Missing")}</code></div>
      ${field.value ? `<button class="small-action" data-copy-ats="${escapeHTML(field.key)}">Copy</button>` : ""}</div>`).join("")}</div>
    <div class="ats-review-actions"><button class="secondary-button" data-review-ats>Mark selected fields reviewed</button></div>`;

  const packet = session?.packet || {};
  $("#application-packet").innerHTML = Object.keys(packet).length ? `<h3>Prepared application packet</h3><div class="packet-grid">
    ${[["Why this role", packet.whyRole], ["Why this company", packet.whyCompany], ["Qualification summary", packet.qualificationSummary], ["Recruiter message", packet.recruiterMessage], ["Cover letter", packet.coverLetter]].map(([label, value]) =>
      `<label class="packet-item"><strong>${label}</strong><textarea>${escapeHTML(value || "")}</textarea></label>`).join("")}</div>
    <p>Review every response before using it. JobTrail does not submit applications automatically.</p>
    <a class="primary-button action-link" href="/api/application-workspace/${workspace.job.id}/export">Download complete packet</a>` : "";

  $("#application-actions").innerHTML = `
    ${stage === "qualification" ? '<button class="primary-button" data-application-stage="resume">Confirm qualifications</button>' : ""}
    ${stageIndex >= 1 ? '<button class="secondary-button" data-workspace-tailor>Tailor résumé</button>' : ""}
    ${stage === "resume" && workspace.latestResume?.status === "approved" ? '<button class="primary-button" data-application-stage="answers">Résumé is ready</button>' : ""}
    ${stageIndex >= 2 ? '<button class="secondary-button" data-save-answers>Save answers</button><button class="secondary-button" data-generate-packet>Generate packet</button>' : ""}
    ${stageIndex >= 3 && ats.reviewComplete ? `<a class="primary-button action-link" data-open-application href="${escapeHTML(workspace.job.applyUrl)}" target="_blank" rel="noopener">Open application</a><button class="secondary-button" data-application-stage="submitted">Mark submitted</button>` : stageIndex >= 3 ? '<button class="primary-button" disabled>Review ATS fields to continue</button>' : ""}`;

  clearInterval(state.applicationTimer);
  const startedAt = new Date(session.startedAt).getTime();
  const updateTimer = () => {
    const elapsed = session.submittedAt ? session.elapsedSeconds : Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    $("#application-timer").textContent = applicationTime(elapsed);
  };
  updateTimer();
  if (!session.submittedAt) state.applicationTimer = setInterval(updateTimer, 1000);
}

async function openApplicationWorkspace(id) {
  state.applicationJobId = Number(id);
  const workspace = await api(`/api/application-workspace/${id}`, {method: "POST", body: JSON.stringify({action: "start"})});
  renderApplicationWorkspace(workspace);
  $("#application-dialog").showModal();
}

async function refreshApplicationWorkspace() {
  const workspace = await api(`/api/application-workspace/${state.applicationJobId}`);
  renderApplicationWorkspace(workspace);
}

function analysisList(label, values) {
  if (!values?.length) return "";
  return `<div class="resume-recommendation"><strong>${escapeHTML(label)}</strong><span>${values.map(escapeHTML).join(" · ")}</span></div>`;
}

function renderResumeVersion(version) {
  state.resumeVersion = version;
  $("#resume-start-view").hidden = true;
  $("#resume-review-view").hidden = false;
  $("#resume-version-status").textContent = `${version.name} · ${version.status}`;
  $("#export-resume-docx").href = `/api/resume-versions/${version.id}/export?format=docx`;
  $("#export-resume-pdf").href = `/api/resume-versions/${version.id}/export?format=pdf`;
  const content = version.content;
  $("#resume-gaps").innerHTML = `<strong>Qualification gaps:</strong> ${escapeHTML(content.qualificationGaps?.join(", ") || "No explicit gaps identified")}`;
  const validation = version.validation || content.validation || {};
  const pageCount = validation.actualPdfPages ?? validation.estimatedPages ?? "—";
  $("#resume-validation").innerHTML = `<h3>One-page and ATS validation</h3><div class="validation-summary">
    <span class="${validation.onePageReady ? "" : "warning"}">${escapeHTML(pageCount)} ${Number(pageCount) === 1 ? "page" : "pages"}</span>
    <span>${escapeHTML(validation.wordCount ?? "—")} words</span>
    <span class="${validation.status === "ready" ? "" : "warning"}">${escapeHTML((validation.status || "needs review").replaceAll("_", " "))}</span>
    <span>${escapeHTML((validation.standardHeadings || []).length)} standard sections</span></div>
    ${(validation.issues || []).length ? `<ul class="validation-issues">${validation.issues.map((issue) => `<li>${escapeHTML(issue)}</li>`).join("")}</ul>` : '<p>No ATS or one-page blockers detected.</p>'}`;
  const previewBullets = version.suggestions.filter((item) => item.kind === "bullet" && item.action !== "rejected").slice(0, 8);
  $("#resume-page-preview").innerHTML = `<h3>${escapeHTML(state.profile.fullName || "Resume")}</h3>
    <p style="text-align:center">${escapeHTML([state.profile.email, state.profile.phone].filter(Boolean).join(" · "))}</p>
    ${content.professionalSummary ? `<h4>Professional Summary</h4><p>${escapeHTML(content.professionalSummary)}</p>` : ""}
    <h4>Selected Experience</h4><ul>${previewBullets.map((item) => `<li>${escapeHTML(item.editedText || item.recommended)}</li>`).join("")}</ul>
    ${(content.recommendedSkills || []).length ? `<h4>Technical Skills</h4><p>${escapeHTML(content.recommendedSkills.join(", "))}</p>` : ""}`;
  const analysis = content.resumeAnalysis || {};
  $("#resume-analysis").innerHTML = [
    analysisList("Relevant experiences missing", analysis.missingRelevantExperiences),
    analysisList("Supported terminology missing", analysis.supportedTerminologyMissing),
    analysisList("Weak or generic descriptions", analysis.weakOrGenericDescriptions),
    analysisList("Redundant descriptions", analysis.redundantDescriptions),
    analysisList("ATS improvements", analysis.atsRecommendations)
  ].join("") || '<div class="profile-entry-empty">Add an existing résumé for side-by-side analysis.</div>';
  $("#resume-recommendations").innerHTML = content.recommendedExperiences.map((item, index) => `
    <div class="resume-recommendation"><strong>${index + 1}. ${escapeHTML(item.title)} · ${item.relevanceScore}%</strong>
    <span>${escapeHTML(item.reasons.join(" · "))}</span></div>`).join("") +
    analysisList("Recommended skills", content.recommendedSkills) +
    analysisList("Content to remove for space", content.contentToRemove.map((item) => item.title));
  $("#resume-requirement-map").innerHTML = content.requirementMappings.map((item) => `
    <div class="requirement-map-row"><strong>${escapeHTML(item.requirement)}</strong><span class="requirement-state">${escapeHTML(item.state)}</span>
    <span>${item.supportingExperience.length ? item.supportingExperience.map((exp) => `${escapeHTML(exp.title)}: ${escapeHTML(exp.evidence.join("; "))}`).join("<br>") : "No supporting profile evidence identified."}</span></div>`).join("");
  $("#resume-suggestions").innerHTML = version.suggestions.map((item) => `
    <article class="resume-suggestion ${escapeHTML(item.action || "pending")}" data-suggestion="${escapeHTML(item.id)}">
      <strong>${escapeHTML(item.experienceTitle)} · ${escapeHTML(item.kind)}</strong>
      <small>Evidence: ${escapeHTML(item.evidence.join(" · ") || "Profile record")}</small>
      <textarea data-suggestion-text="${escapeHTML(item.id)}">${escapeHTML(item.editedText || item.recommended)}</textarea>
      ${item.question ? `<small>Information that would strengthen this: ${escapeHTML(item.question)}</small>` : ""}
      <div class="resume-suggestion-actions"><button class="small-action" data-suggestion-action="accepted" data-suggestion-id="${escapeHTML(item.id)}">Accept</button>
      <button class="small-action" data-suggestion-action="edited" data-suggestion-id="${escapeHTML(item.id)}">Save edit</button>
      <button class="small-action" data-suggestion-action="regenerated" data-suggestion-id="${escapeHTML(item.id)}">Alternative</button>
      <button class="small-action" data-copy-suggestion="${escapeHTML(item.id)}">Copy</button>
      <button class="small-action" data-suggestion-action="rejected" data-suggestion-id="${escapeHTML(item.id)}">Reject</button></div>
    </article>`).join("");
}

async function refreshResumeVersion() {
  if (!state.resumeVersion) return;
  renderResumeVersion(await api(`/api/resume-versions/${state.resumeVersion.id}`));
}

async function setJobStatus(id, status) {
  await api(`/api/jobs/${id}/status`, {method: "POST", body: JSON.stringify({status})});
  await loadDashboard({quiet: true});
}

function setView(view) {
  showDashboard();
  state.view = view;
  $$(".nav-item[data-view]").forEach((item) => item.classList.toggle("active", item.dataset.view === view));
  $("#list-heading").textContent = {discover: "Recommended for you", saved: "Saved jobs", applied: "Your applications"}[view];
  renderJobs();
}

function showProfilePage() {
  $("#dashboard-view").hidden = true;
  $("#profile-page").hidden = false;
  $("#page-title").textContent = "Your matching profile";
  $("#collect-button").hidden = true;
  $("#notification-button").hidden = true;
  $("#profile-button").classList.add("active");
  window.scrollTo({top: 0, behavior: "smooth"});
  loadExperienceRepository();
}

function clearExperienceEditor() {
  $("#repository-experience-id").value = "";
  $("#repository-type").value = "employment";
  ["#repository-title", "#repository-organization", "#repository-dates", "#repository-description", "#repository-bullets", "#repository-skills", "#repository-results", "#repository-evidence"].forEach((selector) => { $(selector).value = ""; });
  $("#repository-save").textContent = "Add experience";
}

function renderExperienceRepository() {
  $("#repository-list").innerHTML = state.experiences.length ? state.experiences.map((item) => `
    <div class="profile-entry"><strong>${escapeHTML(item.title)} · ${escapeHTML(item.type.replaceAll("_", " "))}</strong>
    <span>${escapeHTML([item.organization, item.startDate, item.endDate].filter(Boolean).join(" · "))}</span>
    <small>${escapeHTML(item.description || [...item.bullets, ...item.skills].slice(0, 4).join(" · ") || "No details yet")}</small>
    ${item.source === "manual" ? `<div class="resume-suggestion-actions"><button class="small-action" type="button" data-edit-experience="${item.id}">Edit</button><button class="small-action" type="button" data-delete-experience="${item.id}">Remove</button></div>` : '<small>Synced from your professional profile</small>'}
    </div>`).join("") : '<div class="profile-entry-empty">Add work, projects, leadership, coursework, or certifications.</div>';
}

async function loadExperienceRepository() {
  try {
    const result = await api("/api/experiences");
    state.experiences = result.experiences;
    renderExperienceRepository();
  } catch (error) { showToast(error.message); }
}

function showDashboard() {
  $("#dashboard-view").hidden = false;
  $("#profile-page").hidden = true;
  const firstName = state.profile?.fullName?.trim().split(/\s+/)[0];
  $("#page-title").textContent = firstName && firstName !== "JobTrail" ? `Good morning, ${firstName}` : "Good morning";
  $("#collect-button").hidden = false;
  $("#notification-button").hidden = false;
  $("#profile-button").classList.remove("active");
}

document.addEventListener("click", async (event) => {
  const open = event.target.closest("[data-open]");
  const save = event.target.closest("[data-save]");
  const dismiss = event.target.closest("[data-dismiss]");
  const apply = event.target.closest("[data-apply]");
  const tailor = event.target.closest("[data-tailor]");
  const application = event.target.closest("[data-application]");
  const applicationStage = event.target.closest("[data-application-stage]");
  const qualificationDecision = event.target.closest("[data-qualification-decision]");
  const workspaceTailor = event.target.closest("[data-workspace-tailor]");
  const saveAnswers = event.target.closest("[data-save-answers]");
  const generatePacket = event.target.closest("[data-generate-packet]");
  const openApplication = event.target.closest("[data-open-application]");
  const copyAts = event.target.closest("[data-copy-ats]");
  const reviewAts = event.target.closest("[data-review-ats]");
  const suggestionAction = event.target.closest("[data-suggestion-action]");
  const copySuggestion = event.target.closest("[data-copy-suggestion]");
  const editExperience = event.target.closest("[data-edit-experience]");
  const deleteExperience = event.target.closest("[data-delete-experience]");
  const close = event.target.closest("[data-close]");
  const nav = event.target.closest("[data-view]");
  try {
    if (open) openJob(open.dataset.open);
    if (application) { if ($("#detail-dialog").open) $("#detail-dialog").close(); await openApplicationWorkspace(application.dataset.application); }
    if (qualificationDecision) {
      const workspace = await api(`/api/application-workspace/${state.applicationJobId}`, {
        method: "POST", body: JSON.stringify({
          action: "confirmation", requirementKey: qualificationDecision.dataset.qualificationKey,
          decision: qualificationDecision.dataset.qualificationDecision
        })
      });
      renderApplicationWorkspace(workspace);
      showToast("Qualification decision saved locally");
    }
    if (tailor) { if ($("#detail-dialog").open) $("#detail-dialog").close(); await openResumeAssistant(tailor.dataset.tailor); }
    if (applicationStage) {
      const stage = applicationStage.dataset.applicationStage;
      const workspace = await api(`/api/application-workspace/${state.applicationJobId}`, {
        method: "POST", body: JSON.stringify({action: "stage", stage})
      });
      renderApplicationWorkspace(workspace);
      showToast(stage === "submitted" ? "Application submitted in JobTrail" : "Qualification gate completed");
    }
    if (workspaceTailor) {
      $("#application-dialog").close();
      await openResumeAssistant(state.applicationJobId);
    }
    if (saveAnswers) {
      const answers = Object.fromEntries($$("[data-answer-key]").map((input) => [input.dataset.answerKey, input.value]));
      await api("/api/application-answers", {method: "POST", body: JSON.stringify({answers})});
      const workspace = await api(`/api/application-workspace/${state.applicationJobId}`, {
        method: "POST", body: JSON.stringify({action: "stage", stage: "apply"})
      });
      renderApplicationWorkspace(workspace);
      showToast("Local answer vault saved");
    }
    if (generatePacket) {
      const answers = Object.fromEntries($$("[data-answer-key]").map((input) => [input.dataset.answerKey, input.value]));
      await api("/api/application-answers", {method: "POST", body: JSON.stringify({answers})});
      const workspace = await api(`/api/application-workspace/${state.applicationJobId}`, {
        method: "POST", body: JSON.stringify({action: "packet"})
      });
      renderApplicationWorkspace(workspace);
      showToast("Grounded application packet prepared");
    }
    if (openApplication) {
      await api(`/api/application-workspace/${state.applicationJobId}`, {
        method: "POST", body: JSON.stringify({action: "opened"})
      });
    }
    if (copyAts) {
      const field = state.applicationWorkspace.atsAssistance.fields.find((item) => item.key === copyAts.dataset.copyAts);
      await navigator.clipboard.writeText(field.value);
      showToast(`${field.label} copied`);
    }
    if (reviewAts) {
      const reviewedFields = $$("[data-ats-review]:checked").map((input) => input.dataset.atsReview);
      const workspace = await api(`/api/application-workspace/${state.applicationJobId}`, {
        method: "POST", body: JSON.stringify({action: "ats_review", reviewedFields})
      });
      renderApplicationWorkspace(workspace);
      showToast(workspace.atsAssistance.reviewComplete ? "ATS field review complete" : "Selected ATS fields saved");
    }
    if (suggestionAction) {
      const id = suggestionAction.dataset.suggestionId;
      const item = state.resumeVersion.suggestions.find((entry) => entry.id === id);
      const textarea = document.querySelector(`[data-suggestion-text="${CSS.escape(id)}"]`);
      const alternatives = item.alternatives?.length ? item.alternatives : [item.concise, item.detailed].filter(Boolean);
      const currentIndex = Math.max(0, alternatives.indexOf(textarea.value));
      const text = suggestionAction.dataset.suggestionAction === "regenerated"
        ? alternatives[(currentIndex + 1) % alternatives.length] : textarea.value;
      await api(`/api/resume-versions/${state.resumeVersion.id}/suggestions/${encodeURIComponent(id)}`, {
        method: "POST", body: JSON.stringify({action: suggestionAction.dataset.suggestionAction, text})
      });
      await refreshResumeVersion();
      showToast("Résumé suggestion updated");
    }
    if (copySuggestion) {
      const textarea = document.querySelector(`[data-suggestion-text="${CSS.escape(copySuggestion.dataset.copySuggestion)}"]`);
      await navigator.clipboard.writeText(textarea.value);
      showToast("Suggestion copied");
    }
    if (editExperience) {
      const item = state.experiences.find((entry) => entry.id === Number(editExperience.dataset.editExperience));
      $("#repository-experience-id").value = item.id;
      $("#repository-type").value = item.type;
      $("#repository-title").value = item.title;
      $("#repository-organization").value = item.organization;
      $("#repository-dates").value = [item.startDate, item.endDate].filter(Boolean).join(" - ");
      $("#repository-description").value = item.description;
      $("#repository-bullets").value = item.bullets.join("\n");
      $("#repository-skills").value = [...item.skills, ...item.technologies].join(", ");
      $("#repository-results").value = item.quantifiableResults.join("\n");
      $("#repository-evidence").value = item.evidence.join("\n");
      $("#repository-save").textContent = "Update experience";
      $("#repository-title").focus();
    }
    if (deleteExperience) {
      await api(`/api/experiences/${deleteExperience.dataset.deleteExperience}`, {method: "POST", body: JSON.stringify({delete: true})});
      await loadExperienceRepository();
      clearExperienceEditor();
      showToast("Experience removed from the repository");
    }
    if (save) {
      const job = state.jobs.find((item) => item.id === Number(save.dataset.save));
      await setJobStatus(job.id, job.status === "saved" ? "new" : "saved");
      showToast(job.status === "saved" ? "Removed from saved" : "Saved in SQLite");
    }
    if (dismiss) { await setJobStatus(dismiss.dataset.dismiss, "dismissed"); showToast("Dismissed and persisted"); }
    if (apply) { await setJobStatus(apply.dataset.apply, "applied"); $("#detail-dialog").close(); showToast("Application status persisted"); }
    if (close) $("#" + close.dataset.close).close();
    if (nav) { event.preventDefault(); setView(nav.dataset.view); }
  } catch (error) { showToast(error.message); }
});

$("#tailor-resume-file").addEventListener("change", (event) => {
  $("#tailor-resume-file-name").textContent = event.target.files[0]?.name || "Choose file";
});

$("#generate-resume").addEventListener("click", async () => {
  const button = $("#generate-resume");
  button.disabled = true;
  button.textContent = "Mapping evidence…";
  try {
    let documentId = $("#resume-document-select").value || null;
    const file = $("#tailor-resume-file").files[0];
    if (file) {
      const form = new FormData();
      form.append("resume", file);
      const response = await fetch("/api/resumes/import", {method: "POST", body: form});
      const imported = await response.json();
      if (!response.ok) throw new Error(imported.error || "Resume import failed");
      documentId = imported.id;
    }
    const version = await api(`/api/jobs/${state.resumeJobId}/tailor-resume`, {
      method: "POST", body: JSON.stringify({resumeDocumentId: documentId})
    });
    renderResumeVersion(version);
    showToast("Job-specific résumé draft saved");
  } catch (error) { $("#resume-error").textContent = error.message; }
  finally { button.disabled = false; button.textContent = "Build recommendations"; }
});

$("#approve-resume").addEventListener("click", async () => {
  if (!state.resumeVersion) return;
  try {
    await api(`/api/resume-versions/${state.resumeVersion.id}`, {
      method: "POST", body: JSON.stringify({status: "approved", associateWithApplication: true})
    });
    await refreshResumeVersion();
    if (state.applicationJobId === state.resumeJobId) {
      await api(`/api/application-workspace/${state.applicationJobId}`, {
        method: "POST", body: JSON.stringify({action: "stage", stage: "answers"})
      });
    }
    showToast("Approved résumé linked to this tracked job");
  } catch (error) { showToast(error.message); }
});

$("#repository-clear").addEventListener("click", clearExperienceEditor);
$("#repository-save").addEventListener("click", async () => {
  const id = $("#repository-experience-id").value;
  const dates = $("#repository-dates").value.split(/\s+-\s+/);
  const lineList = (selector) => $(selector).value.split(/\n+/).map((value) => value.trim()).filter(Boolean);
  const payload = {
    type: $("#repository-type").value,
    title: $("#repository-title").value,
    organization: $("#repository-organization").value,
    startDate: dates[0] || "",
    endDate: dates[1] || "",
    description: $("#repository-description").value,
    bullets: lineList("#repository-bullets"),
    skills: commaList("#repository-skills"),
    quantifiableResults: lineList("#repository-results"),
    evidence: lineList("#repository-evidence")
  };
  try {
    await api(id ? `/api/experiences/${id}` : "/api/experiences", {method: "POST", body: JSON.stringify(payload)});
    clearExperienceEditor();
    await loadExperienceRepository();
    showToast(id ? "Experience updated" : "Experience added to the repository");
  } catch (error) { showToast(error.message); }
});

document.addEventListener("change", async (event) => {
  const feedback = event.target.closest("[data-feedback]");
  if (feedback?.value) {
    try {
      await api(`/api/jobs/${feedback.dataset.feedback}/feedback`, {method: "POST", body: JSON.stringify({feedbackType: feedback.value})});
      await loadDashboard({quiet: true});
      $("#detail-dialog").close();
      showToast("Feedback saved; repeated patterns gently adjust soft ranking only");
    } catch (error) { showToast(error.message); }
    return;
  }
  const outcome = event.target.closest("[data-outcome]");
  if (outcome?.value) {
    try {
      await api(`/api/jobs/${outcome.dataset.outcome}/outcome`, {method: "POST", body: JSON.stringify({outcome: outcome.value})});
      await loadDashboard({quiet: true});
      $("#detail-dialog").close();
      showToast("Application outcome recorded locally");
    } catch (error) { showToast(error.message); }
  }
});

$("#search-input").addEventListener("input", (event) => {
  state.query = event.target.value;
  renderJobs();
  clearTimeout(searchReloadTimer);
  searchReloadTimer = setTimeout(() => {
    loadDashboard({quiet: true}).catch(() => { /* retain the current local results */ });
  }, 250);
});
$("#location-filter").addEventListener("change", async (event) => {
  if (!event.target.matches('input[type="checkbox"]')) return;
  state.locations = selectedFilterValues("location-filter");
  updateMultiFilterSummary("location-filter", "Any location");
  renderJobs();
  try { await loadDashboard({quiet: true}); } catch (_) { /* keep the current results if refresh fails */ }
});
$("#type-filter").addEventListener("change", (event) => { state.type = event.target.value; renderJobs(); });
$("#experience-filter").addEventListener("change", async (event) => {
  state.experience = event.target.value;
  try { await loadDashboard(); } catch (_) { /* loadDashboard already reports the error */ }
});
$("#experience-years-filter").addEventListener("change", async (event) => {
  if (!event.target.matches('input[type="checkbox"]')) return;
  state.experienceYears = selectedFilterValues("experience-years-filter");
  updateMultiFilterSummary("experience-years-filter", "Any required years");
  renderJobs();
  try { await loadDashboard({quiet: true}); } catch (_) { /* keep the current results if refresh fails */ }
});
$("#match-filter").addEventListener("click", (event) => { state.highMatchOnly = !state.highMatchOnly; event.currentTarget.classList.toggle("active", state.highMatchOnly); renderJobs(); });
$("#clearance-filter").addEventListener("click", async (event) => {
  state.clearanceOnly = !state.clearanceOnly;
  event.currentTarget.classList.toggle("active", state.clearanceOnly);
  try { await loadDashboard({quiet: true}); } catch (_) { renderJobs(); }
});
$("#relevant-filter").addEventListener("click", async (event) => {
  state.relevantOnly = !state.relevantOnly;
  event.currentTarget.classList.toggle("active", state.relevantOnly);
  try { await loadDashboard({quiet: true}); } catch (_) { renderJobs(); }
});
$("#clear-filters").addEventListener("click", async () => {
  state.query = ""; state.locations = []; state.type = "all"; state.experience = "all"; state.experienceYears = []; state.highMatchOnly = false; state.clearanceOnly = false; state.relevantOnly = false;
  $("#search-input").value = ""; $("#type-filter").value = "all"; $("#experience-filter").value = "all"; $("#match-filter").classList.remove("active"); $("#clearance-filter").classList.remove("active"); $("#relevant-filter").classList.remove("active");
  $$('#location-filter input[type="checkbox"], #experience-years-filter input[type="checkbox"]').forEach((input) => { input.checked = false; });
  updateMultiFilterSummary("location-filter", "Any location");
  updateMultiFilterSummary("experience-years-filter", "Any required years");
  try { await loadDashboard(); } catch (_) { /* loadDashboard already reports the error */ }
});

$("#collect-button").addEventListener("click", async () => {
  try {
    await api("/api/collect", {method: "POST", body: "{}"});
    state.collecting = true;
    renderAll();
    showToast("Live collection started");
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const data = await loadDashboard({quiet: true});
      if (!data.collecting) { showToast(`Collection complete — ${data.metrics.active} live jobs stored`); break; }
    }
  } catch (error) { showToast(error.message); }
});

$("#settings-button").addEventListener("click", () => $("#settings-dialog").showModal());
$("#profile-button").addEventListener("click", showProfilePage);
$("#edit-profile").addEventListener("click", showProfilePage);
$("#back-to-jobs").addEventListener("click", showDashboard);
$("#import-profile-button").addEventListener("click", openImportDialog);
$("#profile-page-import").addEventListener("click", openImportDialog);
$("#profile-import-shortcut").addEventListener("click", () => { $("#profile-dialog").close(); openImportDialog(); });
$("#preview-digest").addEventListener("click", () => showToast(`Digest preview: ${state.metrics.matches || 0} current matches`));
$("#notification-button").addEventListener("click", () => showToast("Scheduled digests are generated locally while the server runs"));

$("#settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await api("/api/settings", {method: "POST", body: JSON.stringify({
      enabled: $("#schedule-enabled").checked,
      intervalMinutes: Number($("#collection-interval").value),
      morningTime: $("#morning-time").value,
      eveningTime: $("#evening-time").value,
      timezone: $("#schedule-timezone").value
    })});
    $("#settings-dialog").close();
    await loadDashboard({quiet: true});
    showToast("Schedule saved in SQLite");
  } catch (error) { showToast(error.message); }
});

$("#profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const selectedKeywords = [...document.querySelectorAll("#profile-dialog .preference-chip-grid input:checked")]
      .map((input) => input.value);
    await api("/api/profile", {method: "POST", body: JSON.stringify({
      targetRole: $("#profile-role-input").value,
      roleTitles: commaList("#profile-titles-input"),
      desiredKeywords: [...new Set([...selectedKeywords, ...commaList("#profile-keywords-input")])],
      location: $("#profile-location-input").value,
      skills: $("#profile-skills-input").value.split(",").map((skill) => skill.trim()).filter(Boolean),
      minimumScore: Number($("#profile-score-input").value)
    })});
    $("#profile-dialog").close();
    await loadDashboard({quiet: true});
    await api("/api/collect", {method: "POST"});
    showToast("Preferences saved — enabled connectors are refreshing");
  } catch (error) { showToast(error.message); }
});

$("#source-list").addEventListener("change", async (event) => {
  const input = event.target.closest("input[data-source-id]");
  if (!input) return;
  try {
    await api(`/api/sources/${input.dataset.sourceId}`, {
      method: "POST", body: JSON.stringify({enabled: input.checked})
    });
    await loadDashboard({quiet: true});
    showToast(`Connector ${input.checked ? "enabled" : "disabled"}`);
  } catch (error) {
    input.checked = !input.checked;
    showToast(error.message);
  }
});

function commaList(selector) {
  return $(selector).value.split(",").map((item) => item.trim()).filter(Boolean);
}

$("#dedicated-profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.submitter;
  if (button) { button.disabled = true; button.textContent = "Saving and rescoring…"; }
  try {
    const titles = commaList("#intent-titles");
    const selectedKeywords = [...document.querySelectorAll("#intent-keyword-options input:checked")]
      .map((input) => input.value);
    await api("/api/profile", {method: "POST", body: JSON.stringify({
      fullName: $("#identity-name").value,
      headline: $("#identity-headline").value,
      email: $("#identity-email").value,
      phone: $("#identity-phone").value,
      experienceYears: Number($("#identity-experience").value || 0),
      education: $("#identity-education").value,
      skills: commaList("#identity-skills"),
      certifications: commaList("#identity-certifications"),
      professionalSummary: $("#identity-summary").value,
      workAuthorization: $("#identity-authorization").value,
      securityClearance: $("#identity-clearance").value,
      languages: commaList("#identity-languages"),
      links: commaList("#identity-links"),
      workExperience: state.profile.workExperience,
      educationEntries: state.profile.educationEntries,
      projects: state.profile.projects,
      accomplishments: state.profile.accomplishments,
      aiModel: state.profile.aiModel,
      aiAnalyzedAt: state.profile.aiAnalyzedAt,
      documentSources: state.profile.documentSources,
      targetRole: $("#intent-name").value || titles[0] || "Solutions Engineering",
      roleTitles: titles,
      location: $("#intent-location").value,
      seniority: $("#intent-seniority").value,
      employmentTypes: commaList("#intent-employment"),
      industries: commaList("#intent-industries"),
      desiredKeywords: [...new Set([...selectedKeywords, ...commaList("#intent-keywords")])],
      excludedKeywords: commaList("#intent-excluded"),
      minimumScore: Number($("#intent-score").value)
    })});
    await loadDashboard({quiet: true});
    await api("/api/collect", {method: "POST"});
    $("#profile-save-status").textContent = "Saved. Jobs were rescored and enabled connectors are refreshing from these interests.";
    showToast("Profile saved — enabled connectors are refreshing");
  } catch (error) { showToast(error.message); }
  finally { if (button) { button.disabled = false; button.textContent = "Save profile and rescore jobs"; } }
});

$("#import-email-alerts").addEventListener("click", async () => {
  const files = [...$("#email-alert-files").files];
  if (!files.length) { $("#email-import-status").textContent = "Choose one or more .eml alert files first."; return; }
  const button = $("#import-email-alerts");
  button.disabled = true; button.textContent = "Reading alert emails…";
  try {
    const form = new FormData();
    files.forEach((file) => form.append("alerts", file));
    const response = await fetch("/api/email-alerts/import", {method: "POST", body: form});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Email import failed");
    await loadDashboard({quiet: true});
    $("#email-import-status").textContent = `Found ${result.found} job links and added ${result.added} new jobs.`;
    showToast(`${result.added} alert jobs added and scored`);
  } catch (error) { $("#email-import-status").textContent = error.message; }
  finally { button.disabled = false; button.textContent = "Import alert emails"; }
});

$("#gmail-upload-credentials").addEventListener("click", async () => {
  const file = $("#gmail-credential-file").files[0];
  if (!file) { $("#gmail-status").textContent = "Choose the Google OAuth JSON file first."; return; }
  const button = $("#gmail-upload-credentials");
  button.disabled = true; button.textContent = "Adding connection file…";
  try {
    const form = new FormData();
    form.append("credentials", file);
    const response = await fetch("/api/gmail/credentials", {method: "POST", body: form});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not add the Google connection file");
    await loadGmailStatus();
    showToast("Google connection file added");
  } catch (error) { $("#gmail-status").textContent = error.message; }
  finally { button.disabled = false; button.textContent = "Add Google connection file"; }
});

$("#gmail-save-manual").addEventListener("click", async () => {
  const button = $("#gmail-save-manual");
  button.disabled = true;
  try {
    await api("/api/gmail/credentials/manual", {method: "POST", body: JSON.stringify({
      clientId: $("#gmail-client-id").value,
      clientSecret: $("#gmail-client-secret").value
    })});
    $("#gmail-client-id").value = "";
    $("#gmail-client-secret").value = "";
    await loadGmailStatus();
    showToast("Google credentials saved locally");
  } catch (error) { $("#gmail-status").textContent = error.message; }
  finally { button.disabled = false; }
});

$("#gmail-connect").addEventListener("click", () => {
  window.location.assign("/api/gmail/connect");
});

$("#gmail-save").addEventListener("click", async () => {
  const button = $("#gmail-save");
  button.disabled = true;
  try {
    await api("/api/gmail/settings", {method: "POST", body: JSON.stringify({
      enabled: $("#gmail-enabled").checked,
      searchQuery: $("#gmail-query").value,
      intervalMinutes: Number($("#gmail-interval").value)
    })});
    await loadGmailStatus();
    showToast("Gmail schedule saved locally");
  } catch (error) { $("#gmail-status").textContent = error.message; }
  finally { button.disabled = false; }
});

$("#gmail-sync").addEventListener("click", async () => {
  const button = $("#gmail-sync");
  button.disabled = true; button.textContent = "Checking Gmail…";
  try {
    const result = await api("/api/gmail/sync", {method: "POST", body: "{}"});
    await Promise.all([loadGmailStatus(), loadDashboard({quiet: true})]);
    showToast(`Gmail sync complete — ${result.jobsAdded || 0} new jobs added`);
  } catch (error) { $("#gmail-status").textContent = error.message; }
  finally { button.disabled = false; button.textContent = "Sync now"; }
});

function openImportDialog() {
  $("#import-error").textContent = "";
  $("#import-upload-view").hidden = false;
  $("#import-review-view").hidden = true;
  $("#import-warning").textContent = "";
  $("#import-dialog").showModal();
}

async function waitForProfileAnalysis(jobId, button) {
  const startedAt = Date.now();
  for (let attempt = 0; attempt < 240; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const elapsed = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    button.textContent = `Analyzing locally… ${elapsed}s`;
    const response = await fetch(`/api/profile/import/status?jobId=${encodeURIComponent(jobId)}`);
    const result = await response.json();
    if (response.status === 202) continue;
    if (!response.ok) throw new Error(result.error || "Profile analysis failed");
    return result;
  }
  throw new Error("The local model is still working after 10 minutes. Try a shorter profile or CV.");
}

[["#linkedin-file", "#linkedin-file-name"], ["#resume-file", "#resume-file-name"]].forEach(([input, label]) => {
  $(input).addEventListener("change", (event) => { $(label).textContent = event.target.files[0]?.name || "Choose file"; });
});

$("#import-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const files = [$("#linkedin-file").files[0], $("#resume-file").files[0]].filter(Boolean);
  if (!files.length) { $("#import-error").textContent = "Choose a LinkedIn export, a CV, or both."; return; }
  const button = $("#analyze-button");
  button.disabled = true; button.textContent = "Reading documents…";
  try {
    const form = new FormData();
    files.forEach((file, index) => form.append(index ? "resume" : "linkedin", file));
    const response = await fetch("/api/profile/import", {method: "POST", body: form});
    let result = await response.json();
    if (!response.ok) throw new Error(result.error || "Import failed");
    if (response.status === 202 && result.jobId) {
      result = await waitForProfileAnalysis(result.jobId, button);
    }
    state.importedProfile = result.profile;
    $("#import-summary").textContent = result.profile.summary;
    $("#import-ai-status").textContent = result.profile.analyzer === "ollama"
      ? `Analyzed locally with ${result.profile.aiModel}`
      : "Basic local extraction";
    $("#import-warning").textContent = result.warning || "";
    $("#import-name").value = result.profile.fullName || "";
    $("#import-headline").value = result.profile.headline || "";
    $("#import-role").value = result.profile.targetRole;
    $("#import-location").value = result.profile.location;
    $("#import-skills").value = result.profile.skills.join(", ");
    $("#document-summary").innerHTML = result.documents.map((doc) => `<span class="document-chip">${escapeHTML(doc.name)} · ${doc.characters.toLocaleString()} characters</span>`).join("");
    const experience = result.profile.workExperience || [];
    const education = result.profile.educationEntries || [];
    const projects = result.profile.projects || [];
    const certifications = result.profile.certifications || [];
    $("#import-rich-preview").innerHTML = [
      ["Work experience", experience.length, experience.slice(0, 3).map((item) => `${item.title || "Role"} at ${item.company || "company"}`).join(" · ")],
      ["Education", education.length, education.slice(0, 3).map((item) => `${item.degree || item.field || "Study"} — ${item.institution || "institution"}`).join(" · ")],
      ["Projects", projects.length, projects.slice(0, 3).map((item) => item.name).filter(Boolean).join(" · ")],
      ["Certifications", certifications.length, certifications.slice(0, 4).join(" · ")]
    ].map(([label, count, text]) => `<div class="import-preview-card"><strong>${escapeHTML(label)} · ${count}</strong><span>${escapeHTML(text || "Nothing explicit found")}</span></div>`).join("");
    $("#import-evidence").innerHTML = `<strong>Why JobTrail suggested this</strong>${result.profile.evidence.map((item) => `<span>✓ ${escapeHTML(item)}</span>`).join("")}`;
    $("#import-upload-view").hidden = true; $("#import-review-view").hidden = false;
  } catch (error) { $("#import-error").textContent = error.message; }
  finally { button.disabled = false; button.textContent = "Analyze files locally"; }
});

$("#back-to-upload").addEventListener("click", () => { $("#import-upload-view").hidden = false; $("#import-review-view").hidden = true; });
$("#import-review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const imported = state.importedProfile;
  if (!imported) return;
  await api("/api/profile", {method: "POST", body: JSON.stringify({
    fullName: $("#import-name").value,
    headline: $("#import-headline").value,
    email: imported.email,
    phone: imported.phone,
    professionalSummary: imported.professionalSummary,
    experienceYears: imported.experienceYears,
    certifications: imported.certifications,
    workExperience: imported.workExperience,
    educationEntries: imported.educationEntries,
    education: imported.educationEntries.map((item) => [item.degree, item.field, item.institution].filter(Boolean).join(" ")).join("; "),
    projects: imported.projects,
    languages: imported.languages,
    links: imported.links,
    accomplishments: imported.accomplishments,
    workAuthorization: imported.workAuthorization,
    securityClearance: imported.securityClearance,
    targetRole: $("#import-role").value,
    roleTitles: imported.roleTitles,
    seniority: imported.seniority,
    location: $("#import-location").value,
    skills: $("#import-skills").value.split(",").map((skill) => skill.trim()).filter(Boolean),
    aiModel: imported.aiModel,
    aiAnalyzedAt: imported.aiAnalyzedAt,
    documentSources: imported.documentSources,
    minimumScore: state.profile.minimumScore
  })});
  $("#import-dialog").close();
  await loadDashboard({quiet: true});
  showToast("Imported profile saved and jobs rescored");
});

loadDashboard().then(async (data) => {
  loadAIStatus();
  loadGmailStatus();
  const gmailResult = new URLSearchParams(window.location.search).get("gmail");
  if (gmailResult) {
    showProfilePage();
    showToast(gmailResult === "connected" ? "Gmail connected — first sync started" : "Gmail connection was not completed");
    history.replaceState({}, "", `${window.location.pathname}#profile`);
  }
  if (data.collecting) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const refreshed = await loadDashboard({quiet: true});
      if (!refreshed.collecting) break;
    }
  }
}).catch(() => {});
