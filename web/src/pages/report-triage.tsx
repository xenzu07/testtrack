// Phase 5 panels for the report page: priority (with review/override) and
// the technician recommendation.
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import { MAX_PRIORITY_SCORE, PRIORITIES, PRIORITY_LABEL, REVIEW_FLAG_LABEL, formatDateTime } from '../format';
import { Flag } from '../ui';
import type {
  PriorityDetails,
  PriorityLevel,
  Recommendation,
  Report,
} from '../types';

/* ---------------------------------------------------------------- priority */

const PenIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
  </svg>
);

const priorityName = (p: PriorityLevel | null | undefined) => (p ? `${p} ${PRIORITY_LABEL[p]}` : 'Not scored');

// shown as a tab of the report's side card
export function PriorityPanel({ report, onChanged }: { report: Report; onChanged: () => void }) {
  const [data, setData] = useState<PriorityDetails | null>(null);
  const [editing, setEditing] = useState(false);
  const [level, setLevel] = useState<PriorityLevel | 'AUTO'>('AUTO');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData((await api.get<PriorityDetails>(`/reports/${report.id}/priority`)).data);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [report.id]);

  useEffect(() => {
    void load();
  }, [load, report.priority, report.needsReview]);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      setData((await api.post<PriorityDetails>(`/reports/${report.id}/priority`, body)).data);
      setEditing(false);
      setReason('');
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  if (!data) return error ? <p className="error-text">{error}</p> : <p className="muted">Loading...</p>;

  // reports scored before the corroboration factor was removed still carry
  // it (always 0 points); it is no longer part of the score
  const factors = (data.priorityFactors ?? []).filter((f) => f.key !== 'corroboration');
  const overridden = data.priorityLocked && data.priority !== data.autoPriority;
  // the server never lets a safety hazard drop below P2
  const blocked = (p: PriorityLevel) => report.safetyHazard === true && (p === 'P3' || p === 'P4');
  const unchanged = level === 'AUTO' ? !data.priorityLocked : level === data.priority;
  const startEdit = (to: PriorityLevel | 'AUTO') => {
    setLevel(to);
    setReason('');
    setEditing(true);
  };

  return (
    <>
      <div className="card-head">
        <span className="muted small">
          {overridden ? 'Set by a coordinator' : 'Calculated by the system from the report'}
        </span>
        <span className="head-badges">
          {data.needsReview && <Flag kind="warn">Needs review</Flag>}
          <span className={`badge p-${data.priority ?? 'none'}`}>
            {priorityName(data.priority)}
            {!overridden && data.priorityScore !== null && ` · score ${data.priorityScore} of ${MAX_PRIORITY_SCORE}`}
          </span>
        </span>
      </div>

      {data.reviewFlags.length > 0 && (
        <ul className="flag-list">
          {data.reviewFlags.map((f) => (
            <li key={f}>{REVIEW_FLAG_LABEL[f] ?? f}</li>
          ))}
        </ul>
      )}

      <details className="disclosure" open>
        <summary>How this priority was calculated</summary>
        <table className="table factors">
          <tbody>
            {factors.map((f) => (
              <tr key={f.key}>
                <td>
                  {f.label}
                  <div className="cell-sub">{f.value}</div>
                </td>
                <td>
                  <span className="bar" aria-hidden="true">
                    <span style={{ width: `${(f.points / f.max) * 100}%` }} />
                  </span>
                </td>
                <td className="num">
                  {f.points} / {f.max}
                </td>
              </tr>
            ))}
            {data.priorityScore !== null && (
              <tr>
                <td>
                  <strong>Total score</strong>
                </td>
                <td />
                <td className="num">
                  <strong>
                    {data.priorityScore} / {MAX_PRIORITY_SCORE}
                  </strong>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="muted small">
          P1 Critical from 70 · P2 High from 50 · P3 Medium from 30 · P4 Low below 30. A safety
          hazard is never below P2.
        </p>
      </details>

      {!editing && !overridden && (
        <div className="pri-change">
          <div>
            <strong>{data.needsReview ? 'Is this priority right?' : 'Disagree with this priority?'}</strong>
            <span className="muted small">
              {data.needsReview ? 'Confirm it, or override it with a reason.' : 'Override it with a reason.'}
            </span>
          </div>
          {data.needsReview && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void send({ action: 'confirm' })}>
              Confirm {data.priority}
            </button>
          )}
          <button type="button" className="btn" disabled={busy} onClick={() => startEdit(data.priority ?? 'AUTO')}>
            <PenIcon />
            Change priority
          </button>
        </div>
      )}

      {!editing && overridden && (
        <div className="pri-change">
          <div>
            <strong>Changed to {priorityName(data.priority)} by a coordinator</strong>
            <span className="muted small">
              The system calculated {priorityName(data.autoPriority)}
              {data.priorityScore !== null && ` (score ${data.priorityScore} of ${MAX_PRIORITY_SCORE})`}.
            </span>
          </div>
          <button type="button" className="btn" disabled={busy} onClick={() => startEdit(data.priority ?? 'AUTO')}>
            <PenIcon />
            Change
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => startEdit('AUTO')}>
            Revert to calculated
          </button>
        </div>
      )}

      {editing && (
        <div className="pri-edit">
          <div className="pri-edit-head">
            <strong>{level === 'AUTO' ? 'Revert to calculated' : 'Set priority'}</strong>
            <span className="muted small">Currently {priorityName(data.priority)}</span>
          </div>
          {level === 'AUTO' ? (
            <p className="muted small pri-note">
              The priority goes back to the calculated {priorityName(data.autoPriority)} and follows the
              report again.
            </p>
          ) : (
            <>
              <div className="seg-grid" role="radiogroup" aria-label="Priority">
                {PRIORITIES.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={level === p}
                    disabled={blocked(p)}
                    className={`seg${blocked(p) ? ' is-off' : level === p ? ' is-on' : ''}`}
                    onClick={() => setLevel(p)}
                  >
                    <span className={`seg-dot d-${p}`} />
                    <strong>{p}</strong>
                    <span>{PRIORITY_LABEL[p]}</span>
                  </button>
                ))}
              </div>
              {report.safetyHazard === true && (
                <p className="muted small pri-note">
                  P3 and P4 are unavailable because this report is a safety hazard.
                </p>
              )}
            </>
          )}
          <label className="field-label" htmlFor="pri-reason">
            Reason (recorded)
          </label>
          <textarea
            id="pri-reason"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={level === 'AUTO' ? 'Why the calculated priority is right after all' : 'Why the calculated priority is wrong'}
          />
          <div className="pri-edit-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || unchanged || reason.trim().length < 5}
              onClick={() => void send({ action: 'adjust', priority: level === 'AUTO' ? null : level, reason })}
            >
              {level === 'AUTO' ? 'Revert priority' : 'Save priority'}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && <p className="error-text">{error}</p>}

      {data.priorityAdjustments.length > 0 && (
        <div className="section">
          <h2>Priority changes</h2>
          <ul className="item-list">
            {data.priorityAdjustments.map((a) => (
              <li key={a.id} className="assignment-row">
                <span className="item-main">
                  <strong>
                    {a.fromPriority ?? '—'} → {a.toPriority}
                  </strong>
                  <span className="decline-reason">“{a.reason}”</span>
                  <span className="muted">
                    {a.adjustedBy.fullName} · {formatDateTime(a.createdAt)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.reviewedAt && data.reviewedBy && (
        <p className="muted small pri-reviewed">
          Last reviewed by {data.reviewedBy.fullName} · {formatDateTime(data.reviewedAt)}
        </p>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- recommendation */

// shown in the "Review and assign" panel; the coordinator always decides
export function RecommendationBox({
  reportId,
  tradeUnitId,
  onRecommend,
}: {
  reportId: string;
  tradeUnitId: string;
  onRecommend: (technicianId: string) => void;
}) {
  const [data, setData] = useState<Recommendation | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Recommendation>(`/reports/${reportId}/recommendation`, { params: { tradeUnitId } })
      .then((r) => {
        if (cancelled) return;
        setData(r.data);
        if (r.data.recommended) onRecommend(r.data.recommended.id);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      });
    return () => {
      cancelled = true;
    };
    // onRecommend is stable enough for a one-time preselect per unit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportId, tradeUnitId]);

  if (!data) return null;
  if (!data.recommended) {
    const allFull = data.candidates.length > 0 && data.candidates.every((c) => c.atLimit || c.declinedThisJob);
    return (
      <p className="notice">
        No technician can be recommended for {data.tradeUnit.name} right now
        {allFull ? ': everyone qualified is at the active-job limit or declined this job.' : '.'}
      </p>
    );
  }
  const others = data.candidates.filter((c) => c.id !== data.recommended!.id).slice(0, 3);
  return (
    <div className="recommend">
      <div>
        <span className="small muted">Recommended technician</span>
        <strong>{data.recommended.fullName}</strong>
        <span className="small">{data.recommended.reasons.join(' · ')}</span>
      </div>
      {others.length > 0 && (
        <span className="small muted">
          Next: {others.map((o) => `${o.fullName}${o.declinedThisJob ? ' (declined)' : o.atLimit ? ' (full)' : ''}`).join(', ')}
        </span>
      )}
      <span className="small muted">Preselected below. Change it if you know better.</span>
    </div>
  );
}
