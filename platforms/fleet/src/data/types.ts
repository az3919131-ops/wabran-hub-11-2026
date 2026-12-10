/** Domain types — column names mirror the PostgreSQL schema (snake_case) so no mapping layer is needed. */

export type Uuid = string;
export type Ymd = string; // YYYY-MM-DD
export type Iso = string; // ISO timestamp

export const OPERATIONAL_STATUSES = [
  'available',
  'working',
  'standby',
  'under_maintenance',
  'under_inspection',
  'out_of_service',
  'awaiting_tuv',
  'awaiting_documents',
  'unavailable',
  'unknown',
] as const;
export type OperationalStatus = (typeof OPERATIONAL_STATUSES)[number];

export const VERIFICATION_STATUSES = [
  'not_independently_verified',
  'verification_required',
  'verified_by_reviewer',
  'verification_failed',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export type DataQualityStatus = 'valid_date' | 'no_record' | 'missing_date' | 'unparseable_date';

export const ROLES = [
  'admin',
  'logistics_manager',
  'fleet_supervisor',
  'maintenance_engineer',
  'hse_inspector',
  'driver',
  'viewer',
] as const;
export type Role = (typeof ROLES)[number];

export const LOCATION_SOURCES = [
  'driver_whatsapp',
  'driver_web_checkin',
  'manual',
  'gps_device',
  'fleet_api',
] as const;
export type LocationSource = (typeof LOCATION_SOURCES)[number];

export const DUTY_STATUSES = [
  'on_duty',
  'off_duty',
  'driving',
  'at_site',
  'on_break',
  'unavailable',
  'awaiting_response',
] as const;
export type DutyStatus = (typeof DUTY_STATUSES)[number];

export const APPROVAL_STATUSES = [
  'pending_driver_response',
  'driver_confirmed',
  'driver_rejected',
  'requires_supervisor_review',
  'approved',
  'completed',
  'rejected',
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

interface Base {
  id: Uuid;
  created_at?: Iso;
  updated_at?: Iso;
  version?: number;
  updated_by?: string | null;
  update_source?: string | null;
  sharepoint_item_id?: string | null;
}

export interface Project extends Base {
  code: string;
  name: string;
  customer?: string | null;
  region?: string | null;
  active: boolean;
}

export interface Site extends Base {
  project_id: Uuid | null;
  name: string;
  region?: string | null;
  center_lat?: number | null;
  center_lng?: number | null;
  active: boolean;
}

export interface EquipmentType extends Base {
  code: string;
  name_en: string;
  name_ar: string;
  daily_checklist?: string[] | null; // keys of the inspection items that apply to the type
}

export interface Equipment extends Base {
  np_number: string; // TEXT — leading zeros preserved
  sl_number?: string | null;
  description: string; // original text from source
  equipment_type_id?: Uuid | null;
  equipment_type: string; // normalised English name
  manufacturer?: string | null;
  model?: string | null;
  plate_number?: string | null;
  serial_number?: string | null;
  chassis_number?: string | null;
  asset_number?: string | null;
  project_id?: Uuid | null;
  department?: string | null;
  contractor?: string | null;
  site_id?: Uuid | null;
  assigned_driver_id?: Uuid | null;
  assigned_operator_id?: Uuid | null;
  operational_status: OperationalStatus;
  operational_status_at?: Iso | null;
  last_activity_at?: Iso | null;
  odometer?: number | null;
  engine_hours?: number | null;
  notes?: string | null;
  // provenance
  source_file?: string | null;
  source_row?: number | null;
  import_date?: Iso | null;
  import_batch_id?: Uuid | null;
  source_raw?: Record<string, unknown> | null;
  quality_notes?: string[] | null;
  active: boolean;
}

export interface TuvCertificate extends Base {
  equipment_id: Uuid;
  certificate_number?: string | null;
  inspection_agency?: string | null;
  inspection_date?: Ymd | null;
  parsed_expiry_date?: Ymd | null;
  original_expiry_text?: string | null;
  data_quality_status: DataQualityStatus;
  verification_status: VerificationStatus;
  verification_ref?: string | null;
  verified_by?: string | null;
  verified_at?: Iso | null;
  inspection_result?: 'pass' | 'fail' | 'conditional' | null;
  next_inspection_date?: Ymd | null;
  document_id?: Uuid | null;
  source_file?: string | null;
  source_row?: number | null;
  import_date?: Iso | null;
  import_batch_id?: Uuid | null;
  is_current: boolean;
}

export interface Driver extends Base {
  full_name: string;
  employee_number?: string | null;
  mobile_number?: string | null;
  whatsapp_number?: string | null; // E.164 digits (e.g. 9665XXXXXXXX)
  license_type?: string | null;
  license_expiry?: Ymd | null;
  project_id?: Uuid | null;
  site_id?: Uuid | null;
  duty_status: DutyStatus;
  last_checkin_at?: Iso | null;
  active: boolean;
}
export type Operator = Driver;

export interface EquipmentAssignment extends Base {
  equipment_id: Uuid;
  driver_id?: Uuid | null;
  operator_id?: Uuid | null;
  project_id?: Uuid | null;
  site_id?: Uuid | null;
  start_date: Ymd;
  end_date?: Ymd | null;
  status: 'planned' | 'active' | 'completed' | 'cancelled';
  supervisor?: string | null;
  notes?: string | null;
}

export interface Inspection extends Base {
  equipment_id: Uuid;
  kind: 'periodic' | 'daily' | 'safety' | 'tuv';
  inspection_date: Ymd;
  next_due_date?: Ymd | null;
  result: 'pass' | 'fail' | 'conditional' | 'pending';
  inspector?: string | null;
  checklist?: Record<string, 'ok' | 'defect' | 'na'> | null;
  notes?: string | null;
  safety_critical?: boolean;
}

export interface MaintenanceRecord extends Base {
  equipment_id: Uuid;
  maintenance_type: 'preventive' | 'corrective' | 'periodic_service' | 'repair' | 'other';
  status: 'scheduled' | 'in_progress' | 'completed' | 'overdue' | 'cancelled';
  last_date?: Ymd | null;
  next_date?: Ymd | null;
  odometer?: number | null;
  engine_hours?: number | null;
  notes?: string | null;
}

export interface SafetyIssue extends Base {
  equipment_id: Uuid;
  severity: 'critical' | 'major' | 'minor';
  status: 'open' | 'closed';
  description: string;
  reported_at: Iso;
  closed_at?: Iso | null;
  closed_by?: string | null;
  closure_note?: string | null;
  /** who opened the observation (recorded by the server-checked flow) */
  reported_by?: string | null;
  /** evidence of the fix: document id, photo reference or text */
  closure_evidence?: string | null;
}

export interface EquipmentStatusHistory extends Base {
  equipment_id: Uuid;
  from_status?: OperationalStatus | null;
  to_status: OperationalStatus;
  changed_at: Iso;
  changed_by?: string | null;
  source: string;
  reason?: string | null;
  approval_id?: Uuid | null;
}

export interface EquipmentLocation extends Base {
  equipment_id: Uuid;
  driver_id?: Uuid | null;
  latitude: number;
  longitude: number;
  accuracy_m?: number | null;
  source: LocationSource;
  reported_at: Iso;
  place_text?: string | null;
  permission_id?: Uuid | null;
  expires_at?: Iso | null; // retention
}

export interface LocationPermission extends Base {
  driver_id: Uuid;
  granted: boolean;
  purpose: string;
  scope: 'single_report' | 'during_shift' | 'until_revoked';
  channel: 'whatsapp' | 'web' | 'paper' | 'other';
  policy_version: string;
  retention_days: number;
  visible_to: string[];
  granted_at?: Iso | null;
  revoked_at?: Iso | null;
}

export interface DriverCheckin extends Base {
  driver_id: Uuid;
  equipment_id?: Uuid | null;
  checkin_at: Iso;
  duty_status?: DutyStatus | null;
  source: string;
  note?: string | null;
}

export interface WhatsappMessage extends Base {
  wa_message_id?: string | null;
  direction: 'outbound' | 'inbound';
  driver_id?: Uuid | null;
  equipment_id?: Uuid | null;
  message_type: string; // template | text | interactive | location | image | document | status_request ...
  purpose?: string | null;
  body?: string | null;
  sent_at: Iso;
  delivery_status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'received';
  response?: string | null;
  response_at?: Iso | null;
  linked_action?: string | null;
  error?: string | null;
  expires_at?: Iso | null;
}

export interface NotificationTemplate extends Base {
  code: string;
  channel: 'email' | 'whatsapp' | 'in_app';
  name: string;
  subject_ar?: string | null;
  subject_en?: string | null;
  body_ar: string;
  body_en?: string | null;
  wa_template_name?: string | null;
  active: boolean;
}

export interface NotificationLog extends Base {
  type: string;
  channel: 'email' | 'whatsapp' | 'in_app';
  recipient: string;
  dedupe_key: string;
  status: 'queued' | 'sent' | 'failed' | 'skipped';
  provider_message_id?: string | null;
  error?: string | null;
  attempts: number;
  equipment_id?: Uuid | null;
  subject?: string | null;
  sent_at?: Iso | null;
  next_retry_at?: Iso | null;
}

export interface SharepointSyncLog extends Base {
  list_name: string;
  direction: 'push' | 'pull';
  record_id?: string | null;
  status: 'success' | 'failed' | 'conflict' | 'skipped' | 'not_configured';
  error?: string | null;
  attempts: number;
  started_at: Iso;
  finished_at?: Iso | null;
  conflict?: Record<string, unknown> | null;
}

export interface EquipmentDocument extends Base {
  equipment_id?: Uuid | null;
  driver_id?: Uuid | null;
  doc_type:
    | 'tuv_certificate'
    | 'registration'
    | 'insurance'
    | 'periodic_inspection'
    | 'driver_license'
    | 'operator_license'
    | 'maintenance_report'
    | 'safety_report'
    | 'photo'
    | 'other';
  file_name: string;
  mime_type?: string | null;
  size_bytes?: number | null;
  storage_path?: string | null;
  data_url?: string | null; // local mode only
  uploaded_by?: string | null;
  uploaded_at: Iso;
  expiry_date?: Ymd | null;
  verification_result?: VerificationStatus | null;
  verification_ref?: string | null;
  archived?: boolean;
  sharepoint_url?: string | null;
}

export interface ImportBatch extends Base {
  file_name: string;
  mode: string;
  sheet_name?: string | null;
  started_at: Iso;
  finished_at?: Iso | null;
  user_label?: string | null;
  total_rows: number;
  added: number;
  updated: number;
  skipped: number;
  errors: string[];
  summary?: Record<string, unknown> | null;
}

export interface AuditLog extends Base {
  at: Iso;
  user_label?: string | null;
  action: string;
  entity: string;
  entity_id?: string | null;
  detail?: Record<string, unknown> | null;
  source?: string | null;
}

export interface UserProfile extends Base {
  full_name: string;
  email: string;
  role: Role;
  driver_id?: Uuid | null;
  active: boolean;
}

export interface SystemSetting {
  id: string; // setting key
  value: unknown;
  updated_at?: Iso;
  updated_by?: string | null;
  version?: number;
}

export interface DailyEquipmentStatus extends Base {
  status_date: Ymd;
  equipment_id: Uuid;
  driver_id?: Uuid | null;
  project_id?: Uuid | null;
  site_id?: Uuid | null;
  current_status: OperationalStatus;
  working_hours?: number | null;
  engine_hours?: number | null;
  inspection_status?: string | null;
  maintenance_status?: string | null;
  location_text?: string | null;
  stop_reason?: string | null;
  required_action?: string | null;
  remarks?: string | null;
  attachment_id?: Uuid | null;
  source: 'manual' | 'excel' | 'whatsapp' | 'sharepoint' | 'gps';
}

export interface PendingApproval extends Base {
  type: 'status_change' | 'ready_override' | 'location_update' | 'document' | 'other';
  equipment_id?: Uuid | null;
  driver_id?: Uuid | null;
  requested_by?: string | null;
  payload: Record<string, unknown>;
  status: ApprovalStatus;
  decided_by?: string | null;
  decided_at?: Iso | null;
  decision_note?: string | null;
  source: string;
}

export interface SavedFilter extends Base {
  scope: string;
  name: string;
  filter: Record<string, unknown>;
  owner?: string | null;
}

export interface InspectionTemplate extends Base {
  equipment_type_id?: Uuid | null;
  equipment_type_name?: string | null;
  name: string;
  items: string[];
}

/** Table registry: logical name → row type. */
export interface TableMap {
  projects: Project;
  sites: Site;
  equipment_types: EquipmentType;
  equipment: Equipment;
  tuv_certificates: TuvCertificate;
  drivers: Driver;
  operators: Operator;
  equipment_assignments: EquipmentAssignment;
  inspections: Inspection;
  maintenance_records: MaintenanceRecord;
  safety_issues: SafetyIssue;
  equipment_status_history: EquipmentStatusHistory;
  equipment_locations: EquipmentLocation;
  location_permissions: LocationPermission;
  driver_checkins: DriverCheckin;
  whatsapp_messages: WhatsappMessage;
  notification_templates: NotificationTemplate;
  notification_logs: NotificationLog;
  sharepoint_sync_logs: SharepointSyncLog;
  equipment_documents: EquipmentDocument;
  import_batches: ImportBatch;
  audit_logs: AuditLog;
  users_profiles: UserProfile;
  system_settings: SystemSetting;
  daily_equipment_status: DailyEquipmentStatus;
  pending_approvals: PendingApproval;
  saved_filters: SavedFilter;
  inspection_templates: InspectionTemplate;
}
export type TableName = keyof TableMap;
export const TABLE_NAMES: TableName[] = [
  'projects',
  'sites',
  'equipment_types',
  'equipment',
  'tuv_certificates',
  'drivers',
  'operators',
  'equipment_assignments',
  'inspections',
  'maintenance_records',
  'safety_issues',
  'equipment_status_history',
  'equipment_locations',
  'location_permissions',
  'driver_checkins',
  'whatsapp_messages',
  'notification_templates',
  'notification_logs',
  'sharepoint_sync_logs',
  'equipment_documents',
  'import_batches',
  'audit_logs',
  'users_profiles',
  'system_settings',
  'daily_equipment_status',
  'pending_approvals',
  'saved_filters',
  'inspection_templates',
];

export type Db = { [K in TableName]: TableMap[K][] };
export function emptyDb(): Db {
  return Object.fromEntries(TABLE_NAMES.map((t) => [t, []])) as unknown as Db;
}
