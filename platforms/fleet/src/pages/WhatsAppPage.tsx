import { Check, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DataTable, type Col } from '../components/shared/DataTable';
import { WhatsAppSend } from '../components/shared/dialogs';
import { ApprovalBadge } from '../components/shared/badges';
import { Badge, Button, Card, CardHeader, Field, Input, Notice, PageTitle, Select, Tabs, Textarea, useToast } from '../components/ui/ui';
import type { PendingApproval, WhatsappMessage } from '../data/types';
import { useLang } from '../i18n';
import { DELIVERY, OP_STATUS, READINESS_FLAG } from '../i18n/labels';
import { api } from '../lib/api';
import { useApp } from '../store/AppProvider';

type Tab = 'messages' | 'approvals' | 'send' | 'setup';
interface Health { whatsapp: { configured: boolean; webhook_verify_token: boolean; app_secret: boolean; access_token: boolean; phone_number_id: boolean; last_inbound_at?: string | null }; }

export default function WhatsAppPage() {
  const { tr, lbl, dateTime } = useLang();
  const { db, can, decideApproval } = useApp();
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>('messages');
  const [health, setHealth] = useState<Health | null>(null);
  const [healthErr, setHealthErr] = useState<string | null>(null);
  const [driverId, setDriverId] = useState('');
  const [eqId, setEqId] = useState('');
  const [note, setNote] = useState<Record<string, string>>({});
  const [evid, setEvid] = useState<Record<string, string>>({});

  useEffect(() => {
    void api<Health>('health').then((r) => (r.ok ? setHealth(r.data!) : setHealthErr(r.error ?? `HTTP ${r.status}`)));
  }, []);

  const driverName = (id?: string | null) => db.drivers.find((d) => d.id === id)?.full_name ?? '—';
  const np = (id?: string | null) => db.equipment.find((e) => e.id === id)?.np_number ?? '—';
  const msgs = useMemo(() => [...db.whatsapp_messages].sort((a, b) => b.sent_at.localeCompare(a.sent_at)), [db.whatsapp_messages]);
  const approvals = useMemo(() => [...db.pending_approvals].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '')), [db.pending_approvals]);
  const pending = approvals.filter((a) => a.status === 'requires_supervisor_review' || a.status === 'driver_confirmed' || a.status === 'pending_driver_response');

  const cols: Col<WhatsappMessage>[] = [
    { key: 'id', header: 'Message ID', value: (m) => m.wa_message_id ?? m.id, render: (m) => <span className="ltr text-[11px]">{(m.wa_message_id ?? m.id).slice(-14)}</span>, hideOnMobile: true },
    { key: 'dir', header: tr('الاتجاه', 'Direction'), value: (m) => m.direction, render: (m) => <Badge tone={m.direction === 'outbound' ? 'blue' : 'teal'}>{m.direction === 'outbound' ? '↑ ' + tr('صادر', 'Out') : '↓ ' + tr('وارد', 'In')}</Badge> },
    { key: 'drv', header: tr('السائق', 'Driver'), value: (m) => driverName(m.driver_id) },
    { key: 'eq', header: 'NP#', value: (m) => np(m.equipment_id), render: (m) => (m.equipment_id ? <Link to={`/equipment/${m.equipment_id}`} className="num text-brand">{np(m.equipment_id)}</Link> : '—') },
    { key: 'type', header: tr('النوع', 'Type'), value: (m) => m.purpose ?? m.message_type },
    { key: 'sent', header: tr('وقت الإرسال', 'Sent'), value: (m) => m.sent_at, render: (m) => dateTime(m.sent_at) },
    { key: 'del', header: tr('التسليم', 'Delivery'), value: (m) => m.delivery_status, render: (m) => <Badge tone={m.delivery_status === 'failed' ? 'red' : m.delivery_status === 'read' || m.delivery_status === 'delivered' ? 'green' : 'gray'} title={m.error ?? ''}>{lbl(DELIVERY, m.delivery_status)}</Badge> },
    { key: 'resp', header: tr('الرد', 'Response'), value: (m) => m.response ?? m.body ?? '', render: (m) => <span className="line-clamp-2 max-w-xs text-xs">{m.direction === 'inbound' ? (m.body ?? '—') : (m.response ?? '—')}</span> },
    { key: 'rt', header: tr('وقت الرد', 'Response time'), value: (m) => m.response_at ?? '', render: (m) => (m.response_at ? dateTime(m.response_at) : '—'), hideOnMobile: true },
    { key: 'act', header: tr('الإجراء المرتبط', 'Linked action'), value: (m) => m.linked_action, hideOnMobile: true },
  ];

  const decide = async (a: PendingApproval, ok: boolean) => {
    try {
      const r = await decideApproval(a.id, ok, note[a.id], evid[a.id]);
      if (!r.ok && 'needsReason' in r) toast(tr('اكتب سبب القرار والدليل (تجاوز مانع مثل TUV منتهٍ)', 'Enter the decision reason and the evidence (overrides a block such as expired TUV)'), 'error');
      else if (!r.ok && 'blocked' in r) toast(tr('ممنوع: ', 'Blocked: ') + r.blocked.map((c) => lbl(READINESS_FLAG, c)).join('، '), 'error');
      else toast(ok ? tr('تم الاعتماد', 'Approved') : tr('تم الرفض', 'Rejected'));
    } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
  };

  const webhookUrl = `${location.origin}/api/whatsapp-webhook`;
  return (
    <div>
      <PageTitle title={tr('تحديثات WhatsApp', 'WhatsApp Updates')} subtitle={tr('WhatsApp Business Cloud API الرسمي فقط — لا أتمتة لواتساب ويب ولا جلسات شخصية', 'Official WhatsApp Business Cloud API only — no WhatsApp Web automation or personal sessions')} />
      <Notice tone="yellow" className="mb-3" title={tr('حدود المنصة', 'Platform limits')}>{tr('الموقع يصل كرسالة منفردة (ليس Live Location مستمراً). الرسائل التي يبدؤها النشاط التجاري خارج نافذة 24 ساعة تتطلب قوالب معتمدة من Meta. التحديثات الحساسة (جاهزية بعد فحص منتهٍ) لا تعتمد على رد السائق وحده.', 'A location arrives as a single message (not continuous live location). Business-initiated messages outside the 24h window need Meta-approved templates. Sensitive updates (readiness after an expired inspection) never rely on the driver alone.')}</Notice>
      <Tabs<Tab> value={tab} onChange={setTab} items={[{ id: 'messages', label: tr('سجل الرسائل', 'Message history'), count: msgs.length }, { id: 'approvals', label: tr('الاعتمادات', 'Approvals'), count: pending.length }, { id: 'send', label: tr('إرسال', 'Send') }, { id: 'setup', label: tr('الإعداد والحالة', 'Setup & status') }]} />
      <div className="mt-3">
        {tab === 'messages' && <Card><DataTable columns={cols} rows={msgs} rowKey={(m) => m.id} exportName="whatsapp-messages" title={tr('سجل رسائل WhatsApp', 'WhatsApp message history')} /></Card>}

        {tab === 'approvals' && (
          <Card>
            <CardHeader title={tr('سير الاعتماد', 'Approval workflow')} subtitle={tr('بانتظار رد السائق ← أكد/رفض السائق ← يتطلب مراجعة المشرف ← معتمد ← مكتمل', 'Pending driver response → confirmed/rejected → requires supervisor review → approved → completed')} />
            <div className="divide-y divide-slate-100">
              {approvals.map((a) => (
                <div key={a.id} className="space-y-2 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <ApprovalBadge s={a.status} />
                    <span className="font-bold">{a.type}</span>
                    {a.equipment_id && <Link to={`/equipment/${a.equipment_id}`} className="num font-bold text-brand">{np(a.equipment_id)}</Link>}
                    {'to' in a.payload && <span>→ {lbl(OP_STATUS, String((a.payload as { to: string }).to))}</span>}
                    <span className="text-xs text-slate-500">{a.requested_by} · {a.source}</span>
                    <span className="ms-auto text-xs text-slate-400">{a.created_at ? dateTime(a.created_at) : ''}</span>
                  </div>
                  {Array.isArray((a.payload as { reasons?: string[] }).reasons) && <div className="text-xs text-orange-700">{(a.payload as { reasons: string[] }).reasons.map((c) => lbl(READINESS_FLAG, c)).join(' · ')}</div>}
                  {(a.status === 'requires_supervisor_review' || a.status === 'driver_confirmed') && can('approve') && (
                    <div className="flex flex-wrap gap-2">
                      <Input className="min-w-48 flex-1" placeholder={tr('ملاحظة / مرجع القرار', 'Decision note / reference')} value={note[a.id] ?? ''} onChange={(e) => setNote({ ...note, [a.id]: e.target.value })} />
                      <Input className="min-w-48 flex-1" placeholder={tr('الدليل (مرجع / مستند)', 'Evidence (reference / document)')} value={evid[a.id] ?? ''} onChange={(e) => setEvid({ ...evid, [a.id]: e.target.value })} />
                      <Button size="sm" variant="success" onClick={() => void decide(a, true)}><Check className="h-4 w-4" />{tr('اعتماد', 'Approve')}</Button>
                      <Button size="sm" variant="danger" onClick={() => void decide(a, false)}><X className="h-4 w-4" />{tr('رفض', 'Reject')}</Button>
                    </div>
                  )}
                  {a.decision_note && <div className="text-xs text-slate-500">{a.decided_by}: {a.decision_note}</div>}
                </div>
              ))}
              {approvals.length === 0 && <div className="p-8 text-center text-sm text-slate-500">{tr('لا توجد اعتمادات', 'No approvals')}</div>}
            </div>
          </Card>
        )}

        {tab === 'send' && (
          <Card>
            <CardHeader title={tr('إرسال رسالة لسائق', 'Message a driver')} subtitle={tr('تُرسل من الخادم (Netlify Function) — الرمز السري لا يصل للمتصفح', 'Sent server-side (Netlify Function) — the access token never reaches the browser')} />
            <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2">
              <Field label={tr('السائق', 'Driver')}><Select value={driverId} onChange={(e) => { setDriverId(e.target.value); const eq = db.equipment.find((x) => x.assigned_driver_id === e.target.value); setEqId(eq?.id ?? ''); }}><option value="">—</option>{db.drivers.filter((d) => d.active && d.whatsapp_number).map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</Select></Field>
              <Field label={tr('المعدة', 'Equipment')}><Select value={eqId} onChange={(e) => setEqId(e.target.value)}><option value="">—</option>{db.equipment.map((e) => <option key={e.id} value={e.id}>{e.np_number} — {e.description}</option>)}</Select></Field>
              <div className="md:col-span-2">{eqId && driverId ? <WhatsAppSend equipmentId={eqId} driverId={driverId} /> : <p className="text-xs text-slate-500">{tr('اختر السائق والمعدة', 'Choose a driver and an equipment')}</p>}</div>
              {db.drivers.every((d) => !d.whatsapp_number) && <Notice className="md:col-span-2">{tr('لا يوجد سائق برقم WhatsApp. أضف الأرقام من «إدارة السائقين».', 'No driver has a WhatsApp number yet. Add numbers in Driver Management.')}</Notice>}
            </div>
          </Card>
        )}

        {tab === 'setup' && (
          <div className="space-y-4">
            <Card>
              <CardHeader title={tr('حالة التكامل', 'Integration status')} />
              <div className="space-y-2 p-4 text-sm">
                {healthErr && <Notice tone="yellow">{tr('تعذر قراءة حالة الخادم (غير منشور على Netlify أو لا توجد Functions في هذه البيئة):', 'Cannot read server status (not deployed on Netlify, or no Functions in this environment):')} {healthErr}</Notice>}
                {health && (
                  <ul className="space-y-1">
                    {([['access_token', 'WHATSAPP_ACCESS_TOKEN'], ['phone_number_id', 'WHATSAPP_PHONE_NUMBER_ID'], ['webhook_verify_token', 'WHATSAPP_VERIFY_TOKEN'], ['app_secret', 'META_APP_SECRET']] as const).map(([k, name]) => (
                      <li key={k} className="flex items-center gap-2"><Badge tone={health.whatsapp[k] ? 'green' : 'red'}>{health.whatsapp[k] ? tr('مضبوط', 'set') : tr('غير مضبوط', 'missing')}</Badge><span className="ltr font-mono text-xs">{name}</span></li>
                    ))}
                  </ul>
                )}
                <div className="rounded-lg bg-slate-50 p-3 text-xs"><b>Webhook URL</b><div className="ltr break-all font-mono">{webhookUrl}</div><div className="mt-1 text-slate-500">{tr('الصقه في Meta ← WhatsApp ← Configuration مع Verify Token؛ اشترك في حقل messages.', 'Paste it in Meta → WhatsApp → Configuration with your Verify Token; subscribe to the "messages" field.')}</div></div>
                <Notice tone={health?.whatsapp.last_inbound_at ? 'green' : 'yellow'}>{health?.whatsapp.last_inbound_at ? `${tr('آخر رسالة واردة', 'Last inbound message')}: ${dateTime(health.whatsapp.last_inbound_at)}` : tr('لم يُختبر التكامل بعد: لا توجد رسالة واردة حقيقية مسجلة. لا نعتبره يعمل قبل اختباره بسائق حقيقي.', 'Not tested yet: no real inbound message recorded. It is not considered working until tested with a real driver.')}</Notice>
              </div>
            </Card>
            <Card>
              <CardHeader title={tr('قوالب الرسائل (للتسجيل في Meta Business Manager)', 'Message templates (to register in Meta Business Manager)')} />
              <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>{tr('الاسم', 'Name')}</th><th>{tr('اسم القالب في Meta', 'Meta template name')}</th><th>{tr('النص', 'Body')}</th></tr></thead><tbody>{db.notification_templates.filter((t) => t.channel === 'whatsapp').map((t) => <tr key={t.id}><td>{t.name}</td><td className="ltr font-mono text-xs">{t.wa_template_name}</td><td className="text-xs">{t.body_ar}</td></tr>)}</tbody></table></div>
            </Card>
            <Textarea className="hidden" readOnly value="" />
          </div>
        )}
      </div>
    </div>
  );
}
