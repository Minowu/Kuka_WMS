export const KUKA_STALE_AGE_SECONDS = 15;
export interface AlarmRobot {
  id: string;
  status: string | null;
  connection: string | null;
  message: string | null;
}

export interface AlarmState {
  alarm_enabled: boolean;
  confirm_polls: number;
  monitor_ok: boolean;
  kuka_source_ok: boolean;
  kuka_source_age: number | null;
  robots: AlarmRobot[];
  fault_robot_ids: string[];
  polled_at: number;
}

export interface AlarmSettingsUpdate {
  alarm_enabled?: boolean;
  confirm_polls?: number;
}

export interface AlarmSettings {
  alarm_enabled: boolean;
  confirm_polls: number;
}

export interface AlarmEvent {
  id: number;
  robot_id: number;
  error_message: string;
  solution: string | null;
  occurred_at: string;
}

export interface AlarmEventListParams {
  page: number;
  page_size: number;
}

export interface AlarmEventListResponse extends AlarmEventListParams {
  items: AlarmEvent[];
  total: number;
}
