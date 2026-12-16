# syntax=docker/dockerfile:1

FROM golang:1.24-alpine AS builder
WORKDIR /src
ENV GOTOOLCHAIN=auto

RUN apk add --no-cache ca-certificates git

COPY go.mod go.sum* ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /out/api ./cmd/api

# Lean runtime image — works seamlessly on both GCE VM and GCP Cloud Run
FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /app

COPY --from=builder /out/api /app/api
COPY --from=builder /src/migrations /app/migrations

EXPOSE 8080
ENTRYPOINT ["/app/api"]
