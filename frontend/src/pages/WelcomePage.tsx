import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

export const WELCOME_SEEN_KEY = 'gym_tracker_welcome_seen';

export function WelcomePage() {
  const navigate = useNavigate();

  const handleGetStarted = () => {
    try {
      sessionStorage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
      // ignore storage errors
    }
    navigate('/', { replace: true });
  };

  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-bg">
      {/* Aesthetic dark gym background (uses custom welcome-gym-bg.jpg if present, falls back to SVG) */}
      <img
        src="/welcome-gym-bg.jpg"
        alt=""
        aria-hidden="true"
        onError={(e) => {
          const img = e.currentTarget;
          if (!img.dataset.fallback) {
            img.dataset.fallback = '1';
            img.src = '/welcome-gym-bg.svg';
          }
        }}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center select-none"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-bg/25 via-bg/55 to-bg/95"
      />

      <div className="relative z-10 mx-auto flex min-h-[100dvh] max-w-lg flex-col justify-end px-5 safe-top safe-bottom-bar">
        <div className="pb-8 pt-16">
          <h1 className="text-[36px] font-bold leading-[1.12] tracking-tight text-textPrimary">
            Let&apos;s start your
            <br />
            gym workout
          </h1>
          <p className="mt-3.5 text-[15px] leading-relaxed text-textSecondary">
            Log sets, track progressive overload, and time your rest between sets—all with one hand.
          </p>
        </div>

        <button
          type="button"
          onClick={handleGetStarted}
          className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-accent text-[15px] font-bold text-bg shadow-lg transition-transform active:scale-[0.98]"
        >
          <span>Get Started</span>
          <ArrowRight className="h-4 w-4" strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );
}
