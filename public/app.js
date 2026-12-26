/* ═══════════════════════════════════════════════════
   AI Career Copilot — Frontend Application Logic
   Phase 5: Connected securely to POST /api/analyze
   (No API keys in browser code; no innerHTML injection)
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
let isExtractingFile = false;
let pdfjsModulePromise = null;
let dropzoneDragDepth = 0;

const elements = {
  form: document.getElementById("analyzerForm"),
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
  resumeFile: document.getElementById("resumeFile"),
  resumeDropzone: document.getElementById("resumeDropzone"),
  browseResumeBtn: document.getElementById("browseResumeBtn"),
  uploadedFileCard: document.getElementById("uploadedFileCard"),
  uploadedFileBadge: document.getElementById("uploadedFileBadge"),
  uploadedFileName: document.getElementById("uploadedFileName"),
  uploadedFileMeta: document.getElementById("uploadedFileMeta"),
  replaceFileBtn: document.getElementById("replaceFileBtn"),
  removeFileBtn: document.getElementById("removeFileBtn"),
  uploadStatus: document.getElementById("uploadStatus"),
};

/**
 * Helper to create DOM elements safely using textContent (prevents XSS).
 */
function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) {
    el.textContent = String(text);
  }
  return el;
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
      `Please paste at least ${LIMITS.resumeMin} characters of resume content.`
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
      `Please paste at least ${LIMITS.jobDescMin} characters of the job description.`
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
    return { label: "Strong Match", badgeClass: "strong", color: "#15803d" };
  }
  if (score >= 45) {
    return { label: "Moderate Match", badgeClass: "moderate", color: "#b45309" };
  }
  return { label: "Early / Low Match", badgeClass: "low", color: "#b91c1c" };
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

function createChipCard(title, items, chipClass, emptyText) {
  const card = createEl("article", "result-card");
  card.appendChild(createEl("h3", "result-card-title", title));

  if (items.length === 0) {
    card.appendChild(createEl("p", "empty-state-text", emptyText));
    return card;
  }

  const list = createEl("div", "chip-list");
  items.forEach((item) => {
    list.appendChild(createEl("span", `chip ${chipClass}`, item));
  });
  card.appendChild(list);
  return card;
}

function createListCard(title, items, listClass, emptyText) {
  const card = createEl("article", "result-card");
  card.appendChild(createEl("h3", "result-card-title", title));

  if (items.length === 0) {
    card.appendChild(createEl("p", "empty-state-text", emptyText));
    return card;
  }

  const ul = createEl("ul", `bullet-list ${listClass}`);
  items.forEach((item) => {
    ul.appendChild(createEl("li", "", item));
  });
  card.appendChild(ul);
  return card;
}

function createProseCard(title, text, emptyText) {
  const card = createEl("article", "result-card");
  card.appendChild(createEl("h3", "result-card-title", title));
  const content = typeof text === "string" ? text.trim() : "";
  card.appendChild(
    createEl("p", content ? "analysis-prose" : "empty-state-text", content || emptyText)
  );
  return card;
}

function createProgressItem(label, valueText, percent, color) {
  const wrap = createEl("div");
  const header = createEl("div", "progress-item-header");
  header.appendChild(createEl("span", "", label));
  header.appendChild(createEl("span", "", valueText));

  const track = createEl("div", "progress-track");
  const fill = createEl("div", "progress-fill");
  fill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  if (color) fill.style.background = color;
  track.appendChild(fill);

  wrap.appendChild(header);
  wrap.appendChild(track);
  return wrap;
}

/**
 * Safely renders the 13-field structured Gemini response into the dashboard.
 * Ready for Phase 5 when POST /api/analyze is wired up.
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

  // Header
  const header = createEl("div", "results-header");
  header.appendChild(createEl("h2", "", "Analysis Results"));
  const metaParts = [];
  if (meta.jobTitle) {
    metaParts.push(
      meta.companyName ? `${meta.jobTitle} at ${meta.companyName}` : meta.jobTitle
    );
  }
  if (meta.model) {
    metaParts.push(meta.model);
  }
  if (metaParts.length > 0) {
    header.appendChild(createEl("span", "results-role-meta", metaParts.join(" · ")));
  }
  elements.results.appendChild(header);

  // Score + Summary + Progress Card
  const scoreCard = createEl("article", "result-card");
  const scoreLayout = createEl("div", "score-layout");

  const ring = createEl("div", "score-ring");
  ring.style.setProperty("--score-deg", `${(score / 100) * 360}deg`);
  ring.style.setProperty("--score-color", band.color);
  ring.setAttribute("role", "img");
  ring.setAttribute("aria-label", `Match score ${score} out of 100, ${band.label}`);
  ring.appendChild(createEl("span", "score-value", String(score)));
  ring.appendChild(createEl("span", "score-denominator", "out of 100"));

  const summaryBlock = createEl("div", "score-summary-block");
  const bandRow = createEl("div", "score-band-row");
  bandRow.appendChild(createEl("span", "result-card-title", "Estimated Role Match"));
  bandRow.appendChild(createEl("span", `score-badge ${band.badgeClass}`, band.label));

  summaryBlock.appendChild(bandRow);
  summaryBlock.appendChild(
    createEl(
      "p",
      "score-summary-text",
      (analysis?.overall_summary || "").trim() || "No overall summary was returned."
    )
  );
  summaryBlock.appendChild(
    createEl(
      "p",
      "score-rubric-note",
      "This is an AI-generated estimate using a transparent matching rubric, not an official ATS score or hiring guarantee."
    )
  );

  scoreLayout.appendChild(ring);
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

  // Skills Grid
  const skillsGrid = createEl("div", "dashboard-grid-2");
  skillsGrid.appendChild(
    createChipCard(
      "Matching Technical Skills",
      matchingSkills,
      "chip-match",
      "No directly matching technical skills were detected."
    )
  );
  skillsGrid.appendChild(
    createChipCard(
      "Missing Technical Skills",
      missingSkills,
      "chip-missing",
      "No missing required technical skills identified."
    )
  );
  elements.results.appendChild(skillsGrid);

  // Keywords Grid
  const keywordsGrid = createEl("div", "dashboard-grid-2");
  keywordsGrid.appendChild(
    createChipCard(
      "Matching Keywords",
      matchingKeywords,
      "chip-keyword-match",
      "No strong matching keywords identified."
    )
  );
  keywordsGrid.appendChild(
    createChipCard(
      "Missing Keywords",
      missingKeywords,
      "chip-keyword-missing",
      "No missing priority keywords identified."
    )
  );
  elements.results.appendChild(keywordsGrid);

  // Strengths & Weaknesses
  const swGrid = createEl("div", "dashboard-grid-2");
  swGrid.appendChild(
    createListCard(
      "Resume Strengths",
      strengths,
      "list-success",
      "No specific strengths were highlighted."
    )
  );
  swGrid.appendChild(
    createListCard(
      "Resume Weaknesses & Gaps",
      weaknesses,
      "list-danger",
      "No major weaknesses were flagged."
    )
  );
  elements.results.appendChild(swGrid);

  // Experience & Education
  const backgroundGrid = createEl("div", "dashboard-grid-2");
  backgroundGrid.appendChild(
    createProseCard(
      "Experience & Project Relevance",
      analysis?.experience_analysis,
      "No experience analysis provided."
    )
  );
  backgroundGrid.appendChild(
    createProseCard(
      "Education Relevance",
      analysis?.education_analysis,
      "No education analysis provided."
    )
  );
  elements.results.appendChild(backgroundGrid);

  // Actionable Improvements
  elements.results.appendChild(
    createListCard(
      "Actionable Resume Improvements",
      improvements,
      "",
      "No improvement suggestions returned."
    )
  );

  // Projects & Learning Roadmap
  const growthGrid = createEl("div", "dashboard-grid-2");
  growthGrid.appendChild(
    createListCard(
      "Recommended Projects to Build",
      projects,
      "list-indigo",
      "No project recommendations returned."
    )
  );
  growthGrid.appendChild(
    createListCard(
      "Suggested Learning Roadmap",
      roadmap,
      "list-indigo",
      "No learning roadmap returned."
    )
  );
  elements.results.appendChild(growthGrid);

  elements.overviewSection.hidden = true;
  elements.results.hidden = false;
  elements.results.scrollIntoView({ behavior: "smooth", block: "start" });
}

function setSubmittingState(isLoading) {
  elements.analyzeBtn.disabled = isLoading;
  elements.analyzeBtn.setAttribute("aria-busy", String(isLoading));
  elements.analyzeBtn.replaceChildren();

  if (isLoading) {
    elements.analyzeBtn.appendChild(createEl("span", "spinner"));
    elements.analyzeBtn.appendChild(createEl("span", "btn-label", "Analyzing..."));
  } else {
    elements.analyzeBtn.appendChild(createEl("span", "btn-label", "Analyze Resume"));
  }
}

/* ── Resume File Upload & Local Text Extraction (PDF / DOCX) ── */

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

function setUploadStatus(type, message) {
  elements.uploadStatus.replaceChildren();
  elements.uploadStatus.className = "upload-status";

  if (!message) {
    elements.uploadStatus.hidden = true;
    return;
  }

  elements.uploadStatus.classList.add(`is-${type}`);
  elements.uploadStatus.setAttribute("role", type === "error" ? "alert" : "status");

  if (type === "loading") {
    elements.uploadStatus.appendChild(createEl("span", "spinner"));
  }
  elements.uploadStatus.appendChild(createEl("span", "", message));
  elements.uploadStatus.hidden = false;
}

function setUploadBusy(busy) {
  isExtractingFile = busy;
  elements.resumeDropzone.classList.toggle("is-busy", busy);
  elements.browseResumeBtn.disabled = busy;
  elements.replaceFileBtn.disabled = busy;
  elements.removeFileBtn.disabled = busy;
  elements.analyzeBtn.disabled = busy || Boolean(activeController);
}

function showUploadedFileCard(file, ext, extraMeta) {
  elements.uploadedFileBadge.textContent = ext.toUpperCase();
  elements.uploadedFileBadge.className = `file-type-badge is-${ext}`;
  elements.uploadedFileName.textContent = file.name;
  elements.uploadedFileName.title = file.name;

  const metaParts = [formatFileSize(file.size)];
  if (extraMeta) metaParts.push(extraMeta);
  elements.uploadedFileMeta.textContent = metaParts.join(" · ");

  elements.resumeDropzone.hidden = true;
  elements.uploadedFileCard.hidden = false;
}

function clearUploadedFileState({ clearText = false } = {}) {
  elements.resumeFile.value = "";
  elements.uploadedFileName.textContent = "";
  elements.uploadedFileName.removeAttribute("title");
  elements.uploadedFileMeta.textContent = "";
  elements.uploadedFileCard.hidden = true;
  elements.resumeDropzone.hidden = false;
  setUploadStatus("", "");

  if (clearText) {
    elements.resume.value = "";
    setFieldError(elements.resume, elements.resumeError, "");
    updateCounter(elements.resume, elements.resumeCount, LIMITS.resumeMin, LIMITS.resumeMax);
  }
}

function validateResumeFile(file) {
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
      error: "The selected file is empty. Please upload a valid PDF or DOCX resume.",
    };
  }

  if (file.size > UPLOAD_CONFIG.maxBytes) {
    return { valid: false, error: "File size exceeds the 5 MB limit." };
  }

  return { valid: true, ext };
}

function hasValidMagicBytes(bytes, ext) {
  if (ext === "pdf") {
    // PDF files start with "%PDF-"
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
    // DOCX files are ZIP archives starting with "PK" signature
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

async function processResumeFile(file) {
  if (isExtractingFile) return;

  const check = validateResumeFile(file);
  if (!check.valid) {
    elements.resumeFile.value = "";
    setUploadStatus("error", check.error);
    return;
  }

  setUploadBusy(true);
  setUploadStatus("loading", `Extracting text from ${check.ext.toUpperCase()} file...`);

  try {
    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);

    if (!hasValidMagicBytes(bytes, check.ext)) {
      setUploadStatus(
        "error",
        "Unable to extract resume text. Please try another file or paste the text manually."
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
          ? "No readable text found in this PDF (it may be empty, scanned, or image-only). Please try another PDF or paste the text manually."
          : "No readable text found in this DOCX file. Please try another file or paste the text manually.";
      setUploadStatus("error", emptyMsg);
      return;
    }

    let finalText = extracted.text;
    let statusType = "success";
    let statusMessage = "Resume uploaded and text extracted successfully!";
    let cardMeta = extracted.meta;

    if (finalText.length > LIMITS.resumeMax) {
      finalText = finalText.slice(0, LIMITS.resumeMax);
      statusType = "warning";
      statusMessage = `Resume extracted, but trimmed to the ${LIMITS.resumeMax.toLocaleString()}-character limit. Please review before analyzing.`;
      cardMeta = `${extracted.meta} (trimmed)`;
    } else if (finalText.length < LIMITS.resumeMin) {
      statusType = "error";
      statusMessage = "Please provide at least 50 characters of resume text.";
    }

    elements.resume.value = finalText;
    setFieldError(elements.resume, elements.resumeError, "");
    updateCounter(elements.resume, elements.resumeCount, LIMITS.resumeMin, LIMITS.resumeMax);
    showUploadedFileCard(file, check.ext, cardMeta);
    setUploadStatus(statusType, statusMessage);
  } catch (error) {
    if (error?.name === "PasswordException") {
      setUploadStatus(
        "error",
        "This PDF is password-protected. Please remove the password or paste the text manually."
      );
    } else {
      setUploadStatus(
        "error",
        "Unable to extract resume text. Please try another file or paste the text manually."
      );
    }
  } finally {
    elements.resumeFile.value = "";
    setUploadBusy(false);
  }
}

function handleReset() {
  if (activeController) {
    isTimeoutAbort = false;
    activeController.abort();
    activeController = null;
  }

  setSubmittingState(false);
  clearUploadedFileState({ clearText: true });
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
  if (activeController || isExtractingFile) return;

  clearBanner();

  const payload = validateInputs();
  if (!payload) return;

  if (window.location.protocol === "file:") {
    showBanner(
      "error",
      "Backend server required for AI analysis.",
      "You opened index.html directly from disk (file://). Start the local server with `npm start` (or `npx vercel dev`) and open http://localhost:3000 so /api/analyze can run securely."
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
    "Analyzing your resume against the job description...",
    "This usually takes 5–15 seconds. You can click Clear & Reset to cancel."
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

    clearBanner();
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

// Event listeners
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

// Resume upload listeners (click, replace, remove, drag & drop)
elements.browseResumeBtn.addEventListener("click", () => {
  if (isExtractingFile) return;
  elements.resumeFile.value = "";
  elements.resumeFile.click();
});

elements.replaceFileBtn.addEventListener("click", () => {
  if (isExtractingFile) return;
  elements.resumeFile.value = "";
  elements.resumeFile.click();
});

elements.removeFileBtn.addEventListener("click", () => {
  if (isExtractingFile) return;
  clearUploadedFileState({ clearText: true });
  elements.resume.focus();
});

elements.resumeFile.addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  processResumeFile(file);
});

elements.resumeDropzone.addEventListener("dragenter", (event) => {
  event.preventDefault();
  event.stopPropagation();
  if (isExtractingFile) return;
  dropzoneDragDepth += 1;
  elements.resumeDropzone.classList.add("is-dragover");
});

elements.resumeDropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  event.stopPropagation();
});

elements.resumeDropzone.addEventListener("dragleave", (event) => {
  event.preventDefault();
  event.stopPropagation();
  dropzoneDragDepth = Math.max(0, dropzoneDragDepth - 1);
  if (dropzoneDragDepth === 0) {
    elements.resumeDropzone.classList.remove("is-dragover");
  }
});

elements.resumeDropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  event.stopPropagation();
  dropzoneDragDepth = 0;
  elements.resumeDropzone.classList.remove("is-dragover");
  if (isExtractingFile) return;

  const files = event.dataTransfer?.files;
  if (!files || files.length === 0) return;
  if (files.length > 1) {
    setUploadStatus("error", "Please drop only one PDF or DOCX resume file at a time.");
    return;
  }
  processResumeFile(files[0]);
});

// Initialize counters on load
updateCounter(elements.resume, elements.resumeCount, LIMITS.resumeMin, LIMITS.resumeMax);
updateCounter(elements.jobDesc, elements.jobDescCount, LIMITS.jobDescMin, LIMITS.jobDescMax);
