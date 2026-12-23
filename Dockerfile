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
# DATABASE_URL is the Supabase TRANSACTION pooler (6543, pgbouncer) for the
# running API; `prisma db push` must NOT go through it - it hangs there
# (schema engine needs a session connection). So db push runs with
# DATABASE_URL overridden to DIRECT_URL (session pooler, 5432) when set.
# Both db push and seed are hard-capped with `timeout` and their failures
# are logged but must never stop/delay the API from booting and binding PORT
# (Render kills deploys that don't open a port; a hung push previously
# blocked boot for 5+ minutes).
CMD ["sh", "-c", "if [ -n \"$DIRECT_URL\" ]; then echo 'prisma db push via DIRECT_URL (session pooler)'; DATABASE_URL=\"$DIRECT_URL\" timeout 60 npx prisma db push --skip-generate || echo 'WARN: prisma db push failed/timed out after 60s, starting API anyway'; else echo 'WARN: DIRECT_URL not set, db push via DATABASE_URL'; timeout 60 npx prisma db push --skip-generate || echo 'WARN: prisma db push failed/timed out after 60s, starting API anyway'; fi; timeout 60 node prisma/seed.js || echo 'WARN: seed failed/timed out after 60s, starting API anyway'; exec node dist/main.js"]
