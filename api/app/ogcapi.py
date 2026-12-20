"""Puts pygeoapi at /ogcapi, where it serves the league's catalog (see records.py)."""

import importlib
import json
import os
import tempfile
from pathlib import Path
from typing import Any

from fastapi import FastAPI

# Around New Mexico.
BBOX = [-109.1, 31.3, -103.0, 37.1]
CATALOGS = {
    "sites": (
        "Sites",
        "Every stream gauge, well and rain gauge in Fantasy Water League: where it is,"
        " who measures it, what, and since when its readings are online.",
        ["stream gauge", "well", "rain gauge", "New Mexico"],
    ),
    "games": (
        "Games",
        "One past week each, with links to the file of what every site measured and the"
        " points it earned.",
        ["streamflow", "groundwater", "precipitation", "New Mexico"],
    ),
    "seasons": (
        "Seasons",
        "One finished season each, with links to the file of its lineups, points and"
        " bets. Players aren't identified.",
        ["streamflow", "groundwater", "precipitation", "New Mexico"],
    ),
}


def configuration(url: str) -> dict[str, Any]:
    return {
        "server": {
            # pygeoapi needs an address to listen on, but ours does the listening.
            "bind": {"host": "127.0.0.1", "port": 8000},
            "url": url,
            "mimetype": "application/json; charset=UTF-8",
            "encoding": "utf-8",
            "language": "en-US",
            "cors": True,
            "gzip": True,
            # The site picker asks for every match at once, to rank them by points.
            "limits": {"default_items": 10, "max_items": 2000},
            "map": {
                "url": "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
                "attribution": "© OpenStreetMap contributors",
            },
        },
        "logging": {"level": "ERROR"},
        "metadata": {
            "identification": {
                "title": "Fantasy Water League catalog",
                "description": "OGC API - Records of the league's monitoring sites,"
                " and the data files from its games and seasons.",
                "keywords": ["New Mexico", "water", "records", "catalog"],
                "keywords_type": "theme",
                "terms_of_service": "https://geoinfo.nmt.edu",
                "url": "https://github.com/DataIntegrationGroup/FantasyWaterLeague",
            },
            "license": {
                "name": "Each source's own terms",
                "url": "https://geoinfo.nmt.edu",
            },
            "provider": {
                "name": "New Mexico Bureau of Geology and Mineral Resources",
                "url": "https://geoinfo.nmt.edu",
            },
            "contact": {"name": "Data Services, NMBGMR"},
        },
        "resources": {
            name: {
                "type": "collection",
                "title": title,
                "description": description,
                "keywords": keywords,
                "links": [],
                "extents": {
                    "spatial": {
                        "bbox": BBOX,
                        "crs": "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
                    }
                },
                "providers": [
                    {
                        "type": "record",
                        "name": "app.records.RecordsProvider",
                        "data": name,
                        "id_field": "id",
                        "time_field": "time",
                        "title_field": "title",
                    }
                ],
            }
            for name, (title, description, keywords) in CATALOGS.items()
        },
    }


def mount_ogcapi(app: FastAPI, url: str) -> None:
    """pygeoapi reads its settings from files, and only while it is being imported."""
    from pygeoapi.openapi import generate_openapi_document
    from pygeoapi.plugin import PLUGINS

    # It offers CSV for every collection, but asking for records as CSV is an error.
    PLUGINS["formatter"].pop("CSV", None)

    with tempfile.TemporaryDirectory() as folder:
        config, document = Path(folder, "config.yml"), Path(folder, "openapi.json")
        # JSON is YAML too.
        config.write_text(json.dumps(configuration(url)))
        os.environ["PYGEOAPI_CONFIG"] = str(config)
        os.environ["PYGEOAPI_OPENAPI"] = str(document)
        document.write_text(generate_openapi_document(config, "json"))
        module = importlib.import_module("pygeoapi.starlette_app")
    # It is made with this on, and would show our code to whoever caused an error.
    module.APP.debug = False
    app.mount("/ogcapi", module.APP)
