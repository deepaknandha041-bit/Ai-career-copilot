/* ═══════════════════════════════════════════════════
   AI Career Copilot — Frontend Application Logic
   - Dual local PDF & DOCX upload (Resume + Job Description)
   - Connected securely to POST /api/analyze
   - XSS-safe DOM & SVG rendering (zero innerHTML usage)
   - Zero API keys or secrets in browser code
   ═══════════════════════════════════════════════════ */

const LIMITS = {
  jobTitleMin: 2,
  jobTitleMax: 120,
  companyMax: 120,
  resumeMin: 50,
  resumeMax: 20000,
  jobDescMin: 50,
  jobDescMax: 15000,
};

const API_ENDPOINT = "/api/analyze";
const REQUEST_TIMEOUT_MS = 55000;
const SVG_NS = "http://www.w3.org/2000/svg";

const UPLOAD_CONFIG = {
  maxBytes: 5 * 1024 * 1024, // 5 MB
  allowedExtensions: new Set(["pdf", "docx"]),
  pdfMimes: new Set(["", "application/pdf", "application/x-pdf"]),
  docxMimes: new Set([
    "",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/zip",
    "application/x-zip-compressed",
    "application/octet-stream",
  ]),
};

let activeController = null;
let isTimeoutAbort = false;
let pdfjsModulePromise = null;
const uploadBusyCount = { active: 0 };

const elements = {
  form: document.getElementById("analyzerForm"),
  analyzerSection: document.getElementById("analyzer"),
  jobTitle: document.getElementById("jobTitle"),
  companyName: document.getElementById("companyName"),
  resume: document.getElementById("resume"),
  jobDesc: document.getElementById("jobDesc"),
  jobTitleError: document.getElementById("jobTitleError"),
  resumeError: document.getElementById("resumeError"),
  jobDescError: document.getElementById("jobDescError"),
  resumeCount: document.getElementById("resumeCount"),
  jobDescCount: document.getElementById("jobDescCount"),
  resetBtn: document.getElementById("resetBtn"),
  analyzeBtn: document.getElementById("analyzeBtn"),
  feedback: document.getElementById("feedback"),
  overviewSection: document.getElementById("overviewSection"),
  results: document.getElementById("results"),
  mobileMenuBtn: document.getElementById("mobileMenuBtn"),
  navLinks: document.getElementById("navLinks"),
  backToTopBtn: document.getElementById("backToTopBtn"),
  heroCtaBtn: document.getElementById("heroCtaBtn"),
};

/**
 * Safe DOM element builder using textContent only (prevents XSS).
 */
function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) {
    el.textContent = String(text);
  }
  return el;
}

/**
 * Safe inline SVG icon builder (zero innerHTML).
 */
function createIcon(type, size = 16) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const shapes = {
    sparkle: [
      ["path", { d: "M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3z" }],
    ],
    check: [["polyline", { points: "20 6 9 17 4 12" }]],
    alert: [
      ["path", { d: "M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" }],
      ["line", { x1: "12", y1: "9", x2: "12", y2: "13" }],
      ["line", { x1: "12", y1: "17", x2: "12.01", y2: "17" }],
    ],
    info: [
      ["circle", { cx: "12", cy: "12", r: "10" }],
      ["line", { x1: "12", y1: "16", x2: "12", y2: "12" }],
      ["line", { x1: "12", y1: "8", x2: "12.01", y2: "8" }],
    ],
    tag: [
      ["path", { d: "M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" }],
      ["line", { x1: "7", y1: "7", x2: "7.01", y2: "7" }],
    ],
    briefcase: [
      ["rect", { x: "2", y: "7", width: "20", height: "14", rx: "2", ry: "2" }],
      ["path", { d: "M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" }],
    ],
    cap: [
      ["path", { d: "M22 10L12 5 2 10l10 5 10-5z" }],
      ["path", { d: "M6 12v5c3 3 9 3 12 0v-5" }],
    ],
    bulb: [
      ["path", { d: "M9 18h6" }],
      ["path", { d: "M10 22h4" }],
      ["path", { d: "M12 2a7 7 0 0 0-4 12.7c.7.6 1 1.4 1 2.3h6c0-.9.3-1.7 1-2.3A7 7 0 0 0 12 2z" }],
    ],
    layers: [
      ["polygon", { points: "12 2 2 7 12 12 22 7 12 2" }],
      ["polyline", { points: "2 17 12 22 22 17" }],
      ["polyline", { points: "2 12 12 17 22 12" }],
    ],
    code: [
      ["polyline", { points: "16 18 22 12 16 6" }],
      ["polyline", { points: "8 6 2 12 8 18" }],
    ],
    compass: [
      ["circle", { cx: "12", cy: "12", r: "10" }],
      ["polygon", { points: "16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" }],
    ],
    shield: [
      ["path", { d: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" }],
    ],
  };

  const defs = shapes[type] || shapes.sparkle;
  for (const [tag, attrs] of defs) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, val] of Object.entries(attrs)) {
      node.setAttribute(key, val);
    }
    svg.appendChild(node);
  }
  return svg;
}

function setFieldError(inputEl, errorEl, message) {
  if (!message) {
    inputEl.classList.remove("is-invalid");
    inputEl.removeAttribute("aria-invalid");
    errorEl.textContent = "";
    errorEl.hidden = true;
    return;
  }
  inputEl.classList.add("is-invalid");
  inputEl.setAttribute("aria-invalid", "true");
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function clearAllErrors() {
  setFieldError(elements.jobTitle, elements.jobTitleError, "");
  setFieldError(elements.resume, elements.resumeError, "");
  setFieldError(elements.jobDesc, elements.jobDescError, "");
}

function updateCounter(textarea, counterEl, minLen, maxLen) {
  const len = textarea.value.length;
  counterEl.textContent = `${len.toLocaleString()} / ${maxLen.toLocaleString()}`;
  counterEl.classList.remove("is-warning", "is-ready");

  if (len === 0) return;
  if (len < minLen) {
    counterEl.classList.add("is-warning");
  } else {
    counterEl.classList.add("is-ready");
  }
}

function showBanner(type, title, message) {
  elements.feedback.replaceChildren();
  const banner = createEl("div", `banner banner-${type}`);
  banner.setAttribute("role", type === "error" ? "alert" : "status");

  if (type === "loading") {
    banner.appendChild(createEl("div", "spinner"));
    const body = createEl("div");
    body.appendChild(createEl("strong", "", title));
    if (message) {
      body.appendChild(createEl("p", "", message));
    }
    banner.appendChild(body);
  } else {
    banner.appendChild(createEl("strong", "", title));
    if (message) {
      banner.appendChild(createEl("p", "", message));
    }
  }

  elements.feedback.appendChild(banner);
}

function clearBanner() {
  elements.feedback.replaceChildren();
}

function validateInputs() {
  clearAllErrors();

  const jobTitle = elements.jobTitle.value.trim();
  const companyName = elements.companyName.value.trim();
  const resume = elements.resume.value.trim();
  const jobDesc = elements.jobDesc.value.trim();

  let firstInvalid = null;

  if (jobTitle.length < LIMITS.jobTitleMin) {
    setFieldError(
      elements.jobTitle,
      elements.jobTitleError,
      `Please enter a job title (at least ${LIMITS.jobTitleMin} characters).`
    );
    firstInvalid = firstInvalid || elements.jobTitle;
  } else if (jobTitle.length > LIMITS.jobTitleMax) {
    setFieldError(
      elements.jobTitle,
      elements.jobTitleError,
      `Job title must be under ${LIMITS.jobTitleMax} characters.`
    );
    firstInvalid = firstInvalid || elements.jobTitle;
  }

  if (resume.length < LIMITS.resumeMin) {
    setFieldError(
      elements.resume,
      elements.resumeError,
      `Please provide at least ${LIMITS.resumeMin} characters of resume text.`
    );
    firstInvalid = firstInvalid || elements.resume;
  } else if (resume.length > LIMITS.resumeMax) {
    setFieldError(
      elements.resume,
      elements.resumeError,
      `Resume text exceeds the ${LIMITS.resumeMax.toLocaleString()}-character limit.`
    );
    firstInvalid = firstInvalid || elements.resume;
  }

  if (jobDesc.length < LIMITS.jobDescMin) {
    setFieldError(
      elements.jobDesc,
      elements.jobDescError,
      `Please provide at least ${LIMITS.jobDescMin} characters of the job description.`
    );
    firstInvalid = firstInvalid || elements.jobDesc;
  } else if (jobDesc.length > LIMITS.jobDescMax) {
    setFieldError(
      elements.jobDesc,
      elements.jobDescError,
      `Job description exceeds the ${LIMITS.jobDescMax.toLocaleString()}-character limit.`
    );
    firstInvalid = firstInvalid || elements.jobDesc;
  }

  if (firstInvalid) {
    showBanner(
      "error",
      "Please fix the highlighted fields before analyzing.",
      "Provide the target job title, full resume text, and complete job description."
    );
    firstInvalid.focus();
    return null;
  }

  return { jobTitle, companyName, resume, jobDesc };
}

function getScoreBand(score) {
  if (score >= 75) {
    return {
      label: "Strong Match",
      interpretation: "Strong alignment with most listed requirements and supporting evidence.",
      badgeClass: "strong",
      color: "#16a34a",
    };
  }
  if (score >= 45) {
    return {
      label: "Moderate Match",
      interpretation: "Solid foundation with meaningful gaps you can close with targeted updates.",
      badgeClass: "moderate",
      color: "#d97706",
    };
  }
  return {
    label: "Early / Low Match",
    interpretation: "Limited overlap with core requirements; focus on foundational skills and projects.",
    badgeClass: "low",
    color: "#dc2626",
  };
}

function calcCoveragePercent(matched, missing) {
  const total = matched.length + missing.length;
  if (total === 0) return null;
  return Math.round((matched.length / total) * 100);
}

function normalizeStringList(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item).trim()).filter(Boolean);
}

/* ── Results Dashboard Card Builders ── */

function createCardHeader({ title, subtitle, iconType, iconClass, badgeText, badgeClass }) {
  const head = createEl("div", "result-card-head");
  const group = createEl("div", "result-card-heading");

  const badgeIcon = createEl("span", `icon-badge ${iconClass}`);
  badgeIcon.appendChild(createIcon(iconType, 16));
  group.appendChild(badgeIcon);

  const textWrap = createEl("div");
  textWrap.appendChild(createEl("h3", "result-card-title", title));
  if (subtitle) {
    textWrap.appendChild(createEl("p", "result-card-subtitle", subtitle));
  }
  group.appendChild(textWrap);
  head.appendChild(group);

  if (badgeText !== undefined) {
    head.appendChild(createEl("span", `count-pill ${badgeClass || ""}`, badgeText));
  }

  return head;
}

function createScoreGauge(score, color, label) {
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - score / 100);

  const wrap = createEl("div", "score-gauge-wrap");
  const gauge = createEl("div", "score-gauge");
  gauge.setAttribute("role", "img");
  gauge.setAttribute("aria-label", `Estimated resume match score ${score} percent, ${label}`);

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 168 168");
  svg.setAttribute("aria-hidden", "true");

  const track = document.createElementNS(SVG_NS, "circle");
  track.setAttribute("class", "score-gauge-track");
  track.setAttribute("cx", "84");
  track.setAttribute("cy", "84");
  track.setAttribute("r", String(radius));

  const progress = document.createElementNS(SVG_NS, "circle");
  progress.setAttribute("class", "score-gauge-fill");
  progress.setAttribute("cx", "84");
  progress.setAttribute("cy", "84");
  progress.setAttribute("r", String(radius));
  progress.style.stroke = color;
  progress.style.strokeDasharray = String(circumference);
  progress.style.strokeDashoffset = String(circumference);

  svg.appendChild(track);
  svg.appendChild(progress);
  gauge.appendChild(svg);

  const center = createEl("div", "score-gauge-center");
  center.appendChild(createEl("span", "score-value", `${score}%`));
  center.appendChild(createEl("span", "score-denominator", "Match Estimate"));
  gauge.appendChild(center);

  wrap.appendChild(gauge);
  wrap.appendChild(createEl("span", "score-gauge-caption", label));

  // Trigger smooth progress sweep on next animation frame
  window.requestAnimationFrame(() => {
    progress.style.strokeDashoffset = String(offset);
  });

  return wrap;
}

function createProgressItem(label, valueText, percent, color) {
  const wrap = createEl("div");
  const header = createEl("div", "progress-item-header");
  header.appendChild(createEl("span", "", label));
  header.appendChild(createEl("strong", "", valueText));

  const track = createEl("div", "progress-track");
  const fill = createEl("div", "progress-fill");
  fill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  if (color) fill.style.background = color;
  track.appendChild(fill);

  wrap.appendChild(header);
  wrap.appendChild(track);
  return wrap;
}

function splitParentheticalNote(raw) {
  const match = raw.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (match) {
    return { name: match[1].trim(), note: match[2].trim() };
  }
  return { name: raw, note: "" };
}

function createSkillCard({ title, subtitle, items, variant, emptyText }) {
  const isMatch = variant === "match";
  const card = createEl("article", "result-card");
  card.appendChild(
    createCardHeader({
      title,
      subtitle,
      iconType: isMatch ? "check" : "alert",
      iconClass: isMatch ? "icon-green" : "icon-amber",
      badgeText: `${items.length}`,
      badgeClass: isMatch ? "is-success" : "is-warning",
    })
  );

  if (items.length === 0) {
    card.appendChild(createEl("p", "empty-state-text", emptyText));
    return card;
  }

  const ul = createEl("ul", "skill-list");
  items.forEach((raw) => {
    const parsed = splitParentheticalNote(raw);
    const li = createEl("li", `skill-item ${isMatch ? "is-match" : "is-missing"}`);

    const indicator = createEl("span", "skill-indicator");
    indicator.appendChild(createIcon(isMatch ? "check" : "alert", 12));
    li.appendChild(indicator);

    const body = createEl("div", "skill-body");
    body.appendChild(createEl("p", "skill-name", parsed.name));
    if (parsed.note) {
      body.appendChild(createEl("p", "skill-note", parsed.note));
    } else {
      body.appendChild(
        createEl(
          "p",
          "skill-note",
          isMatch ? "Identified in submitted resume." : "Not found in submitted resume."
        )
      );
    }
    li.appendChild(body);
    ul.appendChild(li);
  });

  card.appendChild(ul);
  return card;
}

function createKeywordCard({ title, subtitle, items, variant, emptyText }) {
  const isMatch = variant === "match";
  const card = createEl("article", "result-card");
  card.appendChild(
    createCardHeader({
      title,
      subtitle,
      iconType: "tag",
      iconClass: isMatch ? "icon-blue" : "icon-amber",
      badgeText: `${items.length}`,
      badgeClass: isMatch ? "is-blue" : "is-warning",
    })
  );

  if (items.length === 0) {
    card.appendChild(createEl("p", "empty-state-text", emptyText));
    return card;
  }

  const list = createEl("div", "chip-list");
  items.forEach((item) => {
    list.appendChild(
      createEl(
        "span",
        `chip ${isMatch ? "chip-keyword-match" : "chip-keyword-missing"}`,
        item
      )
    );
  });
  card.appendChild(list);
  return card;
}

function createInsightCard({ title, subtitle, items, variant, emptyText }) {
  const isStrength = variant === "strength";
  const card = createEl("article", "result-card");
  card.appendChild(
    createCardHeader({
      title,
      subtitle,
      iconType: isStrength ? "check" : "alert",
      iconClass: isStrength ? "icon-green" : "icon-amber",
      badgeText: `${items.length}`,
      badgeClass: isStrength ? "is-success" : "is-warning",
    })
  );

  if (items.length === 0) {
    card.appendChild(createEl("p", "empty-state-text", emptyText));
    return card;
  }

  const ul = createEl("ul", "insight-list");
  items.forEach((text) => {
    const li = createEl(
      "li",
      `insight-item ${isStrength ? "is-strength" : "is-weakness"}`
    );
    li.appendChild(createEl("span", "insight-dot"));

    const content = createEl("div");
    if (!isStrength) {
      const qualMatch = text.match(/^(Missing qualification)\s*:\s*(.+)$/i);
      const infoMatch = text.match(/^(Missing information)\s*:\s*(.+)$/i);
      if (qualMatch) {
        content.appendChild(
          createEl("span", "insight-prefix is-qualification", "Missing Qualification")
        );
        content.appendChild(document.createTextNode(qualMatch[2]));
      } else if (infoMatch) {
        content.appendChild(
          createEl("span", "insight-prefix is-info", "Missing Info")
        );
        content.appendChild(document.createTextNode(infoMatch[2]));
      } else {
        content.textContent = text;
      }
    } else {
      content.textContent = text;
    }

    li.appendChild(content);
    ul.appendChild(li);
  });

  card.appendChild(ul);
  return card;
}

function createProseCard({ title, subtitle, iconType, iconClass, text, emptyText }) {
  const card = createEl("article", "result-card");
  card.appendChild(
    createCardHeader({ title, subtitle, iconType, iconClass })
  );
  const content = typeof text === "string" ? text.trim() : "";
  card.appendChild(
    createEl("p", content ? "analysis-prose" : "empty-state-text", content || emptyText)
  );
  return card;
}

function createImprovementsCard(items) {
  const card = createEl("article", "result-card");
  card.appendChild(
    createCardHeader({
      title: "Improvement Suggestions",
      subtitle: "Actionable edits grounded in your current resume",
      iconType: "bulb",
      iconClass: "icon-blue",
      badgeText: `${items.length}`,
      badgeClass: "is-blue",
    })
  );

  if (items.length === 0) {
    card.appendChild(
      createEl("p", "empty-state-text", "No improvement suggestions returned.")
    );
    return card;
  }

  const grid = createEl("div", "numbered-grid");
  items.forEach((item, index) => {
    const box = createEl("div", "numbered-card");
    box.appendChild(
      createEl("span", "numbered-badge", String(index + 1).padStart(2, "0"))
    );
    box.appendChild(createEl("p", "", item));
    grid.appendChild(box);
  });
  card.appendChild(grid);
  return card;
}

function splitTitleAndDetail(raw) {
  const colonIdx = raw.indexOf(":");
  if (colonIdx > 2 && colonIdx < 80) {
    return {
      title: raw.slice(0, colonIdx).trim(),
      detail: raw.slice(colonIdx + 1).trim(),
    };
  }
  return { title: "", detail: raw };
}

function createProjectsCard(items) {
  const card = createEl("article", "result-card");
  card.appendChild(
    createCardHeader({
      title: "Recommended Projects",
      subtitle: "Portfolio ideas designed to close your identified gaps",
      iconType: "code",
      iconClass: "icon-indigo",
      badgeText: `${items.length}`,
    })
  );

  if (items.length === 0) {
    card.appendChild(
      createEl("p", "empty-state-text", "No project recommendations returned.")
    );
    return card;
  }

  const grid = createEl("div", "project-grid");
  items.forEach((raw) => {
    const parsed = splitTitleAndDetail(raw);
    const box = createEl("div", "project-card");

    const iconWrap = createEl("span", "project-icon");
    iconWrap.appendChild(createIcon("layers", 15));
    box.appendChild(iconWrap);

    const body = createEl("div", "project-body");
    if (parsed.title) {
      body.appendChild(createEl("h4", "project-title", parsed.title));
      body.appendChild(createEl("p", "project-desc", parsed.detail));
    } else {
      body.appendChild(createEl("p", "project-desc", parsed.detail));
    }
    box.appendChild(body);
    grid.appendChild(box);
  });

  card.appendChild(grid);
  return card;
}

function parseRoadmapItem(raw, index) {
  const stripped = raw.replace(/^\d+[\.\)]\s*/, "").trim();
  const parsed = splitTitleAndDetail(stripped);
  return {
    phaseLabel: `Phase ${index + 1}`,
    title: parsed.title,
    activity: parsed.detail,
  };
}

function createRoadmapCard(items) {
  const card = createEl("article", "result-card");
  card.appendChild(
    createCardHeader({
      title: "Learning Roadmap",
      subtitle: "Ordered milestones prioritized by impact on the target role",
      iconType: "compass",
      iconClass: "icon-indigo",
      badgeText: `${items.length} ${items.length === 1 ? "step" : "steps"}`,
    })
  );

  if (items.length === 0) {
    card.appendChild(
      createEl("p", "empty-state-text", "No learning roadmap returned.")
    );
    return card;
  }

  const ol = createEl("ol", "roadmap-timeline");
  items.forEach((raw, index) => {
    const step = parseRoadmapItem(raw, index);
    const li = createEl("li", "roadmap-item");

    const rail = createEl("div", "roadmap-rail");
    rail.appendChild(createEl("span", "roadmap-node", String(index + 1)));
    li.appendChild(rail);

    const content = createEl("div", "roadmap-content");
    const phaseRow = createEl("div", "roadmap-phase-row");
    phaseRow.appendChild(createEl("span", "roadmap-phase-pill", step.phaseLabel));
    if (step.title) {
      phaseRow.appendChild(createEl("strong", "roadmap-skill-title", step.title));
    }
    content.appendChild(phaseRow);
    content.appendChild(createEl("p", "roadmap-activity", step.activity));

    li.appendChild(content);
    ol.appendChild(li);
  });

  card.appendChild(ol);
  return card;
}

/**
 * Safely renders the 13-field structured Gemini response into the dashboard.
 */
function renderResults(analysis, meta = {}) {
  const rawScore = Number(analysis?.match_score);
  const score = Number.isFinite(rawScore) ? Math.min(100, Math.max(0, Math.round(rawScore))) : 0;
  const band = getScoreBand(score);

  const matchingSkills = normalizeStringList(analysis?.matching_skills);
  const missingSkills = normalizeStringList(analysis?.missing_skills);
  const matchingKeywords = normalizeStringList(analysis?.matching_keywords);
  const missingKeywords = normalizeStringList(analysis?.missing_keywords);
  const strengths = normalizeStringList(analysis?.strengths);
  const weaknesses = normalizeStringList(analysis?.weaknesses);
  const improvements = normalizeStringList(analysis?.improvement_suggestions);
  const projects = normalizeStringList(analysis?.recommended_projects);
  const roadmap = normalizeStringList(analysis?.learning_roadmap);

  elements.results.replaceChildren();

  // Dashboard Header
  const header = createEl("div", "results-header");
  const titleBlock = createEl("div", "results-title-block");
  titleBlock.appendChild(createEl("h2", "", "AI Analysis Results"));
  const roleLabel = meta.companyName
    ? `${meta.jobTitle} at ${meta.companyName}`
    : meta.jobTitle || "";
  if (roleLabel) {
    titleBlock.appendChild(createEl("p", "results-role-meta", `Target Role: ${roleLabel}`));
  }
  header.appendChild(titleBlock);

  const headerActions = createEl("div", "results-header-actions");
  if (meta.model) {
    const modelPill = createEl("span", "meta-pill");
    modelPill.appendChild(createIcon("sparkle", 12));
    modelPill.appendChild(document.createTextNode(meta.model));
    headerActions.appendChild(modelPill);
  }
  const editInputsBtn = createEl("button", "btn btn-secondary", "Edit & Re-Analyze");
  editInputsBtn.type = "button";
  editInputsBtn.addEventListener("click", () => {
    elements.analyzerSection.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => elements.resume.focus({ preventScroll: true }), 350);
  });
  headerActions.appendChild(editInputsBtn);
  header.appendChild(headerActions);
  elements.results.appendChild(header);

  // A. Match Score + B. Overall Summary Hero Card
  const scoreCard = createEl("article", "result-card score-hero-card");
  const scoreLayout = createEl("div", "score-layout");

  scoreLayout.appendChild(createScoreGauge(score, band.color, band.label));

  const summaryBlock = createEl("div", "score-summary-block");
  const bandRow = createEl("div", "score-band-row");
  bandRow.appendChild(createEl("span", "score-kicker", "Estimated Resume Match Score"));
  bandRow.appendChild(createEl("span", `score-badge ${band.badgeClass}`, band.label));
  summaryBlock.appendChild(bandRow);

  const summaryBox = createEl("div", "overall-summary-box");
  summaryBox.appendChild(createEl("p", "overall-summary-label", "Overall Summary"));
  summaryBox.appendChild(
    createEl(
      "p",
      "score-summary-text",
      (analysis?.overall_summary || "").trim() || band.interpretation
    )
  );
  summaryBlock.appendChild(summaryBox);

  const note = createEl("p", "score-rubric-note");
  note.appendChild(createIcon("shield", 14));
  note.appendChild(
    document.createTextNode(
      "Estimated match score based on a transparent 100-point rubric — not an official or guaranteed ATS score."
    )
  );
  summaryBlock.appendChild(note);

  scoreLayout.appendChild(summaryBlock);
  scoreCard.appendChild(scoreLayout);

  const skillPct = calcCoveragePercent(matchingSkills, missingSkills);
  const keywordPct = calcCoveragePercent(matchingKeywords, missingKeywords);
  const progressGrid = createEl("div", "progress-grid");
  progressGrid.appendChild(
    createProgressItem("Overall Rubric Score", `${score}%`, score, band.color)
  );
  progressGrid.appendChild(
    createProgressItem(
      "Technical Skill Coverage",
      skillPct === null ? "N/A" : `${skillPct}%`,
      skillPct ?? 0,
      "#2563eb"
    )
  );
  progressGrid.appendChild(
    createProgressItem(
      "Keyword Alignment",
      keywordPct === null ? "N/A" : `${keywordPct}%`,
      keywordPct ?? 0,
      "#4f46e5"
    )
  );
  scoreCard.appendChild(progressGrid);
  elements.results.appendChild(scoreCard);

  // C. Skill Match Analysis
  const skillsGrid = createEl("div", "dashboard-grid-2");
  skillsGrid.appendChild(
    createSkillCard({
      title: "Matching Skills",
      subtitle: "Technical skills confirmed from your resume text",
      items: matchingSkills,
      variant: "match",
      emptyText: "No directly matching technical skills were detected.",
    })
  );
  skillsGrid.appendChild(
    createSkillCard({
      title: "Missing Skills",
      subtitle: "Required or preferred skills absent from your resume",
      items: missingSkills,
      variant: "missing",
      emptyText: "No missing required technical skills identified.",
    })
  );
  elements.results.appendChild(skillsGrid);

  // D. Keyword Analysis
  const keywordsGrid = createEl("div", "dashboard-grid-2");
  keywordsGrid.appendChild(
    createKeywordCard({
      title: "Matching Keywords",
      subtitle: "Role terminology aligned with the job description",
      items: matchingKeywords,
      variant: "match",
      emptyText: "No strong matching keywords identified.",
    })
  );
  keywordsGrid.appendChild(
    createKeywordCard({
      title: "Missing Keywords",
      subtitle: "Important terms to address naturally if applicable",
      items: missingKeywords,
      variant: "missing",
      emptyText: "No missing priority keywords identified.",
    })
  );
  elements.results.appendChild(keywordsGrid);

  // E. Strengths & Weaknesses
  const swGrid = createEl("div", "dashboard-grid-2");
  swGrid.appendChild(
    createInsightCard({
      title: "Resume Strengths",
      subtitle: "What currently stands out for this role",
      items: strengths,
      variant: "strength",
      emptyText: "No specific strengths were highlighted.",
    })
  );
  swGrid.appendChild(
    createInsightCard({
      title: "Resume Weaknesses & Gaps",
      subtitle: "Missing qualifications vs. omitted details",
      items: weaknesses,
      variant: "weakness",
      emptyText: "No major weaknesses were flagged.",
    })
  );
  elements.results.appendChild(swGrid);

  // F. Experience Analysis & G. Education Analysis
  const backgroundGrid = createEl("div", "dashboard-grid-2");
  backgroundGrid.appendChild(
    createProseCard({
      title: "Experience Analysis",
      subtitle: "Work history, internships, and project relevance",
      iconType: "briefcase",
      iconClass: "icon-blue",
      text: analysis?.experience_analysis,
      emptyText: "No experience analysis provided.",
    })
  );
  backgroundGrid.appendChild(
    createProseCard({
      title: "Education Analysis",
      subtitle: "Degree alignment, coursework, and credentials",
      iconType: "cap",
      iconClass: "icon-indigo",
      text: analysis?.education_analysis,
      emptyText: "No education analysis provided.",
    })
  );
  elements.results.appendChild(backgroundGrid);

  // H. Improvement Suggestions
  elements.results.appendChild(createImprovementsCard(improvements));

  // I. Recommended Projects & J. Learning Roadmap
  const growthGrid = createEl("div", "dashboard-grid-2");
  growthGrid.appendChild(createProjectsCard(projects));
  growthGrid.appendChild(createRoadmapCard(roadmap));
  elements.results.appendChild(growthGrid);

  elements.overviewSection.hidden = true;
  elements.results.hidden = false;
  elements.results.scrollIntoView({ behavior: "smooth", block: "start" });
}

function setSubmittingState(isLoading) {
  elements.analyzeBtn.disabled = isLoading || uploadBusyCount.active > 0;
  elements.analyzeBtn.setAttribute("aria-busy", String(isLoading));
  elements.analyzeBtn.replaceChildren();

  if (isLoading) {
    elements.analyzeBtn.appendChild(createEl("span", "spinner"));
    elements.analyzeBtn.appendChild(createEl("span", "btn-label", "Analyzing..."));
  } else {
    elements.analyzeBtn.appendChild(createIcon("sparkle", 16));
    elements.analyzeBtn.appendChild(createEl("span", "btn-label", "Analyze My Resume"));
  }
}

/* ── Shared Local PDF & DOCX File Extraction Utilities ── */

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileExtension(filename) {
  const name = String(filename || "").toLowerCase();
  const idx = name.lastIndexOf(".");
  return idx === -1 ? "" : name.slice(idx + 1);
}

function validateUploadedFile(file) {
  if (!file) {
    return { valid: false, error: "Please upload a PDF or DOCX file." };
  }

  const ext = getFileExtension(file.name);
  if (!UPLOAD_CONFIG.allowedExtensions.has(ext)) {
    return { valid: false, error: "Please upload a PDF or DOCX file." };
  }

  const mime = String(file.type || "").toLowerCase();
  if (ext === "pdf" && !UPLOAD_CONFIG.pdfMimes.has(mime)) {
    return { valid: false, error: "Please upload a PDF or DOCX file." };
  }
  if (ext === "docx" && !UPLOAD_CONFIG.docxMimes.has(mime)) {
    return { valid: false, error: "Please upload a PDF or DOCX file." };
  }

  if (file.size === 0) {
    return {
      valid: false,
      error: "The selected file is empty. Please upload a valid PDF or DOCX file.",
    };
  }

  if (file.size > UPLOAD_CONFIG.maxBytes) {
    return { valid: false, error: "File size exceeds the 5 MB limit." };
  }

  return { valid: true, ext };
}

function hasValidMagicBytes(bytes, ext) {
  if (ext === "pdf") {
    return (
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    );
  }
  if (ext === "docx") {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      ((bytes[2] === 0x03 && bytes[3] === 0x04) ||
        (bytes[2] === 0x05 && bytes[3] === 0x06) ||
        (bytes[2] === 0x07 && bytes[3] === 0x08))
    );
  }
  return false;
}

function normalizeExtractedText(text) {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u0000/g, "")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function loadPdfJs() {
  if (!pdfjsModulePromise) {
    const moduleUrl = new URL("./vendor/pdf.min.mjs", window.location.href).href;
    const workerUrl = new URL("./vendor/pdf.worker.min.mjs", window.location.href).href;
    pdfjsModulePromise = import(moduleUrl).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = workerUrl;
      return lib;
    });
  }
  return pdfjsModulePromise;
}

function buildPageTextFromPdfItems(items) {
  const lines = [];
  let currentParts = [];
  let lastY = null;
  const lineHeights = [];

  for (const item of items) {
    if (!item || typeof item.str !== "string") continue;
    const text = item.str;
    const y = Array.isArray(item.transform) ? item.transform[5] : null;
    const height = Math.abs(Number(item.height) || 0);
    if (height > 0) lineHeights.push(height);

    if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) {
      lines.push({ y: lastY, text: currentParts.join(" ").replace(/\s+/g, " ").trim() });
      currentParts = [];
    }

    if (text.trim()) {
      currentParts.push(text.trim());
    }

    if (item.hasEOL) {
      lines.push({ y: y ?? lastY, text: currentParts.join(" ").replace(/\s+/g, " ").trim() });
      currentParts = [];
      lastY = null;
      continue;
    }

    if (y !== null) lastY = y;
  }

  if (currentParts.length > 0) {
    lines.push({ y: lastY, text: currentParts.join(" ").replace(/\s+/g, " ").trim() });
  }

  const avgHeight =
    lineHeights.length > 0
      ? lineHeights.reduce((sum, h) => sum + h, 0) / lineHeights.length
      : 11;
  const paragraphGap = Math.max(14, avgHeight * 1.45);

  const output = [];
  let prevY = null;
  for (const line of lines) {
    if (!line.text) continue;
    if (prevY !== null && line.y !== null && Math.abs(prevY - line.y) > paragraphGap) {
      output.push("");
    }
    output.push(line.text);
    if (line.y !== null) prevY = line.y;
  }

  return output.join("\n");
}

async function extractPdfText(arrayBuffer) {
  const pdfjsLib = await loadPdfJs();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    verbosity: 0,
  });

  try {
    const pdf = await loadingTask.promise;
    const pageTexts = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent({ includeMarkedContent: false });
      const pageText = buildPageTextFromPdfItems(textContent.items || []);
      if (pageText.trim()) {
        pageTexts.push(pageText);
      }
      page.cleanup();
    }

    return {
      text: normalizeExtractedText(pageTexts.join("\n\n")),
      meta: `${pdf.numPages} ${pdf.numPages === 1 ? "page" : "pages"} extracted`,
    };
  } finally {
    if (loadingTask && typeof loadingTask.destroy === "function") {
      await loadingTask.destroy();
    }
  }
}

async function extractDocxText(arrayBuffer) {
  if (!window.mammoth || typeof window.mammoth.extractRawText !== "function") {
    throw new Error("DOCX_LIB_MISSING");
  }
  const result = await window.mammoth.extractRawText({ arrayBuffer });
  return {
    text: normalizeExtractedText(result?.value || ""),
    meta: "DOCX text extracted",
  };
}

/**
 * Reusable upload controller powering both Candidate Resume and Job Description cards.
 */
function createDocumentUploader(cfg) {
  let busy = false;
  let dragDepth = 0;

  const fileInput = document.getElementById(cfg.fileInputId);
  const dropzone = document.getElementById(cfg.dropzoneId);
  const browseBtn = document.getElementById(cfg.browseBtnId);
  const fileCard = document.getElementById(cfg.fileCardId);
  const fileBadge = document.getElementById(cfg.fileBadgeId);
  const fileName = document.getElementById(cfg.fileNameId);
  const fileMeta = document.getElementById(cfg.fileMetaId);
  const replaceBtn = document.getElementById(cfg.replaceBtnId);
  const removeBtn = document.getElementById(cfg.removeBtnId);
  const statusEl = document.getElementById(cfg.statusId);
  const textarea = cfg.textarea;
  const counterEl = cfg.counterEl;
  const errorEl = cfg.errorEl;

  function setStatus(type, message) {
    statusEl.replaceChildren();
    statusEl.className = "upload-status";
    if (!message) {
      statusEl.hidden = true;
      return;
    }
    statusEl.classList.add(`is-${type}`);
    statusEl.setAttribute("role", type === "error" ? "alert" : "status");
    if (type === "loading") {
      statusEl.appendChild(createEl("span", "spinner"));
    }
    statusEl.appendChild(createEl("span", "", message));
    statusEl.hidden = false;
  }

  function setBusy(nextBusy) {
    if (nextBusy === busy) return;
    busy = nextBusy;
    uploadBusyCount.active += nextBusy ? 1 : -1;
    uploadBusyCount.active = Math.max(0, uploadBusyCount.active);

    dropzone.classList.toggle("is-busy", busy);
    browseBtn.disabled = busy;
    replaceBtn.disabled = busy;
    removeBtn.disabled = busy;
    elements.analyzeBtn.disabled = uploadBusyCount.active > 0 || Boolean(activeController);
  }

  function showCard(file, ext, extraMeta) {
    fileBadge.textContent = ext.toUpperCase();
    fileBadge.className = `file-type-badge is-${ext}`;
    fileName.textContent = file.name;
    fileName.title = file.name;
    fileMeta.textContent = [formatFileSize(file.size), extraMeta].filter(Boolean).join(" · ");
    dropzone.hidden = true;
    fileCard.hidden = false;
  }

  function clearState({ clearText = false } = {}) {
    fileInput.value = "";
    fileName.textContent = "";
    fileName.removeAttribute("title");
    fileMeta.textContent = "";
    fileCard.hidden = true;
    dropzone.hidden = false;
    setStatus("", "");

    if (clearText) {
      textarea.value = "";
      setFieldError(textarea, errorEl, "");
      updateCounter(textarea, counterEl, cfg.minChars, cfg.maxChars);
    }
  }

  async function processFile(file) {
    if (busy) return;

    const check = validateUploadedFile(file);
    if (!check.valid) {
      fileInput.value = "";
      setStatus("error", check.error);
      return;
    }

    setBusy(true);
    setStatus("loading", `Extracting text from ${check.ext.toUpperCase()} file...`);

    try {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);

      if (!hasValidMagicBytes(bytes, check.ext)) {
        setStatus(
          "error",
          `Unable to extract ${cfg.labelLower} text. Please try another file or paste the text manually.`
        );
        return;
      }

      const extracted =
        check.ext === "pdf"
          ? await extractPdfText(arrayBuffer)
          : await extractDocxText(arrayBuffer);

      if (!extracted.text) {
        const emptyMsg =
          check.ext === "pdf"
            ? `No readable text found in this PDF (it may be empty, scanned, or image-only). Please try another PDF or paste the text manually.`
            : `No readable text found in this DOCX file. Please try another file or paste the text manually.`;
        setStatus("error", emptyMsg);
        return;
      }

      let finalText = extracted.text;
      let statusType = "success";
      let statusMessage = `${cfg.labelTitle} uploaded and text extracted successfully!`;
      let cardMeta = extracted.meta;

      if (finalText.length > cfg.maxChars) {
        finalText = finalText.slice(0, cfg.maxChars);
        statusType = "warning";
        statusMessage = `${cfg.labelTitle} extracted, but trimmed to the ${cfg.maxChars.toLocaleString()}-character limit. Please review before analyzing.`;
        cardMeta = `${extracted.meta} (trimmed)`;
      } else if (finalText.length < cfg.minChars) {
        statusType = "error";
        statusMessage = `Please provide at least ${cfg.minChars} characters of ${cfg.labelLower} text.`;
      }

      textarea.value = finalText;
      setFieldError(textarea, errorEl, "");
      updateCounter(textarea, counterEl, cfg.minChars, cfg.maxChars);
      showCard(file, check.ext, cardMeta);
      setStatus(statusType, statusMessage);
    } catch (error) {
      if (error?.name === "PasswordException") {
        setStatus(
          "error",
          "This PDF is password-protected. Please remove the password or paste the text manually."
        );
      } else {
        setStatus(
          "error",
          `Unable to extract ${cfg.labelLower} text. Please try another file or paste the text manually.`
        );
      }
    } finally {
      fileInput.value = "";
      setBusy(false);
    }
  }

  browseBtn.addEventListener("click", () => {
    if (busy) return;
    fileInput.value = "";
    fileInput.click();
  });

  replaceBtn.addEventListener("click", () => {
    if (busy) return;
    fileInput.value = "";
    fileInput.click();
  });

  removeBtn.addEventListener("click", () => {
    if (busy) return;
    clearState({ clearText: true });
    textarea.focus();
  });

  fileInput.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    processFile(file);
  });

  dropzone.addEventListener("dragenter", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    dragDepth += 1;
    dropzone.classList.add("is-dragover");
  });

  dropzone.addEventListener("dragover", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });

  dropzone.addEventListener("dragleave", (event) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      dropzone.classList.remove("is-dragover");
    }
  });

  dropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepth = 0;
    dropzone.classList.remove("is-dragover");
    if (busy) return;

    const files = event.dataTransfer?.files;
    if (!files || files.length === 0) return;
    if (files.length > 1) {
      setStatus("error", "Please drop only one PDF or DOCX file at a time.");
      return;
    }
    processFile(files[0]);
  });

  return { clearState };
}

const resumeUploader = createDocumentUploader({
  fileInputId: "resumeFile",
  dropzoneId: "resumeDropzone",
  browseBtnId: "browseResumeBtn",
  fileCardId: "uploadedFileCard",
  fileBadgeId: "uploadedFileBadge",
  fileNameId: "uploadedFileName",
  fileMetaId: "uploadedFileMeta",
  replaceBtnId: "replaceFileBtn",
  removeBtnId: "removeFileBtn",
  statusId: "uploadStatus",
  textarea: elements.resume,
  counterEl: elements.resumeCount,
  errorEl: elements.resumeError,
  minChars: LIMITS.resumeMin,
  maxChars: LIMITS.resumeMax,
  labelTitle: "Resume",
  labelLower: "resume",
});

const jobDescUploader = createDocumentUploader({
  fileInputId: "jobDescFile",
  dropzoneId: "jobDescDropzone",
  browseBtnId: "browseJobDescBtn",
  fileCardId: "jdUploadedFileCard",
  fileBadgeId: "jdUploadedFileBadge",
  fileNameId: "jdUploadedFileName",
  fileMetaId: "jdUploadedFileMeta",
  replaceBtnId: "replaceJobDescBtn",
  removeBtnId: "removeJobDescBtn",
  statusId: "jobDescUploadStatus",
  textarea: elements.jobDesc,
  counterEl: elements.jobDescCount,
  errorEl: elements.jobDescError,
  minChars: LIMITS.jobDescMin,
  maxChars: LIMITS.jobDescMax,
  labelTitle: "Job description",
  labelLower: "job description",
});

/* ── Reset & Submit Handlers ── */

function handleReset() {
  if (activeController) {
    isTimeoutAbort = false;
    activeController.abort();
    activeController = null;
  }

  setSubmittingState(false);
  resumeUploader.clearState({ clearText: true });
  jobDescUploader.clearState({ clearText: true });
  elements.form.reset();
  clearAllErrors();
  clearBanner();
  elements.results.replaceChildren();
  elements.results.hidden = true;
  elements.overviewSection.hidden = false;
  updateCounter(elements.resume, elements.resumeCount, LIMITS.resumeMin, LIMITS.resumeMax);
  updateCounter(elements.jobDesc, elements.jobDescCount, LIMITS.jobDescMin, LIMITS.jobDescMax);
  elements.jobTitle.focus();
}

async function handleSubmit(event) {
  event.preventDefault();
  if (activeController || uploadBusyCount.active > 0) return;

  clearBanner();

  const payload = validateInputs();
  if (!payload) return;

  if (window.location.protocol === "file:") {
    showBanner(
      "error",
      "Backend server required for AI analysis.",
      "You opened index.html directly from disk (file://). Start the local server with `npm start` and open http://localhost:3000 so /api/analyze can run securely."
    );
    return;
  }

  const controller = new AbortController();
  activeController = controller;
  isTimeoutAbort = false;
  const timeoutId = window.setTimeout(() => {
    isTimeoutAbort = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  setSubmittingState(true);
  elements.results.hidden = true;
  elements.results.replaceChildren();
  elements.overviewSection.hidden = false;
  showBanner(
    "loading",
    "Analyzing your resume against the target role...",
    "Evaluating skills, keywords, experience, and building your roadmap. Usually takes 5–15 seconds."
  );

  try {
    const response = await fetch(API_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const serverMsg =
        (data && typeof data.error === "string" && data.error.trim()) ||
        `Request failed with status ${response.status}.`;
      throw new Error(serverMsg);
    }

    const analysis = data?.analysis;
    if (
      !analysis ||
      typeof analysis !== "object" ||
      typeof analysis.match_score !== "number" ||
      !Number.isFinite(analysis.match_score)
    ) {
      throw new Error("Server returned an unexpected analysis format. Please try again.");
    }

    showBanner(
      "success",
      "Analysis complete!",
      "Review your estimated match score, gaps, and personalized roadmap below."
    );
    renderResults(analysis, {
      jobTitle: payload.jobTitle,
      companyName: payload.companyName,
      model: typeof data?.meta?.model === "string" ? data.meta.model : "",
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      if (isTimeoutAbort) {
        showBanner(
          "error",
          "Analysis timed out.",
          "The server took too long to respond. Please check your connection and try again."
        );
      }
      return;
    }

    const message =
      error instanceof Error && error.message
        ? error.message
        : "Unable to reach the analysis server. Please try again.";

    showBanner("error", "Analysis could not be completed.", message);
  } finally {
    window.clearTimeout(timeoutId);
    if (activeController === controller) {
      activeController = null;
      isTimeoutAbort = false;
      setSubmittingState(false);
    }
  }
}

/* ── Navigation, Mobile Drawer & Back-to-Top ── */

function closeMobileNav() {
  if (!elements.navLinks || !elements.mobileMenuBtn) return;
  elements.navLinks.classList.remove("is-open");
  elements.mobileMenuBtn.setAttribute("aria-expanded", "false");
}

if (elements.mobileMenuBtn && elements.navLinks) {
  elements.mobileMenuBtn.addEventListener("click", () => {
    const isOpen = elements.navLinks.classList.toggle("is-open");
    elements.mobileMenuBtn.setAttribute("aria-expanded", String(isOpen));
  });

  elements.navLinks.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", closeMobileNav);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMobileNav();
  });
}

if (elements.heroCtaBtn && elements.analyzerSection) {
  elements.heroCtaBtn.addEventListener("click", (event) => {
    event.preventDefault();
    elements.analyzerSection.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

if (elements.backToTopBtn) {
  window.addEventListener(
    "scroll",
    () => {
      elements.backToTopBtn.hidden = window.scrollY < 420;
    },
    { passive: true }
  );

  elements.backToTopBtn.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

// Form & counter listeners
elements.form.addEventListener("submit", handleSubmit);
elements.resetBtn.addEventListener("click", handleReset);

elements.jobTitle.addEventListener("input", () => {
  setFieldError(elements.jobTitle, elements.jobTitleError, "");
});

elements.resume.addEventListener("input", () => {
  setFieldError(elements.resume, elements.resumeError, "");
  updateCounter(elements.resume, elements.resumeCount, LIMITS.resumeMin, LIMITS.resumeMax);
});

elements.jobDesc.addEventListener("input", () => {
  setFieldError(elements.jobDesc, elements.jobDescError, "");
  updateCounter(elements.jobDesc, elements.jobDescCount, LIMITS.jobDescMin, LIMITS.jobDescMax);
});

// Initialize counters on load
updateCounter(elements.resume, elements.resumeCount, LIMITS.resumeMin, LIMITS.resumeMax);
updateCounter(elements.jobDesc, elements.jobDescCount, LIMITS.jobDescMin, LIMITS.jobDescMax);
