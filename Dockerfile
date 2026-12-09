# captionIT: the API (serving the built editor) and the worker in one container.
# Both use DATA_DIR=/data: mount a persistent volume there (docker run -v, or the host's volume).
#
# x86-64 (linux/amd64) only: praat-parselmouth has no prebuilt Linux ARM package.
FROM --platform=linux/amd64 node:22-bookworm-slim

# ffmpeg for media, Python for prosody.py, and the libraries Remotion's headless browser needs.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg python3 python3-venv ca-certificates \
      libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libgbm1 libasound2 libxrandr2 \
      libxkbcommon0 libxfixes3 libxcomposite1 libxdamage1 libpango-1.0-0 libcairo2 libcups2 \
      fonts-noto-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY python/requirements.txt python/
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/venv/bin/pip install --no-cache-dir --only-binary=:all: -r python/requirements.txt

COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build -w web \
    # Download Remotion's headless browser and bundle the caption composition now,
    # not on the first export (bundling needs ~700 MB, more than a small host has to spare).
    && node -e "require('@remotion/renderer').ensureBrowser().then(() => console.log('remotion browser ready'))" \
    && cd server && node --import tsx src/scripts/bundle-remotion.ts /app/remotion-bundle

ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    PYTHON=/opt/venv/bin/python \
    REMOTION_BUNDLE=/app/remotion-bundle \
    # Render one frame at a time: each extra one is another browser tab's worth of memory.
    RENDER_CONCURRENCY=1 \
    RENDER_CACHE_MB=100 \
    RENDER_ENCODER_THREADS=2 \
    RENDER_MAX_SCALE=1
EXPOSE 8080

CMD ["sh", "deploy/start.sh"]
