FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG SOURCE_COMMIT
ENV CF_PAGES_BRANCH=main \
    CF_PAGES_COMMIT_SHA=${SOURCE_COMMIT:-unknown}
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
