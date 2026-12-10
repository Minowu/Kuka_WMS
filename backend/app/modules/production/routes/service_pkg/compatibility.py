"""Route compatibility validation for safe hot-swap during WIP."""

from typing import Optional

from sqlalchemy.orm import Session, joinedload

from app.core.logger import get_logger
from app.modules.production.production_models import ProductionRoute, RouteStep

log = get_logger("wms.domain.production")


def validate_route_compatibility(
    db: Session,
    new_route_id: int,
    item_id: int,
) -> tuple[bool, Optional[str]]:
    """
    Kiểm tra route mới có tương thích với route hiện active không.
    
    Điều kiện tương thích (để activate an toàn khi còn WIP):
    1. Số lượng steps giống nhau
    2. Các stage_level giống nhau
    3. Thứ tự step_number giống nhau
    
    Returns:
        (is_compatible, error_message): True nếu tương thích, False + lý do nếu không.
    """
    old_route = (
        db.query(ProductionRoute)
        .options(joinedload(ProductionRoute.steps))
        .filter(
            ProductionRoute.item_id == item_id,
            ProductionRoute.is_active.is_(True),
        )
        .first()
    )
    
    new_route = (
        db.query(ProductionRoute)
        .options(joinedload(ProductionRoute.steps))
        .filter(ProductionRoute.id == new_route_id)
        .first()
    )
    
    if not old_route:
        log.info(
            "Route compatibility check: no active route found for item_id=%s, allowing activation",
            item_id,
            extra={"item_id": item_id, "new_route_id": new_route_id},
        )
        return True, None
    
    if not new_route:
        return False, "Route mới không tồn tại"
    
    old_steps = sorted(old_route.steps or [], key=lambda s: s.step_number)
    new_steps = sorted(new_route.steps or [], key=lambda s: s.step_number)
    
    if len(old_steps) != len(new_steps):
        msg = f"Số bước khác nhau: route hiện có {len(old_steps)} bước, route mới có {len(new_steps)} bước"
        log.warning(
            "Route compatibility check failed: step count mismatch",
            extra={
                "item_id": item_id,
                "old_route_id": old_route.id,
                "old_route_code": old_route.route_code,
                "new_route_id": new_route_id,
                "new_route_code": new_route.route_code,
                "old_step_count": len(old_steps),
                "new_step_count": len(new_steps),
            },
        )
        return False, msg
    
    for idx, (old_step, new_step) in enumerate(zip(old_steps, new_steps)):
        if old_step.step_number != new_step.step_number:
            msg = f"Bước {idx + 1}: step_number khác nhau (cũ: {old_step.step_number}, mới: {new_step.step_number})"
            log.warning(
                "Route compatibility check failed: step_number mismatch",
                extra={
                    "item_id": item_id,
                    "step_index": idx,
                    "old_step_number": old_step.step_number,
                    "new_step_number": new_step.step_number,
                },
            )
            return False, msg
        
        if old_step.stage_level != new_step.stage_level:
            msg = f"Bước {idx + 1}: stage_level khác nhau (cũ: {old_step.stage_level}, mới: {new_step.stage_level})"
            log.warning(
                "Route compatibility check failed: stage_level mismatch",
                extra={
                    "item_id": item_id,
                    "step_index": idx,
                    "old_stage_level": old_step.stage_level,
                    "new_stage_level": new_step.stage_level,
                },
            )
            return False, msg
    
    log.info(
        "Route compatibility check passed: routes are compatible",
        extra={
            "item_id": item_id,
            "old_route_id": old_route.id,
            "old_route_code": old_route.route_code,
            "new_route_id": new_route_id,
            "new_route_code": new_route.route_code,
            "step_count": len(old_steps),
        },
    )
    return True, None
