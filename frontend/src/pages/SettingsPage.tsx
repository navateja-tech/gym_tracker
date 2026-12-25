import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Download, LogOut, RefreshCw, Upload } from 'lucide-react';
import { SyncBadge } from '../components/SyncBadge';
import { apiRequest } from '../services/api';
import { db, scopedKey } from '../services/db';
import { enqueueSyncOperation, runSyncCycle } from '../services/sync';
import { useAppStore } from '../stores/appStore';
import { ThemeMode, UnitSystem, WorkoutSession } from '../types';

export function SettingsPage() {
  const navigate = useNavigate();
  const {
    user,
    sessions,
    routines,
    conflicts,
    lastSyncAt,
    setSyncState,
    setTheme,
    updatePreferencesLocal,
    upsertSessionLocal,
    resetForLogout,
  } = useAppStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');

  if (!user) return null;
  const prefs = user.preferences;

  const updatePref = async (patch: Record<string, unknown>) => {
    updatePreferencesLocal(patch);
    try {
      await apiRequest('/api/v1/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    } catch {
      // keep local preference
    }
  };

  const handleSyncNow = async () => {
    setMessage('');
    const res = await runSyncCycle(user.id, (st, info) => setSyncState(st, info));
    setMessage(res.ok ? 'Synchronization completed.' : 'Sync could not complete while offline or unreachable.');
  };

  const handleResolveConflict = async (conflictId: string, resolution: 'keep_local' | 'keep_server') => {
    await apiRequest(`/api/v1/sync/conflicts/${conflictId}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ resolution }),
    });
    await runSyncCycle(user.id, (st, info) => setSyncState(st, info));
    setMessage(`Conflict resolved (${resolution.replace('_', ' ')}).`);
  };

  const handleExportJson = () => {
    const payload = {
      format: 'gym_tracker_backup_v2',
      exported_at: new Date().toISOString(),
      user_email: user.email,
      preferences: prefs,
      routines,
      workout_sessions: sessions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gym-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const rows = [['date', 'workout', 'exercise', 'set_number', 'set_type', 'weight_kg', 'reps', 'duration_seconds']];
    for (const s of sessions.filter((x) => x.status === 'completed')) {
      for (const we of s.exercises) {
        for (const st of we.sets.filter((x) => x.is_completed)) {
          rows.push([
            s.workout_date,
            `"${s.name.replace(/"/g, '""')}"`,
            `"${we.exercise_name_snapshot.replace(/"/g, '""')}"`,
            String(st.set_number),
            st.set_type,
            st.weight_kg !== null ? String(st.weight_kg) : '',
            st.reps !== null ? String(st.reps) : '',
            st.duration_seconds !== null ? String(st.duration_seconds) : '',
          ]);
        }
      }
    }
    const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gym-tracker-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list: WorkoutSession[] = Array.isArray(parsed.workout_sessions) ? parsed.workout_sessions : [];
      let count = 0;
      for (const s of list) {
        if (!s.id || !s.name) continue;
        await db.sessions.put({
          key: scopedKey(user.id, s.id),
          user_id: user.id,
          id: s.id,
          data: s,
          updated_at: s.updated_at || new Date().toISOString(),
        });
        await enqueueSyncOperation(user.id, 'workout_session', s.id, 'upsert', 0, s as unknown as Record<string, unknown>);
        upsertSessionLocal(s);
        count += 1;
      }
      setMessage(`Imported ${count} workout session(s). Syncing…`);
      if (navigator.onLine) runSyncCycle(user.id, (st, info) => setSyncState(st, info));
    } catch {
      setMessage('Invalid backup JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // allow local logout even if offline
    }
    try {
      localStorage.removeItem('gym_tracker_cached_user_v2');
    } catch {
      // ignore
    }
    resetForLogout();
    navigate('/auth', { replace: true });
  };

  return (
    <div className="mx-auto max-w-lg px-4 pb-28 safe-top">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate('/')}
          aria-label="Back to Home"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textPrimary"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-2xl font-bold text-textPrimary">Settings</h1>
      </div>

      {message && (
        <div className="mt-4 rounded-xl border border-accent/40 bg-accent/10 px-3.5 py-2.5 text-xs font-medium text-accent">
          {message}
        </div>
      )}

      {/* Account */}
      <section className="mt-5 rounded-card border border-borderSubtle bg-surface p-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-textSecondary">Account</h2>
        <p className="mt-2 text-sm font-semibold text-textPrimary">{user.full_name || 'Athlete'}</p>
        <p className="text-xs text-textSecondary">{user.email}</p>
        <button
          type="button"
          onClick={handleLogout}
          className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-danger/30 bg-danger/10 text-sm font-medium text-danger"
        >
          <LogOut className="h-4 w-4" /> Log Out
        </button>
      </section>

      {/* Workout Preferences */}
      <section className="mt-4 space-y-3 rounded-card border border-borderSubtle bg-surface p-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-textSecondary">Workout Preferences</h2>

        <div className="flex items-center justify-between">
          <span className="text-sm text-textPrimary">Units</span>
          <div className="flex gap-1.5">
            {(['kg', 'lb'] as UnitSystem[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => updatePref({ unit_system: u })}
                className={`min-h-[36px] rounded-lg border px-3.5 text-xs font-semibold uppercase ${
                  prefs.unit_system === u
                    ? 'border-accent bg-accent/15 text-accent'
                    : 'border-borderSubtle bg-elevated text-textSecondary'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-sm text-textPrimary">Default Rest (sec)</span>
          <input
            type="number"
            inputMode="numeric"
            defaultValue={prefs.default_rest_seconds}
            onBlur={(e) => updatePref({ default_rest_seconds: Math.max(15, Number(e.target.value) || 90) })}
            className="h-10 w-24 rounded-lg border border-borderSubtle bg-elevated px-2 text-center tabular-nums text-sm text-textPrimary"
          />
        </div>

        <label className="flex min-h-[40px] items-center justify-between text-sm text-textPrimary">
          <span>Auto-start rest timer</span>
          <input
            type="checkbox"
            checked={prefs.auto_start_timer}
            onChange={(e) => updatePref({ auto_start_timer: e.target.checked })}
            className="h-4 w-4 accent-accent"
          />
        </label>

        <label className="flex min-h-[40px] items-center justify-between text-sm text-textPrimary">
          <span>Auto-prefill previous sets</span>
          <input
            type="checkbox"
            checked={prefs.auto_prefill_previous}
            onChange={(e) => updatePref({ auto_prefill_previous: e.target.checked })}
            className="h-4 w-4 accent-accent"
          />
        </label>

        <label className="flex min-h-[40px] items-center justify-between text-sm text-textPrimary">
          <span>Timer sound</span>
          <input
            type="checkbox"
            checked={prefs.timer_sound}
            onChange={(e) => updatePref({ timer_sound: e.target.checked })}
            className="h-4 w-4 accent-accent"
          />
        </label>
      </section>

      {/* Appearance */}
      <section className="mt-4 rounded-card border border-borderSubtle bg-surface p-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-textSecondary">Appearance</h2>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {(['dark', 'light', 'system'] as ThemeMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => {
                setTheme(mode);
                updatePref({ theme: mode });
              }}
              className={`min-h-[40px] rounded-xl border text-xs font-semibold capitalize ${
                prefs.theme === mode
                  ? 'border-accent bg-accent/15 text-accent'
                  : 'border-borderSubtle bg-elevated text-textSecondary'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </section>

      {/* Cloud Sync & Backups */}
      <section className="mt-4 space-y-3 rounded-card border border-borderSubtle bg-surface p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-textSecondary">Data & Sync</h2>
          <SyncBadge onClick={handleSyncNow} />
        </div>
        {lastSyncAt && (
          <p className="text-xs text-textSecondary">
            Last sync: {new Date(lastSyncAt).toLocaleString()}
          </p>
        )}

        <button
          type="button"
          onClick={handleSyncNow}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-accent/15 text-sm font-semibold text-accent"
        >
          <RefreshCw className="h-4 w-4" /> Sync Now
        </button>

        {conflicts.length > 0 && (
          <div className="space-y-2 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3">
            <p className="text-xs font-semibold text-amber-400">
              {conflicts.length} Sync Conflict(s) Detected
            </p>
            {conflicts.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-textSecondary">{c.entity_type}</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleResolveConflict(c.id, 'keep_local')}
                    className="rounded bg-accent px-2.5 py-1 font-medium text-bg"
                  >
                    Keep Local
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResolveConflict(c.id, 'keep_server')}
                    className="rounded border border-borderSubtle bg-elevated px-2.5 py-1 text-textPrimary"
                  >
                    Keep Cloud
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={handleExportJson}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-borderSubtle bg-elevated text-xs font-medium text-textPrimary"
          >
            <Download className="h-3.5 w-3.5" /> JSON Backup
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-borderSubtle bg-elevated text-xs font-medium text-textPrimary"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-borderSubtle bg-elevated text-xs font-medium text-textPrimary"
        >
          <Upload className="h-3.5 w-3.5" /> Restore JSON Backup
        </button>
        <input ref={fileInputRef} type="file" accept="application/json" onChange={handleImportJson} className="hidden" />
      </section>

      <p className="mt-6 text-center text-xs text-textSecondary">Gym Tracker v2.0.0 • Installable PWA</p>
    </div>
  );
}
