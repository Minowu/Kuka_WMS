"""Business logic for Admin Transport Request list."""

from typing import Any, Optional

from sqlalchemy.orm import Session, joinedload

from app.modules.production.production_models import (
    FleetTask,
    ProductionRoute,
    RouteStep,
    RouteStepMachine,
    TransportQueue,
    TransportRequest,
)
from app.modules.production.request.cancel import cancel_transport_request_by_admin
from app.modules.warehouse.location_map.location_model import Location

ACTIVE_REQUEST_STATUSES = ("pending", "queued_for_cart", "queued_for_slot", "in_progress")
CANCELLABLE_REQUEST_STATUSES = ("pending", "queued_for_cart", "queued_for_slot", "in_progress")
ZERO_STAGE_LOCATION_TYPES = ("RAW_MATERIAL", "EMPTY_CART_BUFFER")

__all__ = [
    "cancel_transport_request_by_admin",
    "list_transport_requests",
    "serialize_transport_request",
]


def build_machine_stage_map(
    db: Session,
    item_ids: list[int],
) -> dict[tuple[int, int], int]:
    if not item_ids:
        return {}
    rows = (
        db.query(ProductionRoute.item_id, RouteStepMachine.machine_id, RouteStep.stage_level)
        .join(RouteStep, RouteStep.route_id == ProductionRoute.id)
        .join(RouteStepMachine, RouteStepMachine.route_step_id == RouteStep.id)
        .filter(
            ProductionRoute.item_id.in_(item_ids),
            ProductionRoute.is_active.is_(True),
        )
        .all()
    )
    stage_map: dict[tuple[int, int], int] = {}
    for item_id, machine_id, stage_level in rows:
        key = (int(item_id), int(machine_id))
        prev = stage_map.get(key)
        if prev is None or int(stage_level) < prev:
            stage_map[key] = int(stage_level)
    return stage_map


def resolve_location_stage_level(
    location: Optional[Location],
    item_id: Optional[int],
    stage_map: dict[tuple[int, int], int],
) -> Optional[int]:
    if not location:
        return None
    if location.location_type in ZERO_STAGE_LOCATION_TYPES:
        return 0
    if location.location_type == "CNC_SLOT" and item_id and location.machine_id:
        return stage_map.get((int(item_id), int(location.machine_id)))
    return None


def resolve_request_stage_levels(
    db: Session,
    req: TransportRequest,
) -> tuple[Optional[int], Optional[int]]:
    item_ids = [int(req.item_id)] if req.item_id else []
    stage_map = build_machine_stage_map(db, item_ids)
    return (
        resolve_location_stage_level(req.source_location, req.item_id, stage_map),
        resolve_location_stage_level(req.destination_location, req.item_id, stage_map),
    )


def serialize_transport_request(
    req: TransportRequest,
    latest_queue: Optional[TransportQueue] = None,
    latest_task: Optional[FleetTask] = None,
    db: Optional[Session] = None,
    source_stage_level: Optional[int] = None,
    destination_stage_level: Optional[int] = None,
) -> dict[str, Any]:
    src = req.source_location
    dst = req.destination_location
    item = req.item
    cart = req.container or (latest_task.container if latest_task else None)
    creator = req.creator

    src_machine = src.machine.machine_code if (src and getattr(src, "machine", None)) else None
    dst_machine = dst.machine.machine_code if (dst and getattr(dst, "machine", None)) else None
    if db is not None and source_stage_level is None and destination_stage_level is None:
        source_stage_level, destination_stage_level = resolve_request_stage_levels(db, req)

    can_cancel = req.status in CANCELLABLE_REQUEST_STATUSES
    cancel_block_reason = None
    if not can_cancel:
        cancel_block_reason = f"Yêu cầu đã kết thúc ở trạng thái '{req.status}', không cần hủy."
    elif latest_task and latest_task.cancel_mode:
        can_cancel = False
        cancel_block_reason = "Đang chờ KUKA Fleet xác nhận hủy."
    elif latest_task and latest_task.status == "submitting":
        can_cancel = False
        cancel_block_reason = "Nhiệm vụ AMR đang gửi sang KUKA Fleet. Thử lại sau vài giây."
    elif latest_task and (latest_task.last_mission_status or "") == "DOWN_CONTAINER":
        can_cancel = False
        cancel_block_reason = "Rack đã được hạ tại điểm đích, không thể hủy."

    return {
        "id": req.id,
        "request_code": req.request_code,
        "request_type": req.request_type,
        "status": req.status,
        "priority": int(req.priority or 10),
        "item_id": req.item_id,
        "item_sku": item.sku if item else None,
        "item_name": item.name if item else None,
        "required_stage_level": int(req.required_stage_level or 0),
        "target_stage_level": latest_queue.target_stage_level if latest_queue else None,
        "source_stage_level": source_stage_level,
        "destination_stage_level": destination_stage_level,
        "container_id": cart.id if cart else req.container_id,
        "container_code": cart.container_code if cart else (latest_task.container_code if latest_task else None),
        "source_location_id": req.source_location_id,
        "source_location_code": src.location_code if src else None,
        "source_location_name": (src.location_name or src.location_code) if src else None,
        "source_location_label": src.location_label if src else None,
        "source_location_type": src.location_type if src else None,
        "source_machine_code": src_machine,
        "destination_location_id": req.destination_location_id,
        "destination_location_code": dst.location_code if dst else None,
        "destination_location_name": (dst.location_name or dst.location_code) if dst else None,
        "destination_location_label": dst.location_label if dst else None,
        "destination_location_type": dst.location_type if dst else None,
        "destination_machine_code": dst_machine,
        "queue_type": latest_queue.queue_type if latest_queue else None,
        "queue_status": latest_queue.status if latest_queue else None,
        "mission_code": latest_task.mission_code if latest_task else None,
        "fleet_task_status": latest_task.status if latest_task else None,
        "last_mission_status": latest_task.last_mission_status if latest_task else None,
        "picked_up_at": latest_task.picked_up_at if latest_task else None,
        "cancel_mode": latest_task.cancel_mode if latest_task else None,
        "robot_id": latest_task.robot_id if latest_task else None,
        "created_by": req.created_by,
        "created_by_username": creator.username if creator else None,
        "created_by_full_name": (getattr(creator, "full_name", None) or getattr(creator, "email", None)) if creator else None,
        "can_cancel": can_cancel,
        "cancel_block_reason": cancel_block_reason,
        "created_at": req.created_at,
        "completed_at": req.completed_at,
    }


def list_transport_requests(
    db: Session,
    include_history: bool = False,
    search: Optional[str] = None,
    limit: int = 200,
) -> list[dict[str, Any]]:
    query = (
        db.query(TransportRequest)
        .options(
            joinedload(TransportRequest.item),
            joinedload(TransportRequest.container),
            joinedload(TransportRequest.source_location).joinedload(Location.machine),
            joinedload(TransportRequest.destination_location).joinedload(Location.machine),
            joinedload(TransportRequest.creator),
        )
    )
    if not include_history:
        query = query.filter(TransportRequest.status.in_(ACTIVE_REQUEST_STATUSES))

    reqs = (
        query.order_by(
            TransportRequest.id.desc(),
        )
        .limit(limit)
        .all()
    )
    if not reqs:
        return []

    req_ids = [r.id for r in reqs]

    queues = (
        db.query(TransportQueue)
        .filter(TransportQueue.request_id.in_(req_ids))
        .order_by(TransportQueue.id.desc())
        .all()
    )
    queue_by_req_id: dict[int, TransportQueue] = {}
    for q in queues:
        if q.request_id not in queue_by_req_id:
            queue_by_req_id[q.request_id] = q

    tasks = (
        db.query(FleetTask)
        .options(joinedload(FleetTask.container))
        .filter(FleetTask.transport_request_id.in_(req_ids))
        .order_by(FleetTask.id.desc())
        .all()
    )
    task_by_req_id: dict[int, FleetTask] = {}
    for t in tasks:
        if t.transport_request_id and t.transport_request_id not in task_by_req_id:
            task_by_req_id[t.transport_request_id] = t

    item_ids = sorted({int(r.item_id) for r in reqs if r.item_id})
    stage_map = build_machine_stage_map(db, item_ids)

    items = [
        serialize_transport_request(
            r,
            latest_queue=queue_by_req_id.get(r.id),
            latest_task=task_by_req_id.get(r.id),
            source_stage_level=resolve_location_stage_level(
                r.source_location, r.item_id, stage_map
            ),
            destination_stage_level=resolve_location_stage_level(
                r.destination_location, r.item_id, stage_map
            ),
        )
        for r in reqs
    ]

    if search and search.strip():
        kw = search.strip().lower()
        items = [
            it
            for it in items
            if kw in (it["request_code"] or "").lower()
            or kw in (it["container_code"] or "").lower()
            or kw in (it["mission_code"] or "").lower()
            or kw in (it["item_sku"] or "").lower()
            or kw in (it["item_name"] or "").lower()
            or kw in (it["source_location_name"] or "").lower()
            or kw in (it["source_location_code"] or "").lower()
            or kw in (it["source_machine_code"] or "").lower()
            or kw in (it["destination_location_name"] or "").lower()
            or kw in (it["destination_location_code"] or "").lower()
            or kw in (it["destination_machine_code"] or "").lower()
            or kw in (it["created_by_username"] or "").lower()
        ]
    return items
