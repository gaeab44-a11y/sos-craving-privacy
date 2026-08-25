# Image minimale : le projet n'a aucune dépendance à installer.
FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY src ./src
COPY scripts ./scripts
COPY rules.json ./rules.json

ENV STATE_FILE=/data/state.json
RUN mkdir -p /data
VOLUME /data

CMD ["node", "src/index.js"]
