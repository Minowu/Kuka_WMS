import { useAlarmStore } from "@/store/useAlarmStore";

export default function AlarmOverlay() {
  const isAlarmActive = useAlarmStore((s) => s.isAlarmActive);
  if (!isAlarmActive) return null;

  return (
    <div
      className="fixed inset-0 z-[60] bg-red-600/40 pointer-events-none"
      aria-hidden
    />
  );
}
