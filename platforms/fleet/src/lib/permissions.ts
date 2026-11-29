import type { Role } from '../data/types';

export type Capability =
  | 'view_fleet' // dashboard, register, TUV, reports (authorised ones)
  | 'view_locations'
  | 'view_driver_contacts'
  | 'edit_equipment'
  | 'manage_assignments'
  | 'update_status'
  | 'approve'
  | 'manage_maintenance'
  | 'manage_inspections'
  | 'manage_safety'
  | 'verify_certificates'
  | 'upload_documents'
  | 'import_data'
  | 'send_whatsapp'
  | 'manage_drivers'
  | 'manage_users'
  | 'manage_settings'
  | 'view_audit'
  | 'export_reports'
  | 'manage_integrations'
  | 'report_own_status'
  | 'share_own_location';

const ALL: Capability[] = [
  'view_fleet', 'view_locations', 'view_driver_contacts', 'edit_equipment', 'manage_assignments', 'update_status', 'approve', 'manage_maintenance',
  'manage_inspections', 'manage_safety', 'verify_certificates', 'upload_documents', 'import_data', 'send_whatsapp', 'manage_drivers', 'manage_users',
  'manage_settings', 'view_audit', 'export_reports', 'manage_integrations', 'report_own_status', 'share_own_location',
];

export const ROLE_CAPABILITIES: Record<Role, Capability[]> = {
  admin: ALL,
  logistics_manager: ['view_fleet', 'view_locations', 'view_driver_contacts', 'edit_equipment', 'manage_assignments', 'update_status', 'approve', 'verify_certificates', 'upload_documents', 'import_data', 'send_whatsapp', 'manage_drivers', 'view_audit', 'export_reports', 'manage_integrations'],
  fleet_supervisor: ['view_fleet', 'view_locations', 'view_driver_contacts', 'update_status', 'approve', 'upload_documents', 'send_whatsapp', 'manage_assignments', 'export_reports'],
  maintenance_engineer: ['view_fleet', 'manage_maintenance', 'manage_inspections', 'upload_documents', 'verify_certificates', 'export_reports'],
  hse_inspector: ['view_fleet', 'manage_inspections', 'manage_safety', 'upload_documents', 'verify_certificates', 'export_reports'],
  driver: ['report_own_status', 'share_own_location', 'upload_documents'],
  viewer: ['view_fleet', 'export_reports'],
};

export const can = (role: Role | null | undefined, cap: Capability): boolean => !!role && ROLE_CAPABILITIES[role]?.includes(cap);

/** Route-level access (sidebar item key → required capability). */
export const ROUTE_CAPABILITY: Record<string, Capability> = {
  dashboard: 'view_fleet',
  equipment: 'view_fleet',
  'equipment/new': 'edit_equipment',
  locations: 'view_locations',
  drivers: 'view_fleet',
  operators: 'view_fleet',
  tuv: 'view_fleet',
  inspections: 'view_fleet',
  maintenance: 'view_fleet',
  ready: 'view_fleet',
  stopped: 'view_fleet',
  'needs-inspection': 'view_fleet',
  expired: 'view_fleet',
  assignments: 'view_fleet',
  daily: 'view_fleet',
  whatsapp: 'send_whatsapp',
  import: 'import_data',
  sharepoint: 'manage_integrations',
  alerts: 'view_fleet',
  reports: 'export_reports',
  audit: 'view_audit',
  users: 'manage_users',
  settings: 'manage_settings',
  'my-equipment': 'report_own_status',
};
