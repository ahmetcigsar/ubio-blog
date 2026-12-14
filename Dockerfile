# ahmet.bio — Dokploy için üretim imajı
# Taban imaj sürümü sabittir: aynı depo her derlemede aynı imajı üretir. Node güncellemesi bu satırdan yapılır.
FROM node:24.22.3-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# Sürüm bilgisi için commit (Dokploy → Build-time Arguments: SOURCE_COMMIT). Verilmezse Sistem'de "bilinmiyor" görünür.
ARG SOURCE_COMMIT=""
ENV SOURCE_COMMIT=$SOURCE_COMMIT
RUN pnpm build && pnpm prune --prod

FROM node:24.22.3-bookworm-slim AS run
# tini: sinyalleri Node'a iletir (SIGTERM'de düzgün kapanış) ve artık süreçleri toplar.
RUN apt-get update && apt-get install -y --no-install-recommends tini && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321 DATABASE_PATH=/data/ahmet.db
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/fonts ./fonts
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/package.json ./
# Uygulama dosyaları root'a aittir ve çalışan kullanıcı tarafından değiştirilemez; yalnızca veri klasörü yazılabilir.
# SQLite dosyası bu klasörde durur; Dokploy'da kalıcı volume olarak bağlanmalıdır.
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4321
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:4321/saglik').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "scripts/start.mjs"]
