import type { InspectionTemplate, NotificationTemplate } from './types';
import { DAILY_CHECK_ITEMS, DEFAULT_CHECKLISTS, FALLBACK_CHECKLIST } from '../lib/equipmentText';

/**
 * Notification templates (e-mail and WhatsApp). WhatsApp business-initiated messages must use templates
 * approved in Meta Business Manager: `wa_template_name` is the name to register there. Until approved, the
 * system only sends free-form messages inside the 24h customer-service window.
 */
export const DEFAULT_TEMPLATES: Omit<NotificationTemplate, 'id'>[] = [
  { code: 'tuv_expiry', channel: 'email', name: 'TUV expiry reminder', subject_ar: 'تنبيه: شهادة TUV للمعدة {{np}} تنتهي خلال {{days}} يوم', subject_en: 'Reminder: TUV certificate for {{np}} expires in {{days}} days', body_ar: 'المعدة {{np}} ({{description}}): تاريخ انتهاء شهادة TUV المسجل {{expiry}} (متبقي {{days}} يوم). يرجى جدولة الفحص. ملاحظة: التاريخ مأخوذ من السجل ولم يتم التحقق منه مستقلاً.', body_en: 'Equipment {{np}} ({{description}}): recorded TUV expiry {{expiry}} ({{days}} days left). Please schedule the inspection. Note: date is from the register and has not been independently verified.', active: true },
  { code: 'tuv_expired', channel: 'email', name: 'TUV expired', subject_ar: 'عاجل: انتهت شهادة TUV للمعدة {{np}}', subject_en: 'Urgent: TUV certificate expired for {{np}}', body_ar: 'انتهى تاريخ شهادة TUV المسجل للمعدة {{np}} بتاريخ {{expiry}}. لا يجوز التشغيل إلى أن تتم المراجعة وفق سياسة الشركة.', body_en: 'The recorded TUV date for {{np}} expired on {{expiry}}. Do not operate until reviewed under company policy.', active: true },
  { code: 'missing_documents', channel: 'email', name: 'Missing documents', subject_ar: 'مستندات ناقصة للمعدة {{np}}', subject_en: 'Missing documents for {{np}}', body_ar: 'لا توجد شهادة TUV مرفقة/مسجلة للمعدة {{np}}.', body_en: 'No TUV certificate attached/recorded for {{np}}.', active: true },
  { code: 'daily_report', channel: 'email', name: 'Daily management report', subject_ar: 'التقرير اليومي لحالة المعدات — {{date}}', subject_en: 'Daily fleet status report — {{date}}', body_ar: '', body_en: '', active: true },
  { code: 'wa_location_request', channel: 'whatsapp', name: 'Location update request', subject_ar: null, body_ar: 'يرجى مشاركة موقعك الحالي لتحديث موقع المعدة المسندة إليك.', body_en: 'Please share your current location to update the location of your assigned equipment.', wa_template_name: 'fleet_location_request', active: true },
  { code: 'wa_status_request', channel: 'whatsapp', name: 'Equipment status request', body_ar: 'السلام عليكم، نرجو تحديث حالة المعدة رقم {{np}}.', body_en: 'Hello, please update the status of equipment {{np}}.', wa_template_name: 'fleet_status_request', active: true },
  { code: 'wa_inspection_reminder', channel: 'whatsapp', name: 'Upcoming inspection reminder', body_ar: 'تذكير: فحص المعدة {{np}} مستحق بتاريخ {{date}}.', body_en: 'Reminder: inspection for {{np}} is due on {{date}}.', wa_template_name: 'fleet_inspection_reminder', active: true },
  { code: 'wa_tuv_reminder', channel: 'whatsapp', name: 'TUV expiry reminder', body_ar: 'تذكير: شهادة TUV للمعدة {{np}} تنتهي بتاريخ {{date}}.', body_en: 'Reminder: TUV certificate for {{np}} expires on {{date}}.', wa_template_name: 'fleet_tuv_reminder', active: true },
  { code: 'wa_daily_inspection', channel: 'whatsapp', name: 'Daily inspection report request', body_ar: 'يرجى إرسال تقرير الفحص اليومي للمعدة {{np}}.', body_en: 'Please send the daily inspection report for {{np}}.', wa_template_name: 'fleet_daily_inspection', active: true },
  { code: 'wa_presence_confirm', channel: 'whatsapp', name: 'Confirm equipment at site', body_ar: 'يرجى تأكيد وجود المعدة {{np}} في الموقع.', body_en: 'Please confirm that equipment {{np}} is at site.', wa_template_name: 'fleet_presence_confirm', active: true },
  { code: 'wa_maintenance_alert', channel: 'whatsapp', name: 'Maintenance required', body_ar: 'تنبيه: المعدة {{np}} تحتاج صيانة بتاريخ {{date}}.', body_en: 'Alert: equipment {{np}} requires maintenance on {{date}}.', wa_template_name: 'fleet_maintenance_alert', active: true },
  { code: 'wa_missing_docs', channel: 'whatsapp', name: 'Missing documents', body_ar: 'يرجى رفع المستندات الناقصة للمعدة {{np}}.', body_en: 'Please upload the missing documents for equipment {{np}}.', wa_template_name: 'fleet_missing_docs', active: true },
];

export function defaultInspectionTemplates(typeNames: string[]): Omit<InspectionTemplate, 'id'>[] {
  return typeNames.map((n) => ({
    equipment_type_name: n,
    name: `Daily inspection — ${n}`,
    items: [...(DEFAULT_CHECKLISTS[n] ?? FALLBACK_CHECKLIST)],
  }));
}

export { DAILY_CHECK_ITEMS };
