// Developer tools: health, API docs, feature flags, maintenance mode and test
// accounts. Every change is written to the audit log; test-account changes are
// refused in production (the page says so and the server enforces it).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorMessage } from '../api';
import { ROLE_LABEL } from '../access';
import { formatDateTime } from '../format';
import { ErrorBox, RefreshButton } from '../ui';
import type { ManagedUser, ReportOptions, Role, TradeUnit } from '../types';

function Head({ title, lead, onRefresh, loading }: { title: string; lead: string; onRefresh?: () => void; loading?: boolean }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        <p className="muted subtitle">{lead}</p>
      </div>
      {onRefresh && (
        <div className="page-actions">
          <RefreshButton onClick={onRefresh} loading={loading} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ health */

interface Health {
  environment: string;
  version: string;
  node: string;
  uptimeSeconds: number;
  startedAt: string;
  database: { ok: boolean; latencyMs: number | null; error?: string };
  storage: { configured: boolean };
  push: { phone: boolean; browser: boolean };
  maintenance: { enabled: boolean; message: string };
  counts: { activeUsers: number | null; reports: number | null; openJobs: number | null };
}

const uptime = (s: number) => {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return [d && `${d} d`, h && `${h} h`, `${m} min`].filter(Boolean).join(' ');
};

export function HealthPage() {
  const [h, setH] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setH((await api.get<Health>('/dev/health')).data);
    } catch (e) {
      setError(errorMessage(e));
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const ok = (v: boolean, yes = 'OK', no = 'Not set up') => <span className={`flag ${v ? 'flag-ok' : 'flag-warn'}`}>{v ? yes : no}</span>;
  return (
    <div>
      <Head title="System health" lead="The API, the database and the connected services." onRefresh={() => void load()} loading={loading} />
      {error && <ErrorBox message={error} onRetry={() => void load()} />}
      {h && (
        <div className="grid-2">
          <div className="card">
            <h2>Services</h2>
            <dl className="kv">
              <dt>Database</dt>
              <dd>
                {ok(h.database.ok, 'Connected', 'Unreachable')} {h.database.latencyMs !== null && <span className="muted small">{h.database.latencyMs} ms</span>}
                {h.database.error && <div className="error-text small">{h.database.error}</div>}
              </dd>
              <dt>File storage</dt>
              <dd>{ok(h.storage.configured)}</dd>
              <dt>Phone push</dt>
              <dd>{ok(h.push.phone, 'On', 'Off')}</dd>
              <dt>Browser push</dt>
              <dd>{ok(h.push.browser, 'On', 'Off')}</dd>
              <dt>Maintenance</dt>
              <dd>{h.maintenance.enabled ? <span className="flag flag-danger">On</span> : <span className="flag flag-ok">Off</span>}</dd>
            </dl>
          </div>
          <div className="card">
            <h2>Server</h2>
            <dl className="kv">
              <dt>Environment</dt>
              <dd>{h.environment}</dd>
              <dt>Version</dt>
              <dd>{h.version}</dd>
              <dt>Node.js</dt>
              <dd>{h.node}</dd>
              <dt>Up for</dt>
              <dd>
                {uptime(h.uptimeSeconds)} <span className="muted small">since {formatDateTime(h.startedAt)}</span>
              </dd>
              <dt>Active users</dt>
              <dd>{h.counts.activeUsers ?? '—'}</dd>
              <dt>Reports</dt>
              <dd>{h.counts.reports ?? '—'}</dd>
              <dt>Open jobs</dt>
              <dd>{h.counts.openJobs ?? '—'}</dd>
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- API docs */

interface RouteInfo {
  method: string;
  path: string;
  roles: string[];
  permissions: string[];
  public: boolean;
}

export function ApiDocsPage() {
  const [routes, setRoutes] = useState<RouteInfo[]>([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .get<RouteInfo[]>('/dev/routes')
      .then((r) => setRoutes(r.data))
      .catch((e) => setError(errorMessage(e)));
  }, []);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return routes.filter((r) => !s || `${r.method} ${r.path} ${r.permissions.join(' ')}`.toLowerCase().includes(s));
  }, [routes, q]);
  return (
    <div>
      <Head title="API documentation" lead={`Every route of the API and who may call it (${routes.length} routes). Send the sign-in token as "Authorization: Bearer <token>".`} />
      <div className="filters">
        <input className="search" style={{ width: 320 }} placeholder="Search path or permission" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <ErrorBox message={error} />}
      <div className="card table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Method</th>
              <th>Path</th>
              <th>Who may call it</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={`${r.method} ${r.path}`}>
                <td>
                  <span className={`method method-${r.method}`}>{r.method}</span>
                </td>
                <td className="mono">{r.path}</td>
                <td className="small">
                  {r.public
                    ? 'Anyone (no sign-in)'
                    : [...r.roles.map((x) => ROLE_LABEL[x as Role] ?? x), ...r.permissions].join(', ') || 'Any signed-in user'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ feature flags */

interface Flag {
  key: string;
  enabled: boolean;
  description: string | null;
  updatedAt: string;
}

export function FeatureFlagsPage() {
  const [flags, setFlags] = useState<Flag[]>([]);
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setFlags((await api.get<Flag[]>('/dev/feature-flags')).data);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    setError(null);
    try {
      await api.post('/dev/feature-flags', { key, description, enabled: false });
      setKey('');
      setDescription('');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function toggle(f: Flag) {
    try {
      await api.patch(`/dev/feature-flags/${encodeURIComponent(f.key)}`, { enabled: !f.enabled });
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div>
      <Head title="Feature flags" lead="Switch features on or off without a new release. Changes are logged." onRefresh={() => void load()} loading={loading} />
      <div className="card">
        <h2>New flag</h2>
        <div className="form-grid">
          <label className="field">
            Key
            <input value={key} placeholder="e.g. reports.new-photo-editor" onChange={(e) => setKey(e.target.value)} />
          </label>
          <label className="field">
            What it switches
            <input value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
        </div>
        <div className="btn-row">
          <button className="btn btn-primary" disabled={key.trim().length < 2} onClick={() => void create()}>
            Add flag (off)
          </button>
        </div>
      </div>
      {error && <ErrorBox message={error} />}
      <div className="card table-wrap">
        <table className="table table-responsive">
          <thead>
            <tr>
              <th>Key</th>
              <th>Description</th>
              <th>Changed</th>
              <th>State</th>
            </tr>
          </thead>
          <tbody>
            {flags.map((f) => (
              <tr key={f.key}>
                <td data-label="Key" className="mono">
                  {f.key}
                </td>
                <td data-label="Description">{f.description ?? <span className="muted">—</span>}</td>
                <td data-label="Changed">{formatDateTime(f.updatedAt)}</td>
                <td data-label="State">
                  <button className={`btn btn-small ${f.enabled ? 'btn-primary' : ''}`} onClick={() => void toggle(f)} aria-pressed={f.enabled}>
                    {f.enabled ? 'On' : 'Off'}
                  </button>
                </td>
              </tr>
            ))}
            {!loading && flags.length === 0 && (
              <tr>
                <td colSpan={4} className="muted center">
                  No feature flags yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- maintenance */

export function MaintenancePage() {
  const [state, setState] = useState<{ enabled: boolean; message: string } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .get<{ enabled: boolean; message: string }>('/dev/maintenance')
      .then((r) => {
        setState(r.data);
        setMessage(r.data.message);
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  async function set(enabled: boolean) {
    const warn = enabled
      ? 'Turn maintenance mode ON? Everyone except Super Admins and Developers is signed out of using FaciliTrack (phones and dashboard) until it is turned off.'
      : 'Turn maintenance mode OFF? Everyone can use FaciliTrack again.';
    if (!window.confirm(warn)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.patch<{ enabled: boolean; message: string }>('/dev/maintenance', { enabled, message });
      setState(r.data);
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  return (
    <div>
      <Head title="Maintenance mode" lead="While it is on, only Super Admins and Developers can sign in and use FaciliTrack." />
      {error && <ErrorBox message={error} />}
      {state && (
        <div className="card">
          <p>
            Maintenance mode is {state.enabled ? <span className="flag flag-danger">On</span> : <span className="flag flag-ok">Off</span>}
          </p>
          <label className="field">
            Message shown to users
            <input value={message} maxLength={300} onChange={(e) => setMessage(e.target.value)} />
          </label>
          <div className="btn-row">
            {state.enabled ? (
              <button className="btn btn-primary" disabled={busy} onClick={() => void set(false)}>
                Turn off
              </button>
            ) : (
              <button className="btn btn-danger" disabled={busy} onClick={() => void set(true)}>
                Turn on
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ test accounts */

const TEST_ROLES: Role[] = ['REPORTER', 'TECHNICIAN', 'COORDINATOR'];

export function TestAccountsPage() {
  const [data, setData] = useState<{ environment: string; allowed: boolean; items: ManagedUser[] } | null>(null);
  const [units, setUnits] = useState<TradeUnit[]>([]);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('REPORTER');
  const [tradeUnitId, setTradeUnitId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [t, o] = await Promise.all([
        api.get<{ environment: string; allowed: boolean; items: ManagedUser[] }>('/dev/test-accounts'),
        api.get<ReportOptions>('/reports/options'),
      ]);
      setData(t.data);
      const map = new Map<string, TradeUnit>();
      o.data.categories.forEach((c) => map.set(c.defaultTradeUnit.id, c.defaultTradeUnit));
      setUnits([...map.values()].sort((a, b) => a.name.localeCompare(b.name)));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    setError(null);
    setNotice(null);
    try {
      await api.post('/dev/test-accounts', { fullName, email, password, role, tradeUnitId: role === 'TECHNICIAN' ? tradeUnitId : undefined });
      setNotice(`Test account ${email} created.`);
      setFullName('');
      setEmail('');
      setPassword('');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function act(u: ManagedUser, what: 'toggle' | 'delete') {
    setError(null);
    setNotice(null);
    try {
      if (what === 'delete') {
        if (!window.confirm(`Delete the test account ${u.email}?`)) return;
        const r = await api.delete<{ deleted: boolean }>(`/dev/test-accounts/${u.id}`);
        setNotice(r.data.deleted ? `${u.email} was deleted.` : `${u.email} has records, so it was deactivated instead.`);
      } else {
        await api.patch(`/dev/test-accounts/${u.id}`, { isActive: !u.isActive });
      }
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const allowed = data?.allowed ?? false;
  return (
    <div>
      <Head title="Test accounts" lead="Accounts for testing, marked as test accounts. They can never be Super Admins, Campus Admins or Developers." onRefresh={() => void load()} />
      {data && !allowed && (
        <p className="notice">
          This server runs in <b>{data.environment}</b>: creating, changing and deleting test accounts is turned off so real data stays untouched.
        </p>
      )}
      {allowed && (
        <div className="card">
          <h2>New test account</h2>
          <div className="form-grid">
            <label className="field">
              Full name
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </label>
            <label className="field">
              Email
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="field">
              Password (min. 8 characters, a letter and a number)
              <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label className="field">
              Role
              <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {TEST_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </label>
            {role === 'TECHNICIAN' && (
              <label className="field">
                Trade unit
                <select value={tradeUnitId} onChange={(e) => setTradeUnitId(e.target.value)}>
                  <option value="">Select trade unit</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="btn-row">
            <button
              className="btn btn-primary"
              disabled={fullName.trim().length < 2 || !email.includes('@') || password.length < 8 || (role === 'TECHNICIAN' && !tradeUnitId)}
              onClick={() => void create()}
            >
              Create test account
            </button>
          </div>
        </div>
      )}
      {notice && <p className="notice">{notice}</p>}
      {error && <ErrorBox message={error} />}
      <div className="card table-wrap">
        <table className="table table-responsive">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              {allowed && <th />}
            </tr>
          </thead>
          <tbody>
            {data?.items.map((u) => (
              <tr key={u.id}>
                <td data-label="Name">
                  <strong>{u.fullName}</strong>
                </td>
                <td data-label="Email">{u.email}</td>
                <td data-label="Role">{ROLE_LABEL[u.role]}</td>
                <td data-label="Status">{u.isActive ? <span className="flag flag-ok">Active</span> : <span className="flag flag-muted">Inactive</span>}</td>
                {allowed && (
                  <td>
                    <div className="btn-row" style={{ margin: 0 }}>
                      <button className="btn btn-small" onClick={() => void act(u, 'toggle')}>
                        {u.isActive ? 'Deactivate' : 'Reactivate'}
                      </button>
                      <button className="btn btn-small btn-ghost" onClick={() => void act(u, 'delete')}>
                        Delete
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
            {data && data.items.length === 0 && (
              <tr>
                <td colSpan={allowed ? 5 : 4} className="muted center">
                  No test accounts.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
