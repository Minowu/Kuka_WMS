import { create } from "zustand";
import type { AlarmSettings, AlarmState } from "@/types/alarm";

interface AlarmStore {
  alarmState: AlarmState | null;
  socketError: boolean;
  isAlarmActive: boolean;
  audioUnlocked: boolean;
  dismissedFaultIds: string[];
  dismissFaults: () => void;
  applySnapshot: (state: AlarmState) => void;
  applySettings: (settings: AlarmSettings) => void;
  setSocketError: (value: boolean) => void;
  setAudioUnlocked: (value: boolean) => void;
  resetRuntime: () => void;
}

function shouldAlarm(state: AlarmState): boolean {
  return state.alarm_enabled && state.monitor_ok && state.fault_robot_ids.length > 0;
}

export const useAlarmStore = create<AlarmStore>((set, get) => ({
  alarmState: null,
  socketError: false,
  isAlarmActive: false,
  audioUnlocked: false,
  dismissedFaultIds: [],

  dismissFaults: () =>
    set({ dismissedFaultIds: get().alarmState?.fault_robot_ids ?? [] }),

  applySnapshot: (state) =>
    set({
      alarmState: state,
      socketError: false,
      isAlarmActive: shouldAlarm(state),
      dismissedFaultIds: get().dismissedFaultIds.filter((id) =>
        state.fault_robot_ids.includes(id),
      ),
    }),

  applySettings: (settings) => {
    const current = get().alarmState;
    if (!current) return;
    const alarmState = { ...current, ...settings };
    set({ alarmState, isAlarmActive: shouldAlarm(alarmState) });
  },

  setSocketError: (socketError) => {
    set({ socketError });
    if (socketError) {
      get().resetRuntime();
    }
  },

  setAudioUnlocked: (audioUnlocked) => set({ audioUnlocked }),

  resetRuntime: () => set({ isAlarmActive: false }),
}));
