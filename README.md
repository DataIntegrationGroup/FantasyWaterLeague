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
| `stac/` | The STAC API's image: stac-fastapi on pgSTAC, and the script that prepares its database. |
| `infra/` | Terraform for Google Cloud: the database, the game files' bucket and the STAC API. |
| `docker-compose.yml` | PostGIS, the API and the ingestion worker for local development. |

## Run locally

```bash
# Database, API (runs migrations on start, http://localhost:8000/docs) and ingestion
docker compose up --build

# UI, http://localhost:5173 (proxies /api and /ogcapi to localhost:8000)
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

## Login

Players sign in with Authentik. Only `/api/v1/health`, `/api/v1/auth/config` and the
catalog at `/ogcapi` answer without a token. `docker compose` switches login off for local development:
`AUTHENTIK_DISABLE_AUTHENTICATION=true` works only with `ENVIRONMENT=local`, and the API
refuses to start with it anywhere else, or with login on and no Authentik settings.

To deploy, or to try real login locally, create an OAuth2/OpenID provider and application
in Authentik:

- Client type: public
- Redirect URI: `<the UI's address>/callback`, for example `http://localhost:5173/callback`
- Signing key: an RSA certificate (tokens must be RS256)
- Scopes: `openid`, `profile`, `email`, `offline_access`
- Application bindings: Bureau staff. The API accepts anyone Authentik lets into the
  application.

Then set these for the API (locally, in a `.env` file next to `docker-compose.yml`). The
UI asks the API for them.

```bash
AUTHENTIK_DISABLE_AUTHENTICATION=false
AUTHENTIK_URL=https://<authentik host>/application/o/<application slug>/
AUTHENTIK_CLIENT_ID=<client ID>
```

## PostHog

Errors go to PostHog once it has a project API key, and so do page views. Without a key
nothing is sent.

- API and ingest worker: set `POSTHOG_KEY` in a `.env` file next to `docker-compose.yml`.
- Web pages: copy `ui/.env.example` to `ui/.env.local` and set `VITE_POSTHOG_KEY`. Vite
  builds it into the pages, so restart `npm run dev` or rebuild after changing it.

Both use PostHog's US cloud unless `POSTHOG_HOST` or `VITE_POSTHOG_HOST` says otherwise.
The pages don't record clicks or sessions, and they send addresses without their query.

## Sites and data

The `ingest` service fills the catalog on first start, which takes about two minutes,
then pulls new readings every hour and refreshes the catalog once a day.

| Source | Sites in the pool | Readings |
| --- | --- | --- |
| [USGS Water Data API](https://api.waterdata.usgs.gov/docs/ogcapi/) | New Mexico stream gauges, wells and rain gauges that reported in the last 30 days | Gage height, depth to water, rain, every 5 to 60 minutes |
| [Ocotillo](https://ocotillo-api.newmexicowaterdata.org/ogcapi) | Actively monitored Bureau wells measured in the last 400 days | Depth to water, by hand, once or twice a year |
| [NWS API](https://www.weather.gov/documentation/services-web-api) | Airport stations with a working rain sensor | Hourly rain |
| [SNOTEL](https://wcc.sc.egov.usda.gov/awdbRestApi/swagger-ui/index.html) | Every NRCS snow station in New Mexico | Water in the snow, daily, for ten winters |
| [RISE](https://data.usbr.gov/rise-api) | Elephant Butte, Caballo, El Vado, Heron and Navajo, from the Bureau of Reclamation | Water stored, daily, back to 1915 |
| [CWMS](https://cwms-data.usace.army.mil/cwms-data/swagger-ui.html) | Abiquiu, from the Army Corps of Engineers | Water stored, daily, since 2011 |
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

Site pages for wells also show the well's long record of hand measurements, read live from
the [Weaver API](https://weaver-api.newmexicowaterdata.org) when the page opens. Weaver has
no stream or rain readings, and its well levels are too far apart to score.

Snow stations and reservoirs are on the map, score in the current game and have files. They
can't be in a season's lineup, because every past week is in summer 2026.

### Basins, aquifers and drought

After each pass, `api/app/areas.py` loads maps to lay over the sites:

- River basins, declared groundwater basins and aquifers, from the Office of the State Engineer,
  once a month
- The weekly [U.S. Drought Monitor](https://droughtmonitor.unl.edu) map around New Mexico, back to
  the first past week

PostGIS finds the sites in each shape. The map page can show any of them, and
`GET /api/v1/drought?week=2026-07-07` returns one drought map as GeoJSON. To load them now:

```bash
docker compose exec ingest python -m app.areas
```

## Scoring

A game runs from Monday 5 PM to Saturday 5 PM, Mountain Time.

| Site | Points |
| --- | --- |
| Stream gauge | Percent the stream rose, from its first reading of the game to its highest. Streams that start below 1 ft count as starting at 1 ft. |
| Groundwater well | Percent the depth to water shrank, from the first reading to the shallowest |
| Rain gauge | 10 per inch |
| Snow station | 10 per inch of water the snow gained, from the first reading to the highest |
| Reservoir | Percent the storage rose, from the first reading to the highest |

No site earns more than 100 points a game, so one bad sensor can't decide it.

The rules are in `api/app/scoring.py`. `GET /api/v1/scores` returns every site's points
for the current game, and `?at=<time>` for an earlier one.

## Replays

A replay is a solo game over past weeks, at `/replay`. The player picks 6 streams, 3 wells
and 3 rain gauges at a past Monday, then watches that week play back in three-hour steps.
Before each later week they may trade up to two sites.

Every week has the same four steps: lineup, bets, watch, result. The home page explains the
league and leads to the next one, and `/replay` shows the player's team and seasons. A
player can also name a team and pick its color and emblem (`/api/v1/team`).

To choose, they see each site's points in up to eight earlier weeks, its usual (median)
week, and the forecast issued before the game. They never see a week that hasn't been
played.

Each week also offers six bets: will a site earn more or fewer points than its line? A
player may take three. A right call earns 10 points and a wrong one costs nothing. The
rules are in `api/app/replays.py`.

A scavenger hunt, at `/hunt`, is five clues about real sites, solved by finding one that fits
on the map. A clue is worth 20 points, less 5 for each wrong answer or hint. Everyone gets the
same hunt each week, starting Monday at 5 PM, and players can make more of their own. The
clues come from site locations, the past weeks and `wells.csv`, which holds how long each well
has been measured and how its water moved. To refresh it from Weaver, run
`python -m app.wells` in `api/`.

The leaderboard, at `/leaderboard`, ranks each player's best season of five weeks or more by
its average week, and everyone's score in the week's hunt. Players appear by team name only.

The past weeks are in `api/app/data/`: `history.csv` for what was measured and
`forecasts.csv` for what was forecast, one row per site and week. The ingest worker copies
them into the database. To add weeks, extend `WEEKS` in `api/app/history.py` and run
`python -m app.history fetch`. A season takes a few hundred USGS requests, and USGS allows
1,000 an hour without a key. The command skips what it already has, so it can be rerun.

## Forecasts

| Site | Live | Past weeks |
| --- | --- | --- |
| Streams (about 15 have one) | NWS National Water Prediction Service | Iowa Environmental Mesonet archive |
| Rain gauges | NOAA GFS through Open-Meteo | Open-Meteo previous runs |
| Wells | None | None |

None needs a key. Open-Meteo data is CC BY 4.0, so the pages credit it. The ingest worker
refreshes the live forecasts every three hours. `api/app/data/river_forecast_points.csv`
matches NWS forecast points to USGS gauges.

## Pictures of wells

A well's site page, and a hunt clue about a well once it's settled, show the well cut open with
the last week of readings moving the water. `/wells` lists the wells with at least 15 hand
measurements, and plays each one's whole record. The well depths and aquifer names come from
USGS and the Bureau, and are in `api/app/data/wells.csv`. Nobody has drilling logs for these
wells in a form we can read, so the layers of ground are only an illustration, and the pages
say so.

The cards in the pictures are HTML. Chrome 157 and later draws them into the canvas with
[HTML-in-canvas](https://developer.chrome.com/docs/web-platform/html-in-canvas), so the water
can bend them. Other browsers lay the same cards on top.

## Help and engineering pages

`/help` explains the rules and `/engineering` explains how the system works. Both are written
by hand in `ui/src/components/help/` and `ui/src/components/engineering/`, so update them when
a rule, a part of the system or where it runs changes. `ui/src/scoring.ts` repeats the scoring
rules for their pictures only.

## Game files and STAC

Every site's readings, every past week, every finished season and every drought map are written as GeoParquet and
CSV, and listed in a [STAC](https://stacspec.org) API. Seasons show the lineup, points and bets, but not whose
they are. `api/app/exports.py` writes them. A site's
file holds all the league has: recent readings, three-hour steps for the past weeks, and for
wells the hand measurements from Weaver, marked by `kind`. `sites/all-sites` lists the sites
and where each one's file is. All site files share the same columns, so a folder of them reads
as one table. A drought map has two files: the level at every site, and the shapes themselves. To try it locally:

```bash
docker compose --profile stac up --build
```

The API is at http://localhost:8081 and its files at http://localhost:8082. Try
http://localhost:8081/collections/games/items. After finishing another season, run
`docker compose --profile stac up stac-export` to add it.

The Data page, at `/data`, finds files through the records below, then opens them from STAC:
see a week's sites on a map, look up any of them, and download the file. It shows the request
behind each view. It reads the public STAC API unless `VITE_STAC_URL` in `ui/.env.local` says otherwise, for example
`http://localhost:8081` to see your own local seasons.

## Records

`/ogcapi` is the league's catalog: [OGC API - Records](https://docs.ogc.org/is/20-004r1/20-004r1.html)
of its sites, basins, aquifers, drought maps, games and seasons, served by [pygeoapi](https://pygeoapi.io) inside the API. It is
open to anyone, and holds only what is public already. Open http://localhost:8000/ogcapi in a
browser for its web pages, or search it:

```bash
curl 'http://localhost:8000/ogcapi/collections/sites/items?type=stream_gauge&q=taos'
```

| Parameter | Finds records |
| --- | --- |
| `q` | With these words, together and in order, in the title, description, keywords or source ID. Commas mean or. |
| `bbox` | In this box: west, south, east, north |
| `datetime` | Whose readings cover this day or range |
| `type`, `ids`, `externalIds` | With any of these values, separated by commas |
| `provider`, `parameter`, `unit` | With this value (sites only) |
| `river_basin`, `groundwater_basin`, `aquifer`, `drought` | In this place or drought level (sites only) |

The site picker and the Data page search it, and site cards are drawn from it. `api/app/records.py`
makes the records and answers searches, and `api/app/ogcapi.py` sets pygeoapi up. Records of games
and seasons, and the links from sites to their files, come from the STAC API at `STAC_URL`, so
each leads to a file that exists. Set
`OGCAPI_URL` to the address people reach `/ogcapi` at, which the links in records start with.

USGS says when each site's readings start, and the start for other wells is their first hand
measurement. NWS and CoCoRaHS don't say, so those records have no time, and a search by
`datetime` leaves them out.

## Readings over time

`/ogcapi` also serves readings as time series, with
[OGC API - Environmental Data Retrieval](https://docs.ogc.org/is/19-086r6/19-086r6.html). There is
a collection for each kind of site: `reservoirs`, `snowpack`, `streams`, `wells` and `rain`. Ask for
one site by the ID in its record, for a box, or for any polygon:

```bash
curl 'http://localhost:8000/ogcapi/collections/reservoirs/locations/usbr-323-reservoir?datetime=1915-01-01/2015-01-01'
curl 'http://localhost:8000/ogcapi/collections/snowpack/cube?bbox=-106,35,-105,37&datetime=2026-12-01/..'
```

Answers are CoverageJSON, with at most 100,000 readings each. `api/app/readings.py` writes them.
The long charts of reservoirs and snow stations on the map are drawn from these.

## Google Cloud

`infra/` adds these to the project that holds the Data Services `dataservices` Cloud SQL
instance. It reads the instance but never changes its settings, because other applications
keep their data there.

- A database, `fwl`, with three logins: an administrator, the game, and the STAC API
- A bucket for the game files
- Cloud Run: the STAC API, a job that prepares the database, and a job that pulls data once
  and writes the files

It does not deploy the game's own API or pages yet. `bootstrap` is applied once, by hand,
and makes the state bucket and the image repository.

```bash
gcloud auth login && gcloud auth application-default login
export TF_VAR_project_id=<project> TF_VAR_image_tag=$(git rev-parse --short HEAD)
terraform -chdir=infra/bootstrap init
terraform -chdir=infra/bootstrap apply

REPO=$(terraform -chdir=infra/bootstrap output -raw image_repository)
gcloud auth configure-docker ${REPO%%/*}
docker build --platform linux/amd64 --push -t $REPO/fwl-stac:$TF_VAR_image_tag stac
docker build --platform linux/amd64 --push -t $REPO/fwl-api:$TF_VAR_image_tag api

terraform -chdir=infra/main init \
  -backend-config="bucket=$(terraform -chdir=infra/bootstrap output -raw state_bucket)"
terraform -chdir=infra/main plan
terraform -chdir=infra/main apply
gcloud run jobs execute fwl-ingest --region us-west4 --project $TF_VAR_project_id
```

Anyone can read the STAC API and the files, unless `public` is set to false.

The catalog is at https://fwl-stac-auejgdbofq-wn.a.run.app/collections. The state bucket is
`waterdatainitiative-271000-fwl-tfstate`. Nothing runs on a schedule yet, so run `fwl-ingest`
to refresh the data.

Two things reach past the `fwl` database. Cloud SQL makes `fwl_admin` an administrator of the
whole instance, and only the setup job uses it. Postgres also shares pgSTAC's roles
(`pgstac_admin`, `pgstac_ingest`, `pgstac_read`) with every database on the instance, so a
second pgSTAC catalog there would need `fwl_admin` to grant them.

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
