from collections.abc import Callable

from app.models import SourceName
from app.settings import get_settings
from app.sources.base import Source
from app.sources.cocorahs import CocorahsSource
from app.sources.nws import NwsSource
from app.sources.ocotillo import OcotilloSource
from app.sources.reservoirs import UsaceSource, UsbrSource
from app.sources.snotel import SnotelSource
from app.sources.usgs import UsgsSource

SOURCES: dict[SourceName, Callable[[], Source]] = {
    SourceName.USGS: lambda: UsgsSource(get_settings().usgs_api_key),
    SourceName.OCOTILLO: lambda: OcotilloSource(get_settings().ocotillo_ogc_url),
    SourceName.NWS: NwsSource,
    SourceName.COCORAHS: CocorahsSource,
    SourceName.SNOTEL: SnotelSource,
    SourceName.USACE: UsaceSource,
    SourceName.USBR: UsbrSource,
}
