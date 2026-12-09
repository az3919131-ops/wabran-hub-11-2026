import type { ComponentType, ReactNode } from 'react';
import { cn } from '../ui/ui';

const ring: Record<string, string> = {
  navy: 'border-s-navy', green: 'border-s-success', teal: 'border-s-teal', orange: 'border-s-warning', red: 'border-s-danger', darkred: 'border-s-red-900', gray: 'border-s-slate-400', blue: 'border-s-brand', yellow: 'border-s-yellow-500',
};
const iconTone: Record<string, string> = {
  navy: 'bg-navy/10 text-navy', green: 'bg-success/10 text-success', teal: 'bg-teal/10 text-teal', orange: 'bg-warning/15 text-orange-600', red: 'bg-danger/10 text-danger', darkred: 'bg-red-900/10 text-red-900', gray: 'bg-slate-100 text-slate-500', blue: 'bg-brand/10 text-brand', yellow: 'bg-yellow-100 text-yellow-700',
};

export function KpiCard({ label, value, hint, tone = 'navy', icon: Icon, onClick, active }: { label: string; value: ReactNode; hint?: ReactNode; tone?: keyof typeof ring; icon?: ComponentType<{ className?: string }>; onClick?: () => void; active?: boolean }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      {...(onClick ? { onClick, type: 'button' as const } : {})}
      className={cn('card flex w-full items-center gap-3 border-s-4 p-3 text-start', ring[tone], onClick && 'transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-teal', active && 'ring-2 ring-teal')}
    >
      {Icon && <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-lg', iconTone[tone])}><Icon className="h-5 w-5" /></span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-bold text-slate-500">{label}</span>
        <span className="num block text-2xl font-extrabold leading-tight text-navy">{value}</span>
        {hint && <span className="block truncate text-[10px] text-slate-400">{hint}</span>}
      </span>
    </Tag>
  );
}
