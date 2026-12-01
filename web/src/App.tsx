import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { lazy } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { AuthProvider, useAuth } from './auth';
import { ThemeProvider } from './theme';
import Layout from './Layout';
import { P, can, homePath } from './access';
import type { Permission } from './access';
import LoginPage from './pages/LoginPage';
// already part of the frame (bell menu), so not loaded separately
import { NotificationsPage } from './notifications';

// each page is loaded when it is first opened, so the first visit downloads
// only the sign-in page and the frame
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const ReportDetailPage = lazy(() => import('./pages/ReportDetailPage'));
const JobOrdersPage = lazy(() => import('./pages/JobOrdersPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const OverviewPage = lazy(() => import('./pages/OverviewPage'));
const TechniciansPage = lazy(() => import('./pages/TechniciansPage'));
const RoutingQueuePage = lazy(() => import('./pages/RoutingQueuePage'));
const FormsPage = lazy(() => import('./pages/FormsPage'));
const FormDetailPage = lazy(() => import('./pages/FormDetailPage'));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'));
const TechnicianAnalyticsPage = lazy(() => import('./pages/TechnicianAnalyticsPage'));
const lazyNamed = <K extends string>(load: () => Promise<Record<K, () => ReactElement>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const AuditLogPage = lazyNamed(() => import('./pages/AdminPages'), 'AuditLogPage');
const RolesPage = lazyNamed(() => import('./pages/AdminPages'), 'RolesPage');
const SettingsPage = lazyNamed(() => import('./pages/AdminPages'), 'SettingsPage');
const HealthPage = lazyNamed(() => import('./pages/DevToolsPage'), 'HealthPage');
const ApiDocsPage = lazyNamed(() => import('./pages/DevToolsPage'), 'ApiDocsPage');
const FeatureFlagsPage = lazyNamed(() => import('./pages/DevToolsPage'), 'FeatureFlagsPage');
const MaintenancePage = lazyNamed(() => import('./pages/DevToolsPage'), 'MaintenancePage');
const TestAccountsPage = lazyNamed(() => import('./pages/DevToolsPage'), 'TestAccountsPage');

// the API enforces every permission; this only keeps users off pages they
// cannot use, sending them to their own start page instead
function Need({ any, children }: { any: Permission[]; children: ReactNode }) {
  const { user } = useAuth();
  return can(user, ...any) ? <>{children}</> : <Navigate to={homePath(user)} replace />;
}

function Home() {
  const { user } = useAuth();
  return <Navigate to={user ? homePath(user) : '/login'} replace />;
}

const gso = (el: ReactNode) => <Need any={[P.GSO_MANAGE]}>{el}</Need>;

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<Layout />}>
              <Route path="/overview" element={gso(<OverviewPage />)} />
              <Route path="/queue" element={gso(<RoutingQueuePage />)} />
              <Route path="/forms" element={gso(<FormsPage />)} />
              <Route path="/forms/:id" element={gso(<FormDetailPage />)} />
              <Route path="/analytics" element={gso(<AnalyticsPage />)} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/analytics/technicians/:id" element={gso(<TechnicianAnalyticsPage />)} />
              <Route path="/reports" element={gso(<ReportsPage />)} />
              <Route path="/reports/:id" element={gso(<ReportDetailPage />)} />
              <Route path="/job-orders" element={gso(<JobOrdersPage />)} />
              <Route path="/technicians" element={gso(<TechniciansPage />)} />
              <Route path="/users" element={<Need any={[P.ACCOUNTS_VIEW]}><UsersPage /></Need>} />
              <Route path="/audit" element={<Need any={[P.AUDIT_VIEW_ALL, P.DEV_LOGS_VIEW]}><AuditLogPage /></Need>} />
              <Route path="/roles" element={<Need any={[P.ROLES_VIEW]}><RolesPage /></Need>} />
              <Route path="/settings" element={<Need any={[P.SETTINGS_MANAGE]}><SettingsPage /></Need>} />
              <Route path="/dev/health" element={<Need any={[P.DEV_HEALTH_VIEW]}><HealthPage /></Need>} />
              <Route path="/dev/api" element={<Need any={[P.DEV_API_DOCS_VIEW]}><ApiDocsPage /></Need>} />
              <Route path="/dev/flags" element={<Need any={[P.DEV_FEATURE_FLAGS_MANAGE]}><FeatureFlagsPage /></Need>} />
              <Route path="/dev/maintenance" element={<Need any={[P.DEV_MAINTENANCE_TOGGLE]}><MaintenancePage /></Need>} />
              <Route path="/dev/test-accounts" element={<Need any={[P.DEV_TEST_ACCOUNTS_MANAGE]}><TestAccountsPage /></Need>} />
            </Route>
            <Route path="*" element={<Home />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}