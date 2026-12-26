# Multi-stage production Dockerfile for unchanged CloudSpace Frontend (Vite build + Nginx reverse proxy)
FROM node:22-alpine AS builder
WORKDIR /app

COPY Multi-Tenant-SaaS-Application/package.json Multi-Tenant-SaaS-Application/package-lock.json ./
RUN npm ci

COPY Multi-Tenant-SaaS-Application/ ./
RUN npm run build

FROM nginx:1.27-alpine AS runner
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/nginx-health || exit 1

CMD ["nginx", "-g", "daemon off;"]
