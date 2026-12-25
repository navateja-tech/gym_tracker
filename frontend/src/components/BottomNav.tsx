import { NavLink } from 'react-router-dom';
import { Clock, Dumbbell, TrendingUp } from 'lucide-react';

const NAV_ITEMS = [
  { to: '/', label: 'Routine', icon: Dumbbell },
  { to: '/progress', label: 'Progress', icon: TrendingUp },
  { to: '/history', label: 'History', icon: Clock },
];

export function BottomNav() {
  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-borderSubtle bg-bg/95 backdrop-blur-md safe-bottom"
    >
      <div className="mx-auto grid max-w-lg grid-cols-3">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex min-h-[60px] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                isActive ? 'text-accent' : 'text-textSecondary hover:text-textPrimary'
              }`
            }
          >
            <Icon className="h-5 w-5" strokeWidth={2.2} />
            <span>{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
