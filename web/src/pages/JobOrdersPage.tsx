import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { ArchiveClosedNote, ArchiveSwitch, useArchiveInfo } from '../archive';
import {
  STATUSES,
  URGENCY_RANK,
  formatDate,
  isAwaitingReply,
  isDeclined,
  isOverdue,
  isUnassigned,
  locationText,
  priorityRank,
  statusLabel,
} from '../format';
import { Breadcrumb, AssignmentFlag, ErrorBox, FilterTabs, Flag, PriorityBadge, QuickFilters, RefreshButton, StatusBadge } from '../ui';
import type { JobOrder, Status } from '../types';
import { useRealtime } from '../socket';

type QuickFlag = '' | 'overdue' | 'unassigned' | 'declined' | 'pending';
const FLAG_TEST: Record<Exclude<QuickFlag, ''>, (j: JobOrder) => boolean> = {
  overdue: isOverdue,
  unassigned: isUnassigned,
  declined: isDeclined,
  pending: isAwaitingReply,
};
// cancelled duplicates are not listed (the server leaves them out): the work
// continues under the kept job order
const JOB_STATUSES: Status[] = STATUSES.filter((s) => s !== 'SUBMITTED' && s !== 'UNDER_REVIEW');

export default function JobOrdersPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [jobs, setJobs] = useState<JobOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // the archive: finished job orders moved out of the everyday list
  const archived = params.get('view') === 'archived';
  const { info: archiveInfo, reload: reloadArchive } = useArchiveInfo();
  const status = (params.get('status') ?? '') as Status | '';
  const flag = (params.get('flag') ?? '') as QuickFlag;
  const unitId = params.get('unit') ?? '';
  const [search, setSearch] = useState(params.get('q') ?? '');

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  // all job orders are loaded once; filtering happens here so the counts on
  // the status tiles always reflect the full list
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<JobOrder[]>('/job-orders', { params: archived ? { archived: 'true' } : undefined });
      setJobs(res.data);
    } catch (e) {
      setError(errorMessage(e));
    }
    setLoading(false);
  }, [archived]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtime(() => {
    void load();
  });

  const counts = useMemo(() => {
    const c = Object.fromEntries(JOB_STATUSES.map((s) => [s, 0])) as Record<Status, number>;
    jobs.forEach((j) => {
      if (j.status in c) c[j.status] += 1;
    });
    return {
      ...c,
      overdue: jobs.filter(isOverdue).length,
      unassigned: jobs.filter(isUnassigned).length,
      declined: jobs.filter(isDeclined).length,
      pending: jobs.filter(isAwaitingReply).length,
    };
  }, [jobs]);

  const units = useMemo(() => {
    const m = new Map<string, string>();
    jobs.forEach((j) => m.set(j.tradeUnit.id, j.tradeUnit.name));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [jobs]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs
      .filter(
        (j) =>
          (!status || j.status === status) &&
          (!unitId || j.tradeUnit.id === unitId) &&
          (!flag || FLAG_TEST[flag](j)) &&
          (!q ||
            [
              j.jobOrderNo,
              j.report.category.name,
              locationText(j.report.location),
              j.technician?.fullName ?? '',
            ].some((v) => v.toLowerCase().includes(q))),
      )
      .sort(
        // declined (needs action) and overdue first, then most urgent, then newest
        (a, b) =>
          Number(isDeclined(b)) - Number(isDeclined(a)) ||
          Number(isOverdue(b)) - Number(isOverdue(a)) ||
          priorityRank(a.report.priority) - priorityRank(b.report.priority) ||
          URGENCY_RANK[a.report.urgency] - URGENCY_RANK[b.report.urgency] ||
          b.createdAt.localeCompare(a.createdAt),
      );
  }, [jobs, status, unitId, flag, search]);

  const filtered = Boolean(status || unitId || flag || search);

  return (
    <div>
      {archived && <Breadcrumb parent="Job Orders" to="/job-orders" current="Archive" />}
      <div className="page-head" style={archived ? { marginTop: 8 } : undefined}>
        <div>
          <h1>{archived ? 'Archived job orders' : 'Job Orders'}</h1>
          <p className="muted subtitle">
            {archived
              ? `${shown.length} of ${jobs.length} archived job order${jobs.length === 1 ? '' : 's'}. Open one to see it or restore it to the list.`
              : `${shown.length} of ${jobs.length} job order${jobs.length === 1 ? '' : 's'}, overdue and highest priority first`}
          </p>
        </div>
        <div className="page-actions">
          <ArchiveSwitch
            archived={archived}
            count={archiveInfo?.archived}
            onChange={(a) => {
              setSearch('');
              setParams(a ? { view: 'archived' } : {}, { replace: true });
            }}
          />
          <RefreshButton
            onClick={() => {
              void load();
              void reloadArchive();
            }}
            loading={loading}
          />
        </div>
      </div>

      {!archived && (
        <>
          <FilterTabs
          label="Status"
          value={status}
          onChange={(v) => setParam('status', v)}
          items={[
            { value: '', label: 'All', count: jobs.length },
            ...JOB_STATUSES.map((s) => ({ value: s, label: statusLabel(s), count: counts[s] })),
          ]}
        />
        <QuickFilters
          value={flag}
          onChange={(v) => setParam('flag', v)}
          items={[
            { value: 'overdue', label: 'Overdue', count: counts.overdue },
            { value: 'declined', label: 'Declined', count: counts.declined },
            { value: 'unassigned', label: 'No technician', count: counts.unassigned },
            { value: 'pending', label: 'Awaiting reply', count: counts.pending },
          ]}
        />
        </>
      )}
      {!archived && status === 'CLOSED' && (
        <ArchiveClosedNote
          info={archiveInfo}
          onArchived={() => {
            void load();
            void reloadArchive();
          }}
        />
      )}

      <div className="filters">
        <input
          className="search"
          type="search"
          placeholder="Search job orders"
          aria-label="Search job number, issue, place or technician"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setParam('q', e.target.value);
          }}
        />
        <select value={unitId} onChange={(e) => setParam('unit', e.target.value)}>
          <option value="">All trade units</option>
          {units.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        {filtered && (
          <button
            className="btn btn-ghost"
            onClick={() => {
              setSearch('');
              setParams({}, { replace: true });
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {error && <ErrorBox message={error} onRetry={() => void load()} />}

      {!error && shown.length > 0 && <p className="click-hint">Select a row to open the job order.</p>}
      {!error && (
        <div className="card table-wrap">
          <table className="table table-responsive table-clickable">
            <thead>
              <tr>
                <th>Job order</th>
                <th>Issue</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Technician</th>
                <th>Target date</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((j) => {
                const overdue = isOverdue(j);
                return (
                  <tr
                    key={j.id}
                    onClick={() => navigate(`/reports/${j.reportId}`)}
                    className={j.report.priority === 'P1' && j.status !== 'CLOSED' && j.status !== 'CANCELLED' ? 'row-critical' : ''}
                  >
                    <td data-label="Job order">
                      <strong>{j.jobOrderNo}</strong>
                      <div className="cell-sub">{j.tradeUnit.name}</div>
                    </td>
                    <td data-label="Issue" className="wrap">
                      <Link to={`/reports/${j.reportId}`} onClick={(e) => e.stopPropagation()}>
                        {j.report.category.name}
                      </Link>
                      <div className="cell-sub">{locationText(j.report.location)}</div>
                    </td>
                    <td data-label="Priority">
                      <PriorityBadge priority={j.report.priority} />
                    </td>
                    <td data-label="Status">
                      {archived ? <span className="badge f-ARCHIVED">Archived</span> : <StatusBadge status={j.status} />}
                    </td>
                    <td data-label="Technician">
                      {j.technician?.fullName ?? <span className="muted">No technician</span>}
                      <div style={{ marginTop: 4 }}>
                        <AssignmentFlag job={j} />
                      </div>
                      {isDeclined(j) && j.assignments?.[0]?.declineReason && (
                        <div className="cell-sub">
                          {j.assignments[0].technician.fullName}: “{j.assignments[0].declineReason}”
                        </div>
                      )}
                    </td>
                    <td data-label="Target date">
                      {formatDate(j.targetDate)}
                      {overdue && <> <Flag kind="danger">Overdue</Flag></>}
                    </td>
                  </tr>
                );
              })}
              {!loading && shown.length === 0 && (
                <tr className="row-empty">
                  <td colSpan={6} className="muted center">
                    {jobs.length === 0
                      ? archived
                        ? 'Nothing archived yet. Closed job orders arrive here automatically or when you archive them.'
                        : 'No job orders yet.'
                      : 'No job orders match the current filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
