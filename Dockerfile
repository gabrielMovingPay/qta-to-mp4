FROM node:20-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY convert.js server.js ./
COPY public ./public
ENV PORT=3780
EXPOSE 3780
CMD ["node", "server.js"]
