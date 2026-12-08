import axiosInstance from './axiosInstance';

export interface RackManagementItem {
  id: number;
  container_code: string;
  item_id: number | null;
  item_sku: string | null;
  item_name: string | null;
  location_id: number | null;
  location_code: string | null;
  location_label: string | null;
  location_name: string | null;
  location_type: string | null;
  machine_code: string | null;
  destination_location_id: number | null;
  destination_location_name: string | null;
  quantity: number;
  current_stage_level: number;
  status: string;
  is_active: boolean;
  is_locked: boolean;
  locked_by_mission_code: string | null;
  active_request_code: string | null;
  active_request_status: string | null;
  can_modify: boolean;
  block_reason: string | null;
  can_relocate?: boolean;
  relocate_block_reason?: string | null;
  allowed_location_ids?: number[];
  fleet_registered: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface RackUpdateLocationPayload {
  location_id: number;
}

/** SYNC_PHYSICAL: CNC stage = S-1 (đầu vào máy). DISPATCH_TO_WASH: hoàn thành CNC cuối → rửa. */
export type RackSyncBypassMode = 'SYNC_PHYSICAL' | 'DISPATCH_TO_WASH';

export interface RackSyncBypassPayload {
  mode: RackSyncBypassMode;
  note: string;
  /** SYNC_PHYSICAL: bắt buộc. DISPATCH_TO_WASH: ô rửa ưu tiên (optional). */
  location_id?: number;
  /** Optional — BE suy stage từ location/route; nếu gửi phải khớp. */
  current_stage_level?: number;
}

export interface RackActionResponse {
  success: boolean;
  message: string;
  rack?: RackManagementItem | null;
  mode?: string | null;
  action?: string | null;
  request_code?: string | null;
}

export const getProductionRacksApi = async (params?: {
  include_inactive?: boolean;
  search?: string;
}): Promise<RackManagementItem[]> => {
  const response = await axiosInstance.get<RackManagementItem[]>(
    '/api/v1/production/racks',
    { params },
  );
  return response.data;
};

export const removeProductionRackApi = async (
  rackId: number,
): Promise<RackActionResponse> => {
  const response = await axiosInstance.delete<RackActionResponse>(
    `/api/v1/production/racks/${rackId}`,
  );
  return response.data;
};

export const updateProductionRackLocationApi = async (
  rackId: number,
  payload: RackUpdateLocationPayload,
): Promise<RackActionResponse> => {
  const response = await axiosInstance.put<RackActionResponse>(
    `/api/v1/production/racks/${rackId}/location`,
    payload,
  );
  return response.data;
};

export const syncProductionRackBypassApi = async (
  rackId: number,
  payload: RackSyncBypassPayload,
): Promise<RackActionResponse> => {
  const response = await axiosInstance.put<RackActionResponse>(
    `/api/v1/production/racks/${rackId}/sync-bypass`,
    payload,
  );
  return response.data;
};

export interface RackInformRegistrationPayload {
  item_id: number;
  container_code: string;
}

export interface RackInformRegistrationResponse {
  success: boolean;
  message: string;
  rack_id: number;
  container_code: string;
  item_id: number;
  item_name?: string | null;
  sku?: string | null;
  quantity: number;
  location_id?: number | null;
  is_active: boolean;
  fleet_registered: boolean;
}

export interface RackExistsInactiveDetail {
  code: string;
  message: string;
  rack_id: number;
  container_code: string;
  item_id: number;
  location_id?: number | null;
  is_active: boolean;
  fleet_registered: boolean;
}

export interface RackPlacePayload {
  item_id: number;
  location_id?: number;
  is_active?: boolean;
  fleet_registered?: boolean;
}

export interface RackPlaceResponse {
  success: boolean;
  message: string;
  rack_id: number;
  container_code: string;
  item_id: number;
  item_name?: string | null;
  sku?: string | null;
  quantity: number;
  location_id?: number | null;
  is_active: boolean;
  fleet_registered: boolean;
}

export const registerProductionRackInformApi = async (
  payload: RackInformRegistrationPayload,
): Promise<RackInformRegistrationResponse> => {
  const response = await axiosInstance.post<RackInformRegistrationResponse>(
    '/api/v1/production/racks/register-inform',
    payload,
  );
  return response.data;
};

export const placeProductionRackApi = async (
  rackId: number,
  payload: RackPlacePayload,
): Promise<RackPlaceResponse> => {
  const response = await axiosInstance.post<RackPlaceResponse>(
    `/api/v1/production/racks/${rackId}/place`,
    payload,
  );
  return response.data;
};
