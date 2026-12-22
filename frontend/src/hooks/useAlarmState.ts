import { useQuery } from "@tanstack/react-query";
import { getAlarmStateApi } from "@/api/alarm";
import { useAuthStore } from "@/store/useAuthStore";
import { ALARM_POLL_MS } from "@/types/alarm";

export const ALARM_STATE_QUERY_KEY = ["alarm-state"] as const;

export function useAlarmState() {
  const isAdmin = !!useAuthStore((s) => s.user?.access?.is_admin);

  return useQuery({
    queryKey: ALARM_STATE_QUERY_KEY,
    queryFn: getAlarmStateApi,
    enabled: isAdmin,
    refetchInterval: ALARM_POLL_MS,
    refetchIntervalInBackground: true,
    retry: false,
  });
}
