import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { lazy } from 'react';
import type { ReactNode } from 'react';
import { AuthProvider, useAuth } from './auth';
import { ThemeProvider } from './theme';
import Layout from './Layout';
import LoginPage from './pages/LoginPage';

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
const NotificationsPage = lazy(() => import('./notifications').then((m) => ({ default: m.NotificationsPage })));

// the API enforces roles; this only keeps other roles off admin-only screens
function AdminOnly({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user?.role === 'ADMIN' ? <>{children}</> : <Navigate to="/overview" replace />;
}

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<Layout />}>
              <Route path="/overview" element={<OverviewPage />} />
              <Route path="/queue" element={<RoutingQueuePage />} />
              <Route path="/forms" element={<FormsPage />} />
              <Route path="/forms/:id" element={<FormDetailPage />} />
              <Route path="/analytics" element={<AnalyticsPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/analytics/technicians/:id" element={<TechnicianAnalyticsPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/reports/:id" element={<ReportDetailPage />} />
              <Route path="/job-orders" element={<JobOrdersPage />} />
              <Route path="/technicians" element={<TechniciansPage />} />
              <Route
                path="/users"
                element={
                  <AdminOnly>
                    <UsersPage />
                  </AdminOnly>
                }
              />
            </Route>
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}