import { create } from "zustand";
import { isRobotFault, type AlarmState } from "@/types/alarm";

interface AlarmStore {
  alarmState: AlarmState | null;
  socketError: boolean;
  faultPollCount: number;
  isAlarmActive: boolean;
  audioUnlocked: boolean;
  lastPollAt: number;
  applySnapshot: (state: AlarmState) => void;
  applyPoll: (state: AlarmState, pollAt: number) => void;
  applySettings: (state: Pick<AlarmState, "alarm_enabled" | "confirm_polls" | "monitor_ok">) => void;
  setSocketError: (value: boolean) => void;
  setAudioUnlocked: (value: boolean) => void;
  resetRuntime: () => void;
}

function hasFault(state: AlarmState): boolean {
  return state.robots.some(isRobotFault);
}

function nextActive(
  state: Pick<AlarmState, "alarm_enabled" | "confirm_polls" | "monitor_ok">,
  count: number,
): boolean {
  return state.alarm_enabled && state.monitor_ok && count >= state.confirm_polls;
}

export const useAlarmStore = create<AlarmStore>((set, get) => ({
  alarmState: null,
  socketError: false,
  faultPollCount: 0,
  isAlarmActive: false,
  audioUnlocked: false,
  lastPollAt: 0,

  applySnapshot: (state) => {
    set({
      alarmState: state,
      socketError: false,
    });
    get().applyPoll(state, state.polled_at);
  },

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
    const current = get().alarmState;
    if (current) {
      set({
        alarmState: {
          ...current,
          alarm_enabled: state.alarm_enabled,
          confirm_polls: state.confirm_polls,
          monitor_ok: state.monitor_ok,
        },
      });
    }
    if (!state.alarm_enabled || !state.monitor_ok) {
      set({ faultPollCount: 0, isAlarmActive: false });
      return;
    }
    set({ isAlarmActive: nextActive(state, get().faultPollCount) });
  },

  setSocketError: (socketError) => {
    set({ socketError });
    if (socketError) {
      get().resetRuntime();
    }
  },

  setAudioUnlocked: (audioUnlocked) => set({ audioUnlocked }),

  resetRuntime: () =>
    set({
      faultPollCount: 0,
      isAlarmActive: false,
      lastPollAt: 0,
    }),
}));
