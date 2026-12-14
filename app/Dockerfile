# EduQure v2: SvelteKit (adapter-node) + SQLite, replicated by Litestream to GCS.
# Built by Cloud Build via `gcloud run deploy --source app` (see infra/deploy.sh).

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
ARG LITESTREAM_VERSION=0.5.18
# ca-certificates: Litestream (Go) uses the system trust store for GCS over TLS
RUN apt-get update \
	&& apt-get install -y --no-install-recommends ca-certificates curl \
	&& curl -fsSL -o /tmp/litestream.tar.gz \
		"https://github.com/benbjohnson/litestream/releases/download/v${LITESTREAM_VERSION}/litestream-${LITESTREAM_VERSION}-linux-x86_64.tar.gz" \
	&& tar -xzf /tmp/litestream.tar.gz -C /usr/local/bin litestream \
	&& rm /tmp/litestream.tar.gz \
	&& apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/* \
	&& litestream version

WORKDIR /app
ENV NODE_ENV=production \
	DATABASE_PATH=/data/eduqure.db \
	MIGRATIONS_DIR=/app/drizzle \
	PORT=8080 \
	ADDRESS_HEADER=X-Forwarded-For \
	XFF_DEPTH=1

COPY --from=build /app/build ./build
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY drizzle ./drizzle
COPY litestream.yml /etc/litestream.yml
COPY scripts/run.sh ./run.sh

RUN mkdir -p /data && chown node:node /data && chmod +x ./run.sh
USER node
EXPOSE 8080
CMD ["./run.sh"]
