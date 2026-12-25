import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Pause, Play, X } from 'lucide-react';
import { useTimerStore } from '../stores/timerStore';
import { useAppStore } from '../stores/appStore';
import { formatDuration } from '../utils/format';

const PRESETS = [30, 60, 90, 120, 180];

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
    if (!timer.isRunning && !timer.isExpanded) return;

    const tick = () => {
      const rem = timer.getRemainingSeconds();
      setRemaining((prev) => (prev === rem ? prev : rem));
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
  }, [
    timer.isRunning,
    timer.isExpanded,
    timer.isPaused,
    timer.endsAtMs,
    timer.remainingWhenPausedMs,
    prefs?.timer_sound,
    prefs?.timer_vibration,
  ]);

  if (!timer.isRunning && !timer.isExpanded) return null;

  const isComplete = timer.isRunning && !timer.isPaused && remaining === 0;
  const pct = timer.totalSeconds > 0 ? Math.min(1, Math.max(0, remaining / timer.totalSeconds)) : 0;
  const radius = 118;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - pct);

  const displayTime = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;

  return (
    <AnimatePresence>
      {timer.isExpanded && (
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 18 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          className="fixed inset-0 z-50 flex flex-col bg-bg px-5 will-change-transform safe-top safe-bottom-bar"
        >
          {/* Minimal Top Bar */}
          <div className="relative flex items-center justify-center py-1">
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.18em] text-textSecondary">
              Rest Timer
            </h2>
            <button
              type="button"
              onClick={() => timer.skip()}
              aria-label="Close timer"
              className="absolute right-0 flex h-11 w-11 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textPrimary transition-transform active:scale-95"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Center Ring (GPU-friendly layered stroke, zero SVG filter lag on iOS) */}
          <div className="flex flex-1 flex-col items-center justify-center">
            <div className="relative flex h-[280px] w-[280px] items-center justify-center">
              <svg className="h-[280px] w-[280px] -rotate-90" viewBox="0 0 280 280">
                <circle cx="140" cy="140" r={radius} stroke="#1E293B" strokeWidth="9" fill="none" />
                <circle
                  cx="140"
                  cy="140"
                  r={radius}
                  stroke="#10B981"
                  strokeOpacity="0.18"
                  strokeWidth="16"
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  style={{ transition: 'stroke-dashoffset 250ms linear' }}
                />
                <circle
                  cx="140"
                  cy="140"
                  r={radius}
                  stroke="#10B981"
                  strokeWidth="8"
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  style={{ transition: 'stroke-dashoffset 250ms linear' }}
                />
              </svg>
              <div className="absolute flex flex-col items-center px-6 text-center">
                <span className="tabular-nums text-[58px] font-extrabold leading-none tracking-tight text-textPrimary">
                  {displayTime}
                </span>
                <p className="mt-3 max-w-[190px] text-[13px] leading-snug text-textSecondary">
                  {isComplete
                    ? 'Rest complete — ready'
                    : timer.nextSetLabel
                    ? `${timer.nextSetLabel}${timer.exerciseName ? ` · ${timer.exerciseName}` : ''}`
                    : timer.exerciseName || formatDuration(timer.totalSeconds)}
                </p>
              </div>
            </div>

            {/* Preset Pills */}
            <div className="mt-8 flex flex-wrap justify-center gap-2">
              {PRESETS.map((sec) => {
                const isSelected = timer.totalSeconds === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() =>
                      timer.start({
                        seconds: sec,
                        exerciseName: timer.exerciseName,
                        completedSetLabel: timer.completedSetLabel,
                        nextSetLabel: timer.nextSetLabel,
                        previousLabel: timer.previousLabel,
                        expand: true,
                      })
                    }
                    className={`min-h-[40px] rounded-full px-4 text-xs font-bold tabular-nums transition-transform active:scale-95 ${
                      isSelected
                        ? 'bg-accent text-bg'
                        : 'border border-borderSubtle bg-surface text-textSecondary'
                    }`}
                  >
                    {sec}s
                  </button>
                );
              })}
            </div>

            {/* -15s / Pause-Resume / +15s Controls */}
            <div className="mt-9 flex w-full max-w-xs items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => timer.adjust(-15)}
                className="flex min-h-[50px] flex-1 items-center justify-center rounded-full border border-borderSubtle bg-surface text-sm font-bold tabular-nums text-textPrimary transition-transform active:scale-95"
              >
                −15s
              </button>
              <button
                type="button"
                onClick={() => (timer.isPaused ? timer.resume() : timer.pause())}
                aria-label={timer.isPaused ? 'Resume timer' : 'Pause timer'}
                className="flex h-[74px] w-[74px] shrink-0 items-center justify-center rounded-full bg-accent text-bg transition-transform active:scale-95"
              >
                {timer.isPaused ? (
                  <Play className="h-8 w-8 fill-current pl-0.5" />
                ) : (
                  <Pause className="h-8 w-8 fill-current" />
                )}
              </button>
              <button
                type="button"
                onClick={() => timer.adjust(15)}
                className="flex min-h-[50px] flex-1 items-center justify-center rounded-full border border-borderSubtle bg-surface text-sm font-bold tabular-nums text-textPrimary transition-transform active:scale-95"
              >
                +15s
              </button>
            </div>
          </div>

          {/* Bottom Reset Link */}
          <button
            type="button"
            onClick={() => timer.reset()}
            className="mx-auto min-h-[44px] px-6 text-sm font-semibold text-textSecondary active:text-textPrimary"
          >
            Reset Timer
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
