# Team Tanky as a container: the static game served by nginx.
# Built and run by Coolify on jarvis (app `team-tanky`, host port 3005), reached through
# Traefik at https://team-tanky.home.mycreativity.nl. No build step: the browser loads
# these files as they are in git.
#
# Pinned by digest; look up a new one with: docker buildx imagetools inspect nginx:1.27-alpine
FROM nginx:1.27-alpine@sha256:65645c7bb6a0661892a8b03b89d0743208a18dd2f3f17a54ef4b76fb8e2f2a10

# MIME types for .glb and .u16, gzip, and revalidating caching (see the comments in the file).
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf

# Only what the browser loads. .dockerignore keeps the rest out of the build context.
COPY index.html style.css /usr/share/nginx/html/
COPY src/ /usr/share/nginx/html/src/
COPY vendor/ /usr/share/nginx/html/vendor/
COPY assets/ /usr/share/nginx/html/assets/
COPY levels/ /usr/share/nginx/html/levels/

# The deployed commit, served at /version.txt. Coolify passes SOURCE_COMMIT as a build
# argument because the app has "include source commit in build" switched on. Last, so a
# new commit only rebuilds this one small layer.
ARG SOURCE_COMMIT=unknown
RUN echo "$SOURCE_COMMIT" > /usr/share/nginx/html/version.txt
