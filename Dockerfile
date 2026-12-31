# Build stage
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# Runtime stage
FROM nginx:1.27-alpine
ENV PORT_EARTH=8080

COPY --from=build /app/dist /usr/share/nginx/html
COPY docker/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY docker/entrypoint.d/90-config.sh /docker-entrypoint.d/90-config.sh
RUN chmod +x /docker-entrypoint.d/90-config.sh

EXPOSE ${PORT_EARTH}
