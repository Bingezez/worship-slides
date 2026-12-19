# Контекст збірки — корінь монорепо: docker build -f apps/worker/Dockerfile .
# База: Playwright (Chromium для скрапінгу та PDF) + LibreOffice (PPTX → PDF) + poppler (PDF → PNG).
# Версія образу має збігатися з версією пакета playwright у pnpm-lock.yaml.
ARG PLAYWRIGHT_VERSION=1.63.0
FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@12.8.1 --activate \
 && apt-get update && apt-get install -y --no-install-recommends \
      libreoffice-impress poppler-utils fonts-dejavu fonts-liberation fonts-noto-core \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile --filter @ws/worker... \
 && pnpm turbo run build --filter=@ws/worker... \
 && pnpm --filter @ws/worker --prod --legacy deploy /out

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /out /app
CMD ["node", "dist/main.js"]
