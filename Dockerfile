# Stage 1: Build Vite + TypeScript frontend
FROM node:22-slim AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package.json frontend/tsconfig.json frontend/vite.config.ts frontend/index.html ./
RUN npm install
COPY frontend/public ./public
COPY frontend/src ./src
RUN npm run build

# Stage 2: Build Rust axum backend
FROM rust:1-slim-bookworm AS backend-builder
WORKDIR /app/backend
RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config libssl-dev ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY backend/Cargo.toml ./
RUN mkdir -p src && echo "fn main() {}" > src/main.rs && cargo build --release && rm -rf src
COPY backend/src ./src
RUN touch src/main.rs && cargo build --release

# Stage 3: Minimal production runtime
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates libssl3 \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -r -u 10001 -m diehao \
    && mkdir -p /data /app/static \
    && chown -R diehao:diehao /data /app

COPY --from=backend-builder /app/backend/target/release/diehao-web /usr/local/bin/diehao-web
COPY --from=frontend-builder /app/frontend/dist /app/static

USER diehao
WORKDIR /app

ENV BIND_ADDR=0.0.0.0:8788
ENV DATA_DIR=/data
ENV STATIC_DIR=/app/static
ENV TRUST_PROXY_SSO=false

EXPOSE 8788
VOLUME ["/data"]
CMD ["/usr/local/bin/diehao-web"]
