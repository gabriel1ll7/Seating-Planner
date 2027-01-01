FROM oven/bun:1.4.0-slim AS base
WORKDIR /app

# --- Builder: frontend build, devDependencies included (NODE_ENV unset) ---
FROM base AS builder
COPY package.json bun.lockb ./
RUN bun install --frozen-lockfile
COPY tsconfig.json tsconfig.app.json tsconfig.node.json ./
COPY vite.config.ts tailwind.config.ts postcss.config.js components.json index.html ./
COPY src ./src
COPY shared ./shared
COPY public ./public
RUN bun run build

# --- Runner: server production dependencies, server + shared source, built assets ---
FROM base AS runner
ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0

COPY server/package.json server/bun.lockb ./server/
RUN cd server && bun install --production --frozen-lockfile
COPY server/tsconfig.json ./server/
COPY server/src ./server/src
COPY shared ./shared
COPY --from=builder /app/dist ./public_html

EXPOSE 8080
CMD ["bun", "run", "server/src/index.ts"]
