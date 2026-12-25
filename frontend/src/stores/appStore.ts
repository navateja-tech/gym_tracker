import { create } from 'zustand';
import {
  Exercise,
  Routine,
  SyncConflict,
  SyncStatus,
  ThemeMode,
  UserPreferences,
  UserProfile,
  WorkoutSession,
} from '../types';

export const DEFAULT_PREFERENCES: UserPreferences = {
  unit_system: 'kg',
  default_rest_seconds: 90,
  default_target_sets: 3,
  default_min_reps: 8,
  default_max_reps: 12,
  default_weight_increment_kg: 2.5,
  auto_start_timer: true,
  auto_expand_timer: false,
  timer_sound: true,
  timer_vibration: true,
  show_previous_values: true,
  auto_prefill_previous: true,
  theme: 'dark',
  predefined_routine_loaded: false,
  onboarding_completed: false,
};

interface AppState {
  user: UserProfile | null;
  authLoading: boolean;
  registrationEnabled: boolean;
  emailResetEnabled: boolean;

  exercises: Exercise[];
  routines: Routine[];
  sessions: WorkoutSession[];
  activeSession: WorkoutSession | null;

  syncStatus: SyncStatus;
  lastSyncAt: string | null;
  pendingCount: number;
  conflicts: SyncConflict[];

  setAuth: (payload: {
    user: UserProfile | null;
    registrationEnabled?: boolean;
    emailResetEnabled?: boolean;
  }) => void;
  setAuthLoading: (loading: boolean) => void;
  updatePreferencesLocal: (patch: Partial<UserPreferences>) => void;
  setTheme: (theme: ThemeMode) => void;

  setExercises: (exercises: Exercise[]) => void;
  setRoutines: (routines: Routine[]) => void;
  setSessions: (sessions: WorkoutSession[]) => void;
  upsertSessionLocal: (session: WorkoutSession) => void;
  removeSessionLocal: (sessionId: string) => void;
  setActiveSession: (session: WorkoutSession | null) => void;

  setSyncState: (
    status: SyncStatus,
    extra?: { lastSyncAt?: string; pending?: number; conflicts?: SyncConflict[] }
  ) => void;
  resetForLogout: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  user: null,
  authLoading: true,
  registrationEnabled: true,
  emailResetEnabled: false,

  exercises: [],
  routines: [],
  sessions: [],
  activeSession: null,

  syncStatus: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced',
  lastSyncAt: null,
  pendingCount: 0,
  conflicts: [],

  setAuth: ({ user, registrationEnabled, emailResetEnabled }) =>
    set((s) => ({
      user,
      authLoading: false,
      registrationEnabled: registrationEnabled ?? s.registrationEnabled,
      emailResetEnabled: emailResetEnabled ?? s.emailResetEnabled,
    })),

  setAuthLoading: (authLoading) => set({ authLoading }),

  updatePreferencesLocal: (patch) =>
    set((s) => {
      if (!s.user) return s;
      const merged = { ...(s.user.preferences || DEFAULT_PREFERENCES), ...patch };
      return { user: { ...s.user, preferences: merged } };
    }),

  setTheme: (theme) => {
    const root = document.documentElement;
    const resolved =
      theme === 'system'
        ? window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : theme;
    root.classList.remove('dark', 'light');
    root.classList.add(resolved);
    set((s) => {
      if (!s.user) return s;
      return {
        user: {
          ...s.user,
          preferences: { ...(s.user.preferences || DEFAULT_PREFERENCES), theme },
        },
      };
    });
  },

  setExercises: (exercises) => set({ exercises }),
  setRoutines: (routines) => set({ routines }),
  setSessions: (sessions) =>
    set({
      sessions: [...sessions].sort((a, b) =>
        `${b.workout_date}T${b.started_at}`.localeCompare(`${a.workout_date}T${a.started_at}`)
      ),
      activeSession:
        sessions.find((x) => x.status === 'in_progress' || x.status === 'paused') || null,
    }),

  upsertSessionLocal: (session) =>
    set((s) => {
      const others = s.sessions.filter((x) => x.id !== session.id);
      const next = [session, ...others].sort((a, b) =>
        `${b.workout_date}T${b.started_at}`.localeCompare(`${a.workout_date}T${a.started_at}`)
      );
      const active =
        session.status === 'in_progress' || session.status === 'paused'
          ? session
          : s.activeSession?.id === session.id
          ? null
          : s.activeSession;
      return { sessions: next, activeSession: active };
    }),

  removeSessionLocal: (sessionId) =>
    set((s) => ({
      sessions: s.sessions.filter((x) => x.id !== sessionId),
      activeSession: s.activeSession?.id === sessionId ? null : s.activeSession,
    })),

  setActiveSession: (activeSession) => set({ activeSession }),

  setSyncState: (syncStatus, extra) =>
    set((s) => ({
      syncStatus,
      lastSyncAt: extra?.lastSyncAt ?? s.lastSyncAt,
      pendingCount: extra?.pending ?? s.pendingCount,
      conflicts: extra?.conflicts ?? s.conflicts,
    })),

  resetForLogout: () =>
    set({
      user: null,
      routines: [],
      sessions: [],
      activeSession: null,
      pendingCount: 0,
      conflicts: [],
      lastSyncAt: null,
    }),
}));
