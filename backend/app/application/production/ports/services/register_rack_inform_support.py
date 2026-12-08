"""Ports for RegisterRackInform / PlaceRack use cases."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import List, Optional


@dataclass
class ItemView:
    id: int
    name: str
    sku: Optional[str]
    standard_quantity_per_cart: Optional[int]


@dataclass
class LocationView:
    id: int
    location_code: str
    location_name: Optional[str]
    is_active: bool


@dataclass
class InformCartView:
    id: int
    container_code: str
    item_id: int
    location_id: Optional[int]
    quantity: int
    is_active: bool
    is_locked: bool
    locked_by_mission_code: Optional[str]
    fleet_registered: bool
    status: str


class IItemCatalog(ABC):
    @abstractmethod
    def get_item(self, item_id: int) -> ItemView:
        raise NotImplementedError


class IRackInformRepository(ABC):
    @abstractmethod
    def get_by_code(self, container_code: str) -> Optional[InformCartView]:
        raise NotImplementedError

    @abstractmethod
    def get_by_id(self, rack_id: int) -> Optional[InformCartView]:
        raise NotImplementedError

    @abstractmethod
    def create_inactive(
        self,
        *,
        container_code: str,
        item_id: int,
        quantity: int,
    ) -> InformCartView:
        raise NotImplementedError

    @abstractmethod
    def update_inactive_model(
        self,
        *,
        rack_id: int,
        item_id: int,
        quantity: int,
    ) -> InformCartView:
        raise NotImplementedError

    @abstractmethod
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
        raise NotImplementedError


class ILocationLookup(ABC):
    @abstractmethod
    def get_active_location(self, location_id: int) -> LocationView:
        raise NotImplementedError

    @abstractmethod
    def assert_slot_free(self, location_id: int, rack_id: int) -> None:
        """Raise ValueError('Chọn lại vị trí khác') if occupied by another active rack."""
        raise NotImplementedError


class IFleetRackInserter(ABC):
    @abstractmethod
    def insert_rack(self, location_code: str, container_code: str) -> None:
        raise NotImplementedError


class IPlaceEventNotifier(ABC):
    @abstractmethod
    def notify_rack_placed(
        self, *, location_ids: List[int], container_code: str, operator_id: Optional[int]
    ) -> None:
        raise NotImplementedError
