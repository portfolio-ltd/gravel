.PHONY: setup dev api web desktop dist test test-api test-runtime test-web test-desktop lint

# ── Setup ─────────────────────────────────────────────────────────────────────
# Once after cloning. Needs Python 3.12 (via uv), Node 22 and Rust (rustup).
setup:
	cd apps/api && uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements-dev.txt
	cd apps/runtime && uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -e ".[test]"
	cd apps/web && npm ci
	cd apps/desktop && npm ci

# ── Run ───────────────────────────────────────────────────────────────────────
# The desktop app, from source: builds the web UI, then opens the window.
desktop:
	cd apps/desktop && npm run dev

# The API and the web UI on their own, for working on either with hot reload.
# The API runs without a token here, so keep it on localhost.
api:
	cd apps/api && DATA_DIR=$(CURDIR)/.gravel-dev .venv/bin/uvicorn main:app --reload --host 127.0.0.1 --port 47810

web:
	cd apps/web && NEXT_PUBLIC_API_URL=http://127.0.0.1:47810 npm run dev -- --port 3000

dev:
	@echo "Desktop app:        make desktop"
	@echo "API with reload:    make api   (then: make web)"

# ── Package ───────────────────────────────────────────────────────────────────
# Installers in apps/desktop/src-tauri/target/release/bundle/
dist:
	cd apps/desktop && npm run dist

# ── Checks (what CI runs) ─────────────────────────────────────────────────────
test-api:
	cd apps/api && .venv/bin/python -m pytest -q

test-runtime:
	cd apps/runtime && .venv/bin/python -m pytest -q

test-web:
	cd apps/web && npx tsc --noEmit && npm test

test-desktop:
	cd apps/desktop/src-tauri && cargo test --lib

test: test-api test-runtime test-web test-desktop

lint:
	cd apps/api && .venv/bin/ruff check .
	cd apps/web && npm run lint
