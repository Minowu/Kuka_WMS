import { useAlarmStore } from "@/store/useAlarmStore";

export function useAlarmFaultNotice() {
  const alarmState = useAlarmStore((s) => s.alarmState);
  const isAlarmActive = useAlarmStore((s) => s.isAlarmActive);
  const dismissedFaultIds = useAlarmStore((s) => s.dismissedFaultIds);
  const dismiss = useAlarmStore((s) => s.dismissFaults);

  const faultIds = alarmState?.fault_robot_ids ?? [];
  const hasNewFault = faultIds.some((id) => !dismissedFaultIds.includes(id));
  const robots = alarmState?.robots.filter((robot) => faultIds.includes(robot.id)) ?? [];

  return { robots, isVisible: isAlarmActive && hasNewFault, dismiss };
}
