/* ═══════════════════════════════════════════════════
   Shared Input & Output Validation Helpers
   Used by api/analyze.js — never logs resume content.
   ═══════════════════════════════════════════════════ */

export const LIMITS = {
  maxBodyBytes: 100 * 1024, // 100 KB raw JSON payload limit
  jobTitleMin: 2,
  jobTitleMax: 120,
  companyMax: 120,
  resumeMin: 50,
  resumeMax: 20000,
  jobDescMin: 50,
  jobDescMax: 15000,
  maxTotalChars: 40000,
  maxTextFieldChars: 2000,
  maxArrayItems: 20,
  maxArrayItemChars: 500,
};

const REQUIRED_TEXT_FIELDS = [
  "overall_summary",
  "experience_analysis",
  "education_analysis",
];

const REQUIRED_LIST_FIELDS = [
  "matching_skills",
  "missing_skills",
  "matching_keywords",
  "missing_keywords",
  "strengths",
  "weaknesses",
  "improvement_suggestions",
  "recommended_projects",
  "learning_roadmap",
];

const DEDUPE_LIST_FIELDS = new Set([
  "matching_skills",
  "missing_skills",
  "matching_keywords",
  "missing_keywords",
]);

/**
 * Strips null bytes and non-printing control characters while preserving tabs/newlines.
 */
export function sanitizeText(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n/g, "\n")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .trim();
}

/**
 * Validates and sanitizes the incoming POST /api/analyze request body.
 * Returns { valid: true, data } or { valid: false, error }.
 */
export function validateAnalyzeRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      valid: false,
      error: "Request body must be a valid JSON object.",
    };
  }

  const jobTitle = sanitizeText(body.jobTitle);
  const companyName = sanitizeText(body.companyName);
  const resume = sanitizeText(body.resume);
  const jobDesc = sanitizeText(body.jobDesc);

  if (jobTitle.length < LIMITS.jobTitleMin || jobTitle.length > LIMITS.jobTitleMax) {
    return {
      valid: false,
      error: `Job title must be between ${LIMITS.jobTitleMin} and ${LIMITS.jobTitleMax} characters.`,
    };
  }

  if (companyName.length > LIMITS.companyMax) {
    return {
      valid: false,
      error: `Company name must be ${LIMITS.companyMax} characters or fewer.`,
    };
  }

  if (resume.length < LIMITS.resumeMin || resume.length > LIMITS.resumeMax) {
    return {
      valid: false,
      error: `Resume text must be between ${LIMITS.resumeMin} and ${LIMITS.resumeMax.toLocaleString()} characters.`,
    };
  }

  if (jobDesc.length < LIMITS.jobDescMin || jobDesc.length > LIMITS.jobDescMax) {
    return {
      valid: false,
      error: `Job description must be between ${LIMITS.jobDescMin} and ${LIMITS.jobDescMax.toLocaleString()} characters.`,
    };
  }

  const totalChars = jobTitle.length + companyName.length + resume.length + jobDesc.length;
  if (totalChars > LIMITS.maxTotalChars) {
    return {
      valid: false,
      error: "Combined input size exceeds the allowed limit.",
    };
  }

  return {
    valid: true,
    data: { jobTitle, companyName, resume, jobDesc },
  };
}

function normalizeList(items, dedupe) {
  const seen = new Set();
  const result = [];

  for (const item of items) {
    if (typeof item !== "string") continue;
    const cleaned = sanitizeText(item).slice(0, LIMITS.maxArrayItemChars);
    if (!cleaned) continue;

    if (dedupe) {
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
    }

    result.push(cleaned);
    if (result.length >= LIMITS.maxArrayItems) break;
  }

  return result;
}

/**
 * Validates and normalizes the 13-field structured JSON returned by Gemini.
 * Handles score 0 properly using Number.isFinite instead of truthy checks.
 * Returns { valid: true, data } or { valid: false, error }.
 */
export function validateAnalysisResponse(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, error: "AI response was not a JSON object." };
  }

  if (typeof raw.match_score !== "number" || !Number.isFinite(raw.match_score)) {
    return { valid: false, error: "AI response is missing a valid numeric match_score." };
  }

  const normalized = {
    match_score: Math.min(100, Math.max(0, Math.round(raw.match_score))),
  };

  for (const field of REQUIRED_TEXT_FIELDS) {
    if (typeof raw[field] !== "string") {
      return { valid: false, error: `AI response field "${field}" must be a string.` };
    }
    const cleaned = sanitizeText(raw[field]).slice(0, LIMITS.maxTextFieldChars);
    if (!cleaned) {
      return { valid: false, error: `AI response field "${field}" was empty.` };
    }
    normalized[field] = cleaned;
  }

  for (const field of REQUIRED_LIST_FIELDS) {
    if (!Array.isArray(raw[field])) {
      return { valid: false, error: `AI response field "${field}" must be an array.` };
    }
    normalized[field] = normalizeList(raw[field], DEDUPE_LIST_FIELDS.has(field));
  }

  return { valid: true, data: normalized };
}

/**
 * Parses raw model text strictly as JSON (trims accidental surrounding whitespace).
 */
export function parseStrictJson(text) {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("Empty model response.");
  }
  return JSON.parse(text.trim());
}
