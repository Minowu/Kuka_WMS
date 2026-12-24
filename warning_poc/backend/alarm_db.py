import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).resolve().parent / "alarm_poc.db"
SETTINGS_ID = 1


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS alarm_settings (
                id INTEGER PRIMARY KEY,
                alarm_enabled INTEGER NOT NULL DEFAULT 0,
                confirm_polls INTEGER NOT NULL DEFAULT 3,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.execute(
            """
            INSERT OR IGNORE INTO alarm_settings (id, alarm_enabled, confirm_polls)
            VALUES (?, 0, 3)
            """,
            (SETTINGS_ID,),
        )
        conn.commit()


def get_settings() -> dict:
    with _connect() as conn:
        row = conn.execute(
            "SELECT alarm_enabled, confirm_polls FROM alarm_settings WHERE id = ?",
            (SETTINGS_ID,),
        ).fetchone()
    if row is None:
        init_db()
        return {"alarm_enabled": False, "confirm_polls": 3}
    return {
        "alarm_enabled": bool(row["alarm_enabled"]),
        "confirm_polls": int(row["confirm_polls"]),
    }


def update_alarm_enabled(alarm_enabled: bool) -> dict:
    with _connect() as conn:
        conn.execute(
            """
            UPDATE alarm_settings
            SET alarm_enabled = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (1 if alarm_enabled else 0, SETTINGS_ID),
        )
        conn.commit()
    return get_settings()
