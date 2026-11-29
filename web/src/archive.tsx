// Archive pieces shared by the Job Orders and Job Order Forms lists: the
// "Archive (n)" switch, and the note that closed work is archived
// automatically, with a button to archive it all now.
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from './api';
import { useRealtime } from './socket';
import type { ArchiveInfo } from './types';

export function useArchiveInfo() {
  const [info, setInfo] = useState<ArchiveInfo | null>(null);
  const load = useCallback(async () => {
    try {
      setInfo((await api.get<ArchiveInfo>('/archive')).data);
    } catch {
      // the lists still work without it
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useRealtime(() => {
    void load();
  });
  return { info, reload: load };
}

export const ArchiveIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="5" rx="1.5" />
    <path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9" />
    <path d="M10 13h4" />
  </svg>
);

/** Header button: open the archive, or go back to the list. */
export function ArchiveSwitch({
  archived,
  count,
  onChange,
}: {
  archived: boolean;
  count: number | undefined;
  onChange: (archived: boolean) => void;
}) {
  return archived ? (
    <button type="button" className="btn archive-switch" onClick={() => onChange(false)}>
      Back to list
    </button>
  ) : (
    <button type="button" className="btn archive-switch" onClick={() => onChange(true)} title="Finished work moved out of this list">
      <ArchiveIcon />
      Archive{count !== undefined && <span className="tab-count">{count}</span>}
    </button>
  );
}

/** "Closed work is archived automatically after N days" + archive it all now. */
export function ArchiveClosedNote({
  info,
  what,
  onArchived,
}: {
  info: ArchiveInfo | null;
  /** "closed job orders", "forms of closed reports" */
  what: string;
  onArchived: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  if (!info) return null;

  async function archiveAll() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ archived: number }>('/archive/closed');
      setDone(res.data.archived);
      setConfirming(false);
      onArchived();
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  const auto =
    info.autoAfterDays > 0
      ? `${what[0].toUpperCase()}${what.slice(1)} move to the archive automatically ${info.autoAfterDays} days after closing.`
      : `${what[0].toUpperCase()}${what.slice(1)} stay here until you archive them.`;

  return (
    <div className="archive-note" role="status">
      <ArchiveIcon size={18} />
      <span className="archive-note-text">
        {done !== null ? `Archived ${done} ${done === 1 ? 'report' : 'reports'}. ` : ''}
        {auto}
      </span>
      {info.closedWaiting > 0 &&
        (confirming ? (
          <span className="archive-confirm">
            <span>
              Archive all {info.closedWaiting} closed {info.closedWaiting === 1 ? 'report' : 'reports'} now?
            </span>
            <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => void archiveAll()}>
              {busy ? 'Archiving...' : 'Archive'}
            </button>
            <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </span>
        ) : (
          <button type="button" className="btn btn-small" onClick={() => setConfirming(true)}>
            Archive all closed now ({info.closedWaiting})
          </button>
        ))}
      {error && <span className="error-text small">{error}</span>}
    </div>
  );
}
