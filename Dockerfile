# The whole of RMS in one image: the server, the training till, the built page, the commands and the web part (Caddy). Which of
# them a container is, says deploy/staging/compose.yaml. How staging works: docs/staging.md
#
#   docker build --build-arg RMS_VERSION=<40 digits> --build-arg RMS_VERSION_TIME=<ISO 8601, UTC> --tag rms-df .
#
# Folders are the same as in the repository. deploy/staging/staging.sh takes its next version from /rms/deploy/staging: this path
# may not change, the script on the server knows it.

FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS sources
# The same version as in package.json.
RUN npm install --global --no-audit --no-fund pnpm@11.29.1
WORKDIR /rms
COPY . .
# Whoever has checked the files out may have kept them to themselves. The programs do not work as root and have to read them.
RUN chmod -R u=rwX,go=rX .

FROM sources AS page
RUN CI=true pnpm install --frozen-lockfile --ignore-scripts --filter '@rms/web...'
RUN cd apps/web && node_modules/.bin/vite build

FROM sources AS programs
# Of all programs that work in the end only the server has packages. The commands in scripts/ use those of the server.
RUN CI=true pnpm install --prod --frozen-lockfile --ignore-scripts --filter '@rms/server...'

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS caddy
# The file may open ports below 1024. A container without any rights may not even start such a file, and "cp" leaves that
# permission behind. COPY would keep it.
RUN cp /usr/bin/caddy /caddy

FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
WORKDIR /rms
COPY --from=caddy /caddy /usr/local/bin/caddy
COPY --from=programs /rms/package.json ./
COPY --from=programs /rms/node_modules ./node_modules
COPY --from=programs /rms/packages ./packages
COPY --from=programs /rms/apps/server ./apps/server
COPY --from=programs /rms/apps/training-till ./apps/training-till
COPY --from=programs /rms/scripts ./scripts
COPY --from=programs /rms/deploy ./deploy
COPY --from=page /rms/apps/web/dist ./apps/web/dist

# Last, so a second build on the same machine with another number takes everything above from its cache. GitHub begins every build
# without a cache, so there each version brings layers of its own.
ARG RMS_VERSION=
ARG RMS_VERSION_TIME=
ENV NODE_ENV=production RMS_VERSION=${RMS_VERSION} RMS_VERSION_TIME=${RMS_VERSION_TIME}
LABEL org.opencontainers.image.source=https://github.com/alcovegan/rms-df org.opencontainers.image.revision=${RMS_VERSION}
USER node
ENTRYPOINT []
CMD ["node", "apps/server/src/main.ts"]
