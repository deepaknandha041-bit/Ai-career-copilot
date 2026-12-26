/* ═══════════════════════════════════════════════════
   Vercel Serverless Function: POST /api/analyze
   Secure backend proxy to Google Gemini API (@google/genai)
   - Reads process.env.GEMINI_API_KEY strictly server-side
   - Validates request size, Content-Type, and inputs
   - Uses rubric-driven SYSTEM_PROMPT + 3 few-shot examples
   - Requests structured 13-field JSON from Gemini
   - Validates AI JSON before returning to the browser
   - Never logs personal resume text or API keys
   ═══════════════════════════════════════════════════ */

import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import {
  ANALYSIS_RESPONSE_SCHEMA,
  SYSTEM_PROMPT,
  buildAnalysisContents,
} from "../utils/prompt.js";
import {
  LIMITS,
  parseStrictJson,
  validateAnalysisResponse,
  validateAnalyzeRequest,
} from "../utils/validation.js";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];
const PER_MODEL_TIMEOUT_MS = 20000;
const TOTAL_BUDGET_MS = 48000;
const MIN_ATTEMPT_BUDGET_MS = 4000;
const LOW_THINKING_MODELS = new Set([
  "gemini-3.6-flash",
  "gemini-3.7-flash",
  "gemini-3.8-flash",
]);

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const contentLengthHeader = Number(req.headers?.["content-length"] || 0);
  if (Number.isFinite(contentLengthHeader) && contentLengthHeader > LIMITS.maxBodyBytes) {
    const err = new Error("Request payload is too large.");
    err.statusCode = 413;
    throw err;
  }

  // Handle pre-parsed body provided by Vercel / Node frameworks
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > LIMITS.maxBodyBytes) {
        const err = new Error("Request payload is too large.");
        err.statusCode = 413;
        throw err;
      }
      return JSON.parse(req.body.toString("utf8"));
    }
    if (typeof req.body === "string") {
      if (Buffer.byteLength(req.body, "utf8") > LIMITS.maxBodyBytes) {
        const err = new Error("Request payload is too large.");
        err.statusCode = 413;
        throw err;
      }
      return JSON.parse(req.body);
    }
    const approxBytes = Buffer.byteLength(JSON.stringify(req.body), "utf8");
    if (approxBytes > LIMITS.maxBodyBytes) {
      const err = new Error("Request payload is too large.");
      err.statusCode = 413;
      throw err;
    }
    return req.body;
  }

  // Fallback: read raw request stream with byte limit
  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > LIMITS.maxBodyBytes) {
      const err = new Error("Request payload is too large.");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    return null;
  }
  return JSON.parse(raw);
}

function mapGeminiError(error) {
  const status = Number(error?.status || error?.statusCode || 0);
  const message = String(error?.message || "").toLowerCase();

  if (status === 429 || message.includes("quota") || message.includes("resource_exhausted") || message.includes("rate limit")) {
    return {
      status: 429,
      error: "Gemini API rate limit or quota reached. Please wait a minute and try again.",
    };
  }

  if (status === 401 || status === 403 || message.includes("api key") || message.includes("permission")) {
    return {
      status: 502,
      error: "AI service authentication failed. Verify GEMINI_API_KEY in server environment variables.",
    };
  }

  if (status === 404 || (message.includes("model") && message.includes("not found"))) {
    return {
      status: 502,
      error: "Configured Gemini model is unavailable. Check GEMINI_MODEL in server environment variables.",
    };
  }

  if (
    status === 503 ||
    message.includes("high demand") ||
    message.includes("unavailable") ||
    message.includes("overloaded")
  ) {
    return {
      status: 503,
      error: "Gemini is experiencing temporary high demand. Please try again in a few seconds.",
    };
  }

  if (
    status === 504 ||
    message.includes("timeout") ||
    message.includes("aborted") ||
    message.includes("deadline_exceeded")
  ) {
    return {
      status: 504,
      error: "The AI analysis timed out. Please try again.",
    };
  }

  return {
    status: 502,
    error: "Failed to complete AI analysis. Please try again shortly.",
  };
}

function isRetryableModelError(error) {
  const status = Number(error?.status || error?.statusCode || 0);
  const name = String(error?.name || "").toLowerCase();
  const message = String(error?.message || "").toLowerCase();

  if (status === 401 || status === 403 || status === 400) return false;
  if (status === 404 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  return (
    name === "aborterror" ||
    message.includes("timeout") ||
    message.includes("aborted") ||
    message.includes("deadline_exceeded") ||
    message.includes("high demand") ||
    message.includes("unavailable") ||
    message.includes("overloaded")
  );
}

function buildModelCandidates(primaryModel) {
  const seen = new Set();
  const candidates = [];
  for (const m of [primaryModel, ...FALLBACK_MODELS]) {
    const trimmed = String(m || "").trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    candidates.push(trimmed);
  }
  return candidates;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { error: "Method not allowed. Use POST." });
  }

  const contentType = String(req.headers?.["content-type"] || "").toLowerCase();
  if (!contentType.includes("application/json")) {
    return sendJson(res, 415, { error: "Content-Type must be application/json." });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    if (err?.statusCode === 413) {
      return sendJson(res, 413, { error: err.message });
    }
    return sendJson(res, 400, { error: "Invalid JSON request body." });
  }

  const validation = validateAnalyzeRequest(body);
  if (!validation.valid) {
    return sendJson(res, 400, { error: validation.error });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    return sendJson(res, 500, {
      error: "Server is missing GEMINI_API_KEY. Configure it in .env.local or Vercel Environment Variables.",
    });
  }

  const configuredModel = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim();
  const candidates = buildModelCandidates(configuredModel);
  const contents = buildAnalysisContents(validation.data);
  const deadline = Date.now() + TOTAL_BUDGET_MS;

  let response = null;
  let usedModel = configuredModel;
  let lastError = null;

  for (const candidateModel of candidates) {
    const remainingMs = deadline - Date.now();
    if (remainingMs < MIN_ATTEMPT_BUDGET_MS) break;

    const attemptTimeoutMs = Math.min(PER_MODEL_TIMEOUT_MS, remainingMs);
    const config = {
      systemInstruction: SYSTEM_PROMPT,
      responseMimeType: "application/json",
      responseSchema: ANALYSIS_RESPONSE_SCHEMA,
      temperature: 0.2,
      maxOutputTokens: 4096,
    };

    if (LOW_THINKING_MODELS.has(candidateModel)) {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          timeout: attemptTimeoutMs,
          retryOptions: { attempts: 1 },
        },
      });

      response = await ai.models.generateContent({
        model: candidateModel,
        contents,
        config,
      });
      usedModel = candidateModel;
      lastError = null;
      break;
    } catch (error) {
      lastError = error;
      // Log strictly non-PII diagnostic metadata (never log resume, JD, or API key).
      console.error("[analyze] Gemini attempt failed:", {
        model: candidateModel,
        name: error?.name || "Error",
        status: error?.status || error?.statusCode || null,
      });
      if (!isRetryableModelError(error)) {
        break;
      }
    }
  }

  if (!response) {
    const mapped = mapGeminiError(lastError);
    return sendJson(res, mapped.status, { error: mapped.error });
  }

  try {
    const rawText = typeof response?.text === "string" ? response.text : "";
    let parsed;
    try {
      parsed = parseStrictJson(rawText);
    } catch {
      console.error("[analyze] Failed to parse structured JSON from Gemini.");
      return sendJson(res, 502, {
        error: "AI returned an invalid JSON format. Please try again.",
      });
    }

    const checked = validateAnalysisResponse(parsed);
    if (!checked.valid) {
      console.error("[analyze] Gemini response failed schema validation:", checked.error);
      return sendJson(res, 502, {
        error: "AI returned an incomplete analysis. Please try again.",
      });
    }

    return sendJson(res, 200, {
      analysis: checked.data,
      meta: {
        model: usedModel,
        analyzedAt: new Date().toISOString(),
        disclaimer:
          "AI-generated estimate based on a transparent matching rubric; not an official ATS score.",
      },
    });
  } catch (error) {
    console.error("[analyze] Unexpected response handling error:", {
      name: error?.name || "Error",
    });
    return sendJson(res, 502, {
      error: "Failed to complete AI analysis. Please try again shortly.",
    });
  }
}
