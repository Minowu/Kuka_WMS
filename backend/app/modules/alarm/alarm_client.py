from typing import Any, Optional

import httpx

from app.core.config import settings


def _monitor_url() -> Optional[str]:
    base = (settings.alarm_monitor_base_url or "").strip().rstrip("/")
    if not base:
        return None
    return f"{base}/api/state"


def _timeout() -> httpx.Timeout:
    timeout_sec = float(settings.alarm_monitor_timeout_seconds)
    connect_timeout = min(3.0, timeout_sec)
    return httpx.Timeout(timeout_sec, connect=connect_timeout)


def _parse_payload(payload: Any) -> Optional[dict[str, Any]]:
    if not isinstance(payload, dict):
        return None
    return payload


async def fetch_monitor_state_async() -> Optional[dict[str, Any]]:
    url = _monitor_url()
    if not url:
        return None

    try:
        async with httpx.AsyncClient(timeout=_timeout()) as client:
            response = await client.get(url)
            response.raise_for_status()
            return _parse_payload(response.json())
    except (httpx.HTTPError, ValueError):
        return None
