import Fastify from "fastify";
import helmet from "@fastify/helmet";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import { PrismaClient, UserRole, UserStatus } from "@prisma/client";
import { validateTelegramInitData } from "./telegram-auth.js";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { MalwareDetectedError, scanBufferWithClamAV } from "./clamav.js";
import { chmod, mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

const prisma = new PrismaClient();
const STORAGE_DIR = path.resolve(process.env.STORAGE_DIR ?? "./private-storage");
const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_MB ?? 100) * 1024 * 1024;
const STREAM_TOKEN_SECRET = process.env.STREAM_TOKEN_SECRET ?? "";
const CONVERTER_URL = process.env.CONVERTER_URL ?? "http://converter:3100";
const CONVERTER_SHARED_SECRET = process.env.CONVERTER_SHARED_SECRET ?? "";
if (STREAM_TOKEN_SECRET.length < 32) throw new Error("STREAM_TOKEN_SECRET must contain at least 32 characters");
if (CONVERTER_SHARED_SECRET.length < 32) throw new Error("CONVERTER_SHARED_SECRET must contain at least 32 characters");
const app = Fastify({ logger: true, trustProxy: true, bodyLimit: MAX_UPLOAD_BYTES + 2 * 1024 * 1024 });
const allowedExtensions = new Set([".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp3", ".wav", ".ogg", ".m4a", ".mp4", ".webm", ".mov"]);
const mimeByExtension: Record<string, string> = {
  ".pdf": "application/pdf", ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".mp3": "audio/mpeg",
  ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
};

declare module "fastify" {
  interface FastifyRequest {
    authUser?: { id: string; telegramId: string; role: UserRole; status: UserStatus };
  }
}

await mkdir(STORAGE_DIR, { recursive: true });
await app.register(helmet, { contentSecurityPolicy: false });
await app.register(cors, {
  origin: process.env.WEB_APP_URL ? [process.env.WEB_APP_URL] : false,
  methods: ["GET", "HEAD", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Authorization", "Content-Type", "Range"],
  exposedHeaders: ["Accept-Ranges", "Content-Length", "Content-Range", "Content-Disposition"],
});
await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 } });
await app.register(rateLimit, { max: 120, timeWindow: "1 minute" });

app.decorate("authenticate", async (request: any, reply: any) => {
  try {
    const header = request.headers.authorization as string | undefined;
    const initData = header?.startsWith("tma ") ? header.slice(4) : "";
    const telegramUser = validateTelegramInitData(initData, process.env.BOT_TOKEN ?? "");
    const id = String(telegramUser.id);
    const superAdmins = (process.env.SUPER_ADMIN_IDS ?? "").split(",").map(v => v.trim()).filter(Boolean);
    let user = await prisma.user.findUnique({ where: { telegramId: id } });
    if (superAdmins.includes(id)) {
      user = await prisma.user.upsert({
        where: { telegramId: id },
        create: { telegramId: id, username: telegramUser.username, firstName: telegramUser.first_name, lastName: telegramUser.last_name, role: UserRole.SUPER_ADMIN, status: UserStatus.ACTIVE },
        update: { role: UserRole.SUPER_ADMIN, status: UserStatus.ACTIVE, username: telegramUser.username, firstName: telegramUser.first_name, lastName: telegramUser.last_name },
      });
    }
    if (!user) return reply.code(403).send({ error: "ACCESS_DENIED", message: "Admin hali sizga ruxsat bermagan." });
    if (user.status !== UserStatus.ACTIVE) return reply.code(403).send({ error: "ACCESS_DENIED", message: "Hisob faol emas." });
    request.authUser = { id: user.id, telegramId: user.telegramId, role: user.role, status: user.status };
  } catch (error) {
    request.log.warn({ err: error }, "Telegram authentication failed");
    return reply.code(401).send({ error: "UNAUTHORIZED", message: "Telegram autentifikatsiyasi tekshirilmadi." });
  }
});

function requireRole(...roles: UserRole[]) {
  return async (request: any, reply: any) => {
    if (!request.authUser || !roles.includes(request.authUser.role)) {
      return reply.code(403).send({ error: "FORBIDDEN", message: "Bu amal uchun huquq yetarli emas." });
    }
  };
}

function canManage(role: UserRole) {
  return role === UserRole.SUPER_ADMIN || role === UserRole.ADMIN;
}

async function audit(actorId: string, action: string, targetType?: string, targetId?: string, request?: any) {
  await prisma.auditEvent.create({ data: {
    actorId, action, targetType, targetId,
    ipAddress: request?.ip, userAgent: String(request?.headers?.["user-agent"] ?? "").slice(0, 500),
  } });
}

async function authorizedFile(fileId: string, user: NonNullable<any>) {
  return prisma.fileAsset.findFirst({
    where: {
      id: fileId,
      ...(canManage(user.role) ? {} : { isPublished: true, grants: { some: { userId: user.id } } }),
    },
  });
}

function safeDownloadName(value: string) {
  return value.replace(/[\r\n"]/g, "_").replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 180) || "document";
}

async function sendRangedFile(request: any, reply: any, filePath: string, mimeType: string, fileName: string) {
  const info = await stat(filePath);
  const size = info.size;
  const range = request.headers.range as string | undefined;
  reply.header("Content-Type", mimeType)
    .header("Content-Disposition", `inline; filename="${safeDownloadName(fileName)}"`)
    .header("X-Content-Type-Options", "nosniff")
    .header("Cache-Control", "private, no-store")
    .header("Accept-Ranges", "bytes");
  if (!range) {
    reply.header("Content-Length", size);
    return reply.send(createReadStream(filePath));
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match) return reply.code(416).header("Content-Range", `bytes */${size}`).send();
  let start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  let end = match[2] && match[1] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= size) {
    return reply.code(416).header("Content-Range", `bytes */${size}`).send();
  }
  end = Math.min(end, size - 1);
  reply.code(206).header("Content-Range", `bytes ${start}-${end}/${size}`).header("Content-Length", end - start + 1);
  return reply.send(createReadStream(filePath, { start, end }));
}

function fileSignatureMatches(buffer: Buffer, extension: string) {
  const starts = (...bytes: number[]) => bytes.every((byte, index) => buffer[index] === byte);
  if (extension === ".pdf") return buffer.subarray(0, 5).toString() === "%PDF-";
  if (extension === ".png") return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  if (extension === ".jpg" || extension === ".jpeg") return starts(0xff, 0xd8, 0xff);
  if (extension === ".gif") return ["GIF87a", "GIF89a"].includes(buffer.subarray(0, 6).toString());
  if (extension === ".webp") return buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WEBP";
  if ([".doc", ".xls", ".ppt"].includes(extension)) return starts(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
  if ([".docx", ".xlsx", ".pptx"].includes(extension)) return buffer.subarray(0, 2).toString() === "PK";
  if (extension === ".wav") return buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WAVE";
  if (extension === ".ogg") return buffer.subarray(0, 4).toString() === "OggS";
  if (extension === ".mp3") return buffer.subarray(0, 3).toString() === "ID3" || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0);
  if ([".m4a", ".mp4", ".mov"].includes(extension)) return buffer.subarray(4, 8).toString() === "ftyp";
  if (extension === ".webm") return starts(0x1a, 0x45, 0xdf, 0xa3);
  return false;
}

type MediaTicket = { userId: string; fileId: string; expiresAt: number };
function issueMediaTicket(userId: string, fileId: string) {
  const payload: MediaTicket = { userId, fileId, expiresAt: Math.floor(Date.now() / 1000) + 900 };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", STREAM_TOKEN_SECRET).update(encoded).digest("base64url");
  return encoded + "." + signature;
}
function verifyMediaTicket(ticket: string, fileId: string): MediaTicket | null {
  const [encoded, signature, extra] = ticket.split(".");
  if (!encoded || !signature || extra) return null;
  const expected = createHmac("sha256", STREAM_TOKEN_SECRET).update(encoded).digest();
  let supplied: Buffer;
  try { supplied = Buffer.from(signature, "base64url"); } catch { return null; }
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString()) as MediaTicket;
    if (payload.fileId !== fileId || !payload.userId || !Number.isSafeInteger(payload.expiresAt) || payload.expiresAt <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

async function previewPath(storageKey: string, extension: string) {
  const source = path.join(STORAGE_DIR, storageKey);
  if (extension === ".pdf") return { path: source, mime: "application/pdf", name: "preview.pdf" };
  if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp3", ".wav", ".ogg", ".m4a", ".mp4", ".webm", ".mov"].includes(extension)) {
    return { path: source, mime: mimeByExtension[extension], name: "preview" + extension };
  }
  const cacheDir = path.join(STORAGE_DIR, ".preview-cache");
  await mkdir(cacheDir, { recursive: true, mode: 0o700 });
  const output = path.join(cacheDir, storageKey + ".pdf");
  try { await stat(output); }
  catch {
    const sourceBuffer = await readFile(source);
    const response = await fetch(CONVERTER_URL + "/convert", {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "x-converter-token": CONVERTER_SHARED_SECRET,
        "x-file-extension": extension,
      },
      body: sourceBuffer,
      signal: AbortSignal.timeout(150_000),
    });
    if (!response.ok) throw new Error("Isolated document conversion failed: " + response.status);
    const pdfBuffer = Buffer.from(await response.arrayBuffer());
    if (!pdfBuffer.length || pdfBuffer.length > 200 * 1024 * 1024 || pdfBuffer.subarray(0, 5).toString() !== "%PDF-") {
      throw new Error("Converter returned an invalid PDF");
    }
    const temporary = output + "." + randomUUID() + ".tmp";
    try {
      await writeFile(temporary, pdfBuffer, { flag: "wx", mode: 0o600 });
      await rename(temporary, output);
    } finally {
      await unlink(temporary).catch(() => undefined);
    }
  }
  await stat(output);
  return { path: output, mime: "application/pdf", name: "preview.pdf" };
}

app.get("/health", async () => ({ ok: true, service: "securelibrary-api" }));
app.get("/health/ready", async (_request, reply) => {
  try { await prisma.$queryRaw`SELECT 1`; return { ok: true, database: "connected" }; }
  catch { return reply.code(503).send({ ok: false, database: "unavailable" }); }
});

app.get("/api/me", { preHandler: (app as any).authenticate }, async (request: any) => ({
  telegramId: request.authUser.telegramId, role: request.authUser.role,
}));

app.get("/api/files", { preHandler: (app as any).authenticate }, async (request: any) => {
  const user = request.authUser;
  const files = await prisma.fileAsset.findMany({
    where: { isPublished: true, ...(canManage(user.role) ? {} : { grants: { some: { userId: user.id } } }) },
    select: { id: true, title: true, mimeType: true, sizeBytes: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  return files.map(file => ({ ...file, sizeBytes: file.sizeBytes.toString() }));
});

app.get("/api/files/:id/ticket", { preHandler: (app as any).authenticate }, async (request: any, reply) => {
  const file = await authorizedFile(String(request.params.id), request.authUser);
  if (!file) return reply.code(404).send({ error: "NOT_FOUND" });
  const ticket = issueMediaTicket(request.authUser.id, file.id);
  const mediaPath = "/api/media/" + encodeURIComponent(file.id);
  const cookieName = "sl_media_" + file.id;
  reply.header("Set-Cookie", cookieName + "=" + ticket + "; Max-Age=900; Path=" + mediaPath + "; HttpOnly; Secure; SameSite=Strict");
  return { url: mediaPath, expiresInSeconds: 900 };
});

app.get("/api/media/:id", { config: { rateLimit: { max: 3000, timeWindow: "1 minute" } } }, async (request: any, reply) => {
  const fileId = String(request.params.id);
  const cookieName = "sl_media_" + fileId;
  const cookieHeader = String(request.headers.cookie ?? "");
  const cookieValue = cookieHeader.split(";").map((part: string) => part.trim()).find((part: string) => part.startsWith(cookieName + "="))?.slice(cookieName.length + 1) ?? "";
  const ticket = verifyMediaTicket(cookieValue, fileId);
  if (!ticket) return reply.code(401).send({ error: "INVALID_OR_EXPIRED_TICKET" });
  const user = await prisma.user.findUnique({ where: { id: ticket.userId } });
  if (!user || user.status !== UserStatus.ACTIVE) return reply.code(404).send({ error: "NOT_FOUND" });
  const file = await authorizedFile(String(request.params.id), user);
  if (!file) return reply.code(404).send({ error: "NOT_FOUND" });
  try {
    const ext = path.extname(file.originalName).toLowerCase();
    const preview = await previewPath(file.storageKey, ext);
    return await sendRangedFile(request, reply, preview.path, preview.mime, preview.name);
  } catch (error) {
    request.log.error({ err: error, fileId: file.id }, "Media preview failed");
    return reply.code(415).send({ error: "PREVIEW_FAILED", message: "Bu faylni ko‘rish uchun preview yaratib bo‘lmadi." });
  }
});

app.get("/api/files/:id/stream", { preHandler: (app as any).authenticate }, async (request: any, reply) => {
  const file = await authorizedFile(String(request.params.id), request.authUser);
  if (!file) return reply.code(404).send({ error: "NOT_FOUND" });
  try {
    const ext = path.extname(file.originalName).toLowerCase();
    const preview = await previewPath(file.storageKey, ext);
    return await sendRangedFile(request, reply, preview.path, preview.mime, preview.name);
  } catch (error) {
    request.log.error({ err: error, fileId: file.id }, "Preview generation failed");
    return reply.code(415).send({ error: "PREVIEW_FAILED", message: "Bu faylni ko‘rish uchun preview yaratib bo‘lmadi." });
  }
});

app.get("/api/admin/users", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN)],
}, async () => prisma.user.findMany({
  select: { id: true, telegramId: true, username: true, firstName: true, lastName: true, role: true, status: true, createdAt: true, _count: { select: { grants: true } } },
  orderBy: { createdAt: "desc" }, take: 500,
}));

app.get("/api/admin/files", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN)],
}, async () => {
  const files = await prisma.fileAsset.findMany({
    select: { id: true, title: true, originalName: true, mimeType: true, sizeBytes: true, isPublished: true, createdAt: true, _count: { select: { grants: true } }, grants: { select: { user: { select: { telegramId: true, username: true, firstName: true } } } } },
    orderBy: { createdAt: "desc" }, take: 500,
  });
  return files.map(file => ({ ...file, sizeBytes: file.sizeBytes.toString() }));
});

app.post("/api/admin/files", {
  config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN)],
}, async (request: any, reply) => {
  let title = "";
  let published = false;
  let savedPath = "";
  let originalName = "";
  let extension = "";
  let buffer: Buffer | undefined;
  for await (const part of request.parts()) {
    if (part.type === "field") {
      if (part.fieldname === "title") title = String(part.value).trim().slice(0, 180);
      if (part.fieldname === "published") published = String(part.value) === "true";
    } else if (part.type === "file") {
      originalName = path.basename(String(part.filename ?? "file")).slice(0, 240);
      extension = path.extname(originalName).toLowerCase();
      if (!allowedExtensions.has(extension)) {
        await part.toBuffer();
        return reply.code(415).send({ error: "UNSUPPORTED_FILE_TYPE" });
      }
      buffer = await part.toBuffer();
      if (part.file.truncated) return reply.code(413).send({ error: "FILE_TOO_LARGE" });
    }
  }
  if (!buffer?.length || !originalName) return reply.code(400).send({ error: "FILE_REQUIRED" });
  if (buffer.length > MAX_UPLOAD_BYTES) return reply.code(413).send({ error: "FILE_TOO_LARGE" });
  if (!fileSignatureMatches(buffer, extension)) return reply.code(415).send({ error: "FILE_CONTENT_MISMATCH", message: "Fayl turi va ichki formati mos kelmadi." });
  try {
    await scanBufferWithClamAV(buffer);
  } catch (error) {
    if (error instanceof MalwareDetectedError) {
      await audit(request.authUser.id, "FILE_UPLOAD_REJECTED_MALWARE", "Upload", undefined, request);
      return reply.code(422).send({ error: "MALWARE_DETECTED", message: "Fayl antivirus tekshiruvidan o'tmadi." });
    }
    request.log.error({ err: error }, "ClamAV scanner unavailable; upload rejected");
    return reply.code(503).send({ error: "MALWARE_SCANNER_UNAVAILABLE", message: "Antivirus tekshiruvi hozir ishlamayapti. Keyinroq urinib ko'ring." });
  }
  const storageKey = randomUUID() + extension;
  savedPath = path.join(STORAGE_DIR, storageKey);
  try {
    await writeFile(savedPath, buffer, { flag: "wx", mode: 0o600 });
    const file = await prisma.fileAsset.create({ data: {
      title: title || originalName, originalName, mimeType: mimeByExtension[extension],
      sizeBytes: BigInt(buffer.length), storageKey, isPublished: published, uploadedById: request.authUser.id,
    } });
    await audit(request.authUser.id, "FILE_UPLOADED", "FileAsset", file.id, request);
    return reply.code(201).send({ ...file, sizeBytes: file.sizeBytes.toString(), storageKey: undefined });
  } catch (error) {
    await unlink(savedPath).catch(() => undefined);
    throw error;
  }
});

app.patch("/api/admin/files/:fileId", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN)],
}, async (request: any, reply) => {
  const body = request.body ?? {};
  const data: { title?: string; isPublished?: boolean } = {};
  if (typeof body.title === "string" && body.title.trim()) data.title = body.title.trim().slice(0, 180);
  if (typeof body.isPublished === "boolean") data.isPublished = body.isPublished;
  if (!Object.keys(data).length) return reply.code(400).send({ error: "NO_VALID_FIELDS" });
  const file = await prisma.fileAsset.update({ where: { id: String(request.params.fileId) }, data, select: { id: true, title: true, isPublished: true } }).catch(() => null);
  if (!file) return reply.code(404).send({ error: "NOT_FOUND" });
  await audit(request.authUser.id, "FILE_UPDATED", "FileAsset", file.id, request);
  return file;
});

app.delete("/api/admin/files/:fileId", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN)],
}, async (request: any, reply) => {
  const file = await prisma.fileAsset.findUnique({ where: { id: String(request.params.fileId) } });
  if (!file) return reply.code(404).send({ error: "NOT_FOUND" });
  await prisma.fileAsset.delete({ where: { id: file.id } });
  await unlink(path.join(STORAGE_DIR, file.storageKey)).catch(() => undefined);
  await unlink(path.join(STORAGE_DIR, ".preview-cache", file.storageKey + ".pdf")).catch(() => undefined);
  await audit(request.authUser.id, "FILE_DELETED", "FileAsset", file.id, request);
  return { ok: true };
});

app.post("/api/admin/users/allow", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN)],
}, async (request: any, reply) => {
  const telegramId = String(request.body?.telegramId ?? "").trim();
  if (!/^\d{5,20}$/.test(telegramId)) return reply.code(400).send({ error: "INVALID_TELEGRAM_ID" });
  const user = await prisma.user.upsert({
    where: { telegramId }, create: { telegramId, status: UserStatus.ACTIVE, role: UserRole.USER },
    update: { status: UserStatus.ACTIVE }, select: { id: true, telegramId: true, status: true, role: true },
  });
  await audit(request.authUser.id, "USER_ALLOWED", "User", user.id, request);
  return { user };
});

app.patch("/api/admin/users/:telegramId/role", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN)],
}, async (request: any, reply) => {
  const role = request.body?.role;
  if (![UserRole.USER, UserRole.ADMIN].includes(role)) return reply.code(400).send({ error: "INVALID_ROLE" });
  const user = await prisma.user.findUnique({ where: { telegramId: String(request.params.telegramId) } });
  if (!user || user.role === UserRole.SUPER_ADMIN) return reply.code(404).send({ error: "NOT_FOUND" });
  const updated = await prisma.user.update({ where: { id: user.id }, data: { role }, select: { telegramId: true, role: true } });
  await audit(request.authUser.id, "USER_ROLE_CHANGED", "User", user.id, request);
  return updated;
});

app.post("/api/admin/users/:telegramId/revoke", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN)],
}, async (request: any, reply) => {
  const user = await prisma.user.findUnique({ where: { telegramId: String(request.params.telegramId) } });
  if (!user || user.role === UserRole.SUPER_ADMIN) return reply.code(404).send({ error: "NOT_FOUND" });
  await prisma.user.update({ where: { id: user.id }, data: { status: UserStatus.BLOCKED } });
  await audit(request.authUser.id, "USER_REVOKED", "User", user.id, request);
  return { ok: true };
});

app.get("/api/admin/files/:fileId/grants", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN)],
}, async (request: any, reply) => {
  const file = await prisma.fileAsset.findUnique({
    where: { id: String(request.params.fileId) },
    select: { grants: { select: { user: { select: { telegramId: true, username: true, firstName: true } } } } },
  });
  if (!file) return reply.code(404).send({ error: "NOT_FOUND" });
  return file.grants.map(grant => grant.user);
});

app.post("/api/admin/files/:fileId/grant/:telegramId", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN)],
}, async (request: any, reply) => {
  const user = await prisma.user.findUnique({ where: { telegramId: String(request.params.telegramId) } });
  if (!user || user.status !== UserStatus.ACTIVE) return reply.code(404).send({ error: "ACTIVE_USER_NOT_FOUND" });
  const file = await prisma.fileAsset.findUnique({ where: { id: String(request.params.fileId) } });
  if (!file || !file.isPublished) return reply.code(404).send({ error: "PUBLISHED_FILE_NOT_FOUND" });
  await prisma.fileGrant.upsert({
    where: { userId_fileId: { userId: user.id, fileId: file.id } },
    create: { userId: user.id, fileId: file.id }, update: {},
  });
  await audit(request.authUser.id, "FILE_ACCESS_GRANTED", "FileAsset", file.id, request);
  return { ok: true };
});

app.delete("/api/admin/files/:fileId/grant/:telegramId", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN)],
}, async (request: any) => {
  const user = await prisma.user.findUnique({ where: { telegramId: String(request.params.telegramId) } });
  if (!user) return { ok: true };
  await prisma.fileGrant.deleteMany({ where: { userId: user.id, fileId: String(request.params.fileId) } });
  await audit(request.authUser.id, "FILE_ACCESS_REVOKED", "FileAsset", String(request.params.fileId), request);
  return { ok: true };
});

app.get("/api/admin/audit", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN)],
}, async () => prisma.auditEvent.findMany({
  include: { actor: { select: { telegramId: true, username: true } } },
  orderBy: { createdAt: "desc" }, take: 200,
}));

const port = Number(process.env.API_PORT ?? 3000);
await app.listen({ port, host: "0.0.0.0" });
async function shutdown() { await app.close(); await prisma.$disconnect(); }
process.on("SIGINT", () => { void shutdown(); });
process.on("SIGTERM", () => { void shutdown(); });
