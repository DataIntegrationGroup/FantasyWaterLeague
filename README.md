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
| `ui/` | React, TypeScript, Vite, TanStack Query, MapLibre, [Data Services design system](https://github.com/DataIntegrationGroup/DataServicesDesignSystem). Linted with Biome, tested with Vitest. |
| `docker-compose.yml` | PostGIS, the API and the ingestion worker for local development. |

## Run locally

```bash
# Database, API (runs migrations on start, http://localhost:8000/docs) and ingestion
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

## Sites and data

The `ingest` service fills the catalog on first start, which takes about two minutes,
then pulls new readings every hour and refreshes the catalog once a day.

| Source | Sites in the pool | Readings |
| --- | --- | --- |
| [USGS Water Data API](https://api.waterdata.usgs.gov/docs/ogcapi/) | New Mexico stream gauges, wells and rain gauges that reported in the last 30 days | Gage height, depth to water, rain, every 5 to 60 minutes |
| [Ocotillo](https://ocotillo-api.newmexicowaterdata.org/ogcapi) | Actively monitored Bureau wells measured in the last 400 days | Depth to water, by hand, once or twice a year |
| [NWS API](https://www.weather.gov/documentation/services-web-api) | Airport stations with a working rain sensor | Hourly rain |
| [CoCoRaHS](https://data.cocorahs.org/export/) | Volunteer gauges that reported in the last 30 days | Daily rain |

```bash
docker compose logs -f ingest                                            # watch it work
docker compose exec ingest python -m app.ingest --source nws             # pull one source now
docker compose exec ingest python -m app.ingest --source usgs --days 14  # backfill
```

`GET /api/v1/ingestion/status` shows the last run for each source. USGS works without a
key; if it starts rate limiting, get a [free key](https://api.waterdata.usgs.gov/signup/)
and set `USGS_API_KEY` in a `.env` file next to `docker-compose.yml`.

Each source is one adapter in `api/app/sources/`.

## UI components

Components come from the Data Services design system with the Ocotillo theme. Files in
`ui/src/components/ui/`, `ui/src/hooks/`, `app-shell.tsx` and `mode-toggle.tsx` are
installed, not written here, so don't edit them. Add or update one with:

```bash
cd ui
npx shadcn@latest add button                   # upstream shadcn
npx shadcn@latest add @dataservices/data-table # ours
```

## Checks

```bash
cd api && uv run black --check . && uv run flake8 && uv run pytest
cd ui && npm run check && npm run typecheck && npm run test:run
```

The database tests in `api/tests` run only when `DATABASE_URL` is set; CI sets it. They
roll back everything they do, so pointing them at your local database is safe.
