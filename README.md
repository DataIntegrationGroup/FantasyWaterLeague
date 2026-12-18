# Fantasy Water League

A fantasy league for New Mexico Bureau of Geology staff. Players build rosters of real
monitoring sites (stream gauges, groundwater wells, rain gauges), set a weekly lineup,
and score points from what those sites measure.

This is a ground-up rewrite on the Data Services stack. The 2023 beta lives on the
`dev` branch for reference; no code is carried over.

## Layout

| Path | What |
| --- | --- |
| `api/` | FastAPI, SQLAlchemy 2, Alembic, PostGIS. Managed with `uv`. |
| `ui/` | React, TypeScript, Vite, TanStack Query, MapLibre. Linted with Biome, tested with Vitest. |
| `docker-compose.yml` | PostGIS and the API for local development. |

## Run locally

```bash
# Database and API (runs migrations on start), http://localhost:8000/docs
docker compose up --build

# UI, http://localhost:5173 (proxies /api to localhost:8000)
cd ui && npm install && npm run dev
```

To run the API outside Docker:

```bash
cd api
cp .env.example .env
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload
```

## Checks

```bash
cd api && uv run black --check . && uv run flake8 && uv run pytest
cd ui && npm run check && npm run typecheck && npm run test:run
```

The database test in `api/tests` runs only when `DATABASE_URL` is set; CI sets it.
