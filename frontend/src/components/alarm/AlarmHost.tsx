import { useAlarmController } from "@/hooks/useAlarmController";
import AlarmFaultNotice from "./AlarmFaultNotice";
import AlarmOverlay from "./AlarmOverlay";
import AlarmWarningBanner from "./AlarmWarningBanner";

export default function AlarmHost() {
  useAlarmController();

  return (
    <>
      <AlarmOverlay />
      <div className="pointer-events-none fixed left-1/2 top-20 z-[70] flex w-[min(640px,calc(100%-2rem))] -translate-x-1/2 flex-col gap-2">
        <AlarmFaultNotice />
        <AlarmWarningBanner />
      </div>
    </>
  );
}
