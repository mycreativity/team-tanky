# Team Tanky as a container: one Node process (server/main.js) that serves the game's files
# and runs the online match over a WebSocket at /ws, on port 80.
# Built and run by Coolify on jarvis (app `team-tanky`, container port 80 mapped to host port
# 3005), reached through Traefik at https://team-tanky.home.mycreativity.nl. No build step:
# the browser loads the files as they are in git.
#
# Pinned by digest (the multi-platform index); look up a new one with:
#   docker buildx imagetools inspect node:26-alpine
FROM node:26-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f

WORKDIR /app
ENV NODE_ENV=production PORT=80

# The one dependency (ws), exactly as locked. Its own layer, so a code change does not reinstall.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# The server, and only what the browser loads (server/static.js serves nothing else).
# .dockerignore keeps the rest out of the build context.
COPY server/ server/
COPY index.html style.css ./
COPY src/ src/
COPY vendor/ vendor/
COPY assets/ assets/
COPY levels/ levels/
# The Android app (#119): downloads/team-tanky.apk and app.json, served at /downloads/
COPY downloads/ downloads/
# The bot's macro model (story 12): the server's bot reads ai/rts_bot.onnx at start, the sandbox fetches it.
COPY ai/ ai/
# (.dockerignore lets only ai/rts_bot.onnx and ai/ai_schema.json into the context)

# The deployed commit, served at /version.txt. Coolify passes SOURCE_COMMIT as a build
# argument because the app has "include source commit in build" switched on. Late, so a new
# commit only rebuilds this small layer; before USER, as root owns /app.
ARG SOURCE_COMMIT=unknown
RUN echo "$SOURCE_COMMIT" > version.txt

# /data is the Coolify volume `team-tanky-data` (published rules history: RULES_DIR=/data/rules;
# game log: GAME_LOG=/data/games.jsonl; the players of the journey and the daily copies of their file:
# PLAYERS_DB below, /data/backups). Made here and owned by node, so a new named volume
# takes this ownership on its first mount and the server (not root) can write to it.
RUN mkdir -p /data && chown node:node /data
ENV PLAYERS_DB=/data/players.db

# Not root. Port 80 still works: Docker lets a container's processes bind ports below 1024
# (net.ipv4.ip_unprivileged_port_start=0 in its network namespace, Docker 20.10 and later).
USER node
EXPOSE 80
CMD ["node", "server/main.js"]
