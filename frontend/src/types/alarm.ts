export const SAFE_STATUSES = new Set(["IDLE", "PARKING", "CHARGING", "EXECUTING"]);
export const KUKA_STALE_AGE_SECONDS = 15;
export const ALARM_POLL_MS = 5000;

export interface AlarmRobot {
  id: string;
  status: string | null;
  connection: string | null;
  info: string | null;
}

export interface AlarmState {
  alarm_enabled: boolean;
  confirm_polls: number;
  monitor_ok: boolean;
  kuka_source_ok: boolean;
  kuka_source_age: number | null;
  robots: AlarmRobot[];
}

export interface AlarmSettingsUpdate {
  alarm_enabled?: boolean;
  confirm_polls?: number;
}

export interface AlarmSettings {
  alarm_enabled: boolean;
  confirm_polls: number;
}

export function isRobotFault(robot: AlarmRobot): boolean {
  const status = robot.status?.trim() || "";
  return !SAFE_STATUSES.has(status);
}
