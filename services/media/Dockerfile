ARG NODE_IMAGE=node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY services/media/package*.json ./services/media/
RUN cd services/media && npm ci --include=dev --ignore-scripts --no-audit --no-fund
COPY services/media ./services/media/
COPY services/shared ./services/shared/
COPY tsconfig.json ./
COPY lib ./lib/
COPY scripts/site-fonts.mjs ./scripts/
RUN node services/media/build.mjs

FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production INVITRO_MEDIA_BIND=0.0.0.0
COPY services/media/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY --from=build /app/services/media/dist/server.mjs ./
USER node
EXPOSE 8096
HEALTHCHECK --interval=10s --timeout=4s CMD ["node","-e","fetch('http://127.0.0.1:8096/readyz',{signal:AbortSignal.timeout(3500)}).then(r=>{if(r.status!==204)process.exitCode=1;}).catch(()=>process.exitCode=1)"]
CMD ["node", "server.mjs"]
