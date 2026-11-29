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

/** "... move to the archive automatically after N days" + archive them all now. */
export function ArchiveNote({
  text,
  count,
  noun,
  endpoint,
  onArchived,
}: {
  /** what happens automatically, e.g. "Accepted forms move to the archive 7 days after acceptance." */
  text: string;
  /** how many could be archived now */
  count: number;
  /** [one, many], e.g. ['accepted form', 'accepted forms'] */
  noun: [string, string];
  /** POST endpoint that archives them all */
  endpoint: string;
  onArchived: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const word = (n: number) => (n === 1 ? noun[0] : noun[1]);

  async function archiveAll() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ archived: number }>(endpoint);
      setDone(res.data.archived);
      setConfirming(false);
      onArchived();
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  return (
    <div className="archive-note" role="status">
      <ArchiveIcon size={18} />
      <span className="archive-note-text">
        {done !== null ? `Archived ${done} ${word(done)}. ` : ''}
        {text}
      </span>
      {count > 0 &&
        (confirming ? (
          <span className="archive-confirm">
            <span>
              Archive all {count} {word(count)} now?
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
            Archive all now ({count})
          </button>
        ))}
      {error && <span className="error-text small">{error}</span>}
    </div>
  );
}

/** Job Orders (Closed tab): closed reports archive after N days. */
export function ArchiveClosedNote({ info, onArchived }: { info: ArchiveInfo | null; onArchived: () => void }) {
  if (!info) return null;
  return (
    <ArchiveNote
      text={
        info.autoAfterDays > 0
          ? `Closed job orders move to the archive automatically ${info.autoAfterDays} days after closing.`
          : 'Closed job orders stay here until you archive them.'
      }
      count={info.closedWaiting}
      noun={['closed job order', 'closed job orders']}
      endpoint="/archive/closed"
      onArchived={onArchived}
    />
  );
}

/** Job Order Forms (Accepted tab): accepted forms archive after N days. */
export function ArchiveAcceptedNote({ info, onArchived }: { info: ArchiveInfo | null; onArchived: () => void }) {
  if (!info) return null;
  return (
    <ArchiveNote
      text={
        info.formAutoAfterDays > 0
          ? `Accepted forms move to the archive automatically ${info.formAutoAfterDays} days after acceptance.`
          : 'Accepted forms stay here until you archive them.'
      }
      count={info.formsWaiting}
      noun={['accepted form', 'accepted forms']}
      endpoint="/archive/forms/accepted"
      onArchived={onArchived}
    />
  );
}
