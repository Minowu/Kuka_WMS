import { useAlarmStore } from "@/store/useAlarmStore";

export default function AlarmOverlay() {
  const isAlarmActive = useAlarmStore((s) => s.isAlarmActive);
  if (!isAlarmActive) return null;

  return (
    <div
      className="fixed inset-0 z-40 bg-red-600/50 pointer-events-none"
      aria-hidden
    />
  );
}
