import { create } from 'zustand';

const STORAGE_KEY = 'gym_tracker_rest_timer_v2';

interface PersistedTimer {
  isRunning: boolean;
  isPaused: boolean;
  isExpanded: boolean;
  totalSeconds: number;
  endsAtMs: number | null;
  remainingWhenPausedMs: number;
  exerciseName: string;
  completedSetLabel: string;
  nextSetLabel: string;
}

const initial: PersistedTimer = (() => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedTimer;
      if (parsed.isRunning && !parsed.isPaused && parsed.endsAtMs && parsed.endsAtMs <= Date.now()) {
        return {
          ...parsed,
          isRunning: false,
          isPaused: false,
          endsAtMs: null,
          remainingWhenPausedMs: 0,
        };
      }
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return {
    isRunning: false,
    isPaused: false,
    isExpanded: false,
    totalSeconds: 90,
    endsAtMs: null,
    remainingWhenPausedMs: 0,
    exerciseName: '',
    completedSetLabel: '',
    nextSetLabel: '',
  };
})();

function persist(state: PersistedTimer) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

interface TimerStore extends PersistedTimer {
  start: (opts: {
    seconds: number;
    exerciseName?: string;
    completedSetLabel?: string;
    nextSetLabel?: string;
    expand?: boolean;
  }) => void;
  pause: () => void;
  resume: () => void;
  reset: () => void;
  skip: () => void;
  adjust: (deltaSeconds: number) => void;
  setExpanded: (expanded: boolean) => void;
  getRemainingSeconds: () => number;
}

export const useTimerStore = create<TimerStore>((set, get) => ({
  ...initial,

  start: ({ seconds, exerciseName = '', completedSetLabel = '', nextSetLabel = '', expand = false }) => {
    const safeSec = Math.max(5, Math.round(seconds));
    const next: PersistedTimer = {
      isRunning: true,
      isPaused: false,
      isExpanded: expand,
      totalSeconds: safeSec,
      endsAtMs: Date.now() + safeSec * 1000,
      remainingWhenPausedMs: safeSec * 1000,
      exerciseName,
      completedSetLabel,
      nextSetLabel,
    };
    persist(next);
    set(next);
  },

  pause: () => {
    const s = get();
    if (!s.isRunning || s.isPaused) return;
    const rem = Math.max(0, (s.endsAtMs ?? Date.now()) - Date.now());
    const next: PersistedTimer = {
      isRunning: true,
      isPaused: true,
      isExpanded: s.isExpanded,
      totalSeconds: s.totalSeconds,
      endsAtMs: null,
      remainingWhenPausedMs: rem,
      exerciseName: s.exerciseName,
      completedSetLabel: s.completedSetLabel,
      nextSetLabel: s.nextSetLabel,
    };
    persist(next);
    set(next);
  },

  resume: () => {
    const s = get();
    if (!s.isRunning || !s.isPaused) return;
    const next: PersistedTimer = {
      isRunning: true,
      isPaused: false,
      isExpanded: s.isExpanded,
      totalSeconds: s.totalSeconds,
      endsAtMs: Date.now() + s.remainingWhenPausedMs,
      remainingWhenPausedMs: s.remainingWhenPausedMs,
      exerciseName: s.exerciseName,
      completedSetLabel: s.completedSetLabel,
      nextSetLabel: s.nextSetLabel,
    };
    persist(next);
    set(next);
  },

  reset: () => {
    const s = get();
    const next: PersistedTimer = {
      isRunning: true,
      isPaused: false,
      isExpanded: s.isExpanded,
      totalSeconds: s.totalSeconds,
      endsAtMs: Date.now() + s.totalSeconds * 1000,
      remainingWhenPausedMs: s.totalSeconds * 1000,
      exerciseName: s.exerciseName,
      completedSetLabel: s.completedSetLabel,
      nextSetLabel: s.nextSetLabel,
    };
    persist(next);
    set(next);
  },

  skip: () => {
    const next: PersistedTimer = {
      ...get(),
      isRunning: false,
      isPaused: false,
      isExpanded: false,
      endsAtMs: null,
      remainingWhenPausedMs: 0,
    };
    persist(next);
    set(next);
  },

  adjust: (deltaSeconds) => {
    const s = get();
    if (!s.isRunning) return;
    const deltaMs = deltaSeconds * 1000;
    if (s.isPaused) {
      const rem = Math.max(0, s.remainingWhenPausedMs + deltaMs);
      const next: PersistedTimer = {
        ...s,
        remainingWhenPausedMs: rem,
        totalSeconds: Math.max(s.totalSeconds, Math.ceil(rem / 1000)),
      };
      persist(next);
      set(next);
    } else {
      const endsAt = Math.max(Date.now(), (s.endsAtMs ?? Date.now()) + deltaMs);
      const next: PersistedTimer = {
        ...s,
        endsAtMs: endsAt,
        totalSeconds: Math.max(s.totalSeconds, Math.ceil((endsAt - Date.now()) / 1000)),
      };
      persist(next);
      set(next);
    }
  },

  setExpanded: (isExpanded) => {
    const next = { ...get(), isExpanded };
    persist(next);
    set({ isExpanded });
  },

  getRemainingSeconds: () => {
    const s = get();
    if (!s.isRunning) return 0;
    if (s.isPaused) return Math.ceil(s.remainingWhenPausedMs / 1000);
    return Math.max(0, Math.ceil(((s.endsAtMs ?? Date.now()) - Date.now()) / 1000));
  },
}));
