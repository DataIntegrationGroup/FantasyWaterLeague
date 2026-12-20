"""Site names as people would write them. The same rules as ui/src/names.ts."""

import re

SMALL = set("at from in of on the and to de del near above below".split())
WHOLE = {
    "nr": "near",
    "abv": "above",
    "ab": "above",
    "bl": "below",
    "blw": "below",
    "r": "River",
    "ck": "Creek",
    "cr": "Creek",
    "albq": "Albuquerque",
    "div": "Diversion",
    "mdl": "Middle",
    "mtn": "Mountain",
    "rd": "Road",
    "us": "US",
    "w": "West",
    "hwy": "Highway",
    "brd": "Bridge",
    "ft": "Fort",
    "res": "Reservoir",
}


def readable_name(name: str) -> str:
    """Spells out a USGS name in capitals. Others, and any with codes, stay as is."""
    if re.search(r"[a-z]", name) or re.search(r"[^\s\d,]\d|\d[^\s\d,]", name):
        return name
    name = re.sub(r",?\s*(N\.?\s*M\.?|N\.?\s*MEX\.?)\s*$", "", name)
    name = re.sub(r",(?=\S)", ", ", name)
    return " ".join(_word(word, index) for index, word in enumerate(name.split()))


def _word(word: str, index: int) -> str:
    lower = word.lower()
    bare = re.sub(r"[.,]+$", "", lower)
    plain = WHOLE.get(bare, lower)
    if index > 0 and plain in SMALL:
        return plain
    plain = re.sub(r"(^|[-(/])([^\W\d_])", lambda found: found[0].upper(), plain)
    plain = re.sub(r"^Mc[^\W\d_]", lambda found: f"Mc{found[0][2].upper()}", plain)
    return plain + ("," if bare in WHOLE and lower.endswith(",") else "")
