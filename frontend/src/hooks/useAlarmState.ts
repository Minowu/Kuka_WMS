import { useAlarmStore } from "@/store/useAlarmStore";

export function useAlarmState() {
  const data = useAlarmStore((s) => s.alarmState);
  const isError = useAlarmStore((s) => s.socketError);

  return {
    data: data ?? undefined,
    isError,
  };
}
