# One image definition for the three services. Node 24 runs the TypeScript sources directly, so there is no build step.
#   docker build -f infra/Dockerfile --build-arg SERVICE=api  -t <registry>/api:<tag>  .
#   docker build -f infra/Dockerfile --build-arg SERVICE=auth -t <registry>/auth:<tag> .
#   docker build -f infra/Dockerfile --build-arg SERVICE=edge -t <registry>/edge:<tag> .
FROM node:24-slim
ARG SERVICE
RUN test -n "$SERVICE" || (echo "Pass --build-arg SERVICE=api|auth|edge" && false)
ENV NODE_ENV=production MAKANA_ENV=prod SERVICE=${SERVICE}
WORKDIR /app
RUN chown node:node /app
# Run as the unprivileged node user. Files are owned by it, whatever permissions they had on the build machine.
USER node

# Install only what this service needs. Manifests first so the install layer is cached between code changes.
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node packages/core/package.json packages/core/
COPY --chown=node:node packages/platform/package.json packages/platform/
COPY --chown=node:node packages/themes/package.json packages/themes/
COPY --chown=node:node services/${SERVICE}/package.json services/${SERVICE}/
RUN npm ci --omit=dev --workspace services/${SERVICE} --no-audit --no-fund && npm cache clean --force

COPY --chown=node:node packages/core/src packages/core/src
COPY --chown=node:node packages/platform/src packages/platform/src
COPY --chown=node:node packages/themes/src packages/themes/src
COPY --chown=node:node packages/themes/harbor packages/themes/harbor
COPY --chown=node:node services/${SERVICE}/src services/${SERVICE}/src

EXPOSE 8080
CMD ["sh", "-c", "exec node services/$SERVICE/src/server.ts"]
