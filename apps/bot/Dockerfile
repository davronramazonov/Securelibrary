FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json ./
COPY apps/bot/package.json ./apps/bot/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm install
COPY apps/bot ./apps/bot
RUN npm --workspace apps/bot run build

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN useradd --system --create-home --uid 10002 bot
COPY --from=build --chown=bot:bot /app/node_modules ./node_modules
COPY --from=build --chown=bot:bot /app/apps/bot/package.json ./apps/bot/package.json
COPY --from=build --chown=bot:bot /app/apps/bot/dist ./apps/bot/dist
USER bot
CMD ["node", "apps/bot/dist/index.js"]
