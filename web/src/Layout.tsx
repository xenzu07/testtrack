import { Suspense, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import { useLiveStatus } from './socket';
import AccountMenu from './AccountMenu';
import Toasts from './Toasts';
import { NotificationBell, NotificationsProvider } from './notifications';
import { NavSectionProvider, useCurrentNavSection } from './navSection';
import { ChangePasswordDialog } from './AccountMenu';
import { P, can, homePath } from './access';
import { api } from './api';

// 24px line icons, drawn with currentColor
const ICONS: Record<string, ReactNode> = {
  overview: <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>,
  queue: <><path d="M4 6h16M4 12h10M4 18h6" /><path d="m16 15 3 3-3 3" /></>,
  reports: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></>,
  jobs: <><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" /></>,
  forms: <><path d="M9 4h6v3H9z" /><path d="M15 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" /><path d="m9 14 2 2 4-4" /></>,
  technicians: <><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21 20c0-2.8-1.7-5.1-4-5.8" /></>,
  analytics: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  users: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" /></>,
  audit: <><path d="M12 3 4 6v6c0 4.4 3.4 8.4 8 9 4.6-.6 8-4.6 8-9V6z" /><path d="M9 12h6M9 15.5h4" /></>,
  roles: <><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3M15 8l2 2" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></>,
  health: <><path d="M3 12h4l3-8 4 16 3-8h4" /></>,
  code: <><path d="m8 6-6 6 6 6M16 6l6 6-6 6" /></>,
  flag: <><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></>,
  maintenance: <><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" /></>,
  test: <><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3" /><path d="M7.5 14h9" /></>,
};

interface EnvInfo {
  environment: 'production' | 'staging' | 'development';
  maintenance: { enabled: boolean; message: string };
}

// Developers see which environment they are in; Super Admins and Developers
// see when maintenance mode is on (they are the only ones let in)
function SystemBanners({ developer }: { developer: boolean }) {
  const [env, setEnv] = useState<EnvInfo | null>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    let gone = false;
    api
      .get<EnvInfo>('/dev/environment')
      .then((r) => {
        if (!gone) setEnv(r.data);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [pathname]);
  if (!env) return null;
  return (
    <>
      {developer && (
        <div className={`env-banner env-${env.environment}`} role="status">
          {env.environment.toUpperCase()}
          {env.environment === 'production' && <span> · real data: test-account tools are off</span>}
        </div>
      )}
      {env.maintenance.enabled && (
        <div className="env-banner env-maintenance" role="status">
          Maintenance mode is on. Other users cannot sign in or use FaciliTrack.
        </div>
      )}
    </>
  );
}

function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

function Brand() {
  return (
    <Link to={homePath(useAuth().user)} className="brand" aria-label="FACILITRACK home">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 21h18M5 21V8l7-5 7 5v13M10 21v-6h4v6" />
        </svg>
      </span>
      <span className="brand-text">
        <span className="brand-name">FACILITRACK</span>
        <span className="brand-sub">CvSU Imus · GSO</span>
      </span>
    </Link>
  );
}

function LiveStatus() {
  const live = useLiveStatus();
  return (
    <span
      className="live"
      title={live ? 'Pages update automatically' : 'Not connected: refresh to see the latest changes'}
    >
      <span className={`dot ${live ? 'on' : ''}`} />
      <span className="live-text">{live ? 'Live updates on' : 'Offline'}</span>
    </span>
  );
}

export default function Layout() {
  return (
    <NavSectionProvider>
      <Shell />
    </NavSectionProvider>
  );
}

function Shell() {
  const { user } = useAuth();
  // a page may say which item it belongs to (see navSection.tsx)
  const section = useCurrentNavSection();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  // close the phone drawer after navigating
  useEffect(() => setOpen(false), [pathname]);

  if (!user) return <Navigate to="/login" replace />;
  const gso = can(user, P.GSO_MANAGE);
  const developer = user.role === 'DEVELOPER';
  const devTools = can(user, P.DEV_HEALTH_VIEW, P.DEV_API_DOCS_VIEW, P.DEV_FEATURE_FLAGS_MANAGE, P.DEV_MAINTENANCE_TOGGLE, P.DEV_TEST_ACCOUNTS_MANAGE);

  const link = (to: string, label: string, icon: string) => (
    <NavLink
      to={to}
      className={({ isActive }) => ((section ? section === to : isActive) ? 'active' : undefined)}
      aria-current={(section ? section === to : undefined) ? 'page' : undefined}
    >
      <Icon name={icon} />
      {label}
    </NavLink>
  );

  return (
    <NotificationsProvider>
    <div className={`shell${open ? ' drawer-open' : ''}`}>
      <aside className="sidebar" aria-label="Main">
        <div className="sidebar-top">
          <Brand />
          <span className="sidebar-bell">
            <NotificationBell />
          </span>
        </div>
        {/* each section shows only what the role may use (see access.ts) */}
        {gso && (
          <nav className="nav-group" aria-label="Work">
            <span className="nav-label">Work</span>
            {link('/overview', 'Overview', 'overview')}
            {link('/queue', 'Pending Reports', 'queue')}
            {link('/job-orders', 'Job Orders', 'jobs')}
            {link('/forms', 'Forms', 'forms')}
          </nav>
        )}
        {(gso || can(user, P.ACCOUNTS_VIEW)) && (
          <nav className="nav-group" aria-label="People">
            <span className="nav-label">People</span>
            {gso && link('/technicians', 'Technicians', 'technicians')}
            {can(user, P.ACCOUNTS_VIEW) && link('/users', 'Users', 'users')}
          </nav>
        )}
        {gso && (
          <nav className="nav-group" aria-label="Insights">
            <span className="nav-label">Insights</span>
            {link('/analytics', 'Analytics', 'analytics')}
          </nav>
        )}
        {can(user, P.AUDIT_VIEW_ALL, P.ROLES_VIEW, P.SETTINGS_MANAGE) && (
          <nav className="nav-group" aria-label="Administration">
            <span className="nav-label">Administration</span>
            {can(user, P.AUDIT_VIEW_ALL) && link('/audit', 'Audit log', 'audit')}
            {can(user, P.ROLES_VIEW) && link('/roles', 'Roles & permissions', 'roles')}
            {can(user, P.SETTINGS_MANAGE) && link('/settings', 'System settings', 'settings')}
          </nav>
        )}
        {devTools && (
          <nav className="nav-group" aria-label={developer ? 'Developer tools' : 'System'}>
            <span className="nav-label">{developer ? 'Developer tools' : 'System'}</span>
            {can(user, P.DEV_HEALTH_VIEW) && link('/dev/health', 'Health', 'health')}
            {can(user, P.DEV_API_DOCS_VIEW) && link('/dev/api', 'API docs', 'code')}
            {can(user, P.DEV_LOGS_VIEW) && !can(user, P.AUDIT_VIEW_ALL) && link('/audit', 'Technical logs', 'audit')}
            {can(user, P.DEV_FEATURE_FLAGS_MANAGE) && link('/dev/flags', 'Feature flags', 'flag')}
            {can(user, P.DEV_MAINTENANCE_TOGGLE) && link('/dev/maintenance', 'Maintenance', 'maintenance')}
            {can(user, P.DEV_TEST_ACCOUNTS_MANAGE) && link('/dev/test-accounts', 'Test accounts', 'test')}
          </nav>
        )}
        <div className="sidebar-foot">
          <LiveStatus />
          <AccountMenu />
        </div>
      </aside>
      <div className="drawer-backdrop" onClick={() => setOpen(false)} />

      <div className="main">
        <header className="mobilebar">
          <button
            type="button"
            className="icon-btn icon-btn-plain"
            aria-label="Open menu"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <Brand />
          <span className="mobilebar-bell">
            <NotificationBell />
          </span>
        </header>
        <main className="content">
          {devTools && <SystemBanners developer={developer} />}
          {/* a new Super Admin or Developer chooses a password before anything else */}
          {user.mustChangePassword && <ChangePasswordDialog required onClose={() => undefined} />}
          {/* the page itself loads on first visit; the frame stays */}
          <Suspense fallback={<p className="muted">Loading...</p>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <Toasts />
    </div>
    </NotificationsProvider>
  );
}
