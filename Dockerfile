FROM node:22-slim

# Install ffmpeg and CA certificates for YouTube audio transcoding & DSP analysis
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json* bun.lock* ./
RUN npm install --no-audit --no-fund

COPY . .

# Build the production Vite frontend into dist/
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

# Starts Express (serves both /api/* backend routes and dist/ frontend)
CMD ["npm", "start"]
