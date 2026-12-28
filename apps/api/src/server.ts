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
    if (!user && superAdmins.includes(id)) {
      user = await prisma.user.create({
        data: { telegramId: id, username: telegramUser.username, firstName: telegramUser.first_name, lastName: telegramUser.last_name, role: UserRole.SUPER_ADMIN, status: UserStatus.ACTIVE },
      });
    }
    if (!user) return reply.code(403).send({ error: "ACCESS_DENIED", message: "Admin hali sizga ruxsat bermagan." });
    if (user.status !== UserStatus.ACTIVE) return reply.code(403).send({ error: "ACCESS_DENIED", message: "Hisob faol emas." });

    request.authUser = { id: user.id, telegramId: user.telegramId, role: user.role, status: user.status };
  } catch {
    return reply.code(401).send({ error: "UNAUTHORIZED", message: "Telegram autentifikatsiyasi tekshirilmadi." });
  }
});

app.get("/health", async () => ({ ok: true, service: "securelibrary-api" }));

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

const port = Number(process.env.API_PORT ?? 3000);
await app.listen({ port, host: "0.0.0.0" });

process.on("SIGINT", async () => { await app.close(); await prisma.$disconnect(); process.exit(0); });
process.on("SIGTERM", async () => { await app.close(); await prisma.$disconnect(); process.exit(0); });
