import { useEffect, useRef } from "react";
import { useAlarmState } from "@/hooks/useAlarmState";
import { useAlarmStore } from "@/store/useAlarmStore";
import { isRobotFault, type AlarmState } from "@/types/alarm";

let alarmAudio: HTMLAudioElement | null = null;

function getAlarmAudio(): HTMLAudioElement {
  if (!alarmAudio) {
    alarmAudio = new Audio("/sounds/alarm.wav");
    alarmAudio.loop = true;
  }
  return alarmAudio;
}

export async function unlockAlarmAudio(): Promise<void> {
  const audio = getAlarmAudio();
  try {
    await audio.play();
    audio.pause();
    audio.currentTime = 0;
    useAlarmStore.getState().setAudioUnlocked(true);
  } catch {
    useAlarmStore.getState().setAudioUnlocked(false);
  }
}

export async function requestAlarmNotificationPermission(): Promise<void> {
  if (!("Notification" in window)) return;
  if (Notification.permission === "granted") return;
  await Notification.requestPermission();
}

function stopAlarmAudio(): void {
  const audio = getAlarmAudio();
  audio.pause();
  audio.currentTime = 0;
}

function playAlarmAudio(): void {
  const audio = getAlarmAudio();
  void audio.play().catch(() => undefined);
}

function faultRobotIds(state: AlarmState | undefined): string[] {
  if (!state) return [];
  return state.robots.filter(isRobotFault).map((robot) => robot.id);
}

function notifyIfHidden(state: AlarmState | undefined): void {
  if (!document.hidden) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const ids = faultRobotIds(state);
  const body = ids.length
    ? `Robot lỗi: ${ids.join(", ")}`
    : "Có robot không ở trạng thái an toàn";
  new Notification("WMS Alarm", { body });
}

export function useAlarmController() {
  const { data, dataUpdatedAt, isError, isFetched } = useAlarmState();
  const isAlarmActive = useAlarmStore((s) => s.isAlarmActive);
  const applyPoll = useAlarmStore((s) => s.applyPoll);
  const applySettings = useAlarmStore((s) => s.applySettings);
  const resetRuntime = useAlarmStore((s) => s.resetRuntime);
  const wasActiveRef = useRef(false);

  useEffect(() => {
    if (isError) {
      resetRuntime();
      return;
    }
    if (!data || !isFetched) return;
    if (dataUpdatedAt > 0) {
      applyPoll(data, dataUpdatedAt);
      return;
    }
    applySettings(data);
  }, [data, dataUpdatedAt, isError, isFetched, applyPoll, applySettings, resetRuntime]);

  useEffect(() => {
    if (isAlarmActive) {
      playAlarmAudio();
    } else {
      stopAlarmAudio();
    }
  }, [isAlarmActive]);

  useEffect(() => {
    const becameActive = isAlarmActive && !wasActiveRef.current;
    wasActiveRef.current = isAlarmActive;
    if (becameActive) {
      notifyIfHidden(data);
    }
  }, [isAlarmActive, data]);
}
