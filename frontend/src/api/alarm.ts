import axiosInstance from "./axiosInstance";
import type { AlarmSettings, AlarmSettingsUpdate } from "@/types/alarm";

export const patchAlarmSettingsApi = async (
  payload: AlarmSettingsUpdate,
): Promise<AlarmSettings> => {
  const { data } = await axiosInstance.patch<AlarmSettings>(
    "/api/v1/alarm/settings",
    payload,
  );
  return data;
};
