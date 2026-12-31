from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy.orm import Session, joinedload

from app.core.logger import bind_context, get_logger
from app.modules.production.dispatch.kuka_fleet_client import IcsError
from app.modules.production.dispatch.service import dispatch_service
from app.modules.production.production_models import (
    FleetTask,
    ProductionRoute,
    RouteStep,
    TransportQueue,
    TransportRequest,
)
from app.modules.warehouse.item_stock.item_stock_model import ItemStock
from app.modules.warehouse.location_map.location_model import Location
from app.socket.event_bus import publish_event, resolve_location_recipient_user_ids

logger = get_logger("wms.dispatch")

ACTIVE_TASK_STATUSES = ("created", "pending_submit", "submitting", "sent", "dispatched", "in_progress")
FLEET_SENT_STATUSES = ("sent", "dispatched", "in_progress")
LOCAL_TASK_STATUSES = ("created", "pending_submit")
CANCELLABLE_REQUEST_STATUSES = ("pending", "queued_for_cart", "queued_for_slot", "in_progress")
CANCEL_MODE_FORCE = "FORCE"


def find_container_hits(query_resp: dict[str, Any], container_code: str) -> list[dict[str, Any]]:
    raw = query_resp.get("data") if isinstance(query_resp, dict) else None
    if not isinstance(raw, list):
        raise ValueError(
            f"Không hủy được vì KUKA Fleet không trả danh sách container cho '{container_code}'."
        )
    target = (container_code or "").strip()
    hits = []
    for row in raw:
        if not isinstance(row, dict):
            continue
        code = str(row.get("containerCode") or row.get("container_code") or "").strip()
        if code == target:
            hits.append(row)
    if not hits:
        raise ValueError(
            f"Không hủy được vì KUKA Fleet không thấy container '{container_code}'."
        )
    return hits


def read_is_carry(query_resp: dict[str, Any], container_code: str) -> int:
    for hit in find_container_hits(query_resp, container_code):
        value = str(hit.get("isCarry", hit.get("is_carry", "0"))).strip()
        if value in ("1", "true", "True"):
            return 1
    return 0


def read_container_node(query_resp: dict[str, Any], container_code: str) -> str:
    for hit in find_container_hits(query_resp, container_code):
        node = str(hit.get("nodeCode") or hit.get("node_code") or "").strip()
        if node:
            return node
    return ""


def is_rack_at_location(node_code: str, location: Optional[Location]) -> bool:
    if not node_code or not location:
        return False
    codes = {
        (location.location_code or "").strip(),
        (location.location_label or "").strip(),
    }
    codes.discard("")
    return node_code in codes


def is_already_dropped(task: FleetTask, is_carry: int) -> bool:
    if (task.last_mission_status or "") == "DOWN_CONTAINER":
        return True
    return task.picked_up_at is not None and is_carry == 0


def restore_cart_business_state(db: Session, req: TransportRequest, cart: ItemStock) -> None:
    if req.request_type in ("MOVE_TO_WASH", "SEND_TO_WASH"):
        req_stage = req.required_stage_level or 0
        if req_stage > 0 and (cart.current_stage_level or 0) >= req_stage:
            prev_step = (
                db.query(RouteStep.stage_level)
                .join(ProductionRoute, RouteStep.route_id == ProductionRoute.id)
                .filter(
                    ProductionRoute.item_id == cart.item_id,
                    RouteStep.stage_level < req_stage,
                )
                .order_by(RouteStep.stage_level.desc())
                .first()
            )
            cart.current_stage_level = prev_step[0] if prev_step else max(0, req_stage - 1)
    elif req.request_type == "RETURN_EMPTY_CART" and cart.status == "empty":
        cart.status = "available"


def close_request_queues(db: Session, request_id: int, now: datetime) -> Optional[TransportQueue]:
    queues = (
        db.query(TransportQueue)
        .filter(TransportQueue.request_id == request_id)
        .order_by(TransportQueue.id.desc())
        .all()
    )
    latest = queues[0] if queues else None
    for queue in queues:
        if queue.status in ("PENDING", "PROCESSING"):
            queue.status = "CANCELLED"
            queue.resolved_at = now
    return latest


def unlock_cart(cart: ItemStock, mission_codes: set[str]) -> None:
    if not cart.locked_by_mission_code or cart.locked_by_mission_code in mission_codes:
        cart.is_locked = False
        cart.locked_by_mission_code = None
        cart.destination_location_id = None


def deactivate_carried_cart(cart: ItemStock) -> None:
    cart.location_id = None
    cart.destination_location_id = None
    cart.is_locked = False
    cart.locked_by_mission_code = None
    cart.is_active = False


def publish_cancel_event(
    db: Session,
    req: TransportRequest,
    cart: Optional[ItemStock],
    latest_task: Optional[FleetTask],
    operator_id: Optional[int],
    reason: str,
) -> None:
    raw_loc_ids = [
        req.source_location_id,
        req.destination_location_id,
        latest_task.pickup_location_id if latest_task else None,
        latest_task.dropoff_location_id if latest_task else None,
        cart.location_id if cart else None,
    ]
    loc_ids = sorted({int(lid) for lid in raw_loc_ids if lid is not None})
    recipient_user_ids = resolve_location_recipient_user_ids(
        db,
        loc_ids,
        extra_user_ids=[req.created_by, operator_id],
    )
    publish_event(
        "floor.changed",
        {
            "reason": reason,
            "request_code": req.request_code,
            "location_ids": loc_ids,
        },
        user_ids=recipient_user_ids,
        admins=True,
    )


def scan_queues_after_cancel(db: Session) -> None:
    try:
        dispatch_service.try_resolve_waiting_slot_queue(db)
        dispatch_service.try_resolve_waiting_cart_queue(db)
    except Exception as exc:
        logger.warning("Queue scan after request cancellation failed: %s", exc)


def apply_admin_force_release(
    db: Session,
    task: FleetTask,
    reason: str,
) -> None:
    now = datetime.now(timezone.utc)
    task.status = "cancelled"
    task.error_message = reason
    task.updated_at = now

    req = task.request
    cart = task.container
    carried = task.picked_up_at is not None
    if cart:
        if carried:
            deactivate_carried_cart(cart)
        else:
            unlock_cart(cart, {task.mission_code} if task.mission_code else set())
            if req:
                restore_cart_business_state(db, req, cart)

    if req and req.status not in ("completed", "cancelled"):
        close_request_queues(db, req.id, now)
        req.status = "cancelled"
        req.completed_at = now

    db.flush()
    if req:
        publish_cancel_event(db, req, cart, task, None, "request_cancelled_by_admin_force")


def cancel_transport_request_by_admin(
    db: Session,
    request_id: int,
    operator_id: Optional[int] = None,
) -> dict[str, Any]:
    from app.modules.production.request.service import serialize_transport_request

    req = (
        db.query(TransportRequest)
        .options(
            joinedload(TransportRequest.item),
            joinedload(TransportRequest.container),
            joinedload(TransportRequest.source_location).joinedload(Location.machine),
            joinedload(TransportRequest.destination_location).joinedload(Location.machine),
            joinedload(TransportRequest.creator),
        )
        .filter(TransportRequest.id == request_id)
        .with_for_update(of=TransportRequest)
        .first()
    )
    if not req:
        raise ValueError(f"Không tìm thấy yêu cầu vận chuyển (ID={request_id}).")
    if req.status not in CANCELLABLE_REQUEST_STATUSES:
        raise ValueError(
            f"Yêu cầu '{req.request_code}' đang ở trạng thái '{req.status}', không thể hủy."
        )

    bind_context(transport_request_id=req.id)
    now = datetime.now(timezone.utc)

    active_tasks = (
        db.query(FleetTask)
        .filter(
            FleetTask.transport_request_id == req.id,
            FleetTask.status.in_(ACTIVE_TASK_STATUSES),
        )
        .order_by(FleetTask.id.desc())
        .with_for_update(of=FleetTask)
        .all()
    )
    latest_task = active_tasks[0] if active_tasks else None

    if latest_task and latest_task.status == "submitting":
        raise ValueError(
            f"Nhiệm vụ AMR '{latest_task.mission_code}' đang gửi sang KUKA Fleet. Thử lại sau vài giây."
        )

    fleet_task = next((task for task in active_tasks if task.status in FLEET_SENT_STATUSES), None)
    if fleet_task:
        return _cancel_sent_fleet_task(db, req, fleet_task, operator_id)

    return _cancel_local_request(db, req, active_tasks, latest_task, operator_id, now)


def _cancel_local_request(
    db: Session,
    req: TransportRequest,
    active_tasks: list[FleetTask],
    latest_task: Optional[FleetTask],
    operator_id: Optional[int],
    now: datetime,
) -> dict[str, Any]:
    from app.modules.production.request.service import serialize_transport_request

    latest_queue = close_request_queues(db, req.id, now)
    for task in active_tasks:
        if task.status not in LOCAL_TASK_STATUSES:
            raise ValueError(
                f"Không thể hủy yêu cầu '{req.request_code}': nhiệm vụ AMR '{task.mission_code}' đang ở '{task.status}'."
            )
        task.status = "cancelled"
        task.error_message = f"Admin đã hủy yêu cầu '{req.request_code}'"
        task.updated_at = now

    cart = req.container or (latest_task.container if latest_task else None)
    if cart:
        unlock_cart(cart, {task.mission_code for task in active_tasks if task.mission_code})
        restore_cart_business_state(db, req, cart)

    req.status = "cancelled"
    req.completed_at = now
    db.commit()
    db.refresh(req)
    scan_queues_after_cancel(db)
    publish_cancel_event(db, req, cart, latest_task, operator_id, "request_cancelled_by_admin")

    dest_display = (
        (req.destination_location.location_name or req.destination_location.location_code)
        if req.destination_location
        else (
            req.source_location.location_name or req.source_location.location_code
            if req.source_location
            else ""
        )
    )
    return {
        "success": True,
        "message": f"Đã hủy yêu cầu '{req.request_code}' ({dest_display}) thành công và cập nhật tới màn hình Operator.",
        "request": serialize_transport_request(
            req, latest_queue=latest_queue, latest_task=latest_task, db=db
        ),
    }


def _cancel_sent_fleet_task(
    db: Session,
    req: TransportRequest,
    fleet_task: FleetTask,
    operator_id: Optional[int],
) -> dict[str, Any]:
    from app.modules.production.request.service import serialize_transport_request

    container_code = (fleet_task.container_code or "").strip()
    if not container_code:
        raise ValueError(
            f"Không hủy được yêu cầu '{req.request_code}' vì nhiệm vụ AMR chưa có mã container."
        )

    try:
        query_resp = dispatch_service.fleet_container_query(
            container_code=container_code,
            empty_full_status=2,
            db=db,
        )
    except Exception as exc:
        db.commit()
        raise ValueError(
            f"Không hủy được yêu cầu '{req.request_code}' vì không truy vấn được container trên KUKA Fleet: {exc}"
        ) from exc

    is_carry = read_is_carry(query_resp, container_code)
    node_code = read_container_node(query_resp, container_code)
    dropoff = req.destination_location
    if fleet_task.dropoff_location_id and (
        dropoff is None or dropoff.id != fleet_task.dropoff_location_id
    ):
        dropoff = (
            db.query(Location)
            .filter(Location.id == fleet_task.dropoff_location_id)
            .first()
        )
    if is_carry == 0 and is_rack_at_location(node_code, dropoff):
        dispatch_service.complete_fleet_task(db, fleet_task.mission_code)
        db.refresh(req)
        db.refresh(fleet_task)
        return {
            "success": True,
            "message": (
                f"Rack '{container_code}' đã ở điểm đích và không còn được AMR mang. "
                f"WMS đã chốt hoàn thành yêu cầu '{req.request_code}'."
            ),
            "request": serialize_transport_request(req, latest_task=fleet_task, db=db),
        }

    if fleet_task.cancel_mode:
        db.commit()
        raise ValueError(
            f"Yêu cầu '{req.request_code}' đang chờ KUKA Fleet xác nhận hủy, không gửi lại."
        )
    if is_already_dropped(fleet_task, is_carry):
        db.commit()
        raise ValueError(
            f"Không thể hủy yêu cầu '{req.request_code}': rack đã được hạ nhưng chưa thấy ở điểm đích."
        )

    fleet_task.cancel_mode = CANCEL_MODE_FORCE
    fleet_task.updated_at = datetime.now(timezone.utc)
    db.commit()

    try:
        dispatch_service.fleet_cancel_task(
            fleet_task.mission_code,
            cancel_mode=CANCEL_MODE_FORCE,
            db=db,
        )
        db.commit()
    except (IcsError, Exception) as exc:
        db.refresh(fleet_task)
        if fleet_task.status not in ("cancelled", "completed", "failed"):
            fleet_task.cancel_mode = None
            fleet_task.updated_at = datetime.now(timezone.utc)
            db.commit()
        raise ValueError(
            f"KUKA Fleet từ chối hủy nhiệm vụ '{fleet_task.mission_code}': {exc}"
        ) from exc

    db.refresh(req)
    db.refresh(fleet_task)
    carried = is_carry == 1 or fleet_task.picked_up_at is not None
    if carried:
        message = (
            f"Đã gửi lệnh FORCE hủy '{req.request_code}'. "
            f"KUKA Fleet vẫn còn container '{container_code}', cân nhắc xóa sau khi AMR dừng. "
            f"Đang chờ Fleet báo CANCELED."
        )
    else:
        message = (
            f"Đã gửi lệnh FORCE hủy '{req.request_code}'. Đang chờ Fleet báo CANCELED."
        )
    publish_cancel_event(
        db,
        req,
        fleet_task.container,
        fleet_task,
        operator_id,
        "request_cancel_force_sent",
    )
    return {
        "success": True,
        "message": message,
        "request": serialize_transport_request(req, latest_task=fleet_task, db=db),
    }
