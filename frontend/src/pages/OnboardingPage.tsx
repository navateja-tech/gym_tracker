import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarPlus, Loader2, Sparkles } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../stores/appStore';
import { Routine } from '../types';

export function OnboardingPage() {
  const navigate = useNavigate();
  const { setRoutines, routines, updatePreferencesLocal } = useAppStore();
  const [loading, setLoading] = useState<'predefined' | 'custom' | null>(null);
  const [error, setError] = useState('');

  const handleLoadPredefined = async () => {
    setLoading('predefined');
    setError('');
    try {
      const routine = await apiRequest<Routine>('/api/v1/routines/load-predefined', { method: 'POST' });
      const exists = routines.some((r) => r.id === routine.id);
      setRoutines(exists ? routines.map((r) => (r.id === routine.id ? routine : r)) : [routine, ...routines]);
      updatePreferencesLocal({ predefined_routine_loaded: true, onboarding_completed: true });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load routine.');
    } finally {
      setLoading(null);
    }
  };

  const handleCustomSplit = async () => {
    setLoading('custom');
    setError('');
    try {
      await apiRequest('/api/v1/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ onboarding_completed: true }),
      });
      updatePreferencesLocal({ onboarding_completed: true });
      navigate('/routine', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to continue.');
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="flex min-h-[100dvh] flex-col justify-center bg-bg px-5 pb-10 safe-top-lg safe-bottom">
      <div className="mx-auto w-full max-w-md space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-accent">Welcome</p>
          <h1 className="mt-1 text-2xl font-bold text-textPrimary">Set up your training split</h1>
          <p className="mt-2 text-sm text-textSecondary">
            Choose how you want to get started. You can edit every day, exercise, and target anytime.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            disabled={loading !== null}
            onClick={handleLoadPredefined}
            className="flex w-full items-start gap-4 rounded-card border border-accent/40 bg-surface p-5 text-left transition hover:bg-elevated"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
              {loading === 'predefined' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
            </div>
            <div className="flex-1">
              <h2 className="font-semibold text-textPrimary">Load My Predefined Workout Routine</h2>
              <p className="mt-1 text-xs leading-relaxed text-textSecondary">
                My 6-Day Gym Split (Mon/Fri Chest·Shoulders·Biceps, Tue/Sat Legs·Abs, Wed/Sun Back·Triceps·Forearms, Thu Rest).
              </p>
            </div>
            <ArrowRight className="mt-1 h-5 w-5 shrink-0 text-accent" />
          </button>

          <button
            type="button"
            disabled={loading !== null}
            onClick={handleCustomSplit}
            className="flex w-full items-start gap-4 rounded-card border border-borderSubtle bg-surface p-5 text-left transition hover:bg-elevated"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-elevated text-textPrimary">
              {loading === 'custom' ? <Loader2 className="h-5 w-5 animate-spin" /> : <CalendarPlus className="h-5 w-5" />}
            </div>
            <div className="flex-1">
              <h2 className="font-semibold text-textPrimary">Create a Custom Gym Split</h2>
              <p className="mt-1 text-xs leading-relaxed text-textSecondary">
                Start with a blank schedule and pick exercises from the 400+ exercise library.
              </p>
            </div>
            <ArrowRight className="mt-1 h-5 w-5 shrink-0 text-textSecondary" />
          </button>
        </div>
      </div>
    </div>
  );
}
