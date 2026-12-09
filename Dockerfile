# Playwright base image (Ubuntu + Chromium + system deps) so the engine, recorder and explorer can run in the container.
# Keep the tag in sync with @playwright/test in package-lock.json.
FROM mcr.microsoft.com/playwright:v1.64.1-noble
WORKDIR /app
ENV NODE_ENV=development
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
EXPOSE 3000 5173
