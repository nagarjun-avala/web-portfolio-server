# Stage 1: Builder
FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
# Prisma picks its engines by the installed openssl, so it must come first
RUN apk add --no-cache openssl
# Delete prepare script to avoid husky issues, install ALL deps for build
RUN npm pkg delete scripts.prepare && npm ci
COPY . .
# Generates the Prisma client first (prebuild)
RUN npm run build

# Stage 2: Production
FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
# Before the install: Prisma picks its engines by the installed openssl
RUN apk add --no-cache openssl
# Install only production deps
RUN npm pkg delete scripts.prepare && npm ci --omit=dev && npm cache clean --force
# Copy compiled output from builder
COPY --from=builder --chown=node:node /app/dist ./dist
# Regenerate prisma client for production
RUN npx prisma generate
# Run as the unprivileged user that ships with the Node image, not root
USER node
# Render sets PORT; the app defaults to 8080 without it
EXPOSE 8080
# Updates the database indexes first (prestart), then starts the API
CMD ["npm", "start"]