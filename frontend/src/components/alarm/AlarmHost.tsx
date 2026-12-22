import { useAlarmController } from "@/hooks/useAlarmController";
import AlarmOverlay from "./AlarmOverlay";
import AlarmWarningBanner from "./AlarmWarningBanner";

export default function AlarmHost() {
  useAlarmController();

  return (
    <>
      <AlarmOverlay />
      <AlarmWarningBanner />
    </>
  );
}
