"""Port: resolve required input stage for machine + item."""

from abc import ABC, abstractmethod


class IStageResolver(ABC):
    @abstractmethod
    def resolve_required_stage(self, location_id: int, item_id: int) -> int:
        """Return input stage level the CNC slot expects for this item."""
        raise NotImplementedError

    @abstractmethod
    def is_empty_rack_item(self, item_id: int) -> bool:
        """Return True when item is marked as EMPTY rack master data."""
        raise NotImplementedError

    @abstractmethod
    def resolve_target_for_empty_rack(self, location_id: int) -> tuple[int, int]:
        """
        Resolve (real_item_id, required_stage_level) from non-empty active route
        covering the destination machine. Reject if none.
        """
        raise NotImplementedError
