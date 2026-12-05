# Build context must be the monorepo root (see docker-compose.yml)
FROM node:20-alpine AS base
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app

# 1. Install workspace dependencies
FROM base AS deps
COPY package.json package-lock.json* ./
COPY packages/shared-types/package.json ./packages/shared-types/
COPY apps/api/package.json ./apps/api/
RUN npm install --workspace=@clinic/shared-types --workspace=@clinic/api

# 2. Build shared-types & API + generate Prisma Client
FROM deps AS builder
COPY tsconfig.base.json ./
COPY packages/shared-types ./packages/shared-types
COPY apps/api ./apps/api
RUN npm --workspace=@clinic/shared-types run build
RUN npx --workspace=@clinic/api prisma generate
RUN npm --workspace=@clinic/api run build

# 3. Production runtime image
FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app

RUN addgroup -S clinic && adduser -S clinic -G clinic

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared-types/package.json ./packages/shared-types/
COPY --from=builder /app/packages/shared-types/dist ./packages/shared-types/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/apps/api/node_modules ./apps/api/node_modules

RUN mkdir -p /app/apps/api/uploads && chown -R clinic:clinic /app/apps/api/uploads

USER clinic
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["sh", "-c", "npx --workspace=@clinic/api prisma migrate deploy && node apps/api/dist/server.js"]
