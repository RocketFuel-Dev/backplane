# BackPlane: the API and the web app in one container. Data (database and secrets key) lives in /data.
#   docker build -t backplane .
#   docker run -d -p 127.0.0.1:3001:3001 -v backplane-data:/data backplane
# See docs/deployment.md.

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci
COPY shared shared
COPY backend backend
COPY frontend frontend
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
# The backend's runtime dependencies, and Chromium (headless shell) with its system libraries and fonts for PDFs.
RUN npm ci --omit=dev --workspace backend \
 && npx --workspace backend playwright install --with-deps --only-shell chromium \
 && apt-get install -y --no-install-recommends fontconfig fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/* \
 && npm cache clean --force
COPY --from=build /app/backend/dist backend/dist
COPY --from=build /app/frontend/dist frontend/dist
RUN mkdir /data && chown node:node /data
ENV BACKPLANE_HOST=0.0.0.0 \
    BACKPLANE_PORT=3001 \
    BACKPLANE_DB_PATH=/data/backplane.sqlite \
    BACKPLANE_SECRET_KEY_FILE=/data/secret.key
USER node
VOLUME /data
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.BACKPLANE_PORT + '/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "backend/dist/backend/src/server.js"]
