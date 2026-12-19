# The STAC API, and the job that prepares its database. Both need the same pgSTAC.
FROM python:3.13-slim

COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/uv

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app
COPY requirements.txt setup_db.py ./
RUN uv pip install --system --no-cache -r requirements.txt

USER nobody
EXPOSE 8080
# PORT is set by Cloud Run. Behind its proxy, links have to come out as https.
CMD ["sh", "-c", "exec uvicorn stac_fastapi.pgstac.app:create_app --factory --host 0.0.0.0 --port ${PORT:-8080} --proxy-headers --forwarded-allow-ips '*'"]
