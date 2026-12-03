"""Facade complete-stage — nghiệp vụ nằm ở CompleteStageUseCase."""

from typing import Any, Optional

from sqlalchemy.orm import Session


def complete_machining_stage(
    core,
    db: Session,
    container_code: Optional[str] = None,
    location_id: Optional[int] = None,
    operator_id: Optional[int] = None,
    notes: Optional[str] = None,
) -> dict[str, Any]:
    """Facade → CompleteStageUseCase (single entry for DispatchCore)."""
    from app.application.production.use_cases.cnc_operations.complete_stage import (
        CompleteStageRequest,
    )
    from app.infrastructure.di.production_factory import build_complete_stage_use_case

    return build_complete_stage_use_case(db, core=core).execute(
        CompleteStageRequest(
            container_code=container_code,
            location_id=location_id,
            operator_id=operator_id,
            notes=notes,
        )
    )
