import math

import h3

from app.core.config import get_settings


def h3_cell(latitude: float, longitude: float, resolution: int | None = None) -> str:
    return h3.latlng_to_cell(latitude, longitude, resolution if resolution is not None else get_settings().h3_resolution)


def valid_wgs84(latitude: float | None, longitude: float | None) -> bool:
    return (
        isinstance(latitude, (int, float)) and isinstance(longitude, (int, float))
        and not math.isnan(latitude) and not math.isnan(longitude)
        and -90 <= latitude <= 90 and -180 <= longitude <= 180
    )


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def circle_polygon(latitude: float, longitude: float, radius_m: float, points: int = 32) -> list[list[float]]:
    """Closed GeoJSON ring (lon, lat order) approximating a circle around a point."""
    ring = []
    dlat = radius_m / 111320.0
    dlon = radius_m / (111320.0 * max(0.01, math.cos(math.radians(latitude))))
    for i in range(points):
        a = 2 * math.pi * i / points
        ring.append([round(longitude + dlon * math.sin(a), 6), round(latitude + dlat * math.cos(a), 6)])
    ring.append(ring[0])
    return ring
