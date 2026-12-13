# syntax=docker/dockerfile:1

FROM ghcr.io/voidzero-dev/vite-plus:latest AS ui-builder

WORKDIR /app/mao-ui

COPY --chown=vp:vp mao-ui/package.json mao-ui/pnpm-lock.yaml mao-ui/pnpm-workspace.yaml mao-ui/.node-version* ./
RUN vp install --frozen-lockfile

COPY --chown=vp:vp mao-ui/ ./
RUN vp build

FROM golang:alpine AS go-builder

WORKDIR /app/mao

COPY mao/go.mod mao/go.sum ./
RUN go mod download

COPY mao/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /app/mao-server ./cmd/server

FROM alpine:latest

RUN apk add --no-cache mediainfo ffmpeg ca-certificates tzdata

WORKDIR /app

COPY --from=go-builder /app/mao-server /usr/local/bin/mao-server
COPY --from=ui-builder /app/mao-ui/dist /app/public

ENV PORT=8080
ENV DB_PATH=/app/data/mao.db
ENV MEDIA_DIR=/app/data/images
ENV STATIC_DIR=/app/public

EXPOSE 8080

CMD ["mao-server"]
