FROM node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54
WORKDIR /app/services/public-read
ENV NODE_ENV=production INVITRO_PUBLIC_READ_BIND=0.0.0.0
COPY services/public-read/package.json services/public-read/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY services/public-read/server.mjs services/public-read/start.mjs ./
COPY lib/event/config.ts /app/lib/event/config.ts
COPY lib/metrika/config.ts /app/lib/metrika/config.ts
COPY lib/observability.mjs lib/service-metrics.mjs /app/lib/
USER node
EXPOSE 8091
HEALTHCHECK --interval=10s --timeout=4s CMD ["node", "-e", "fetch('http://127.0.0.1:8091/readyz',{signal:AbortSignal.timeout(3500)}).then(r=>{if(r.status!==204)process.exitCode=1;}).catch(()=>process.exitCode=1)"]
CMD ["node", "start.mjs"]
