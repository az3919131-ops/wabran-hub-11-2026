import { AlertTriangle, CheckCircle2, CircleHelp, ShieldAlert, XCircle } from 'lucide-react';
import { useLang } from '../../i18n';
import { APPROVAL, AVAILABILITY, DUTY, FRESHNESS, INSP_STATUS, LOC_SOURCE, MAINT_STATUS, OP_STATUS, READINESS_FLAG, TUV_STATUS, VERIFICATION } from '../../i18n/labels';
import type { CountdownBand, TuvInfo } from '../../lib/tuv';
import type { EquipmentView } from '../../lib/readiness';
import { Badge, type Tone } from '../ui/ui';

export const bandTone: Record<CountdownBand, Tone> = { green: 'green', yellow: 'yellow', orange: 'orange', red: 'red', darkred: 'darkred', gray: 'gray' };
export const bandColor: Record<CountdownBand, string> = { green: '#18A76B', yellow: '#EAB308', orange: '#F59E0B', red: '#E5484D', darkred: '#7F1D1D', gray: '#94A3B8' };

export function Countdown({ info }: { info: Pick<TuvInfo, 'days' | 'band'> }) {
  const { tr, num } = useLang();
  if (info.days === null) return <Badge tone="gray">{tr('لا يوجد تاريخ', 'No date')}</Badge>;
  const text = info.days < 0 ? tr(`منتهية منذ ${num(-info.days)} يوم`, `Expired ${num(-info.days)} d ago`) : info.days === 0 ? tr('تنتهي اليوم', 'Expires today') : tr(`${num(info.days)} يوم`, `${num(info.days)} d`);
  return <Badge tone={bandTone[info.band]}>{text}</Badge>;
}

export function TuvStatusBadge({ info }: { info: TuvInfo }) {
  const { lbl } = useLang();
  const tone: Tone = info.status === 'expired' ? 'darkred' : info.status === 'no_record' ? 'gray' : info.status === 'expiring_soon' ? bandTone[info.band] : 'green';
  return <Badge tone={tone}>{lbl(TUV_STATUS, info.status)}</Badge>;
}

export function VerificationBadge({ v }: { v: string }) {
  const { lbl } = useLang();
  const tone: Tone = v === 'verified_by_reviewer' ? 'green' : v === 'verification_failed' ? 'red' : v === 'verification_required' ? 'orange' : v === 'none' ? 'gray' : 'blue';
  return <Badge tone={tone}>{lbl(VERIFICATION, v)}</Badge>;
}

export function OpBadge({ status }: { status: string }) {
  const { lbl } = useLang();
  const tone: Tone = { working: 'teal', available: 'green', standby: 'blue', under_maintenance: 'orange', under_inspection: 'yellow', out_of_service: 'red', awaiting_tuv: 'orange', awaiting_documents: 'orange', unavailable: 'red', unknown: 'gray' }[status] as Tone;
  return <Badge tone={tone ?? 'gray'}>{lbl(OP_STATUS, status)}</Badge>;
}

export function AvailabilityBadge({ a }: { a: EquipmentView['availability'] }) {
  const { lbl } = useLang();
  const tone: Tone = { working: 'teal', ready: 'green', blocked: 'red', maintenance: 'orange', inspection: 'yellow', out_of_service: 'red', unknown: 'gray' }[a] as Tone;
  return <Badge tone={tone}>{lbl(AVAILABILITY, a)}</Badge>;
}

export function ReadinessBadge({ v }: { v: EquipmentView }) {
  const { tr } = useLang();
  const r = v.readiness;
  if (r.level === 'blocked') return <Badge tone="red"><XCircle className="h-3 w-3" />{v.openSafety.some((s) => s.severity === 'critical') ? 'Safety Hold' : tr('محجوبة عن التشغيل', 'Blocked')}</Badge>;
  if (r.level === 'attention') return <Badge tone="orange"><AlertTriangle className="h-3 w-3" />{tr('تحتاج مراجعة', 'Needs review')}</Badge>;
  return <Badge tone="green"><CheckCircle2 className="h-3 w-3" />{tr('لا موانع', 'No blockers')}</Badge>;
}

export function FreshnessBadge({ f }: { f: 'recent' | 'stale' | 'unknown' }) {
  const { lbl } = useLang();
  return <Badge tone={f === 'recent' ? 'green' : f === 'stale' ? 'orange' : 'gray'}>{lbl(FRESHNESS, f)}</Badge>;
}

export function MaintBadge({ s }: { s: string }) {
  const { lbl } = useLang();
  return <Badge tone={s === 'overdue' ? 'red' : s === 'in_progress' ? 'orange' : s === 'due_soon' ? 'yellow' : s === 'ok' || s === 'completed' ? 'green' : 'gray'}>{lbl(MAINT_STATUS, s)}</Badge>;
}

export function InspBadge({ s }: { s: string }) {
  const { lbl } = useLang();
  return <Badge tone={s === 'overdue' || s === 'failed' ? 'red' : s === 'due_soon' ? 'yellow' : s === 'ok' ? 'green' : 'gray'}>{lbl(INSP_STATUS, s)}</Badge>;
}

export const DutyBadge = ({ s }: { s: string }) => {
  const { lbl } = useLang();
  return <Badge tone={s === 'on_duty' || s === 'driving' || s === 'at_site' ? 'green' : s === 'awaiting_response' ? 'orange' : s === 'unavailable' ? 'red' : 'gray'}>{lbl(DUTY, s)}</Badge>;
};
export const ApprovalBadge = ({ s }: { s: string }) => {
  const { lbl } = useLang();
  return <Badge tone={s === 'approved' || s === 'completed' || s === 'driver_confirmed' ? 'green' : s === 'rejected' || s === 'driver_rejected' ? 'red' : 'orange'}>{lbl(APPROVAL, s)}</Badge>;
};
export const SourceText = ({ s }: { s: string }) => {
  const { lbl } = useLang();
  return <>{lbl(LOC_SOURCE, s)}</>;
};

/** Reasons that currently block / warn on an equipment, as a stacked alert list. */
export function ReadinessAlerts({ v }: { v: EquipmentView }) {
  const { lbl } = useLang();
  const flags = v.readiness.flags.filter((f) => f.severity !== 'info' || f.code === 'CERTIFICATE_NOT_ATTACHED');
  if (!flags.length) return null;
  return (
    <ul className="space-y-1.5">
      {flags.map((f) => (
        <li key={f.code} className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs font-bold ${f.severity === 'block' ? 'border-danger/30 bg-danger/5 text-danger' : f.severity === 'warn' ? 'border-warning/40 bg-warning/10 text-orange-800' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
          {f.severity === 'block' ? <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /> : f.severity === 'warn' ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> : <CircleHelp className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{lbl(READINESS_FLAG, f.code)}</span>
        </li>
      ))}
    </ul>
  );
}
