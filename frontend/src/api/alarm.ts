import axiosInstance from "./axiosInstance";
import type { AlarmSettings, AlarmSettingsUpdate, AlarmState } from "@/types/alarm";

export const getAlarmStateApi = async (): Promise<AlarmState> => {
  const { data } = await axiosInstance.get<AlarmState>("/api/v1/alarm/state");
  return data;
};

export const patchAlarmSettingsApi = async (
  payload: AlarmSettingsUpdate,
): Promise<AlarmSettings> => {
  const { data } = await axiosInstance.patch<AlarmSettings>(
    "/api/v1/alarm/settings",
    payload,
  );
  return data;
};
