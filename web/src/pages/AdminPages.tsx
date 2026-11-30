// Super Admin pages: the audit log (Developers see its technical part),
// roles and permissions, and system settings.
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { P, ROLE_LABEL, can } from '../access';
import { formatDateTime } from '../format';
import { ErrorBox, RefreshButton } from '../ui';
import type { Role } from '../types';

/* --------------------------------------------------------------- audit log */

interface AuditPerson {
  id: string;
  fullName: string;
  email: string;
}

interface AuditEntry {
  id: string;
  actorUserId: string | null;
  actorRole: Role | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  changes: unknown;
  ipAddress: string | null;
  createdAt: string;
  actor: AuditPerson | null;
  target: AuditPerson | null;
}

const ACTION_TEXT: Record<string, string> = {
  'account.create': 'Created an account',
  'account.edit': 'Edited an account',
  'account.deactivate': 'Deactivated an account',
  'account.reactivate': 'Reactivated an account',
  'account.role_change': 'Changed a role',
  'account.password_reset': 'Reset a password',
  'account.sessions_revoke': 'Signed a user out everywhere',
  'account.bootstrap_create': 'First Super Admin created (command line)',
  'account.bootstrap_promote': 'Promoted to Super Admin (command line)',
  'access.denied': 'Was refused',
  'settings.update': 'Changed system settings',
  'dev.feature_flag.create': 'Created a feature flag',
  'dev.feature_flag.toggle': 'Changed a feature flag',
  'dev.maintenance.toggle': 'Changed maintenance mode',
  'dev.test_account.create': 'Created a test account',
  'dev.test_account.edit': 'Edited a test account',
  'dev.test_account.delete': 'Deleted a test account',
  'dev.test_account.deactivate': 'Deactivated a test account',
};

const ACTION_FILTERS: [string, string][] = [
  ['', 'All actions'],
  ['account.', 'Account changes'],
  ['access.denied', 'Refused attempts'],
  ['settings.', 'Settings'],
  ['dev.', 'Developer actions'],
];

function changesText(c: unknown): string {
  if (!c || typeof c !== 'object') return '';
  return Object.entries(c as Record<string, unknown>)
    .map(([k, v]) => {
      if (v && typeof v === 'object' && 'from' in v && 'to' in v) {
        const x = v as { from: unknown; to: unknown };
        return `${k}: ${JSON.stringify(x.from)} → ${JSON.stringify(x.to)}`;
      }
      return `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`;
    })
    .join(' · ');
}

export function AuditLogPage() {
  const { user } = useAuth();
  const all = can(user, P.AUDIT_VIEW_ALL);
  const [items, setItems] = useState<AuditEntry[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (more = false) => {
      setLoading(true);
      setError(null);
      try {
        const before = more && items.length ? items[items.length - 1].createdAt : undefined;
        const res = await api.get<{ items: AuditEntry[]; hasMore: boolean }>('/audit', {
          params: { action: action || undefined, from: from || undefined, to: to || undefined, before, take: 50 },
        });
        setItems((cur) => (more ? [...cur, ...res.data.items] : res.data.items));
        setHasMore(res.data.hasMore);
      } catch (e) {
        setError(errorMessage(e));
      }
      setLoading(false);
    },
    [action, from, to, items],
  );

  useEffect(() => {
    void load(false);
    // reload when a filter changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, from, to]);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{all ? 'Audit log' : 'Technical logs'}</h1>
          <p className="muted subtitle">
            {all
              ? 'Every account change, developer action and refused attempt. Entries cannot be edited or deleted.'
              : 'Developer actions (feature flags, maintenance, test accounts).'}
          </p>
        </div>
        <div className="page-actions">
          <RefreshButton onClick={() => void load(false)} loading={loading} />
        </div>
      </div>
      <div className="filters">
        {all && (
          <select value={action} onChange={(e) => setAction(e.target.value)}>
            {ACTION_FILTERS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        )}
        <label className="inline-field">
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="inline-field">
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      {error && <ErrorBox message={error} onRetry={() => void load(false)} />}
      <div className="card table-wrap">
        <table className="table table-responsive">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>What</th>
              <th>On</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td data-label="When">{formatDateTime(i.createdAt)}</td>
                <td data-label="Who">
                  {i.actor ? <strong>{i.actor.fullName}</strong> : <span className="muted">System</span>}
                  {i.actorRole && <span className="muted small"> · {ROLE_LABEL[i.actorRole]}</span>}
                </td>
                <td data-label="What">
                  {i.action === 'access.denied' ? <span className="flag flag-danger">Refused</span> : ACTION_TEXT[i.action] ?? i.action}
                </td>
                <td data-label="On">{i.target ? i.target.fullName : i.targetId ?? '—'}</td>
                <td data-label="Details" className="small">
                  {changesText(i.changes)}
                  {i.ipAddress && <span className="muted"> · {i.ipAddress}</span>}
                </td>
              </tr>
            ))}
            {!loading && items.length === 0 && (
              <tr>
                <td colSpan={5} className="muted center">
                  Nothing logged yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {hasMore && (
        <div className="center">
          <button className="btn" disabled={loading} onClick={() => void load(true)}>
            Load older
          </button>
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------- roles & permissions */

interface RolesView {
  permissions: { key: string; text: string }[];
  roles: Record<Role, string[]>;
}

const ROLE_ORDER: Role[] = ['SUPER_ADMIN', 'ADMIN', 'COORDINATOR', 'DEVELOPER', 'TECHNICIAN', 'REPORTER'];

export function RolesPage() {
  const [data, setData] = useState<RolesView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .get<RolesView>('/settings/roles')
      .then((r) => setData(r.data))
      .catch((e) => setError(errorMessage(e)));
  }, []);
  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Roles &amp; permissions</h1>
          <p className="muted subtitle">What each role may do. The server checks these on every request.</p>
        </div>
      </div>
      {error && <ErrorBox message={error} />}
      {data && (
        <div className="card table-wrap">
          <table className="table perm-table">
            <thead>
              <tr>
                <th>Permission</th>
                {ROLE_ORDER.map((r) => (
                  <th key={r} className="center">
                    {ROLE_LABEL[r]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.permissions.map((p) => (
                <tr key={p.key}>
                  <td>
                    {p.text}
                    <div className="muted small mono">{p.key}</div>
                  </td>
                  {ROLE_ORDER.map((r) => (
                    <td key={r} className="center" aria-label={data.roles[r]?.includes(p.key) ? 'Yes' : 'No'}>
                      {data.roles[r]?.includes(p.key) ? <span className="perm-yes">✓</span> : <span className="muted">·</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------- system settings */

interface Settings {
  campusName: string;
  officeName: string;
  schoolYear: string;
}

export function SettingsPage() {
  const [values, setValues] = useState<Settings | null>(null);
  const [saved, setSaved] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<Settings>('/settings')
      .then((r) => {
        setValues(r.data);
        setSaved(r.data);
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  async function save() {
    if (!values) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await api.patch<Settings>('/settings', values);
      setValues(r.data);
      setSaved(r.data);
      setNotice('Settings saved.');
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  const field = (key: keyof Settings, label: string, placeholder = '') => (
    <label className="field">
      {label}
      <input
        value={values?.[key] ?? ''}
        placeholder={placeholder}
        onChange={(e) => setValues((v) => (v ? { ...v, [key]: e.target.value } : v))}
      />
    </label>
  );

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>System settings</h1>
          <p className="muted subtitle">Campus information used across FaciliTrack. Changes are recorded in the audit log.</p>
        </div>
      </div>
      {error && <ErrorBox message={error} />}
      {values && (
        <div className="card">
          <div className="form-grid">
            {field('campusName', 'Campus')}
            {field('officeName', 'Office')}
            {field('schoolYear', 'School year', 'e.g. 2026-2027')}
          </div>
          {notice && <p className="notice">{notice}</p>}
          <div className="btn-row">
            <button className="btn btn-primary" disabled={busy || JSON.stringify(values) === JSON.stringify(saved)} onClick={() => void save()}>
              {busy ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
