import { useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { BottomNav } from './components/BottomNav';
import { RestTimer } from './components/RestTimer';
import { ActiveWorkoutPage } from './pages/ActiveWorkoutPage';
import { AuthPage } from './pages/AuthPage';
import { ExerciseLoggingPage } from './pages/ExerciseLoggingPage';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { OnboardingPage } from './pages/OnboardingPage';
import { ProgressPage } from './pages/ProgressPage';
import { RoutinePage } from './pages/RoutinePage';
import { SettingsPage } from './pages/SettingsPage';
import { WELCOME_SEEN_KEY, WelcomePage } from './pages/WelcomePage';
import { ApiError, apiRequest } from './services/api';
import { db, scopedKey } from './services/db';
import { runSyncCycle } from './services/sync';
import { useAppStore } from './stores/appStore';
import { Exercise, Routine, UserProfile, WorkoutSession } from './types';

export const CACHED_USER_KEY = 'gym_tracker_cached_user_v2';

function saveCachedUser(user: UserProfile | null) {
  try {
    if (user) localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(CACHED_USER_KEY);
  } catch {
    // ignore storage errors
  }
}

function loadCachedUser(): UserProfile | null {
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
}

function AppShell() {
  const location = useLocation();
  const {
    user,
    authLoading,
    setAuth,
    setAuthLoading,
    setTheme,
    setExercises,
    setRoutines,
    setSessions,
    setSyncState,
  } = useAppStore();

  const hydratedForUserRef = useRef<string | null>(null);

  // Hydrate exercises, routines, and workout history from IndexedDB + server
  async function hydrateUserData(userId: string) {
    // 1. Immediately hydrate from IndexedDB so nothing ever looks lost
    const [localExs, localRoutines, localSessions] = await Promise.all([
      db.exercises.where('user_id').equals(userId).toArray(),
      db.routines.where('user_id').equals(userId).toArray(),
      db.sessions.where('user_id').equals(userId).toArray(),
    ]);
    if (localExs.length > 0) setExercises(localExs.map((r) => r.data));
    if (localRoutines.length > 0) setRoutines(localRoutines.map((r) => r.data));
    if (localSessions.length > 0) setSessions(localSessions.map((r) => r.data));

    // 2. Fetch fresh data from backend & persist to IndexedDB
    const [exs, routinesRes, workoutsRes] = await Promise.allSettled([
      apiRequest<Exercise[]>('/api/v1/exercises'),
      apiRequest<Routine[]>('/api/v1/routines'),
      apiRequest<WorkoutSession[]>('/api/v1/workouts?limit=200'),
    ]);

    if (exs.status === 'fulfilled') {
      setExercises(exs.value);
      await db.exercises.bulkPut(
        exs.value.map((e) => ({
          key: scopedKey(userId, e.id),
          user_id: userId,
          id: e.id,
          data: e,
          updated_at: new Date().toISOString(),
        }))
      );
    }

    if (routinesRes.status === 'fulfilled') {
      setRoutines(routinesRes.value);
      // Replace cached routines for this user cleanly
      const oldKeys = await db.routines.where('user_id').equals(userId).primaryKeys();
      if (oldKeys.length > 0) await db.routines.bulkDelete(oldKeys);
      await db.routines.bulkPut(
        routinesRes.value.map((r) => ({
          key: scopedKey(userId, r.id),
          user_id: userId,
          id: r.id,
          data: r,
          updated_at: r.updated_at || new Date().toISOString(),
        }))
      );
    }

    if (workoutsRes.status === 'fulfilled') {
      setSessions(workoutsRes.value);
      await db.sessions.bulkPut(
        workoutsRes.value.map((w) => ({
          key: scopedKey(userId, w.id),
          user_id: userId,
          id: w.id,
          data: w,
          updated_at: w.updated_at,
        }))
      );
    }

    runSyncCycle(userId, (st, info) => setSyncState(st, info));
  }

  // Initial session check on app launch
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      const cachedUser = loadCachedUser();
      if (cachedUser && !cancelled) {
        setAuth({ user: cachedUser });
        if (cachedUser.preferences?.theme) setTheme(cachedUser.preferences.theme);
      }

      try {
        const me = await apiRequest<{
          user: UserProfile;
          registration_enabled: boolean;
          email_reset_enabled: boolean;
        }>('/api/v1/auth/me');
        if (cancelled) return;
        saveCachedUser(me.user);
        setAuth({
          user: me.user,
          registrationEnabled: me.registration_enabled,
          emailResetEnabled: me.email_reset_enabled,
        });
        if (me.user.preferences?.theme) setTheme(me.user.preferences.theme);
      } catch (err) {
        if (cancelled) return;
        // Only force logout on a genuine 401 from the server (expired/revoked session).
        // If offline or Render is waking up, keep the cached user signed in!
        if (err instanceof ApiError && err.status === 401) {
          saveCachedUser(null);
          try {
            const cfg = await apiRequest<{ registration_enabled: boolean; email_reset_enabled: boolean }>(
              '/api/v1/auth/config'
            );
            setAuth({
              user: null,
              registrationEnabled: cfg.registration_enabled,
              emailResetEnabled: cfg.email_reset_enabled,
            });
          } catch {
            setAuth({ user: null });
          }
        } else if (!cachedUser) {
          setAuth({ user: null });
        } else {
          setSyncState('offline');
          setAuthLoading(false);
        }
      }
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  // CRITICAL FIX: Always hydrate data whenever a user signs in (not just on initial mount!)
  useEffect(() => {
    if (!user?.id) {
      hydratedForUserRef.current = null;
      return;
    }
    saveCachedUser(user);
    if (hydratedForUserRef.current === user.id) return;
    hydratedForUserRef.current = user.id;
    hydrateUserData(user.id);
  }, [user?.id]);

  useEffect(() => {
    const onOnline = () => {
      if (user) {
        hydrateUserData(user.id);
      }
    };
    const onOffline = () => setSyncState('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [user?.id]);

  if (authLoading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-bg text-accent">
        <Loader2 className="h-7 w-7 animate-spin" />
      </div>
    );
  }

  const isPublic = location.pathname === '/auth';
  const welcomeSeen = (() => {
    try {
      return sessionStorage.getItem(WELCOME_SEEN_KEY) === '1';
    } catch {
      return true;
    }
  })();
  const hideBottomNav =
    isPublic ||
    location.pathname === '/welcome' ||
    location.pathname.startsWith('/onboarding') ||
    location.pathname.startsWith('/workout/') ||
    location.pathname.startsWith('/settings') ||
    location.pathname.startsWith('/routine');

  return (
    <div className="min-h-[100dvh] bg-bg text-textPrimary">
      <RestTimer />
      <Routes>
        <Route path="/auth" element={user ? <Navigate to="/" replace /> : <AuthPage />} />
        <Route path="/welcome" element={user ? <WelcomePage /> : <Navigate to="/auth" replace />} />
        <Route path="/onboarding" element={user ? <OnboardingPage /> : <Navigate to="/auth" replace />} />
        <Route
          path="/"
          element={
            user ? (
              welcomeSeen ? (
                <HomePage />
              ) : (
                <Navigate to="/welcome" replace />
              )
            ) : (
              <Navigate to="/auth" replace />
            )
          }
        />
        <Route path="/routine" element={user ? <RoutinePage /> : <Navigate to="/auth" replace />} />
        <Route path="/progress" element={user ? <ProgressPage /> : <Navigate to="/auth" replace />} />
        <Route path="/history" element={user ? <HistoryPage /> : <Navigate to="/auth" replace />} />
        <Route path="/settings" element={user ? <SettingsPage /> : <Navigate to="/auth" replace />} />
        <Route path="/workout/:sessionId" element={user ? <ActiveWorkoutPage /> : <Navigate to="/auth" replace />} />
        <Route
          path="/workout/:sessionId/exercise/:workoutExerciseId"
          element={user ? <ExerciseLoggingPage /> : <Navigate to="/auth" replace />}
        />
        <Route path="*" element={<Navigate to={user ? '/' : '/auth'} replace />} />
      </Routes>
      {user && !hideBottomNav && <BottomNav />}
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}
