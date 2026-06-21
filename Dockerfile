FROM node:22-alpine AS base
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

FROM base AS release
COPY src ./src
EXPOSE 3000
CMD ["node", "src/server.js"]
