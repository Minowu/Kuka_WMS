from app.core.celery_app import celery_app
from app.core.database import db_session
from app.core.logger import get_logger
from app.modules.alarm.alarm_service import cleanup_expired_events

logger = get_logger("wms.alarm")


@celery_app.task(name="alarm.cleanup_expired_events")
def cleanup_expired_events_task() -> int:
    with db_session() as db:
        deleted = cleanup_expired_events(db)
    logger.info("Alarm event cleanup done: %s", deleted)
    return deleted
