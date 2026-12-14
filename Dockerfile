# =============================================================================
# FG DRIVO MOBILITY PLATFORM — HARDENED MULTI-STAGE PRODUCTION DOCKERFILE
# =============================================================================

FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=5000

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/server ./server
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/admin ./admin
COPY --from=builder /app/driver ./driver

RUN mkdir -p /app/server/data && chown -R node:node /app
USER node

EXPOSE 5000
CMD ["npm", "start"]
