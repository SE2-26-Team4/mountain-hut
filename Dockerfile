# Frontend

FROM node:24-alpine AS client-builder

WORKDIR /app/client

COPY client/package*.json ./
RUN npm ci --ignore-scripts

COPY client/ ./
RUN npm run build

# Backend

FROM node:24-alpine AS runner

WORKDIR /app/server

ENV NODE_ENV=production
ENV PORT=8080
ENV DB_PATH=/app/data/mountain-hut.sqlite
ENV COOKIE_SECURE=false

COPY server/package*.json ./
RUN npm ci --omit=dev --ignore-scripts \
    && npm rebuild sqlite3

COPY server/ ./

COPY --from=client-builder /app/client/dist /app/client/dist

# Persistent SQLite database storage

RUN mkdir -p /app/data \
    && chown node:node /app/data

USER node

EXPOSE 8080

CMD ["node", "index.js"]
