"""Use case: Admin khai báo rack + model, chưa gắn location (is_active=false)."""

from dataclasses import dataclass
from typing import Any, Optional

from app.application.production.ports.services.complete_stage_support import IUnitOfWork
from app.application.production.ports.services.register_rack_inform_support import (
    IItemCatalog,
    IRackInformRepository,
    InformCartView,
)
from app.domain.production.value_objects.rack_code import RackCode


class RackExistsInactiveError(Exception):
    """Rack inactive đã tồn tại — FE mở form đặt vị trí."""

    def __init__(self, message: str, rack: InformCartView):
        super().__init__(message)
        self.rack = rack


@dataclass
class RegisterRackInformRequest:
    item_id: int
    container_code: str
    operator_id: Optional[int] = None


class RegisterRackInformUseCase:
    def __init__(
        self,
        item_catalog: IItemCatalog,
        repository: IRackInformRepository,
        uow: IUnitOfWork,
    ):
        self._item_catalog = item_catalog
        self._repository = repository
        self._uow = uow

    def execute(self, request: RegisterRackInformRequest) -> dict[str, Any]:
        if not request.item_id:
            raise ValueError("Thiếu item_id (Model sản phẩm / SKU).")

        code = RackCode(request.container_code)
        item = self._item_catalog.get_item(request.item_id)
        qty = item.standard_quantity_per_cart or 120

        existing = self._repository.get_by_code(code.value)
        if existing:
            if existing.is_locked:
                raise ValueError(
                    f"Rack '{code.value}' đang bị khóa bởi tác vụ vận chuyển "
                    f"'{existing.locked_by_mission_code}'."
                )
            if existing.is_active and existing.location_id is not None:
                raise ValueError(
                    f"Rack '{code.value}' đang hoạt động tại vị trí "
                    f"(location_id={existing.location_id}). "
                    f"Không thể khai báo lại — dùng Đổi vị trí / Bypass."
                )
            if existing.is_active and existing.location_id is None:
                raise ValueError(
                    f"Rack '{code.value}' đang active nhưng chưa có vị trí. "
                    f"Chọn lại vị trí khác (qua Đặt vị trí) trước khi khai báo mới."
                )

            # Inactive (có hoặc không location): cập nhật model rồi 409 để FE đặt vị trí
            updated = self._repository.update_inactive_model(
                rack_id=existing.id,
                item_id=item.id,
                quantity=qty,
            )
            self._uow.commit()
            raise RackExistsInactiveError(
                f"Rack '{code.value}' đã tồn tại (inactive). "
                f"Đã cập nhật Model — hãy đặt vị trí để kích hoạt.",
                rack=updated,
            )

        cart = self._repository.create_inactive(
            container_code=code.value,
            item_id=item.id,
            quantity=qty,
        )
        self._uow.commit()

        return {
            "success": True,
            "message": (
                f"Đã khai báo Rack '{code.value}' với Model '{item.name}' "
                f"(chưa gắn vị trí, inactive)."
            ),
            "rack_id": cart.id,
            "container_code": cart.container_code,
            "item_id": item.id,
            "item_name": item.name,
            "sku": item.sku,
            "quantity": qty,
            "location_id": None,
            "is_active": False,
            "fleet_registered": False,
        }
