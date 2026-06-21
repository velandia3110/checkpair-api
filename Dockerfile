FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile

FROM base AS release
COPY src ./src
EXPOSE 3000
CMD ["sh", "-c", "node src/db/migrate.js && node src/server.js"]
