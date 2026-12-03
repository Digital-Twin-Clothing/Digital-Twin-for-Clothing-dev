FROM node:22-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
# The app pipeline passes the commit SHA so the page can show which build is live.
ARG COMMIT_SHA=local
ENV NODE_ENV=production \
    HOSTNAME="0.0.0.0" \
    PORT=8080 \
    COMMIT_SHA=$COMMIT_SHA
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
# Static files such as the 3D body model (standalone builds don't include public/ on their own).
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/tryon-service/catalog/catalog.json ./tryon-service/catalog/catalog.json
# Run as the unprivileged "node" user that the base image provides, not root.
USER node
EXPOSE 8080
CMD ["node", "server.js"]
