FROM node:22-alpine AS builder
WORKDIR /app
COPY backend/package*.json ./backend/
RUN cd backend && npm ci
COPY backend ./backend
COPY db ./db
COPY docs ./docs
RUN cd backend && npm run build

FROM node:22-alpine
WORKDIR /app/backend
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY --from=builder /app/backend/dist ./dist
COPY --from=builder /app/backend/node_modules ./node_modules
COPY --from=builder /app/backend/package.json ./package.json
COPY --from=builder /app/db /app/db
COPY --from=builder /app/docs /app/docs
USER appuser
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
CMD ["node", "dist/server.js"]
