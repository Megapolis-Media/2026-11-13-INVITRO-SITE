# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54
FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV CI=true
COPY services/web/package*.json ./services/web/
RUN cd services/web && npm ci --include=dev --ignore-scripts --no-audit --no-fund
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN --mount=type=cache,target=/app/.sites-runtime/pnpm-store pnpm install --frozen-lockfile
COPY . .
RUN NODE_ENV=production node services/web/build.mjs

FROM build AS transfer
COPY services/media/package*.json ./services/media/
RUN cd services/media && npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY services/media/*.mjs ./services/media/
ENV WRANGLER_SEND_METRICS=false INVITRO_MEDIA_DB_URL_FILE=/input/media.url
ENTRYPOINT ["node","services/media/migrate.mjs"]

FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production INVITRO_WEB_BIND=0.0.0.0
COPY --from=build /app/services/web/dist/site ./site/
COPY --from=build /app/services/web/dist/server.mjs ./
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=4s CMD ["node","-e","fetch('http://127.0.0.1:8080/healthz',{signal:AbortSignal.timeout(3500)}).then(r=>{if(r.status!==204)process.exitCode=1;}).catch(()=>process.exitCode=1)"]
CMD ["node", "server.mjs"]
