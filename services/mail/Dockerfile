FROM node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54
WORKDIR /app
ENV NODE_ENV=production INVITRO_MAIL_BIND=0.0.0.0
COPY services/mail/package.json services/mail/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY lib/observability.mjs lib/service-metrics.mjs ./lib/
COPY lib/mail/transport.ts ./lib/mail/
COPY services/mail/server.mjs services/mail/receipts.mjs ./services/mail/
USER node
EXPOSE 8090
HEALTHCHECK --interval=10s --timeout=3s CMD ["node", "-e", "fetch('http://127.0.0.1:8090/healthz',{signal:AbortSignal.timeout(2000)}).then(r=>{if(r.status!==204)process.exitCode=1;}).catch(()=>process.exitCode=1)"]
CMD ["node", "services/mail/server.mjs"]
