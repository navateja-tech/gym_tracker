import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Minus, Pause, Play, Plus, RotateCcw, SkipForward, Timer, X } from 'lucide-react';
import { useTimerStore } from '../stores/timerStore';
import { useAppStore } from '../stores/appStore';
import { formatDuration } from '../utils/format';

const PRESETS = [30, 45, 60, 90, 120, 150, 180];

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
        timer.skip();
      }
      if (rem > 0) finishedRef.current = false;
    };

    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [timer.isRunning, timer.isPaused, timer.endsAtMs, timer.remainingWhenPausedMs, prefs?.timer_sound, prefs?.timer_vibration]);

  if (!timer.isRunning && !timer.isExpanded) return null;

  const pct = timer.totalSeconds > 0 ? Math.min(1, Math.max(0, remaining / timer.totalSeconds)) : 0;
  const radius = 104;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - pct);

  return (
    <>
      {timer.isRunning && !timer.isExpanded && (
        <button
          type="button"
          onClick={() => timer.setExpanded(true)}
          className="fixed left-1/2 z-40 flex min-h-[44px] w-[calc(100%-24px)] max-w-md -translate-x-1/2 items-center justify-between rounded-full border border-accent/40 bg-elevated/95 px-4 shadow-lg backdrop-blur-md safe-top-offset"
        >
          <div className="flex items-center gap-2.5">
            <Timer className="h-4 w-4 text-accent" />
            <span className="text-sm font-medium text-textPrimary truncate max-w-[140px]">
              {timer.exerciseName || 'Rest Timer'}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="tabular-nums text-base font-bold text-accent">{formatDuration(remaining)}</span>
            <span className="text-xs text-textSecondary">{timer.isPaused ? 'Paused' : 'Tap'}</span>
          </div>
        </button>
      )}

      <AnimatePresence>
        {timer.isExpanded && (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex flex-col bg-bg px-5 pb-8 safe-top safe-bottom-bar"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-wider text-textSecondary">Rest Timer</p>
                <h2 className="text-lg font-semibold text-textPrimary">{timer.exerciseName || 'Recovery'}</h2>
              </div>
              <button
                type="button"
                onClick={() => timer.setExpanded(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textPrimary"
                aria-label="Minimize timer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {(timer.completedSetLabel || timer.nextSetLabel) && (
              <div className="mt-4 flex items-center justify-between rounded-card border border-borderSubtle bg-surface px-4 py-3 text-sm">
                <span className="text-textSecondary">{timer.completedSetLabel || 'Set done'}</span>
                <span className="font-medium text-accent">{timer.nextSetLabel || 'Next set ready'}</span>
              </div>
            )}

            <div className="flex flex-1 flex-col items-center justify-center">
              <div className="relative flex h-64 w-64 items-center justify-center">
                <svg className="h-64 w-64 -rotate-90" viewBox="0 0 240 240">
                  <circle cx="120" cy="120" r={radius} stroke="#2A303A" strokeWidth="10" fill="none" />
                  <circle
                    cx="120"
                    cy="120"
                    r={radius}
                    stroke="#34D399"
                    strokeWidth="10"
                    strokeLinecap="round"
                    fill="none"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                  />
                </svg>
                <div className="absolute flex flex-col items-center">
                  <span className="tabular-nums text-6xl font-bold tracking-tight text-textPrimary">
                    {formatDuration(remaining)}
                  </span>
                  <span className="mt-1 text-xs uppercase tracking-widest text-textSecondary">
                    {timer.isPaused ? 'Paused' : 'Remaining'}
                  </span>
                </div>
              </div>

              <div className="mt-6 flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => timer.adjust(-15)}
                  className="flex min-h-[48px] items-center gap-1 rounded-full border border-borderSubtle bg-surface px-4 text-sm font-semibold text-textPrimary"
                >
                  <Minus className="h-4 w-4" /> 15s
                </button>
                <button
                  type="button"
                  onClick={() => (timer.isPaused ? timer.resume() : timer.pause())}
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-bg font-bold"
                  aria-label={timer.isPaused ? 'Resume timer' : 'Pause timer'}
                >
                  {timer.isPaused ? <Play className="h-7 w-7 fill-current" /> : <Pause className="h-7 w-7 fill-current" />}
                </button>
                <button
                  type="button"
                  onClick={() => timer.adjust(15)}
                  className="flex min-h-[48px] items-center gap-1 rounded-full border border-borderSubtle bg-surface px-4 text-sm font-semibold text-textPrimary"
                >
                  <Plus className="h-4 w-4" /> 15s
                </button>
              </div>

              <div className="mt-6 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => timer.reset()}
                  className="flex min-h-[44px] items-center gap-2 rounded-full border border-borderSubtle bg-surface px-4 text-sm text-textPrimary"
                >
                  <RotateCcw className="h-4 w-4" /> Reset
                </button>
                <button
                  type="button"
                  onClick={() => timer.skip()}
                  className="flex min-h-[44px] items-center gap-2 rounded-full border border-borderSubtle bg-elevated px-5 text-sm font-medium text-textPrimary"
                >
                  <SkipForward className="h-4 w-4" /> Skip Rest
                </button>
              </div>

              <div className="mt-7 flex flex-wrap justify-center gap-2">
                {PRESETS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() =>
                      timer.start({
                        seconds: sec,
                        exerciseName: timer.exerciseName,
                        completedSetLabel: timer.completedSetLabel,
                        nextSetLabel: timer.nextSetLabel,
                        expand: true,
                      })
                    }
                    className={`min-h-[38px] rounded-full border px-3.5 text-xs font-medium transition ${
                      timer.totalSeconds === sec
                        ? 'border-accent bg-accent/15 text-accent'
                        : 'border-borderSubtle bg-surface text-textSecondary'
                    }`}
                  >
                    {sec >= 60 ? `${sec / 60}m` : `${sec}s`}
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
