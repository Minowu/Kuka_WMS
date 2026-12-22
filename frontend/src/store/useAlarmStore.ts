import { create } from "zustand";
import { isRobotFault, type AlarmState } from "@/types/alarm";

interface AlarmStore {
  faultPollCount: number;
  isAlarmActive: boolean;
  audioUnlocked: boolean;
  lastPollAt: number;
  applyPoll: (state: AlarmState, pollAt: number) => void;
  applySettings: (state: AlarmState) => void;
  setAudioUnlocked: (value: boolean) => void;
  resetRuntime: () => void;
}

function hasFault(state: AlarmState): boolean {
  return state.robots.some(isRobotFault);
}

function nextActive(state: AlarmState, count: number): boolean {
  return state.alarm_enabled && state.monitor_ok && count >= state.confirm_polls;
}

export const useAlarmStore = create<AlarmStore>((set, get) => ({
  faultPollCount: 0,
  isAlarmActive: false,
  audioUnlocked: false,
  lastPollAt: 0,

  applyPoll: (state, pollAt) => {
    if (pollAt === get().lastPollAt) {
      get().applySettings(state);
      return;
    }

    if (!state.alarm_enabled || !state.monitor_ok) {
      set({
        faultPollCount: 0,
        isAlarmActive: false,
        lastPollAt: pollAt,
      });
      return;
    }

    const faultPollCount = hasFault(state) ? get().faultPollCount + 1 : 0;
    set({
      faultPollCount,
      isAlarmActive: nextActive(state, faultPollCount),
      lastPollAt: pollAt,
    });
  },

  applySettings: (state) => {
    if (!state.alarm_enabled || !state.monitor_ok) {
      set({ faultPollCount: 0, isAlarmActive: false });
      return;
    }
    set({ isAlarmActive: nextActive(state, get().faultPollCount) });
  },

  setAudioUnlocked: (audioUnlocked) => set({ audioUnlocked }),

  resetRuntime: () =>
    set({
      faultPollCount: 0,
      isAlarmActive: false,
      lastPollAt: 0,
    }),
}));
