# syntax=docker/dockerfile:1
#
# Two images from one file, because they do different jobs. The site never runs the slicer, and the
# worker needs no way in from the internet.
#
#   docker build --target web --build-arg APP_URL=https://your.domain -t fettle-web .
#   docker build --target worker -t fettle-worker .
#
# The base images are pinned. To use a mirror, pass BUILD_IMAGE, NODE_IMAGE, UBUNTU_IMAGE or ORCA_IMAGE.
# The build uses the full Node image because it has git. Keep the two on the same version of Node.
ARG BUILD_IMAGE=node:22-bookworm@sha256:9e8b1147e80ab337b0f2f41bfac690fea276ca07260da6131096cee403152d63
ARG NODE_IMAGE=node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e
ARG UBUNTU_IMAGE=ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
# Must be the version named in src/server/slicing/manifest.ts, because prices are recorded against it.
ARG ORCA_IMAGE=linuxserver/orcaslicer:v2.5.4-ls60@sha256:8f273e639dd6e78a354015ee40e5764756c187ae7f9124f18f69f59b3db1d05c

FROM ${BUILD_IMAGE} AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci

# ---- the site ---------------------------------------------------------------------------------

FROM deps AS build-web
# Pages are built ahead of time and their link previews carry the full address, so it has to be known now.
ARG APP_URL
RUN test -n "$APP_URL" || { echo "Say where the site will live: --build-arg APP_URL=https://your.domain" >&2; exit 1; }
COPY . .
RUN APP_URL="$APP_URL" npm run build

FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 STORAGE_LOCAL_DIR=/files
# Only used with STORAGE_DRIVER=local, and then it must be a volume the worker shares.
RUN mkdir /files && chown node:node /files
WORKDIR /app
COPY --from=build-web --chown=node:node /app/.next/standalone ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "serve.mjs"]

# ---- the worker, and the release step it also carries --------------------------------------------

FROM deps AS build-worker
COPY . .
RUN npm run build:worker && npm run profiles -- --fetch

FROM ${ORCA_IMAGE} AS orca

FROM ${UBUNTU_IMAGE} AS worker
# What OrcaSlicer loads even when it runs without a window.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libegl1 libglu1-mesa libopengl0 libsecret-1-0 libsm6 libwayland-server0 libwebkit2gtk-4.1-0 && rm -rf /var/lib/apt/lists/*
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
COPY --from=orca /opt/orcaslicer /opt/orcaslicer
# Stops here, naming the library, if the slicer could not start.
RUN libs="$(LD_LIBRARY_PATH=/opt/orcaslicer/lib/orca-runtime:/opt/orcaslicer/bin ldd /opt/orcaslicer/bin/orca-slicer)" && ! echo "$libs" | grep "not found"
ENV NODE_ENV=production STORAGE_LOCAL_DIR=/files
RUN mkdir /files /copies && chown ubuntu:ubuntu /files /copies
WORKDIR /app
COPY --from=build-worker /app/dist dist
COPY --from=build-worker /app/.data/orca-*/ orca-source/
COPY db/migrations db/migrations
COPY db/reference/localities.tsv db/reference/
COPY public/renders public/renders
COPY scripts/release.sh ./
USER ubuntu
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.WORKER_HEALTH_PORT || 3001}`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/index.js"]
