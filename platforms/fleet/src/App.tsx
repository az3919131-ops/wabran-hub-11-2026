import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { Spinner } from './components/ui/ui';
import { ROUTE_CAPABILITY } from './lib/permissions';
import LoginPage from './pages/LoginPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import { useApp } from './store/AppProvider';
import { FilterProvider } from './store/FilterContext';

const Dashboard = lazy(() => import('./pages/DashboardPage'));
const EquipmentList = lazy(() => import('./pages/EquipmentListPage'));
const EquipmentForm = lazy(() => import('./pages/EquipmentFormPage'));
const EquipmentProfile = lazy(() => import('./pages/EquipmentProfilePage'));
const Locations = lazy(() => import('./pages/LocationsPage'));
const People = lazy(() => import('./pages/PeoplePage'));
const Tuv = lazy(() => import('./pages/TuvPage'));
const Inspections = lazy(() => import('./pages/InspectionsPage'));
const Maintenance = lazy(() => import('./pages/MaintenancePage'));
const Assignments = lazy(() => import('./pages/AssignmentsPage'));
const Daily = lazy(() => import('./pages/DailyStatusPage'));
const WhatsApp = lazy(() => import('./pages/WhatsAppPage'));
const Import = lazy(() => import('./pages/ImportPage'));
const SharePoint = lazy(() => import('./pages/SharePointPage'));
const Alerts = lazy(() => import('./pages/AlertsPage'));
const Reports = lazy(() => import('./pages/ReportsPage'));
const Audit = lazy(() => import('./pages/AuditPage'));
const Users = lazy(() => import('./pages/UsersPage'));
const Settings = lazy(() => import('./pages/SettingsPage'));
const MyEquipment = lazy(() => import('./pages/MyEquipmentPage'));

function Guard({ k, children }: { k: string; children: JSX.Element }) {
  const { can, user } = useApp();
  if (!can(ROUTE_CAPABILITY[k] ?? 'view_fleet')) return <Navigate to={user?.role === 'driver' ? '/my-equipment' : '/'} replace />;
  return children;
}

export default function App() {
  const { user, authLoading, recovery, mode } = useApp();
  if (authLoading) return <div className="grid min-h-screen place-items-center"><Spinner className="h-8 w-8" /></div>;
  if (mode === 'local' && new URLSearchParams(location.search).get('reset')) return <ResetPasswordPage />;
  if (mode === 'supabase' && recovery) return <ResetPasswordPage />;
  if (!user) return <LoginPage />;
  return (
    <FilterProvider>
      <Suspense fallback={<div className="grid min-h-screen place-items-center"><Spinner className="h-8 w-8" /></div>}>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={user.role === 'driver' ? <Navigate to="/my-equipment" replace /> : <Guard k="dashboard"><Dashboard /></Guard>} />
            <Route path="equipment" element={<Guard k="equipment"><EquipmentList preset="all" /></Guard>} />
            <Route path="equipment/new" element={<Guard k="equipment/new"><EquipmentForm /></Guard>} />
            <Route path="equipment/:id/edit" element={<Guard k="equipment/new"><EquipmentForm /></Guard>} />
            <Route path="equipment/:id" element={<Guard k="equipment"><EquipmentProfile /></Guard>} />
            <Route path="locations" element={<Guard k="locations"><Locations /></Guard>} />
            <Route path="drivers" element={<Guard k="drivers"><People kind="drivers" /></Guard>} />
            <Route path="operators" element={<Guard k="operators"><People kind="operators" /></Guard>} />
            <Route path="tuv" element={<Guard k="tuv"><Tuv /></Guard>} />
            <Route path="inspections" element={<Guard k="inspections"><Inspections /></Guard>} />
            <Route path="maintenance" element={<Guard k="maintenance"><Maintenance /></Guard>} />
            <Route path="ready" element={<Guard k="ready"><EquipmentList preset="ready" /></Guard>} />
            <Route path="stopped" element={<Guard k="stopped"><EquipmentList preset="stopped" /></Guard>} />
            <Route path="needs-inspection" element={<Guard k="needs-inspection"><EquipmentList preset="needs-inspection" /></Guard>} />
            <Route path="expired" element={<Guard k="expired"><EquipmentList preset="expired" /></Guard>} />
            <Route path="assignments" element={<Guard k="assignments"><Assignments /></Guard>} />
            <Route path="daily" element={<Guard k="daily"><Daily /></Guard>} />
            <Route path="whatsapp" element={<Guard k="whatsapp"><WhatsApp /></Guard>} />
            <Route path="import" element={<Guard k="import"><Import /></Guard>} />
            <Route path="sharepoint" element={<Guard k="sharepoint"><SharePoint /></Guard>} />
            <Route path="alerts" element={<Guard k="alerts"><Alerts /></Guard>} />
            <Route path="reports" element={<Guard k="reports"><Reports /></Guard>} />
            <Route path="audit" element={<Guard k="audit"><Audit /></Guard>} />
            <Route path="users" element={<Guard k="users"><Users /></Guard>} />
            <Route path="settings" element={<Guard k="settings"><Settings /></Guard>} />
            <Route path="my-equipment" element={<Guard k="my-equipment"><MyEquipment /></Guard>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </FilterProvider>
  );
}
