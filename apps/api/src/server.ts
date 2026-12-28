import Fastify from "fastify";
import helmet from "@fastify/helmet";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { PrismaClient, UserRole, UserStatus } from "@prisma/client";
import { validateTelegramInitData } from "./telegram-auth.js";

const prisma = new PrismaClient();
const app = Fastify({ logger: true, bodyLimit: 1024 * 1024 });

await app.register(helmet, { contentSecurityPolicy: false });
await app.register(cors, {
  origin: process.env.WEB_APP_URL ? [process.env.WEB_APP_URL] : false,
  methods: ["GET", "POST", "DELETE"],
});
await app.register(multipart, { limits: { fileSize: Number(process.env.MAX_UPLOAD_MB ?? 100) * 1024 * 1024 } });

declare module "fastify" {
  interface FastifyRequest {
    authUser?: { id: string; telegramId: string; role: UserRole; status: UserStatus };
  }
}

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
        update: { role: UserRole.SUPER_ADMIN, status: UserStatus.ACTIVE },
      });
    }
    if (!user) {
      request.log.warn({ telegramId: id }, "Access denied: user is not allowlisted");
      return reply.code(403).send({ error: "ACCESS_DENIED", message: "Admin hali sizga ruxsat bermagan." });
    }
    if (user.status !== UserStatus.ACTIVE) return reply.code(403).send({ error: "ACCESS_DENIED", message: "Hisob faol emas." });

    request.authUser = { id: user.id, telegramId: user.telegramId, role: user.role, status: user.status };
  } catch {
    return reply.code(401).send({ error: "UNAUTHORIZED", message: "Telegram autentifikatsiyasi tekshirilmadi." });
  }
});

app.get("/health", async () => ({ ok: true, service: "securelibrary-api" }));

app.get("/health/ready", async (_request, reply) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, database: "connected" };
  } catch {
    return reply.code(503).send({ ok: false, database: "unavailable" });
  }
});

app.get("/api/admin/users", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN)],
}, async (request: any) => {
  const users = await prisma.user.findMany({
    select: { id: true, telegramId: true, username: true, firstName: true, lastName: true, role: true, status: true, createdAt: true, _count: { select: { grants: true } } },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return users;
});

app.get("/api/admin/files", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN)],
}, async () => {
  const files = await prisma.fileAsset.findMany({
    select: { id: true, title: true, originalName: true, mimeType: true, sizeBytes: true, isPublished: true, createdAt: true, _count: { select: { grants: true } } },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return files.map(file => ({ ...file, sizeBytes: file.sizeBytes.toString() }));
});

app.get("/api/me", { preHandler: (app as any).authenticate }, async (request: any) => ({
  telegramId: request.authUser.telegramId,
  role: request.authUser.role,
}));

app.get("/api/files", { preHandler: (app as any).authenticate }, async (request: any) => {
  const user = request.authUser;
  const where = user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN
    ? { isPublished: true }
    : { isPublished: true, grants: { some: { userId: user.id } } };

  const files = await prisma.fileAsset.findMany({
    where,
    select: { id: true, title: true, mimeType: true, sizeBytes: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  return files.map(file => ({ ...file, sizeBytes: file.sizeBytes.toString() }));
});

// Stream route is intentionally a placeholder until private storage and preview conversion
// are configured. It never returns a storage path or a public URL.
app.get("/api/files/:id/stream", { preHandler: (app as any).authenticate }, async (request: any, reply) => {
  const user = request.authUser;
  const file = await prisma.fileAsset.findFirst({
    where: {
      id: request.params.id,
      isPublished: true,
      ...(user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN ? {} : { grants: { some: { userId: user.id } } }),
    },
    select: { id: true },
  });
  if (!file) return reply.code(404).send({ error: "NOT_FOUND" });
  return reply.code(501).send({ error: "PREVIEW_NOT_CONFIGURED", message: "Private storage va preview pipeline hali sozlanmagan." });
});


function requireRole(...roles: UserRole[]) {
  return async (request: any, reply: any) => {
    if (!request.authUser || !roles.includes(request.authUser.role)) {
      return reply.code(403).send({ error: "FORBIDDEN", message: "Bu amal uchun huquq yetarli emas." });
    }
  };
}

// Super Admin can explicitly activate an ID. New users remain denied until this action.
app.post("/api/admin/users/allow", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN)],
}, async (request: any, reply) => {
  const telegramId = String(request.body?.telegramId ?? "").trim();
  if (!/^\\d{5,20}$/.test(telegramId)) return reply.code(400).send({ error: "INVALID_TELEGRAM_ID" });
  const user = await prisma.user.upsert({
    where: { telegramId },
    create: { telegramId, status: UserStatus.ACTIVE, role: UserRole.USER },
    update: { status: UserStatus.ACTIVE },
    select: { id: true, telegramId: true, status: true, role: true },
  });
  await prisma.auditEvent.create({ data: { actorId: request.authUser.id, action: "USER_ALLOWED", targetType: "User", targetId: user.id } });
  return { user };
});

app.post("/api/admin/users/:telegramId/revoke", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN)],
}, async (request: any, reply) => {
  const telegramId = String(request.params.telegramId);
  const user = await prisma.user.findUnique({ where: { telegramId } });
  if (!user || user.role === UserRole.SUPER_ADMIN) return reply.code(404).send({ error: "NOT_FOUND" });
  await prisma.user.update({ where: { id: user.id }, data: { status: UserStatus.BLOCKED } });
  await prisma.auditEvent.create({ data: { actorId: request.authUser.id, action: "USER_REVOKED", targetType: "User", targetId: user.id } });
  return { ok: true };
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
    create: { userId: user.id, fileId: file.id },
    update: {},
  });
  await prisma.auditEvent.create({ data: { actorId: request.authUser.id, action: "FILE_ACCESS_GRANTED", targetType: "FileAsset", targetId: file.id } });
  return { ok: true };
});

app.delete("/api/admin/files/:fileId/grant/:telegramId", {
  preHandler: [(app as any).authenticate, requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN)],
}, async (request: any) => {
  const user = await prisma.user.findUnique({ where: { telegramId: String(request.params.telegramId) } });
  if (!user) return { ok: true };
  await prisma.fileGrant.deleteMany({ where: { userId: user.id, fileId: String(request.params.fileId) } });
  await prisma.auditEvent.create({ data: { actorId: request.authUser.id, action: "FILE_ACCESS_REVOKED", targetType: "FileAsset", targetId: String(request.params.fileId) } });
  return { ok: true };
});

const port = Number(process.env.API_PORT ?? 3000);
await app.listen({ port, host: "0.0.0.0" });

process.on("SIGINT", async () => { await app.close(); await prisma.$disconnect(); process.exit(0); });
process.on("SIGTERM", async () => { await app.close(); await prisma.$disconnect(); process.exit(0); });
