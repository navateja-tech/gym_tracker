import { AlertTriangle, CheckCircle2, CloudOff, RefreshCw } from 'lucide-react';
import { useAppStore } from '../stores/appStore';

export function SyncBadge({ onClick }: { onClick?: () => void }) {
  const { syncStatus, pendingCount } = useAppStore();

  const config = {
    synced: { icon: CheckCircle2, label: 'Synced', cls: 'text-accent bg-accent/10 border-accent/25' },
    syncing: { icon: RefreshCw, label: 'Syncing…', cls: 'text-textPrimary bg-elevated border-borderSubtle' },
    offline: { icon: CloudOff, label: pendingCount > 0 ? `Offline (${pendingCount})` : 'Offline', cls: 'text-textSecondary bg-elevated border-borderSubtle' },
    pending: { icon: RefreshCw, label: `${pendingCount} pending`, cls: 'text-amber-400 bg-amber-400/10 border-amber-400/25' },
    failed: { icon: AlertTriangle, label: 'Sync failed', cls: 'text-danger bg-danger/10 border-danger/25' },
    conflict: { icon: AlertTriangle, label: 'Conflict', cls: 'text-amber-400 bg-amber-400/10 border-amber-400/25' },
  }[syncStatus];

  const Icon = config.icon;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition ${config.cls}`}
    >
      <Icon className={`h-3.5 w-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
      <span>{config.label}</span>
    </button>
  );
}
