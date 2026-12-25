import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dumbbell, Loader2 } from 'lucide-react';
import { apiRequest, ApiError } from '../services/api';
import { useAppStore } from '../stores/appStore';
import { UserProfile } from '../types';

export function AuthPage() {
  const navigate = useNavigate();
  const { setAuth, registrationEnabled, emailResetEnabled } = useAppStore();
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);

    try {
      if (mode === 'forgot') {
        const res = await apiRequest<{ message: string }>('/api/v1/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setInfo(res.message);
        return;
      }

      const path = mode === 'login' ? '/api/v1/auth/login' : '/api/v1/auth/register';
      const payload =
        mode === 'login'
          ? { email, password, remember_me: rememberMe }
          : {
              email,
              password,
              full_name: fullName,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
              remember_me: rememberMe,
            };

      const res = await apiRequest<{
        user: UserProfile;
        registration_enabled: boolean;
        email_reset_enabled: boolean;
      }>(path, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setAuth({
        user: res.user,
        registrationEnabled: res.registration_enabled,
        emailResetEnabled: res.email_reset_enabled,
      });

      if (!res.user.preferences?.onboarding_completed) {
        navigate('/onboarding', { replace: true });
      } else {
        navigate('/', { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach server. Please check your connection and backend configuration.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] flex-col justify-center bg-bg px-5 pb-10 safe-top-lg safe-bottom">
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-borderSubtle bg-surface text-accent">
            <Dumbbell className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-textPrimary">Gym Tracker</h1>
          <p className="mt-1 text-sm text-textSecondary">
            {mode === 'login'
              ? 'Sign in to sync your workouts'
              : mode === 'register'
              ? 'Create your personal account'
              : 'Reset your password'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 rounded-card border border-borderSubtle bg-surface p-5">
          {error && (
            <div className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-danger">
              {error}
            </div>
          )}
          {info && (
            <div className="rounded-xl border border-accent/40 bg-accent/10 px-3 py-2.5 text-sm text-accent">
              {info}
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-textSecondary">Name</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your name"
                className="min-h-[46px] w-full rounded-xl border border-borderSubtle bg-elevated px-3.5 text-textPrimary outline-none focus:border-accent"
              />
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-textSecondary">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
              className="min-h-[46px] w-full rounded-xl border border-borderSubtle bg-elevated px-3.5 text-textPrimary outline-none focus:border-accent"
            />
          </div>

          {mode !== 'forgot' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-textSecondary">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'At least 8 characters' : '••••••••'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={mode === 'register' ? 8 : 1}
                required
                className="min-h-[46px] w-full rounded-xl border border-borderSubtle bg-elevated px-3.5 text-textPrimary outline-none focus:border-accent"
              />
            </div>
          )}

          {mode !== 'forgot' && (
            <label className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-sm text-textSecondary">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded border-borderSubtle accent-accent"
              />
              Remember login on this device
            </label>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-accent font-semibold text-bg transition hover:brightness-105 disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === 'login' ? 'Sign In' : mode === 'register' ? 'Create Account' : 'Send Reset Link'}
          </button>

          <div className="flex flex-col items-center gap-2 pt-2 text-xs text-textSecondary">
            {mode === 'login' && (
              <>
                {registrationEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError('');
                    }}
                    className="min-h-[36px] text-accent hover:underline"
                  >
                    Need an account? Register
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setError('');
                  }}
                  className="min-h-[32px] hover:text-textPrimary"
                >
                  {emailResetEnabled ? 'Forgot password?' : 'Forgot password? (email setup required)'}
                </button>
              </>
            )}
            {mode !== 'login' && (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className="min-h-[36px] text-accent hover:underline"
              >
                Back to sign in
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
