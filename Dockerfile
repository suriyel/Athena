FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm config set registry https://registry.npmmirror.com && npm ci --include=dev
COPY . .
RUN npm run build

FROM node:20-alpine
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY package.json ./
RUN sed -i 's/dl-cdn.alpinelinux.org/mirrors.aliyun.com/g' /etc/apk/repositories && \
    apk add --no-cache chromium fontconfig freetype && \
    mkdir -p /etc/chromium && \
    echo "[chromium]" >> /etc/chromium/chromium.conf && \
    echo "chrome_binary=/usr/bin/chromium" >> /etc/chromium/chromium.conf && \
    echo "--disable-gpu" >> /etc/chromium/chromium.conf && \
    echo "--no-sandbox" >> /etc/chromium/chromium.conf
ENV PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
EXPOSE 3000
CMD ["node", "dist/index.js"]
