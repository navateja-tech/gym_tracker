import { useEffect } from 'react';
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
import { apiRequest } from './services/api';
import { db, scopedKey } from './services/db';
import { runSyncCycle } from './services/sync';
import { useAppStore } from './stores/appStore';
import { Exercise, Routine, UserProfile, WorkoutSession } from './types';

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

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const me = await apiRequest<{
          user: UserProfile;
          registration_enabled: boolean;
          email_reset_enabled: boolean;
        }>('/api/v1/auth/me');
        if (cancelled) return;
        setAuth({
          user: me.user,
          registrationEnabled: me.registration_enabled,
          emailResetEnabled: me.email_reset_enabled,
        });
        if (me.user.preferences?.theme) setTheme(me.user.preferences.theme);

        // Immediately hydrate from IndexedDB for instant offline-first startup
        const localSessions = await db.sessions.where('user_id').equals(me.user.id).toArray();
        if (localSessions.length > 0 && !cancelled) {
          setSessions(localSessions.map((r) => r.data));
        }

        // Fetch server reference data & reconcile
        const [exs, routinesRes, workoutsRes] = await Promise.allSettled([
          apiRequest<Exercise[]>('/api/v1/exercises'),
          apiRequest<Routine[]>('/api/v1/routines'),
          apiRequest<WorkoutSession[]>('/api/v1/workouts?limit=200'),
        ]);

        if (exs.status === 'fulfilled' && !cancelled) {
          setExercises(exs.value);
          await db.exercises.bulkPut(
            exs.value.map((e) => ({
              key: scopedKey(me.user.id, e.id),
              user_id: me.user.id,
              id: e.id,
              data: e,
              updated_at: new Date().toISOString(),
            }))
          );
        }
        if (routinesRes.status === 'fulfilled' && !cancelled) {
          setRoutines(routinesRes.value);
        }
        if (workoutsRes.status === 'fulfilled' && !cancelled) {
          setSessions(workoutsRes.value);
          await db.sessions.bulkPut(
            workoutsRes.value.map((w) => ({
              key: scopedKey(me.user.id, w.id),
              user_id: me.user.id,
              id: w.id,
              data: w,
              updated_at: w.updated_at,
            }))
          );
        }

        runSyncCycle(me.user.id, (st, info) => setSyncState(st, info));
      } catch {
        if (!cancelled) {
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
          setAuthLoading(false);
        }
      }
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onOnline = () => {
      if (user) runSyncCycle(user.id, (st, info) => setSyncState(st, info));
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
