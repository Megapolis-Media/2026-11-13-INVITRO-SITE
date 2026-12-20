FROM node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54
WORKDIR /app/services/identity
ENV NODE_ENV=production INVITRO_IDENTITY_BIND=0.0.0.0
COPY services/identity/package.json services/identity/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY services/identity/server.mjs ./
COPY lib/observability.mjs lib/service-metrics.mjs /app/lib/
USER node
EXPOSE 8092
HEALTHCHECK --interval=10s --timeout=4s CMD ["node", "-e", "fetch('http://127.0.0.1:8092/readyz',{signal:AbortSignal.timeout(3500)}).then(r=>{if(r.status!==204)process.exitCode=1;}).catch(()=>process.exitCode=1)"]
CMD ["node", "server.mjs"]
