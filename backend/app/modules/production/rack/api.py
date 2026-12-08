"""REST API endpoints for Container / Rack Management (Admin)."""

from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.application.production.use_cases.rack_management.place_rack import PlaceRackRequest
from app.application.production.use_cases.rack_management.register_rack_inform import (
    RackExistsInactiveError,
    RegisterRackInformRequest,
)
from app.core.database import get_db
from app.core.dependencies import get_current_user, require_role
from app.core.roles import ROLE_ADMIN
from app.infrastructure.di.production_factory import (
    get_place_rack_use_case,
    get_register_rack_inform_use_case,
)
from app.modules.auth.auth_model import User
from app.modules.production.rack import service as rack_service
from app.modules.production.rack.schema import (
    RackActionResponse,
    RackExistsInactiveDetail,
    RackInformRegistrationRequest,
    RackInformRegistrationResponse,
    RackManagementItem,
    RackPlaceRequest,
    RackPlaceResponse,
    RackSyncBypassRequest,
    RackUpdateLocationRequest,
)

rack_router = APIRouter(tags=["Production - Racks & Containers"])

DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]
AdminUser = Annotated[User, Depends(require_role(ROLE_ADMIN))]


def _ensure_admin(user: User) -> None:
    # Kept for call sites; prefer AdminUser Depends.
    from app.core.roles import user_is_admin

    if not user_is_admin(user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ tài khoản Admin mới có quyền thực hiện thao tác quản trị Rack.",
        )


@rack_router.get(
    "/production/racks",
    response_model=list[RackManagementItem],
)
def list_production_racks(
    db: DbSession,
    _user: CurrentUser,
    include_inactive: bool = Query(False, description="Hiển thị cả các rack đã thu hồi/trống"),
    search: Optional[str] = Query(None, description="Tìm theo mã rack, vị trí hoặc model"),
):
    """Lấy danh sách Container/Rack đang quản lý trên xưởng."""
    return rack_service.list_racks(
        db=db,
        include_inactive=include_inactive,
        search=search,
    )


@rack_router.post(
    "/production/racks/register-inform",
    response_model=RackInformRegistrationResponse,
    status_code=status.HTTP_200_OK,
)
def register_production_rack_inform(
    body: RackInformRegistrationRequest,
    db: DbSession,
    user: CurrentUser,
):
    """
    Admin khai báo Rack + Model (SKU), chưa gắn vị trí:
    tạo mới với location_id=null, is_active=false, fleet_registered=false.
    Nếu mã đã tồn tại (inactive) → 409 + payload để FE mở form Đặt vị trí.
    """
    _ensure_admin(user)
    try:
        return get_register_rack_inform_use_case(db).execute(
            RegisterRackInformRequest(
                item_id=body.item_id,
                container_code=body.container_code,
                operator_id=user.id,
            )
        )
    except RackExistsInactiveError as e:
        detail = RackExistsInactiveDetail(
            message=str(e),
            rack_id=e.rack.id,
            container_code=e.rack.container_code,
            item_id=e.rack.item_id,
            location_id=e.rack.location_id,
            is_active=e.rack.is_active,
            fleet_registered=e.rack.fleet_registered,
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=detail.model_dump(),
        ) from e
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e


@rack_router.post(
    "/production/racks/{rack_id}/place",
    response_model=RackPlaceResponse,
    status_code=status.HTTP_200_OK,
)
def place_production_rack(
    rack_id: int,
    body: RackPlaceRequest,
    db: DbSession,
    user: CurrentUser,
):
    """
    Admin đặt vị trí / kích hoạt Rack đang inactive.
    - location_id bắt buộc nếu rack chưa có vị trí.
    - is_active / fleet_registered optional (fleet=true → containerIn).
    - Không kiểm tra stage/route; ô chiếm → 'Chọn lại vị trí khác'.
    """
    _ensure_admin(user)
    try:
        return get_place_rack_use_case(db).execute(
            PlaceRackRequest(
                rack_id=rack_id,
                item_id=body.item_id,
                location_id=body.location_id,
                is_active=body.is_active,
                fleet_registered=body.fleet_registered,
                operator_id=user.id,
            )
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e


@rack_router.delete(
    "/production/racks/{rack_id}",
    response_model=RackActionResponse,
)
@rack_router.post(
    "/production/racks/{rack_id}/remove",
    response_model=RackActionResponse,
)
def remove_production_rack(
    rack_id: int,
    db: DbSession,
    user: CurrentUser,
):
    """
    Xóa / thu hồi Rack (Admin):
    1) POST /amr/containerQuery theo containerCode.
    2) Không có trên Fleet → thu hồi WMS.
    3) Có trên Fleet và không isCarry → POST /amr/containerOut rồi thu hồi WMS.
    Query/Out lỗi hoặc isCarry=1 → giữ nguyên WMS.
    """
    _ensure_admin(user)
    try:
        return rack_service.remove_rack_container(
            db=db,
            rack_id=rack_id,
            operator_id=user.id,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e


@rack_router.put(
    "/production/racks/{rack_id}/location",
    response_model=RackActionResponse,
)
@rack_router.patch(
    "/production/racks/{rack_id}/location",
    response_model=RackActionResponse,
)
def update_production_rack_location(
    rack_id: int,
    body: RackUpdateLocationRequest,
    db: DbSession,
    user: CurrentUser,
):
    """
    Cập nhật vị trí mới cho Rack (đồng bộ containerOut vị trí cũ + containerIn vị trí mới trên KUKA Fleet).
    """
    _ensure_admin(user)
    try:
        return rack_service.update_rack_location(
            db=db,
            rack_id=rack_id,
            new_location_id=body.location_id,
            operator_id=user.id,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e


@rack_router.put(
    "/production/racks/{rack_id}/sync-bypass",
    response_model=RackActionResponse,
)
@rack_router.post(
    "/production/racks/{rack_id}/sync-bypass",
    response_model=RackActionResponse,
)
def sync_production_rack_bypass(
    rack_id: int,
    body: RackSyncBypassRequest,
    db: DbSession,
    user: CurrentUser,
):
    """
    Admin bypass vị trí/stage:
    - SYNC_PHYSICAL: đưa xe tới máy để gia công (CNC stage = S-1) + Fleet + production_record(note).
    - DISPATCH_TO_WASH: CNC cuối → MOVE_TO_WASH / WAITING_SLOT + production_record(note).
    Conflict đích: trả lỗi — admin chọn vị trí khác hoặc bấm lại.
    """
    _ensure_admin(user)
    try:
        return rack_service.sync_rack_bypass(
            db=db,
            rack_id=rack_id,
            mode=body.mode,
            note=body.note,
            location_id=body.location_id,
            new_stage_level=body.current_stage_level,
            operator_id=user.id,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
