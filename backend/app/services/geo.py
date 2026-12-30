import math
from typing import Optional


def fuzz_coordinate(value: Optional[float]) -> Optional[float]:
    """Round coordinates to ~1 km precision (0.01 deg) for pre-confirmation privacy."""
    if value is None:
        return None
    return round(float(value), 2)


def haversine_km(
    lat1: Optional[float],
    lng1: Optional[float],
    lat2: Optional[float],
    lng2: Optional[float],
) -> Optional[float]:
    if None in (lat1, lng1, lat2, lng2):
        return None
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return round(r * c, 1)


def distance_band_label(km: Optional[float]) -> Optional[str]:
    if km is None:
        return None
    if km < 1.0:
        return "< 1 km away"
    if km <= 10.0:
        rounded = round(km * 2) / 2
        display = int(rounded) if rounded.is_integer() else rounded
        return f"~{display} km away"
    return f"~{int(round(km))} km away"
