# Railway: один сервіс — Caddy (вхід) + web + api + worker, файли на одному томі (/data).
# База: Playwright (Chromium для імпорту й PDF); версія збігається з пакетом playwright у pnpm-lock.yaml.
ARG PLAYWRIGHT_VERSION=1.63.0
FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1 REDISMS_DISABLE_POSTINSTALL=1
RUN corepack enable && corepack prepare pnpm@12.8.1 --activate \
 && apt-get update && apt-get install -y --no-install-recommends \
      caddy ffmpeg python3 curl ca-certificates openssl \
      libreoffice-impress poppler-utils fonts-dejavu fonts-liberation fonts-noto-core \
 && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
 && chmod +x /usr/local/bin/yt-dlp \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
# Адреса API для сторінки друку й SSR — усередині контейнера.
ENV INTERNAL_API_URL=http://127.0.0.1:3001
RUN pnpm install --frozen-lockfile \
 && pnpm turbo run build \
 && cp -r apps/web/.next/static apps/web/.next/standalone/apps/web/.next/static \
 && cp -r apps/web/public apps/web/.next/standalone/apps/web/public
ENV NODE_ENV=production
CMD ["node", "scripts/railway-start.mjs"]
