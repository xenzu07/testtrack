import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from './api';

/**
 * Asks for the signed-in user's own password before a sensitive change
 * (deactivating an account, making or demoting a Super Admin). The server
 * checks it again; this only collects it.
 */
export function ConfirmPassword({
  title,
  message,
  action,
  danger = false,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  action: string;
  danger?: boolean;
  onConfirm: (password: string) => Promise<void>;
  onClose: () => void;
}) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onConfirm(password);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal card" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{title}</h2>
        <p>{message}</p>
        <form onSubmit={(e) => void submit(e)}>
          <label className="field">
            Your password
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          </label>
          {error && <p className="error-text">{error}</p>}
          <div className="btn-row">
            <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} type="submit" disabled={busy || !password}>
              {busy ? 'Working...' : action}
            </button>
            <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
