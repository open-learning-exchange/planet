ARG BASE_IMAGE=alpine:3.24

FROM ${BASE_IMAGE}
LABEL maintainer="dogi@ole.org,mutugiii@ole.org"

RUN apk update \
    && apk add --no-cache bash curl git jq ca-certificates nodejs npm

RUN npm install -g add-cors-to-couchdb

WORKDIR /root

COPY ./docker/db-init/docker-entrypoint.sh /root/docker-entrypoint.sh
COPY ./scripts/couchdb-setup.sh /root/couchdb-setup.sh
COPY ./scripts/design /root/design

CMD ["bash", "./docker-entrypoint.sh"]
