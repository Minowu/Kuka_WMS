"""Adapters for RegisterRackInform / PlaceRack use cases."""

from datetime import datetime, timezone
from typing import List, Optional

from sqlalchemy.orm import Session

from app.application.production.ports.services.register_rack_inform_support import (
    IFleetRackInserter,
    IItemCatalog,
    ILocationLookup,
    IPlaceEventNotifier,
    IRackInformRepository,
    InformCartView,
    ItemView,
    LocationView,
)
from app.modules.production.dispatch.kuka_fleet_client import KukaFleetClient
from app.modules.warehouse.item.item_model import Item
from app.modules.warehouse.item_stock.item_stock_model import ItemStock
from app.modules.warehouse.location_map.location_model import Location
from app.socket.event_bus import publish_event, resolve_location_recipient_user_ids


class SqlAlchemyItemCatalog(IItemCatalog):
    def __init__(self, db: Session):
        self._db = db

    def get_item(self, item_id: int) -> ItemView:
        item = self._db.query(Item).filter(Item.id == item_id).first()
        if not item:
            raise ValueError(
                f"Model sản phẩm ID={item_id} không tồn tại hoặc đã ngừng hoạt động."
            )
        return ItemView(
            id=item.id,
            name=item.name,
            sku=getattr(item, "sku", None),
            standard_quantity_per_cart=item.standard_quantity_per_cart,
        )


class SqlAlchemyRackInformRepository(IRackInformRepository):
    def __init__(self, db: Session):
        self._db = db

    def get_by_code(self, container_code: str) -> Optional[InformCartView]:
        cart = (
            self._db.query(ItemStock)
            .filter(ItemStock.container_code == container_code)
            .first()
        )
        return self._to_view(cart) if cart else None

    def get_by_id(self, rack_id: int) -> Optional[InformCartView]:
        cart = self._db.query(ItemStock).filter(ItemStock.id == rack_id).first()
        return self._to_view(cart) if cart else None

    def create_inactive(
        self,
        *,
        container_code: str,
        item_id: int,
        quantity: int,
    ) -> InformCartView:
        now = datetime.now(timezone.utc)
        cart = ItemStock(
            container_code=container_code,
            item_id=item_id,
            location_id=None,
            destination_location_id=None,
            quantity=quantity,
            current_stage_level=0,
            status="available",
            is_active=False,
            is_locked=False,
            locked_by_mission_code=None,
            fleet_registered=False,
            created_at=now,
        )
        self._db.add(cart)
        self._db.flush()
        return self._to_view(cart)

    def update_inactive_model(
        self,
        *,
        rack_id: int,
        item_id: int,
        quantity: int,
    ) -> InformCartView:
        cart = self._db.query(ItemStock).filter(ItemStock.id == rack_id).first()
        if not cart:
            raise ValueError(f"Không tìm thấy Rack (ID={rack_id}).")
        cart.item_id = item_id
        cart.quantity = quantity
        self._db.flush()
        return self._to_view(cart)

    def place_rack(
        self,
        *,
        rack_id: int,
        location_id: Optional[int],
        item_id: int,
        quantity: int,
        is_active: bool,
        fleet_registered: bool,
    ) -> InformCartView:
        cart = self._db.query(ItemStock).filter(ItemStock.id == rack_id).first()
        if not cart:
            raise ValueError(f"Không tìm thấy Rack (ID={rack_id}).")
        cart.item_id = item_id
        cart.quantity = quantity
        if location_id is not None:
            cart.location_id = location_id
        cart.destination_location_id = None
        cart.is_active = is_active
        cart.fleet_registered = fleet_registered
        cart.status = "available"
        cart.is_locked = False
        cart.locked_by_mission_code = None
        self._db.flush()
        return self._to_view(cart)

    @staticmethod
    def _to_view(cart: ItemStock) -> InformCartView:
        return InformCartView(
            id=cart.id,
            container_code=cart.container_code or "",
            item_id=cart.item_id,
            location_id=cart.location_id,
            quantity=int(cart.quantity or 0),
            is_active=bool(cart.is_active),
            is_locked=bool(cart.is_locked),
            locked_by_mission_code=cart.locked_by_mission_code,
            fleet_registered=bool(cart.fleet_registered),
            status=cart.status or "available",
        )


class SqlAlchemyLocationLookup(ILocationLookup):
    def __init__(self, db: Session):
        self._db = db

    def get_active_location(self, location_id: int) -> LocationView:
        location = (
            self._db.query(Location)
            .filter(Location.id == location_id, Location.is_active.is_(True))
            .first()
        )
        if not location:
            raise ValueError(
                f"Vị trí (ID={location_id}) không tồn tại hoặc đã bị khóa."
            )
        return LocationView(
            id=location.id,
            location_code=location.location_code,
            location_name=location.location_name,
            is_active=bool(location.is_active),
        )

    def assert_slot_free(self, location_id: int, rack_id: int) -> None:
        occupying = (
            self._db.query(ItemStock)
            .filter(
                ItemStock.location_id == location_id,
                ItemStock.is_active.is_(True),
                ItemStock.id != rack_id,
            )
            .first()
        )
        if occupying:
            raise ValueError("Chọn lại vị trí khác")


class KukaFleetRackInserter(IFleetRackInserter):
    def __init__(self, fleet_client: KukaFleetClient):
        self._fleet_client = fleet_client

    def insert_rack(self, location_code: str, container_code: str) -> None:
        self._fleet_client.fleet_insert_rack(location_code, container_code)


class PlaceEventNotifier(IPlaceEventNotifier):
    def __init__(self, db: Session):
        self._db = db

    def notify_rack_placed(
        self, *, location_ids: List[int], container_code: str, operator_id: Optional[int]
    ) -> None:
        recipients = resolve_location_recipient_user_ids(
            self._db, location_ids, extra_user_ids=[operator_id]
        )
        publish_event(
            "floor.changed",
            {
                "reason": "rack_placed",
                "location_ids": location_ids,
                "container_code": container_code,
            },
            user_ids=recipients,
            admins=True,
        )
