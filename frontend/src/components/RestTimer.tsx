import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Pause, Play, RotateCcw, X } from 'lucide-react';
import { useTimerStore } from '../stores/timerStore';
import { useAppStore } from '../stores/appStore';
import { formatDuration } from '../utils/format';

function playBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // ignore audio restrictions
  }
}

export function RestTimer() {
  const timer = useTimerStore();
  const prefs = useAppStore((s) => s.user?.preferences);
  const [remaining, setRemaining] = useState(() => timer.getRemainingSeconds());
  const finishedRef = useRef(false);

  useEffect(() => {
    const tick = () => {
      const rem = timer.getRemainingSeconds();
      setRemaining(rem);
      if (timer.isRunning && !timer.isPaused && rem === 0 && !finishedRef.current) {
        finishedRef.current = true;
        if (prefs?.timer_sound !== false) playBeep();
        if (prefs?.timer_vibration !== false && typeof navigator.vibrate === 'function') {
          navigator.vibrate([120, 60, 120]);
        }
      }
      if (rem > 0) finishedRef.current = false;
    };

    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [timer.isRunning, timer.isPaused, timer.endsAtMs, timer.remainingWhenPausedMs, prefs?.timer_sound, prefs?.timer_vibration]);

  if (!timer.isRunning && !timer.isExpanded) return null;

  const isComplete = timer.isRunning && !timer.isPaused && remaining === 0;
  const pct = timer.totalSeconds > 0 ? Math.min(1, Math.max(0, remaining / timer.totalSeconds)) : 0;
  const radius = 112;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - pct);

  return (
    <AnimatePresence>
      {timer.isExpanded && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex flex-col bg-bg px-5 safe-top safe-bottom-bar"
        >
          {/* Minimal Top Bar */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => timer.setExpanded(false)}
              aria-label="Minimize timer"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-textPrimary"
            >
              <ChevronDown className="h-5 w-5" />
            </button>
            <h2 className="text-[17px] font-bold text-textPrimary">Rest Timer</h2>
            <button
              type="button"
              onClick={() => timer.skip()}
              aria-label="Close timer"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-textPrimary"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Center Ring */}
          <div className="flex flex-1 flex-col items-center justify-center">
            <div className="relative flex h-[272px] w-[272px] items-center justify-center">
              <svg className="h-[272px] w-[272px] -rotate-90" viewBox="0 0 260 260">
                <circle cx="130" cy="130" r={radius} stroke="#2A303A" strokeWidth="6" fill="none" />
                <circle
                  cx="130"
                  cy="130"
                  r={radius}
                  stroke="#34D399"
                  strokeWidth="6"
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                />
              </svg>
              <div className="absolute flex flex-col items-center">
                <span className="tabular-nums text-[64px] font-bold leading-none tracking-tight text-textPrimary">
                  {formatDuration(remaining)}
                </span>
                <span className="mt-2 text-sm text-textSecondary">
                  {isComplete ? 'Complete' : timer.isPaused ? 'Paused' : 'Remaining'}
                </span>
              </div>
            </div>

            <div className="mt-8 text-center">
              <p className="text-xl font-bold text-textPrimary">{timer.exerciseName || 'Recovery'}</p>
              {timer.nextSetLabel && (
                <p className="mt-1 text-sm font-medium text-accent">{timer.nextSetLabel}</p>
              )}
              {timer.previousLabel && (
                <p className="mt-1 text-xs text-textSecondary">{timer.previousLabel}</p>
              )}
            </div>

            {/* Clean 3-Button Row */}
            <div className="mt-8 grid w-full max-w-sm grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => timer.adjust(-15)}
                className="flex min-h-[50px] items-center justify-center rounded-2xl border border-borderSubtle bg-surface text-sm font-semibold text-textPrimary hover:bg-elevated"
              >
                −15s
              </button>
              <button
                type="button"
                onClick={() => (timer.isPaused ? timer.resume() : timer.pause())}
                className="flex min-h-[50px] items-center justify-center gap-1.5 rounded-2xl border border-borderSubtle bg-surface text-sm font-semibold text-textPrimary hover:bg-elevated"
              >
                {timer.isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                {timer.isPaused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                onClick={() => timer.adjust(15)}
                className="flex min-h-[50px] items-center justify-center rounded-2xl border border-borderSubtle bg-surface text-sm font-semibold text-textPrimary hover:bg-elevated"
              >
                +15s
              </button>
            </div>

            <button
              type="button"
              onClick={() => timer.reset()}
              className="mt-5 inline-flex min-h-[36px] items-center gap-1.5 text-sm text-textSecondary hover:text-textPrimary"
            >
              <RotateCcw className="h-4 w-4" /> Reset
            </button>
          </div>

          {/* Primary Skip Rest Button */}
          <button
            type="button"
            onClick={() => timer.skip()}
            className="flex min-h-[54px] w-full items-center justify-center rounded-2xl bg-accent text-[15px] font-bold text-bg transition hover:brightness-105"
          >
            {isComplete ? 'Continue Workout' : 'Skip Rest'}
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
