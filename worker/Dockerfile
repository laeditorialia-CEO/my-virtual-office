FROM node:24-slim

ENV NODE_ENV=production \
    WORKER_ENABLED=false \
    WORKER_POLL_INTERVAL_MS=5000 \
    WORKER_LEASE_SECONDS=300

WORKDIR /app
COPY worker/worker.mjs ./worker.mjs

# Run without root privileges. Secrets are injected only by the hosting platform.
USER node

CMD ["node", "worker.mjs"]
