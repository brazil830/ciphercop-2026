import h3

from app.core.config import get_settings


def h3_cell(latitude: float, longitude: float, resolution: int | None = None) -> str:
    return h3.latlng_to_cell(latitude, longitude, resolution if resolution is not None else get_settings().h3_resolution)
