from typing import Any, Optional

import httpx

from app.core.config import settings


def fetch_monitor_state() -> Optional[dict[str, Any]]:
    base = (settings.alarm_monitor_base_url or "").strip().rstrip("/")
    if not base:
        return None

    timeout_sec = float(settings.alarm_monitor_timeout_seconds)
    connect_timeout = min(3.0, timeout_sec)
    url = f"{base}/api/state"

    try:
        with httpx.Client(timeout=httpx.Timeout(timeout_sec, connect=connect_timeout)) as client:
            response = client.get(url)
            response.raise_for_status()
            payload = response.json()
    except (httpx.HTTPError, ValueError):
        return None

    if not isinstance(payload, dict):
        return None
    return payload
