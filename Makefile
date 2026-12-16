.PHONY: db-up db-down api-run web-dev mobile-start test build tidy

db-up:
	docker compose up -d postgres redis

db-down:
	docker compose down

api-run:
	cd backend && go run ./cmd/api

web-dev:
	cd frontend && npm run dev

mobile-start:
	cd mobile && npx expo start

test:
	cd backend && go test -v -race ./...

build:
	cd backend && go build -o bin/api ./cmd/api
	cd frontend && npm run build

tidy:
	cd backend && go mod tidy
