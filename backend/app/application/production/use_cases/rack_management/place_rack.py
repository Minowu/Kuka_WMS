"""Use case: Admin đặt vị trí / kích hoạt rack đang inactive."""

from dataclasses import dataclass
from typing import Any, Optional

from app.application.production.ports.services.complete_stage_support import IUnitOfWork
from app.application.production.ports.services.register_rack_inform_support import (
    IFleetRackInserter,
    IItemCatalog,
    ILocationLookup,
    IPlaceEventNotifier,
    IRackInformRepository,
)


@dataclass
class PlaceRackRequest:
    rack_id: int
    item_id: int
    location_id: Optional[int] = None
    is_active: Optional[bool] = None
    fleet_registered: Optional[bool] = None
    operator_id: Optional[int] = None


class PlaceRackUseCase:
    def __init__(
        self,
        item_catalog: IItemCatalog,
        repository: IRackInformRepository,
        location_lookup: ILocationLookup,
        fleet_inserter: IFleetRackInserter,
        notifier: IPlaceEventNotifier,
        uow: IUnitOfWork,
    ):
        self._item_catalog = item_catalog
        self._repository = repository
        self._location_lookup = location_lookup
        self._fleet_inserter = fleet_inserter
        self._notifier = notifier
        self._uow = uow

    def execute(self, request: PlaceRackRequest) -> dict[str, Any]:
        cart = self._repository.get_by_id(request.rack_id)
        if not cart:
            raise ValueError(f"Không tìm thấy Rack (ID={request.rack_id}).")

        if cart.is_active:
            raise ValueError(
                f"Rack '{cart.container_code}' đang active — dùng Đổi vị trí / Bypass, "
                f"không dùng Đặt vị trí."
            )
        if cart.is_locked:
            raise ValueError(
                f"Rack '{cart.container_code}' đang bị khóa bởi tác vụ vận chuyển "
                f"'{cart.locked_by_mission_code}'."
            )
        if not request.item_id:
            raise ValueError("Thiếu item_id (Model / SKU).")

        item = self._item_catalog.get_item(request.item_id)
        qty = item.standard_quantity_per_cart or 120

        # location: bắt buộc khi rack chưa có; ẩn/giữ nguyên khi đã có
        target_location_id = cart.location_id
        location_view = None
        if cart.location_id is None:
            if request.location_id is None:
                raise ValueError("Rack chưa có vị trí — cần chọn location_id.")
            location_view = self._location_lookup.get_active_location(request.location_id)
            self._location_lookup.assert_slot_free(location_view.id, cart.id)
            target_location_id = location_view.id
        else:
            # Đã có vị trí: không cho đổi qua form này; kiểm tra ô vẫn trống (trừ chính nó)
            location_view = self._location_lookup.get_active_location(cart.location_id)
            self._location_lookup.assert_slot_free(location_view.id, cart.id)
            if request.location_id is not None and request.location_id != cart.location_id:
                raise ValueError(
                    "Rack inactive đã có vị trí — không đổi location qua Đặt vị trí. "
                    "Bỏ trống location_id."
                )

        want_active = (
            bool(request.is_active) if request.is_active is not None else False
        )
        want_fleet = (
            bool(request.fleet_registered)
            if request.fleet_registered is not None
            else False
        )

        if want_fleet and target_location_id is None:
            raise ValueError(
                "Không thể đăng ký Fleet khi Rack chưa có vị trí."
            )

        if want_fleet:
            if location_view is None and target_location_id is not None:
                location_view = self._location_lookup.get_active_location(
                    target_location_id
                )
            assert location_view is not None
            try:
                self._fleet_inserter.insert_rack(
                    location_view.location_code, cart.container_code
                )
            except Exception as exc:
                self._uow.rollback()
                raise ValueError(
                    f"KUKA Fleet từ chối containerIn cho Rack "
                    f"'{cart.container_code}': {exc}"
                ) from exc

        updated = self._repository.place_rack(
            rack_id=cart.id,
            location_id=target_location_id,
            item_id=item.id,
            quantity=qty,
            is_active=want_active,
            fleet_registered=want_fleet,
        )
        loc_ids = [target_location_id] if target_location_id is not None else []
        self._uow.commit()

        if loc_ids:
            self._notifier.notify_rack_placed(
                location_ids=loc_ids,
                container_code=updated.container_code,
                operator_id=request.operator_id,
            )

        loc_label = (
            (location_view.location_name or location_view.location_code)
            if location_view
            else "N/A"
        )
        return {
            "success": True,
            "message": (
                f"Đã cập nhật Rack '{updated.container_code}' "
                f"(vị trí={loc_label}, active={want_active}, fleet={want_fleet})."
            ),
            "rack_id": updated.id,
            "container_code": updated.container_code,
            "item_id": item.id,
            "item_name": item.name,
            "sku": item.sku,
            "quantity": qty,
            "location_id": updated.location_id,
            "is_active": updated.is_active,
            "fleet_registered": updated.fleet_registered,
        }
