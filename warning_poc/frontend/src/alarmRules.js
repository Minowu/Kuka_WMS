export const SAFE_STATUSES = new Set(["IDLE", "PARKING", "CHARGING", "EXECUTING"]);
export const API_URL = "http://localhost:8000";

export function isRobotFault(robot) {
  const status = robot?.status?.trim() || "";
  return !SAFE_STATUSES.has(status);
}

export function hasFault(robots) {
  return (robots || []).some(isRobotFault);
}

export function faultRobotIds(robots) {
  return (robots || []).filter(isRobotFault).map((robot) => robot.id);
}
