FROM alpine:3.24
LABEL maintainer="dogi@ole.org,mutugiii@ole.org"

RUN rm -rf /usr/share/nginx/html/*
RUN apk add --no-cache \
    nginx \
      fcgi \
    fcgiwrap \
    spawn-fcgi \
      ca-certificates \
      nghttp2-libs \
      libssh2 \
      libcurl \
    curl \
      oniguruma \
    jq \
      openssl \
    libintl \
    gettext \
    && ln -sf /dev/stdout /var/log/nginx/access.log \
    && ln -sf /dev/stderr /var/log/nginx/error.log

COPY ./docker/planet/default.conf.template /etc/nginx/templates/
COPY package.json ./
COPY ./docker/planet/scripts/ ./
RUN mkdir -p /usr/share/nginx/html \
    && cat package.json | jq -r .version > /usr/share/nginx/html/version
COPY ./ng-app/dist /usr/share/nginx/html
COPY ./docker/planet/nginx/ /usr/share/nginx/html

CMD ./docker-entrypoint.sh
