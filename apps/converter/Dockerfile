FROM node:22-bookworm-slim
ENV NODE_ENV=production HOME=/tmp
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice-writer libreoffice-calc libreoffice-impress fonts-liberation ca-certificates   && rm -rf /var/lib/apt/lists/*   && groupadd --gid 10001 securelibrary-share   && useradd --system --uid 10003 --gid 10001 --no-create-home --home-dir /tmp converter
WORKDIR /app
COPY apps/converter/server.mjs ./server.mjs
USER 10003:10001
EXPOSE 3100
CMD ["node", "server.mjs"]
