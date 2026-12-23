# ShebaCare backend - NestJS + Prisma + PostgreSQL (Render Docker)
FROM node:20-alpine

# Prisma engines need OpenSSL on Alpine
RUN apk add --no-cache openssl

WORKDIR /app

# Install dependencies first (better layer caching)
COPY package.json package-lock.json ./
RUN npm ci

# App source + Prisma schema
COPY . .

# Generate Prisma client, then compile NestJS to dist/
RUN npx prisma generate && npm run build

ENV NODE_ENV=production
ARG PORT=5000
EXPOSE $PORT

# On boot: sync DB schema, seed demo data, start API.
# Render provides PORT; DATABASE_URL/DIRECT_URL etc. come from env vars.
# db push / seed failures are logged but must not stop the API from booting
# (a failed push previously left new columns missing and endpoints 500ing).
CMD ["sh", "-c", "npx prisma db push || echo 'WARN: prisma db push failed, starting API anyway'; node prisma/seed.js || echo 'WARN: seed failed, starting API anyway'; node dist/main.js"]
