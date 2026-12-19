# mopeio-2020 — one image, many services (SERVICE=web|master|account|regions|dashboard|game)
FROM node:22-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server/package*.json server/
COPY master-server/package*.json master-server/
COPY account-server/package*.json account-server/
COPY region-manager/package*.json region-manager/
COPY admin-dashboard/package*.json admin-dashboard/
RUN for d in server master-server account-server region-manager admin-dashboard; do (cd $d && npm ci --no-audit --no-fund); done
COPY . .
RUN for d in server master-server account-server region-manager admin-dashboard; do (cd $d && npx tsc -p .); done \
 && python3 -I client/build.py \
 && (cd server && npm prune --omit=dev) && (cd master-server && npm prune --omit=dev)

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
RUN useradd -r -u 10001 -m mope && mkdir -p /data && chown mope /data
COPY --from=build --chown=mope /app/server/dist server/dist
COPY --from=build --chown=mope /app/server/node_modules server/node_modules
COPY --from=build --chown=mope /app/server/package.json server/
COPY --from=build --chown=mope /app/master-server/dist master-server/dist
COPY --from=build --chown=mope /app/master-server/node_modules master-server/node_modules
COPY --from=build --chown=mope /app/master-server/package.json master-server/
COPY --from=build --chown=mope /app/account-server/dist account-server/dist
COPY --from=build --chown=mope /app/account-server/package.json account-server/
COPY --from=build --chown=mope /app/region-manager/dist region-manager/dist
COPY --from=build --chown=mope /app/region-manager/package.json region-manager/
COPY --from=build --chown=mope /app/admin-dashboard/dist admin-dashboard/dist
COPY --from=build --chown=mope /app/admin-dashboard/public admin-dashboard/public
COPY --from=build --chown=mope /app/admin-dashboard/package.json admin-dashboard/
COPY --from=build --chown=mope /app/shared shared
COPY --from=build --chown=mope /app/animals animals
COPY --from=build --chown=mope /app/abilities abilities
COPY --from=build --chown=mope /app/food food
COPY --from=build --chown=mope /app/gameplay gameplay
COPY --from=build --chown=mope /app/world-generation world-generation
COPY --from=build --chown=mope /app/client/public client/public
COPY --from=build --chown=mope /app/deploy deploy
COPY --from=build --chown=mope /app/PROGRESS.md PROGRESS.md
USER mope
VOLUME /data
ENTRYPOINT ["/app/deploy/entrypoint.sh"]
