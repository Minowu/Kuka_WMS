"""Pydantic schemas for Container / Rack Management (Admin)."""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field


class RackManagementItem(BaseModel):
    id: int
    container_code: str
    item_id: Optional[int] = None
    item_sku: Optional[str] = None
    item_name: Optional[str] = None
    location_id: Optional[int] = None
    location_code: Optional[str] = None
    location_label: Optional[str] = None
    location_name: Optional[str] = None
    location_type: Optional[str] = None
    machine_code: Optional[str] = None
    destination_location_id: Optional[int] = None
    destination_location_name: Optional[str] = None
    quantity: float = 0
    current_stage_level: int = 0
    status: str = "available"
    is_active: bool = True
    is_locked: bool = False
    locked_by_mission_code: Optional[str] = None
    active_request_code: Optional[str] = None
    active_request_status: Optional[str] = None
    can_modify: bool = True
    block_reason: Optional[str] = None
    can_relocate: bool = True
    relocate_block_reason: Optional[str] = None
    allowed_location_ids: list[int] = Field(default_factory=list)
    fleet_registered: bool = False
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class RackUpdateLocationRequest(BaseModel):
    location_id: int = Field(..., gt=0, description="ID vị trí mới của Rack")


class RackSyncBypassRequest(BaseModel):
    mode: Literal["SYNC_PHYSICAL", "DISPATCH_TO_WASH"] = Field(
        ...,
        description=(
            "SYNC_PHYSICAL: đưa xe tới vị trí thực tế để gia công "
            "(CNC: stage = S-1 đầu vào máy; Fleet + production_record). "
            "DISPATCH_TO_WASH: còn ở CNC cuối, tạo MOVE_TO_WASH/AMR."
        ),
    )
    note: str = Field(
        ...,
        min_length=1,
        max_length=1000,
        description="Ghi chú bắt buộc — lưu vào production_record.notes",
    )
    location_id: Optional[int] = Field(
        None,
        gt=0,
        description=(
            "SYNC_PHYSICAL: bắt buộc — vị trí/node thực tế "
            "(CNC: stage suy = S-1; RAW=0; wash giữ final). "
            "DISPATCH_TO_WASH: optional — ô rửa ưu tiên nếu trống."
        ),
    )
    current_stage_level: Optional[int] = Field(
        None,
        ge=0,
        description=(
            "Optional. Backend luôn suy stage từ location/route "
            "(CNC = đầu vào máy S-1); nếu gửi phải khớp giá trị suy ra."
        ),
    )


class RackActionResponse(BaseModel):
    success: bool
    message: str
    rack: Optional[RackManagementItem] = None
    mode: Optional[str] = None
    action: Optional[str] = None
    request_code: Optional[str] = None


class RackInformRegistrationRequest(BaseModel):
    item_id: int = Field(..., gt=0, description="ID Model sản phẩm (Item / SKU)")
    container_code: str = Field(
        ..., min_length=1, max_length=50, description="Mã QR của Container/Rack"
    )


class RackInformRegistrationResponse(BaseModel):
    success: bool = True
    message: str
    rack_id: int
    container_code: str
    item_id: int
    item_name: Optional[str] = None
    sku: Optional[str] = None
    quantity: int
    location_id: Optional[int] = None
    is_active: bool = False
    fleet_registered: bool = False


class RackPlaceRequest(BaseModel):
    item_id: int = Field(..., gt=0, description="ID Model / SKU")
    location_id: Optional[int] = Field(
        None,
        gt=0,
        description="Bắt buộc nếu rack chưa có vị trí; bỏ qua nếu đã có",
    )
    is_active: Optional[bool] = Field(
        None, description="Tick kích hoạt rack (mặc định giữ false nếu không gửi)"
    )
    fleet_registered: Optional[bool] = Field(
        None,
        description="Tick đăng ký Fleet containerIn (cần có location)",
    )


class RackPlaceResponse(BaseModel):
    success: bool = True
    message: str
    rack_id: int
    container_code: str
    item_id: int
    item_name: Optional[str] = None
    sku: Optional[str] = None
    quantity: int
    location_id: Optional[int] = None
    is_active: bool = False
    fleet_registered: bool = False


class RackExistsInactiveDetail(BaseModel):
    code: str = "RACK_EXISTS_INACTIVE"
    message: str
    rack_id: int
    container_code: str
    item_id: int
    location_id: Optional[int] = None
    is_active: bool = False
    fleet_registered: bool = False
