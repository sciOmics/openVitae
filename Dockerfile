# syntax=docker/dockerfile:1

# --- Web app: built once on the build machine's own platform (the output is static files) ---
FROM --platform=$BUILDPLATFORM node:22-slim AS web
WORKDIR /src/frontend
RUN corepack enable
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY frontend/ ./
RUN pnpm build

# --- Python environment ---
FROM python:3.13-slim AS python
COPY --from=ghcr.io/astral-sh/uv:0.12.21 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/opt/venv
WORKDIR /src/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY backend/ ./
RUN uv sync --locked --no-dev --no-editable

# --- Runtime image ---
FROM python:3.13-slim
LABEL org.opencontainers.image.title="openVitae" \
      org.opencontainers.image.description="Self-hosted health and fitness tracker" \
      org.opencontainers.image.source="https://github.com/sciOmics/openVitae" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later"
ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    OPENVITAE_DATA_DIR=/data \
    OPENVITAE_STATIC_DIR=/app/web
COPY --from=python /opt/venv /opt/venv
COPY --from=web /src/frontend/dist /app/web
COPY LICENSE NOTICE /app/
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
VOLUME /data
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"]
ENTRYPOINT ["entrypoint.sh"]
CMD ["openvitae", "serve"]
