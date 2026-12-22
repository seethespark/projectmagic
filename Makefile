.PHONY: install hooks screenshots dev test test-unit test-e2e check lint format build migrate setting seed erase sync generate standards

install: node_modules hooks
node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

# gitleaks checks every commit for secrets (.githooks/pre-commit, standards.md §3).
hooks:
	@git config core.hooksPath .githooks

dev: install
	npm run dev

test: test-unit check lint

test-unit: install
	npx vitest --run

test-e2e: install
	npm run test:e2e

check: install
	npm run check

lint: install
	npm run lint

format: install
	npm run format

build: install
	npm run build

# Retakes the home page's screenshots from the demo, after a change to how a project looks.
screenshots: install
	npx playwright install chromium
	node scripts/screenshots.ts

# Applies migrations/*.sql to DATABASE_URL (from the environment or .env).
migrate: install
	node scripts/migrate.ts

# Sets one service setting, from standard input, on DATABASE_URL (spec.md §11.3).
setting: install
	node scripts/setting.ts $(NAME)

# Fills a local database with a demo team, its people and two projects (src/lib/server/seed.ts).
# Refuses any database that isn't on this machine.
seed: install
	node scripts/seed.ts

# Regenerates what is generated: SvelteKit's types, the parser's golden summaries of the real
# backlogs in test/fixtures/, and the routes snapshot. Never edit those by hand; the diff is the review.
generate: install
	npx svelte-kit sync
	npx vitest run -u src/lib/core/backlog.test.ts src/lib/core/progress.test.ts src/lib/server/routes.test.ts

# Erases deleted accounts now, rather than with tomorrow's cron: names and addresses go, the rows stay.
erase: install
	node scripts/erase.ts

# Refreshes standards.md from seethespark/standards: the latest release, or pin one with V=v0.1.0.
standards:
	sh scripts/standards.sh $(V)

# Syncs every installed repository into the database, outside the app (or name some: make sync REPOS=orchard).
sync: install
	node scripts/sync.ts $(REPOS)
