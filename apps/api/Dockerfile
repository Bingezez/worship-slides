# Контекст збірки — корінь монорепо: docker build -f apps/api/Dockerfile .
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@12.8.1 --activate && apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile --filter @ws/api... \
 && pnpm turbo run build --filter=@ws/api... \
 && pnpm --filter @ws/api --prod --legacy deploy /out

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /out /app
# Міграції застосовуються під час старту (prisma migrate deploy), потім запускається API.
CMD ["sh", "-c", "pnpm run migrate && node dist/main.js"]
EXPOSE 3001
