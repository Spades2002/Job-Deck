FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    chromium \
    curl \
    fonts-liberation \
    fonts-noto-color-emoji \
    novnc \
    python3 \
    python3-venv \
    supervisor \
    websockify \
    x11vnc \
    xvfb \
  && rm -rf /var/lib/apt/lists/* \
  && python3 -m venv /opt/jobspy-venv \
  && /opt/jobspy-venv/bin/pip install --no-cache-dir --upgrade pip \
  && /opt/jobspy-venv/bin/pip install --no-cache-dir python-jobspy

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

RUN mkdir -p /data/chromium-profile && chmod 755 /data/chromium-profile
COPY docker/supervisord.conf /etc/supervisor/conf.d/supervisord.conf

ENV NODE_ENV=production
ENV PORT=3010
ENV DISPLAY=:99
ENV PLAYWRIGHT_EXECUTABLE_PATH=/usr/bin/chromium
ENV CHROMIUM_PROFILE_DIR=/data/chromium-profile
ENV JOBSPY_PYTHON=/opt/jobspy-venv/bin/python

EXPOSE 3010

CMD ["/usr/bin/supervisord", "-n", "-c", "/etc/supervisor/conf.d/supervisord.conf"]
