import { Alert } from "@/components/ui";
import { useAlarmState } from "@/hooks/useAlarmState";
import { KUKA_STALE_AGE_SECONDS } from "@/types/alarm";

export default function AlarmWarningBanner() {
  const { data, isError } = useAlarmState();

  const monitorDown = isError || data?.monitor_ok === false;
  const kukaStale =
    !!data?.monitor_ok &&
    (data.kuka_source_ok === false ||
      (data.kuka_source_age != null && data.kuka_source_age > KUKA_STALE_AGE_SECONDS));

  if (!monitorDown && !kukaStale) return null;

  return (
    <div className="pointer-events-none fixed left-1/2 top-20 z-50 w-[min(640px,calc(100%-2rem))] -translate-x-1/2">
      {monitorDown ? (
        <Alert variant="error" className="shadow-stripe-1">
          Can't connect...
        </Alert>
      ) : (
        <Alert variant="info" className="shadow-stripe-1">
          Nguồn KUKA stale — dữ liệu robot có thể đã cũ
        </Alert>
      )}
    </div>
  );
}
