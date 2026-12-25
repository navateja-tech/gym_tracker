import { UnitSystem } from '../types';

const KG_TO_LB = 2.2046226218;

export function displayWeight(weightKg: number | null | undefined, unit: UnitSystem): string {
  if (weightKg === null || weightKg === undefined || Number.isNaN(weightKg)) return '—';
  const val = unit === 'lb' ? weightKg * KG_TO_LB : weightKg;
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
}

export function toKg(displayVal: number, unit: UnitSystem): number {
  const val = unit === 'lb' ? displayVal / KG_TO_LB : displayVal;
  return Math.round(val * 100) / 100;
}

export function fromKg(kg: number | null | undefined, unit: UnitSystem): number | null {
  if (kg === null || kg === undefined || Number.isNaN(kg)) return null;
  const val = unit === 'lb' ? kg * KG_TO_LB : kg;
  return Math.round(val * 10) / 10;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds < 0) return '0:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatDateShort(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00`);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getWeekdayIndex(d: Date = new Date()): number {
  // JS getDay(): 0=Sun..6=Sat -> convert to 0=Mon..6=Sun
  return (d.getDay() + 6) % 7;
}

export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
