/* ═══════════════════════════════════════════════════
   Local Development Server (Zero-Dependency)
   Serves public/ and runs api/analyze.js on localhost
   without requiring Windows symlinks / Admin rights.
   Production deployment on Vercel still uses public/ +
   api/analyze.js + vercel.json directly.
   ═══════════════════════════════════════════════════ */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import analyzeHandler from "./api/analyze.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, "public");
const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT) || 3000;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolved = path.resolve(PUBLIC_DIR, safePath);

  // Prevent directory traversal outside public/
  if (!resolved.startsWith(PUBLIC_DIR + path.sep)) {
    res.statusCode = 403;
    res.end("Forbidden");
    return;
  }

  fs.readFile(resolved, (err, data) => {
    if (err) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Not found");
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    res.statusCode = 200;
    res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  setSecurityHeaders(res);

  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  if (url.pathname === "/api/analyze") {
    try {
      await analyzeHandler(req, res);
    } catch {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: "Internal server error." }));
      }
    }
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, HEAD");
    res.end("Method not allowed");
    return;
  }

  serveStatic(req, res, decodeURIComponent(url.pathname));
});

server.listen(PORT, HOST, () => {
  const hasKey =
    Boolean(process.env.GEMINI_API_KEY) &&
    process.env.GEMINI_API_KEY !== "your_gemini_api_key_here";
  console.log(`\nAI Career Copilot local server ready at http://${HOST}:${PORT}`);
  console.log(`GEMINI_API_KEY loaded: ${hasKey ? "Yes" : "No (check .env.local)"}`);
  console.log(`GEMINI_MODEL: ${process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"}\n`);
});
