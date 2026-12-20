FROM node:22-bookworm-slim AS frontend-builder
WORKDIR /build/frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    INVENTORY_HOST=0.0.0.0 \
    INVENTORY_PORT=8787 \
    INVENTORY_DATA_DIR=/data
WORKDIR /app

COPY requirements.txt ./
RUN python -m pip install --no-cache-dir --only-binary=:all: -r requirements.txt \
    && groupadd --gid 10001 inventory \
    && useradd --uid 10001 --gid inventory --no-create-home --shell /usr/sbin/nologin inventory \
    && install -d -m 0700 -o inventory -g inventory /data

COPY backend/ ./backend/
COPY --from=frontend-builder /build/frontend/dist/ ./frontend/dist/

COPY <<'PYTHON' /usr/local/bin/inventory-healthcheck.py
import http.client
import os

host = os.environ["INVENTORY_HOST"]
host = {"0.0.0.0": "127.0.0.1", "::": "::1"}.get(host, host)
port = int(os.environ["INVENTORY_PORT"])
connection = http.client.HTTPConnection(host, port, timeout=2)
connection.request("GET", "/api/health")
raise SystemExit(connection.getresponse().status != 200)
PYTHON

USER 10001:10001
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=4s --start-period=10s --retries=3 \
    CMD ["python", "/usr/local/bin/inventory-healthcheck.py"]
CMD ["sh", "-c", "umask 077; exec python -m uvicorn backend.main:app --host \"$INVENTORY_HOST\" --port \"$INVENTORY_PORT\" --workers 1"]
