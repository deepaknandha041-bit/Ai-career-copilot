# AI Career Copilot — Intelligent Resume Analyzer

An AI-powered web application that evaluates a candidate's resume against a specific job description using the **Google Gemini API** (`@google/genai`), **Vercel Serverless Functions**, and a clean, responsive SaaS interface.

> **Live Demo:** _Add your Vercel deployment URL here after deploying (e.g., `https://ai-career-copilot-xxx.vercel.app`)_

---

## Problem Statement

Students, fresh graduates, and entry-level job seekers often struggle to understand how well their resume matches a target job description, which technical skills or keywords are missing, and what concrete steps would make their application stronger.

## Objectives

- Analyze resumes against job descriptions using a real, server-side Gemini API integration.
- Provide an explainable 0–100 match estimate grounded in a transparent rubric (never presented as an official ATS score or hiring guarantee).
- Support both **manual text paste** and **local PDF / DOCX resume upload** with automatic browser-side text extraction.
- Keep API keys strictly hidden on the server with input/output validation and safe DOM rendering.

---

## Key Features

- **PDF & DOCX Resume Upload (Local Extraction):** Drag-and-drop or browse to upload `.pdf` (multi-page) or `.docx` resumes up to 5 MB. Text is extracted locally in the browser using vendored **PDF.js v6.5.438** and **Mammoth.js v1.13.1** — original resume files never leave your device.
- **File Validation & Safety:** Checks extension, MIME type, file signature (magic bytes), empty/image-only/corrupted/password-protected PDFs, and enforces the 5 MB limit.
- **Editable Resume Input:** Extracted text populates the existing textarea with a live character counter (`0 / 20,000`) so candidates can review or edit before analysis.
- **Role Context & Job Description:** Supports Job Title (required), Company Name (optional), and Job Description (`50–15,000` chars) with inline validation and **Clear & Reset**.
- **Explainable 13-Field Structured AI Analysis:**
  - `match_score` (0–100 rubric estimate) & `overall_summary`
  - `matching_skills` & `missing_skills`
  - `matching_keywords` & `missing_keywords`
  - `strengths` & `weaknesses` (distinguishing missing information vs. missing qualifications)
  - `experience_analysis` & `education_analysis`
  - `improvement_suggestions`, `recommended_projects`, and `learning_roadmap`
- **Prompt Engineering & Few-Shot Calibration:** Uses a weighted 100-point rubric, untrusted-input XML delimiters with tag neutralization, and three synthetic calibration examples (strong, moderate, weak match).
- **Security Hardening:**
  - `process.env.GEMINI_API_KEY` read strictly inside `api/analyze.js` (never exposed to browser JS).
  - Request method (`POST`), `Content-Type`, 100 KB payload cap, and control-character sanitization.
  - Strict 13-field backend JSON schema validation and zero logging of personal resume text.
  - XSS-safe DOM rendering (`createElement` + `textContent`, no `innerHTML` interpolation).
  - Security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cache-Control: no-store` on `/api/*`).

---

## System Architecture

```text
Browser (public/)
  ├── PDF.js / Mammoth.js (local browser extraction -> plain text)
  └── POST /api/analyze  { jobTitle, companyName, resume, jobDesc }
          │
          ▼
Vercel Serverless Function (api/analyze.js)
  ├── Validates request size, Content-Type, and field limits (utils/validation.js)
  ├── Builds rubric SYSTEM_PROMPT + 3 few-shot turns + XML-wrapped input (utils/prompt.js)
  ├── Calls Google Gemini API via @google/genai with structured responseSchema
  ├── Validates 13-field JSON response before returning to browser
  └── Returns { analysis, meta }  (no personal data logged)
```

---

## Project Structure

```text
ai-career-copilot/
├── api/
│   └── analyze.js              # Vercel serverless endpoint (POST /api/analyze)
├── public/
│   ├── index.html              # Semantic SaaS UI & upload component
│   ├── styles.css              # Design system & responsive layout
│   ├── app.js                  # Validation, PDF/DOCX extraction, API calls, safe renderer
│   └── vendor/                 # Self-hosted browser libraries (zero CDN runtime deps)
│       ├── pdf.min.mjs
│       ├── pdf.worker.min.mjs
│       └── mammoth.browser.min.js
├── utils/
│   ├── prompt.js               # SYSTEM_PROMPT, responseSchema, 3 few-shot examples
│   └── validation.js           # Request/response validation & sanitization
├── server.js                   # Zero-dependency local dev server (avoids Windows symlink errors)
├── package.json                # Node >=22 config & @google/genai dependency
├── vercel.json                 # Vercel outputDirectory, maxDuration & security headers
├── .env.example                # Safe environment variable template
└── .gitignore                  # Excludes secrets (.env.local), node_modules, .vercel
```

---

## Tech Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript, PDF.js (`pdfjs-dist` v6.5.438), Mammoth.js (`mammoth` v1.13.1)
- **Backend:** Node.js (`>= 22`), Vercel Serverless Functions (`api/analyze.js`)
- **AI:** Google Gemini API via `@google/genai` (`^3.12.0`), structured JSON output (`responseSchema`), multi-turn few-shot prompting
- **Deployment:** Git, GitHub, Vercel

---

## Local Setup & Installation

### Prerequisites
- **Node.js 22+ LTS**
- A **Google Gemini API key** from [Google AI Studio](https://aistudio.google.com)

### 1. Clone the Repository
```bash
git clone https://github.com/deepaknandha041-bit/Ai-career-copilot.git
cd Ai-career-copilot
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env.local` and add your Gemini API key:

```powershell
Copy-Item .env.example .env.local
```

```env
GEMINI_API_KEY=your_actual_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

> **Security:** Never commit `.env.local` or paste your API key into frontend code.

### 4. Run Syntax Checks & Start Locally
```bash
npm run check
npm start
```

Open **http://localhost:3000** in your browser.

*(Optional: If using Vercel CLI locally on Windows and you hit `EPERM: symlink`, either use `npm start` above or enable Windows Developer Mode.)*

---

## API Endpoint

### `POST /api/analyze`

**Request Body (`application/json`, max 100 KB):**
```json
{
  "jobTitle": "Junior AI/ML Engineer",
  "companyName": "Acme Technologies",
  "resume": "Full resume text (50 to 20,000 characters)...",
  "jobDesc": "Full job description text (50 to 15,000 characters)..."
}
```

**Response (`200 OK`):**
Returns `{ "analysis": { ...13 structured fields... }, "meta": { "model": "...", "analyzedAt": "...", "disclaimer": "..." } }`.

**Error Codes:** `400` invalid input/JSON · `405` non-POST · `413` payload too large · `415` wrong `Content-Type` · `429` rate limit/quota · `500` missing server API key · `502` upstream/schema error · `504` timeout.

---

## Scoring Rubric (0–100 Estimate)

| Dimension | Max Points |
| :--- | :---: |
| Core Technical Skills Match | 35 |
| Relevant Experience & Projects | 25 |
| Role-Relevant Keywords & Tools | 20 |
| Education, Coursework & Certifications | 10 |
| Clarity, Specificity & Quantified Impact | 10 |

- **75–100:** Strong Match
- **45–74:** Moderate Match
- **0–44:** Weak / Early Match

---

## Testing Checklist

- Valid single-page and multi-page PDF upload & extraction
- Valid DOCX upload & raw plain-text extraction (no HTML)
- Reject unsupported files (`.txt`, `.doc`), files over 5 MB, empty files, blank/image-only PDFs, corrupted PDFs, and password-protected PDFs
- Edit extracted text, replace file, remove file, and Clear & Reset
- Form validation (missing title, `< 50` chars) and live API error handling
- Five-resume synthetic evaluation across strong AI/ML, beginner Python, full-stack, data analyst, and low-overlap backgrounds

---

## Deploying to Vercel (Live Link)

1. Push this repository to GitHub (confirm `.env.local` is **not** committed).
2. Sign in to [vercel.com](https://vercel.com) → **Add New…** → **Project**.
3. Import **`deepaknandha041-bit/Ai-career-copilot`**.
4. Keep the detected defaults (`vercel.json` automatically configures `outputDirectory: "public"` and `api/analyze.js`).
5. Under **Environment Variables**, add:
   - `GEMINI_API_KEY` = your real Gemini API key
   - `GEMINI_MODEL` = `gemini-3.5-flash-lite` (optional)
6. Click **Deploy** and open your generated `https://*.vercel.app` URL.
7. Verify on the live site: run a test analysis, open DevTools (`F12` → Network) to confirm requests go only to `/api/analyze`, and confirm your API key never appears in browser source.

---

## Future Enhancements

- Downloadable PDF analysis report
- Analysis history stored locally via `localStorage`
- English & Tamil interface support
- Dedicated skill-gap breakdown & interview preparation question generator
- Five-resume benchmark evaluation table

---

## Disclaimer

Match scores generated by AI Career Copilot are explainable AI rubric estimates intended for educational and resume-improvement guidance. They are **not** official ATS scores and do not guarantee interviews or job offers. Avoid uploading confidential company secrets or sensitive government IDs.
