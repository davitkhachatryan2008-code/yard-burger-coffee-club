FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force
COPY . .
USER node
EXPOSE 4000
# Run migrations, then start. Migrations take an advisory lock, so this is safe with many replicas.
CMD ["sh", "-c", "node scripts/migrate.js && node src/index.js"]
