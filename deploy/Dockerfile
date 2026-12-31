# Kept out of the main folder because Railway would use it for every service, including apps/api.
# The Vidyenzo server and portal (src/ and public/). The separate apps/ folder is not included.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --workspaces=false --no-audit --no-fund
COPY src ./src
COPY scripts ./scripts
RUN npx tsc -p tsconfig.json && npm prune --omit=dev --workspaces=false --no-audit --no-fund

FROM node:24-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY public ./public
RUN mkdir /data && chown node:node /data
ENV NODE_ENV=production VIDYENZO_DATA=/data HOST=0.0.0.0 HTTPS=1 TRUST_PROXY=1 TZ=Asia/Kolkata
USER node
VOLUME /data
EXPOSE 4600
HEALTHCHECK --interval=30s --timeout=5s CMD ["node", "-e", "fetch('http://127.0.0.1:4600/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/src/server.js"]
