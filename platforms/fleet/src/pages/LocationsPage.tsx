import { MapPinOff } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import MapView, { type MapMarker } from '../components/shared/MapView';
import { FilterBar } from '../components/shared/FilterBar';
import { FreshnessBadge, OpBadge, SourceText } from '../components/shared/badges';
import { Badge, Card, CardHeader, Empty, Notice, PageTitle } from '../components/ui/ui';
import { DataTable, type Col } from '../components/shared/DataTable';
import { useLang } from '../i18n';
import type { EquipmentView } from '../lib/readiness';
import { useApp } from '../store/AppProvider';
import { useFilters } from '../store/FilterContext';

const COLOR = { recent: '#18A76B', stale: '#F59E0B', unknown: '#94A3B8' } as const;

export default function LocationsPage() {
  const { tr, dateTime, ago, num } = useLang();
  const { can } = useApp();
  const { filtered } = useFilters();
  const withLoc = useMemo(() => filtered.filter((v) => v.location.loc), [filtered]);
  const noLoc = useMemo(() => filtered.filter((v) => !v.location.loc), [filtered]);

  const markers: MapMarker[] = withLoc.map((v) => {
    const l = v.location.loc!;
    return {
      id: v.e.id,
      lat: l.latitude,
      lng: l.longitude,
      color: COLOR[v.location.freshness],
      label: v.e.np_number,
      popup: (
        <div className="min-w-[200px] text-xs leading-relaxed" dir="auto">
          <div className="text-sm font-extrabold">{v.e.np_number} — {v.e.equipment_type}</div>
          <div>{tr('السائق', 'Driver')}: {v.driver?.full_name ?? '—'}</div>
          <div>{tr('المشروع', 'Project')}: {v.project?.name ?? '—'}</div>
          <div>{tr('آخر موقع مُبلَّغ', 'Last reported')}: {dateTime(l.reported_at)} ({ago(l.reported_at)})</div>
          <div>{tr('المصدر', 'Source')}: <SourceText s={l.source} /></div>
          <div className="mt-1 flex gap-1"><FreshnessBadge f={v.location.freshness} /><OpBadge status={v.e.operational_status} /></div>
          <Link className="mt-1 inline-block font-bold text-brand underline" to={`/equipment/${v.e.id}`}>{tr('فتح ملف المعدة', 'Open profile')}</Link>
        </div>
      ),
    };
  });

  const cols: Col<EquipmentView>[] = [
    { key: 'np', header: 'NP#', value: (v) => v.e.np_number, render: (v) => <Link to={`/equipment/${v.e.id}`} className="num font-bold text-brand">{v.e.np_number}</Link> },
    { key: 'type', header: tr('النوع', 'Type'), value: (v) => v.e.equipment_type },
    { key: 'driver', header: tr('السائق', 'Driver'), value: (v) => v.driver?.full_name ?? '' },
    { key: 'proj', header: tr('المشروع', 'Project'), value: (v) => v.project?.name ?? '', hideOnMobile: true },
    { key: 'op', header: tr('الحالة', 'Status'), value: (v) => v.e.operational_status, render: (v) => <OpBadge status={v.e.operational_status} /> },
    { key: 'fresh', header: tr('حداثة الموقع', 'Freshness'), value: (v) => v.location.freshness, render: (v) => <FreshnessBadge f={v.location.freshness} /> },
    { key: 'ts', header: tr('وقت الموقع', 'Timestamp'), value: (v) => v.location.loc?.reported_at ?? '', render: (v) => (v.location.loc ? dateTime(v.location.loc.reported_at) : '—'), hideOnMobile: true },
    { key: 'src', header: tr('المصدر', 'Source'), value: (v) => v.location.loc?.source ?? '', render: (v) => (v.location.loc ? <SourceText s={v.location.loc.source} /> : '—'), hideOnMobile: true },
  ];

  return (
    <div>
      <PageTitle title="LIVE EQUIPMENT LOCATION MAP" subtitle={tr('آخر موقع مُبلَّغ عنه لكل معدة — لا تُخترع مواقع ولا يُعرض موقع قديم كمباشر', 'Last reported position per equipment — no invented positions, and stale positions are never shown as live')} />
      {!can('view_locations') ? <Notice tone="red">{tr('لا تملك صلاحية عرض المواقع', 'You do not have permission to view locations')}</Notice> : (
        <>
          <Notice className="mb-3" title={tr('الموقع المُبلَّغ ≠ التتبع المباشر', 'Reported location ≠ live tracking')}>
            {tr('المصادر: واتساب السائق (رسالة موقع منفردة بموافقة)، تسجيل من تطبيق السائق، تحديث يدوي، جهاز GPS أو مزود تتبع معتمد عند توفره. واتساب Business API لا يوفر Live Location مستمراً.', 'Sources: driver WhatsApp (single shared-location message, with consent), driver web check-in, manual update, GPS device or approved fleet API when available. WhatsApp Business API does not provide continuous live location.')}
          </Notice>
          <FilterBar compact show={['equipment', 'operational', 'driver', 'location']} />
          <div className="mb-3 flex flex-wrap gap-2 text-xs">
            <Badge tone="green">● {tr('محدَّث حديثاً', 'Updated recently')}: {num(withLoc.filter((v) => v.location.freshness === 'recent').length)}</Badge>
            <Badge tone="orange">● {tr('موقع قديم', 'Stale')}: {num(withLoc.filter((v) => v.location.freshness === 'stale').length)}</Badge>
            <Badge tone="gray">● {tr('الموقع غير معروف', 'Unknown')}: {num(noLoc.length)}</Badge>
          </div>
          <Card>
            <div className="p-3">
              {withLoc.length === 0 && <div className="mb-3"><Empty icon={<MapPinOff className="h-8 w-8" />} title={tr('لا توجد مواقع مُبلَّغ عنها بعد', 'No reported locations yet')} hint={tr('اطلب الموقع من السائق عبر WhatsApp، أو سجّل الموقع يدوياً من ملف المعدة. لن تُعرض مواقع افتراضية.', 'Request it from the driver via WhatsApp or record it manually from the equipment profile. No placeholder positions are shown.')} /></div>}
              <MapView markers={markers} height={460} />
            </div>
          </Card>
          <Card className="mt-4">
            <CardHeader title={tr('جدول المواقع', 'Location table')} />
            <DataTable columns={cols} rows={filtered} rowKey={(v) => v.e.id} exportName="equipment-locations" title={tr('آخر المواقع المُبلَّغ عنها', 'Last reported locations')} />
          </Card>
        </>
      )}
    </div>
  );
}
