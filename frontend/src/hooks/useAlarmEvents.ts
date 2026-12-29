import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { listAlarmEventsApi } from "@/api/alarm";
import { useAlarmStore } from "@/store/useAlarmStore";
import type { AlarmEventListParams } from "@/types/alarm";
import { LIVE_QUERY_OPTIONS } from "@/utils/liveQueryOptions";

export function useAlarmEvents(params: AlarmEventListParams) {
  const faultKey = useAlarmStore((s) => s.alarmState?.fault_robot_ids.join(",") ?? "");

  return useQuery({
    queryKey: ["alarm-events", params, faultKey],
    queryFn: () => listAlarmEventsApi(params),
    placeholderData: keepPreviousData,
    ...LIVE_QUERY_OPTIONS,
  });
}
