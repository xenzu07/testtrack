import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { P, ROLE_LABEL, can } from '../access';
import { ConfirmPassword } from '../ConfirmPassword';
import { ErrorBox, RefreshButton } from '../ui';
import { userTypeLabel } from '../format';
import type { ManagedUser, ReportOptions, Role, TradeUnit } from '../types';

const ALL_ROLES: Role[] = ['REPORTER', 'TECHNICIAN', 'COORDINATOR', 'ADMIN', 'SUPER_ADMIN', 'DEVELOPER'];

// the password check the server asks for, before a sensitive change
interface Pending {
  title: string;
  message: string;
  action: string;
  danger?: boolean;
  run: (password: string) => Promise<void>;
}

// Super Admin: full account management. Campus Admin: look accounts up only
// (the server answers any change with 403). Developer: a masked list.
export default function UsersPage() {
  const { user: me } = useAuth();
  const manage = can(me, P.ACCOUNTS_CREATE, P.ACCOUNTS_EDIT, P.ACCOUNTS_DEACTIVATE, P.ACCOUNTS_ASSIGN_ROLE);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [units, setUnits] = useState<TradeUnit[]>([]);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<Role | ''>('');
  const [status, setStatus] = useState<'' | 'active' | 'inactive'>('');
  const [editing, setEditing] = useState<ManagedUser | 'new' | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const [u, o] = await Promise.all([api.get<ManagedUser[]>('/users'), api.get<ReportOptions>('/reports/options')]);
      setUsers(u.data);
      const map = new Map<string, TradeUnit>();
      o.data.categories.forEach((c) => map.set(c.defaultTradeUnit.id, c.defaultTradeUnit));
      setUnits([...map.values()].sort((a, b) => a.name.localeCompare(b.name)));
    } catch (e) {
      setError(errorMessage(e));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter(
      (u) =>
        (!role || u.role === role) &&
        (!status || (status === 'active') === u.isActive) &&
        (!q || u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || (u.studentNumber ?? '').includes(q)),
    );
  }, [users, search, role, status]);

  // Super Admin and Developer accounts are only for those who may manage them
  const mayTouch = (u: ManagedUser) =>
    u.role === 'SUPER_ADMIN' ? can(me, P.ACCOUNTS_MANAGE_SUPER_ADMINS) : u.role === 'DEVELOPER' ? can(me, P.ACCOUNTS_MANAGE_DEVELOPERS) : true;

  function toggleActive(u: ManagedUser) {
    setNotice(null);
    if (u.isActive) {
      setPending({
        title: `Deactivate ${u.fullName}?`,
        message: 'They are signed out everywhere and cannot sign in until reactivated. Enter your password to confirm.',
        action: 'Deactivate',
        danger: true,
        run: async (currentPassword) => {
          await api.patch(`/users/${u.id}`, { isActive: false, currentPassword });
          setPending(null);
          setNotice(`${u.fullName} was deactivated.`);
          await load();
        },
      });
      return;
    }
    if (!window.confirm(`Reactivate ${u.fullName}?`)) return;
    void api
      .patch(`/users/${u.id}`, { isActive: true })
      .then(() => {
        setNotice(`${u.fullName} was reactivated.`);
        return load();
      })
      .catch((e) => setError(errorMessage(e)));
  }

  async function revokeSessions(u: ManagedUser) {
    if (!window.confirm(`Sign ${u.fullName} out on every device?`)) return;
    try {
      await api.post(`/users/${u.id}/revoke-sessions`);
      setNotice(`${u.fullName} was signed out everywhere.`);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (!me) return null;
  const roles = ALL_ROLES.filter((r) => users.some((u) => u.role === r) || manage);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>User accounts</h1>
          <p className="muted subtitle">
            {manage
              ? 'Create accounts, change roles, reset passwords, and deactivate or reactivate accounts.'
              : me.role === 'DEVELOPER'
                ? 'Personal details are masked. Super Admin accounts are not listed.'
                : 'Account changes are handled by the Super Admin.'}
          </p>
        </div>
        <div className="page-actions">
          {can(me, P.ACCOUNTS_CREATE) && (
            <button className="btn btn-primary" onClick={() => setEditing('new')}>
              Add user
            </button>
          )}
          <RefreshButton onClick={() => void load()} loading={loading} />
        </div>
      </div>

      {editing && (
        <UserForm
          key={editing === 'new' ? 'new' : editing.id}
          target={editing}
          units={units}
          isSelf={editing !== 'new' && editing.id === me.id}
          ask={setPending}
          onClose={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null);
            setNotice(text);
            void load();
          }}
        />
      )}

      <div className="filters">
        <input className="search" style={{ width: 260 }} placeholder="Search name, email or student number" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={role} onChange={(e) => setRole(e.target.value as Role | '')}>
          <option value="">All roles</option>
          {roles.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as '' | 'active' | 'inactive')}>
          <option value="">Active and inactive</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {notice && <p className="notice">{notice}</p>}
      {error && <ErrorBox message={error} onRetry={() => void load()} />}

      <div className="card table-wrap">
        <table className="table table-responsive">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Type / Trade unit</th>
              <th>Status</th>
              {manage && <th />}
            </tr>
          </thead>
          <tbody>
            {shown.map((u) => (
              <tr key={u.id}>
                <td data-label="Name">
                  <strong>{u.fullName}</strong>
                  {u.isTestAccount && <span className="flag flag-info" style={{ marginLeft: 8 }}>Test</span>}
                </td>
                <td data-label="Email">{u.email}</td>
                <td data-label="Role">{ROLE_LABEL[u.role] ?? u.role}</td>
                <td data-label="Type / Trade unit">
                  {u.tradeUnit?.name ?? (u.userType ? userTypeLabel(u.userType) : '—')}
                  {u.studentNumber && <div className="muted small">{u.studentNumber}</div>}
                </td>
                <td data-label="Status">
                  {u.isActive ? <span className="flag flag-ok">Active</span> : <span className="flag flag-muted">Inactive</span>}
                  {u.mustChangePassword && u.isActive && <span className="muted small"> · new password pending</span>}
                </td>
                {manage && (
                  <td>
                    {mayTouch(u) && (
                      <div className="btn-row" style={{ margin: 0 }}>
                        <button className="btn btn-small" onClick={() => setEditing(u)}>
                          Edit
                        </button>
                        {u.id !== me.id && (
                          <button className="btn btn-small" onClick={() => toggleActive(u)}>
                            {u.isActive ? 'Deactivate' : 'Reactivate'}
                          </button>
                        )}
                        {u.id !== me.id && u.isActive && can(me, P.SESSIONS_REVOKE) && (
                          <button className="btn btn-small btn-ghost" onClick={() => void revokeSessions(u)}>
                            Sign out everywhere
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {!loading && shown.length === 0 && (
              <tr>
                <td colSpan={manage ? 6 : 5} className="muted center">
                  No users found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pending && (
        <ConfirmPassword
          title={pending.title}
          message={pending.message}
          action={pending.action}
          danger={pending.danger}
          onConfirm={pending.run}
          onClose={() => setPending(null)}
        />
      )}
    </div>
  );
}

function UserForm({
  target,
  units,
  isSelf,
  ask,
  onClose,
  onSaved,
}: {
  target: ManagedUser | 'new';
  units: TradeUnit[];
  isSelf: boolean;
  ask: (p: Pending) => void;
  onClose: () => void;
  onSaved: (notice: string) => void;
}) {
  const { user: me } = useAuth();
  const existing = target === 'new' ? null : target;
  const [fullName, setFullName] = useState(existing?.fullName ?? '');
  const [email, setEmail] = useState(existing?.email ?? '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>(existing?.role ?? 'REPORTER');
  const [userType, setUserType] = useState(existing?.userType ?? 'student');
  const [studentNumber, setStudentNumber] = useState(existing?.studentNumber ?? '');
  const [tradeUnitId, setTradeUnitId] = useState(existing?.tradeUnit?.id ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // roles this Super Admin may give
  const roleChoices = ALL_ROLES.filter(
    (r) =>
      (r !== 'SUPER_ADMIN' || can(me, P.ACCOUNTS_MANAGE_SUPER_ADMINS)) &&
      (r !== 'DEVELOPER' || can(me, P.ACCOUNTS_MANAGE_DEVELOPERS)),
  );
  const roleLocked = isSelf || (existing !== null && !can(me, P.ACCOUNTS_ASSIGN_ROLE));

  const isStudent = role === 'REPORTER' && userType === 'student';
  // 9 digits, e.g. 202410231; required for a new student, may stay empty for older accounts
  const studentNumberOk = /^\d{9}$/.test(studentNumber.trim()) || (existing !== null && studentNumber.trim() === '' && !existing.studentNumber);
  const canSave =
    fullName.trim().length >= 2 &&
    email.includes('@') &&
    (existing !== null || password.length >= 8) &&
    (role !== 'TECHNICIAN' || tradeUnitId !== '') &&
    (!isStudent || studentNumberOk);

  async function send(currentPassword?: string) {
    const body = {
      fullName: fullName.trim(),
      email: email.trim(),
      role,
      userType: role === 'REPORTER' ? userType : undefined,
      studentNumber: isStudent ? studentNumber.trim() : undefined,
      tradeUnitId: role === 'TECHNICIAN' ? tradeUnitId : undefined,
      currentPassword,
    };
    if (existing) await api.patch(`/users/${existing.id}`, body);
    else await api.post('/users', { ...body, password });
  }

  async function save() {
    setError(null);
    setNotice(null);
    // making or demoting a Super Admin needs the password again
    const superChange = existing ? (role === 'SUPER_ADMIN') !== (existing.role === 'SUPER_ADMIN') : role === 'SUPER_ADMIN';
    if (superChange) {
      ask({
        title: role === 'SUPER_ADMIN' ? 'Give Super Admin access?' : 'Remove Super Admin access?',
        message:
          role === 'SUPER_ADMIN'
            ? `${fullName.trim()} will be able to manage every account and system setting. Enter your password to confirm.`
            : `${existing?.fullName} will lose Super Admin access and be signed out. Enter your password to confirm.`,
        action: 'Confirm',
        danger: role !== 'SUPER_ADMIN',
        run: async (pw) => {
          await send(pw);
          onSaved(existing ? `${fullName.trim()} was updated.` : `${fullName.trim()} was added.`);
        },
      });
      return;
    }
    if (existing && role !== existing.role && !window.confirm(`Change ${existing.fullName}'s role to ${ROLE_LABEL[role]}? They will be signed out.`)) {
      return;
    }
    setBusy(true);
    try {
      await send();
      onSaved(existing ? `${fullName.trim()} was updated.` : `${fullName.trim()} was added.`);
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  async function resetPassword() {
    if (!existing) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.patch(`/users/${existing.id}/password`, { newPassword });
      setNewPassword('');
      setNotice('Password updated and the user was signed out everywhere. Share the new password securely.');
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  return (
    <div className="card">
      <h2>{existing ? `Edit ${existing.fullName}` : 'Add user'}</h2>
      <div className="form-grid">
        <label className="field">
          Full name
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </label>
        <label className="field">
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {!existing && (
          <label className="field">
            Temporary password (min. 8 characters, a letter and a number)
            <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
        )}
        <label className="field">
          Role
          <select value={role} disabled={roleLocked} onChange={(e) => setRole(e.target.value as Role)}>
            {roleChoices.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        {role === 'REPORTER' && (
          <label className="field">
            User type
            <select value={userType} onChange={(e) => setUserType(e.target.value)}>
              <option value="student">Student</option>
              <option value="faculty">Faculty</option>
              <option value="staff">Staff</option>
            </select>
          </label>
        )}
        {isStudent && (
          <label className="field">
            Student number
            <input
              inputMode="numeric"
              maxLength={9}
              placeholder="e.g. 202410231"
              value={studentNumber}
              onChange={(e) => setStudentNumber(e.target.value.replace(/\D/g, '').slice(0, 9))}
            />
            {studentNumber !== '' && !/^\d{9}$/.test(studentNumber) && <span className="muted small">Must have 9 digits.</span>}
          </label>
        )}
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
      {(role === 'SUPER_ADMIN' || role === 'DEVELOPER') && !existing && (
        <p className="muted small">New Super Admin and Developer accounts must choose their own password at first sign-in.</p>
      )}

      {existing && can(me, P.ACCOUNTS_RESET_PASSWORD) && (
        <div className="section">
          <label className="field">
            Set a new password (min. 8 characters, a letter and a number)
            <input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </label>
          <button className="btn" disabled={busy || newPassword.length < 8} onClick={() => void resetPassword()}>
            Set new password
          </button>
        </div>
      )}

      {error && <p className="error-text">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      <div className="btn-row">
        <button className="btn btn-primary" disabled={busy || !canSave} onClick={() => void save()}>
          {busy ? 'Saving...' : 'Save'}
        </button>
        <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
          Close
        </button>
      </div>
    </div>
  );
}
