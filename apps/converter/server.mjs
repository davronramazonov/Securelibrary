import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.CONVERTER_PORT ?? 3100);
const TOKEN = process.env.CONVERTER_SHARED_SECRET ?? "";
const MAX_BYTES = Number(process.env.MAX_CONVERSION_MB ?? 100) * 1024 * 1024;
const OFFICE_EXTENSIONS = new Set([".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx"]);
let activeJobs = 0;

if (TOKEN.length < 32) throw new Error("CONVERTER_SHARED_SECRET must contain at least 32 characters");

function authorized(value) {
  if (typeof value !== "string") return false;
  const a = Buffer.from(TOKEN);
  const b = Buffer.from(value);
  return a.length === b.length && timingSafeEqual(a, b);
}

function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

const server = createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    return sendJson(response, 200, { ok: true });
  }
  if (request.method !== "POST" || request.url !== "/convert") {
    return sendJson(response, 404, { error: "NOT_FOUND" });
  }
  if (!authorized(request.headers["x-converter-token"])) {
    return sendJson(response, 401, { error: "UNAUTHORIZED" });
  }
  const extension = String(request.headers["x-file-extension"] ?? "").toLowerCase();
  if (!OFFICE_EXTENSIONS.has(extension)) return sendJson(response, 415, { error: "UNSUPPORTED_FORMAT" });
  if (activeJobs >= 1) return sendJson(response, 429, { error: "CONVERTER_BUSY" });
  activeJobs += 1;
  let workDir = "";
  try {
    const declaredLength = Number(request.headers["content-length"] ?? 0);
    if (declaredLength > MAX_BYTES) return sendJson(response, 413, { error: "FILE_TOO_LARGE" });
    const chunks = [];
    let total = 0;
    for await (const chunk of request) {
      total += chunk.length;
      if (total > MAX_BYTES) {
        sendJson(response, 413, { error: "FILE_TOO_LARGE" });
        request.resume();
        return;
      }
      chunks.push(chunk);
    }
    if (!total) return sendJson(response, 400, { error: "EMPTY_FILE" });
    const input = Buffer.concat(chunks);
    workDir = await mkdtemp("/tmp/securelibrary-convert-");
    const source = path.join(workDir, "source" + extension);
    const output = path.join(workDir, "source.pdf");
    const profile = "file://" + path.join(workDir, "profile");
    await writeFile(source, input, { flag: "wx", mode: 0o600 });
    await execFileAsync("libreoffice", [
      "-env:UserInstallation=" + profile,
      "--headless",
      "--convert-to", "pdf",
      "--outdir", workDir,
      source,
    ], { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 });
    const info = await stat(output);
    if (!info.size || info.size > 200 * 1024 * 1024) throw new Error("Invalid converted PDF size");
    const pdf = await readFile(output);
    if (pdf.subarray(0, 5).toString() !== "%PDF-") throw new Error("Converter output is not a PDF");
    response.writeHead(200, {
      "content-type": "application/pdf",
      "content-length": pdf.length,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    response.end(pdf);
  } catch (error) {
    console.error("Office conversion failed:", error instanceof Error ? error.message : "unknown error");
    if (!response.headersSent && !response.destroyed) sendJson(response, 422, { error: "CONVERSION_FAILED" });
  } finally {
    if (workDir) await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    activeJobs -= 1;
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("Isolated document converter listening on", PORT);
});
