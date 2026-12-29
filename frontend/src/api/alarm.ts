import axiosInstance from "./axiosInstance";
import type {
  AlarmEventListParams,
  AlarmEventListResponse,
  AlarmSettings,
  AlarmSettingsUpdate,
} from "@/types/alarm";

export const patchAlarmSettingsApi = async (
  payload: AlarmSettingsUpdate,
): Promise<AlarmSettings> => {
  const { data } = await axiosInstance.patch<AlarmSettings>(
    "/api/v1/alarm/settings",
    payload,
  );
  return data;
};

export const listAlarmEventsApi = async (
  params: AlarmEventListParams,
): Promise<AlarmEventListResponse> => {
  const { data } = await axiosInstance.get<AlarmEventListResponse>(
    "/api/v1/alarm/events",
    { params },
  );
  return data;
};
