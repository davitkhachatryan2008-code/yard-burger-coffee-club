# One-container production image: builds the web dashboard + customer site,
# then runs the API, which also serves them. Used by Railway / Render / any Docker host.
FROM node:22-alpine AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm install
COPY web/ ./
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY server/package*.json ./
RUN npm install --omit=dev && npm cache clean --force
COPY server/ ./
COPY --from=web /web/dist ./public
USER node
EXPOSE 4000
CMD ["sh", "-c", "node scripts/migrate.js && node src/index.js"]
