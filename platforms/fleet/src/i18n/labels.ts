/** Bilingual labels for every enumerated value shown in the UI. */
export type Lang = 'ar' | 'en';
export type L = { ar: string; en: string };

export const OP_STATUS: Record<string, L> = {
  available: { ar: 'متاحة للعمل', en: 'Available' },
  working: { ar: 'تعمل حالياً', en: 'Working' },
  standby: { ar: 'احتياط', en: 'Standby' },
  under_maintenance: { ar: 'تحت الصيانة', en: 'Under Maintenance' },
  under_inspection: { ar: 'تحت الفحص', en: 'Under Inspection' },
  out_of_service: { ar: 'خارج الخدمة', en: 'Out of Service' },
  awaiting_tuv: { ar: 'بانتظار TUV', en: 'Awaiting TUV' },
  awaiting_documents: { ar: 'بانتظار مستندات', en: 'Awaiting Documents' },
  unavailable: { ar: 'غير متاحة', en: 'Unavailable' },
  unknown: { ar: 'غير معروفة', en: 'Unknown' },
};

export const TUV_STATUS: Record<string, L> = {
  valid: { ar: 'سارية حسب التاريخ المسجل', en: 'Valid by Recorded Date' },
  expiring_soon: { ar: 'تنتهي قريباً', en: 'Expiring Soon' },
  expired: { ar: 'منتهية', en: 'Expired' },
  no_record: { ar: 'لا يوجد سجل', en: 'No Record' },
};

export const VERIFICATION: Record<string, L> = {
  not_independently_verified: { ar: 'لم يتم التحقق مستقلاً', en: 'Not Independently Verified' },
  verification_required: { ar: 'يتطلب التحقق', en: 'Verification Required' },
  verified_by_reviewer: { ar: 'تم التحقق (مراجع معتمد)', en: 'Verified by Reviewer' },
  verification_failed: { ar: 'فشل التحقق', en: 'Verification Failed' },
  none: { ar: 'لا توجد شهادة', en: 'No certificate' },
};

export const DATA_QUALITY: Record<string, L> = {
  valid_date: { ar: 'تاريخ صالح للقراءة', en: 'Valid date parsed' },
  no_record: { ar: 'بيانات غير مكتملة (NO RECORD)', en: 'Incomplete (NO RECORD)' },
  missing_date: { ar: 'بيانات غير مكتملة (بلا تاريخ)', en: 'Incomplete (no date)' },
  unparseable_date: { ar: 'تاريخ غير مقروء', en: 'Unreadable date' },
  no_certificate: { ar: 'لا توجد شهادة', en: 'No certificate' },
};

export const AVAILABILITY: Record<string, L> = {
  working: { ar: 'تعمل', en: 'Working' },
  ready: { ar: 'جاهزة للعمل', en: 'Ready' },
  blocked: { ar: 'غير جاهزة (موانع)', en: 'Not ready (blocked)' },
  maintenance: { ar: 'صيانة', en: 'Maintenance' },
  inspection: { ar: 'فحص', en: 'Inspection' },
  out_of_service: { ar: 'خارج الخدمة', en: 'Out of service' },
  unknown: { ar: 'غير معروفة', en: 'Unknown' },
};

export const READINESS_FLAG: Record<string, L> = {
  SAFETY_HOLD: { ar: 'إيقاف سلامة (Safety Hold)', en: 'Safety Hold' },
  TUV_EXPIRED: { ar: 'تنبيه منع التشغيل: شهادة TUV منتهية — لا تشغَّل حتى المراجعة وفق سياسة الشركة', en: 'Operation block: TUV expired — do not operate until reviewed per company policy' },
  TUV_NO_RECORD: { ar: 'لا توجد شهادة TUV صالحة (بيانات ناقصة)', en: 'No valid TUV certificate (incomplete data)' },
  UNDER_MAINTENANCE: { ar: 'تحت الصيانة — غير متاحة', en: 'Under maintenance — unavailable' },
  MAINTENANCE_OVERDUE: { ar: 'صيانة متأخرة', en: 'Maintenance overdue' },
  INSPECTION_VERIFICATION_REQUIRED: { ar: 'Inspection Verification Required — الشهادة لم يتم التحقق منها', en: 'Inspection Verification Required' },
  INSPECTION_OVERDUE: { ar: 'فحص دوري متأخر', en: 'Periodic inspection overdue' },
  INSPECTION_FAILED: { ar: 'نتيجة فحص غير ناجحة', en: 'Inspection failed' },
  CERTIFICATE_NOT_ATTACHED: { ar: 'ملف الشهادة غير مرفق', en: 'Certificate file not attached' },
  STATUS_NOT_OPERABLE: { ar: 'الحالة التشغيلية لا تسمح بالعمل', en: 'Operational status is not operable' },
  STATUS_UNKNOWN: { ar: 'الحالة التشغيلية غير معروفة', en: 'Operational status unknown' },
};

export const MAINT_STATUS: Record<string, L> = {
  overdue: { ar: 'متأخرة', en: 'Overdue' },
  in_progress: { ar: 'جارية', en: 'In progress' },
  due_soon: { ar: 'قريبة', en: 'Due soon' },
  ok: { ar: 'مجدولة/منتظمة', en: 'On track' },
  unknown: { ar: 'لا توجد بيانات', en: 'No data' },
  scheduled: { ar: 'مجدولة', en: 'Scheduled' },
  completed: { ar: 'مكتملة', en: 'Completed' },
  cancelled: { ar: 'ملغاة', en: 'Cancelled' },
};
export const MAINT_TYPE: Record<string, L> = {
  preventive: { ar: 'وقائية', en: 'Preventive' },
  corrective: { ar: 'تصحيحية', en: 'Corrective' },
  periodic_service: { ar: 'خدمة دورية', en: 'Periodic service' },
  repair: { ar: 'إصلاح', en: 'Repair' },
  other: { ar: 'أخرى', en: 'Other' },
};
export const INSP_STATUS: Record<string, L> = {
  overdue: { ar: 'متأخر', en: 'Overdue' },
  due_soon: { ar: 'مستحق قريباً', en: 'Due soon' },
  failed: { ar: 'غير ناجح', en: 'Failed' },
  ok: { ar: 'ضمن المدة', en: 'On schedule' },
  no_data: { ar: 'لا توجد بيانات', en: 'No data' },
};
export const INSP_KIND: Record<string, L> = {
  periodic: { ar: 'فحص دوري', en: 'Periodic' },
  daily: { ar: 'فحص يومي', en: 'Daily' },
  safety: { ar: 'فحص سلامة', en: 'Safety' },
  tuv: { ar: 'فحص TUV', en: 'TUV' },
};
export const INSP_RESULT: Record<string, L> = {
  pass: { ar: 'ناجح', en: 'Pass' },
  fail: { ar: 'غير ناجح', en: 'Fail' },
  conditional: { ar: 'مشروط', en: 'Conditional' },
  pending: { ar: 'قيد الانتظار', en: 'Pending' },
};
export const FRESHNESS: Record<string, L> = {
  recent: { ar: 'محدَّث حديثاً', en: 'Updated Recently' },
  stale: { ar: 'موقع قديم', en: 'Stale Location' },
  unknown: { ar: 'الموقع غير معروف', en: 'Location Unknown' },
};
export const LOC_SOURCE: Record<string, L> = {
  driver_whatsapp: { ar: 'واتساب السائق', en: 'Driver WhatsApp' },
  driver_web_checkin: { ar: 'تسجيل من تطبيق السائق', en: 'Driver web check-in' },
  manual: { ar: 'تحديث يدوي', en: 'Manual update' },
  gps_device: { ar: 'جهاز GPS', en: 'GPS device' },
  fleet_api: { ar: 'مزود تتبع معتمد', en: 'Approved fleet API' },
};
export const DUTY: Record<string, L> = {
  on_duty: { ar: 'على رأس العمل', en: 'On Duty' },
  off_duty: { ar: 'خارج الدوام', en: 'Off Duty' },
  driving: { ar: 'يقود', en: 'Driving' },
  at_site: { ar: 'في الموقع', en: 'At Site' },
  on_break: { ar: 'استراحة', en: 'On Break' },
  unavailable: { ar: 'غير متاح', en: 'Unavailable' },
  awaiting_response: { ar: 'بانتظار الرد', en: 'Awaiting Response' },
};
export const APPROVAL: Record<string, L> = {
  pending_driver_response: { ar: 'بانتظار رد السائق', en: 'Pending Driver Response' },
  driver_confirmed: { ar: 'أكد السائق', en: 'Driver Confirmed' },
  driver_rejected: { ar: 'رفض السائق', en: 'Driver Rejected' },
  requires_supervisor_review: { ar: 'يتطلب مراجعة المشرف', en: 'Requires Supervisor Review' },
  approved: { ar: 'معتمد', en: 'Approved' },
  completed: { ar: 'مكتمل', en: 'Completed' },
  rejected: { ar: 'مرفوض', en: 'Rejected' },
};
export const ROLE: Record<string, L> = {
  admin: { ar: 'مدير النظام', en: 'Admin' },
  logistics_manager: { ar: 'مدير اللوجستيات', en: 'Logistics Manager' },
  fleet_supervisor: { ar: 'مشرف أسطول', en: 'Fleet Supervisor' },
  maintenance_engineer: { ar: 'مهندس صيانة', en: 'Maintenance Engineer' },
  hse_inspector: { ar: 'مفتش السلامة', en: 'HSE Inspector' },
  driver: { ar: 'سائق', en: 'Driver' },
  viewer: { ar: 'مشاهد', en: 'Viewer' },
};
export const DOC_TYPE: Record<string, L> = {
  tuv_certificate: { ar: 'شهادة TUV', en: 'TUV Certificate' },
  registration: { ar: 'استمارة المعدة', en: 'Equipment Registration' },
  insurance: { ar: 'التأمين', en: 'Insurance' },
  periodic_inspection: { ar: 'الفحص الدوري', en: 'Periodic Inspection' },
  driver_license: { ar: 'رخصة السائق', en: 'Driver License' },
  operator_license: { ar: 'رخصة المشغل', en: 'Operator License' },
  maintenance_report: { ar: 'تقرير صيانة', en: 'Maintenance Report' },
  safety_report: { ar: 'تقرير سلامة', en: 'Safety Inspection Report' },
  photo: { ar: 'صورة', en: 'Photo' },
  other: { ar: 'أخرى', en: 'Other' },
};
export const ALERT_TYPE: Record<string, L> = {
  tuv_expired: { ar: 'شهادة TUV منتهية', en: 'TUV expired' },
  tuv_expiring: { ar: 'شهادة TUV تنتهي قريباً', en: 'TUV expiring' },
  tuv_no_record: { ar: 'لا يوجد سجل TUV', en: 'No TUV record' },
  tuv_unverified: { ar: 'شهادة لم يتم التحقق منها', en: 'Certificate not verified' },
  cert_not_attached: { ar: 'ملف الشهادة غير مرفق', en: 'Certificate file missing' },
  maintenance_overdue: { ar: 'صيانة متأخرة', en: 'Maintenance overdue' },
  maintenance_due: { ar: 'صيانة قادمة', en: 'Maintenance due' },
  inspection_overdue: { ar: 'فحص دوري متأخر', en: 'Inspection overdue' },
  inspection_due: { ar: 'فحص دوري قادم', en: 'Inspection due' },
  safety_open: { ar: 'ملاحظة سلامة مفتوحة', en: 'Open safety issue' },
  location_stale: { ar: 'الموقع قديم', en: 'Stale location' },
  daily_not_updated: { ar: 'لم يتم تحديث الموقف اليوم', en: 'Not updated today' },
  request_unanswered: { ar: 'طلب بلا رد', en: 'Unanswered request' },
  approval_pending: { ar: 'اعتماد معلق', en: 'Approval pending' },
  license_expiring: { ar: 'رخصة قيادة تنتهي', en: 'Licence expiring' },
  not_ready: { ar: 'معدة غير جاهزة رغم حالتها', en: 'Marked operable but blocked' },
};
export const ASSIGN_STATUS: Record<string, L> = {
  planned: { ar: 'مخطط', en: 'Planned' },
  active: { ar: 'نشط', en: 'Active' },
  completed: { ar: 'منتهٍ', en: 'Completed' },
  cancelled: { ar: 'ملغى', en: 'Cancelled' },
};
export const SEVERITY: Record<string, L> = {
  critical: { ar: 'حرج', en: 'Critical' },
  major: { ar: 'مهم', en: 'Major' },
  minor: { ar: 'بسيط', en: 'Minor' },
  warning: { ar: 'تحذير', en: 'Warning' },
  info: { ar: 'معلومة', en: 'Info' },
};
export const CHECK_ITEM: Record<string, L> = {
  tires: { ar: 'الإطارات', en: 'Tires' },
  brakes: { ar: 'الفرامل', en: 'Brakes' },
  lights: { ar: 'الإضاءة', en: 'Lights' },
  hydraulics: { ar: 'الهيدروليك', en: 'Hydraulics' },
  oil_level: { ar: 'مستوى الزيت', en: 'Oil level' },
  leaks: { ar: 'التسريبات', en: 'Leaks' },
  safety_devices: { ar: 'أجهزة السلامة', en: 'Safety devices' },
  fire_extinguisher: { ar: 'معدات الإطفاء', en: 'Fire extinguisher' },
  seat_belts: { ar: 'أحزمة الأمان', en: 'Seat belts' },
  lifting_system: { ar: 'نظام الرفع', en: 'Lifting system' },
  attachments: { ar: 'الملحقات', en: 'Attachments' },
};
export const SYNC_STATUS: Record<string, L> = {
  success: { ar: 'نجحت', en: 'Success' },
  failed: { ar: 'فشلت', en: 'Failed' },
  conflict: { ar: 'تعارض', en: 'Conflict' },
  skipped: { ar: 'متخطاة', en: 'Skipped' },
  not_configured: { ar: 'غير مفعّل', en: 'Not configured' },
};
export const DELIVERY: Record<string, L> = {
  queued: { ar: 'في الانتظار', en: 'Queued' },
  sent: { ar: 'قَبِلها المزوّد (accepted)', en: 'Accepted by provider' },
  delivered: { ar: 'سُلّمت', en: 'Delivered' },
  read: { ar: 'قُرئت', en: 'Read' },
  failed: { ar: 'فشلت', en: 'Failed' },
  received: { ar: 'مستلمة', en: 'Received' },
};
export const NOTIF_STATUS: Record<string, L> = {
  queued: { ar: 'في الانتظار', en: 'Queued' },
  sent: { ar: 'قَبِلها المزوّد (accepted)', en: 'Accepted by provider' },
  failed: { ar: 'فشلت', en: 'Failed' },
  skipped: { ar: 'متخطاة', en: 'Skipped' },
};

export const pick = (m: Record<string, L>, key: string | null | undefined, lang: Lang): string => {
  if (!key) return '—';
  const v = m[key];
  return v ? v[lang] : key;
};
