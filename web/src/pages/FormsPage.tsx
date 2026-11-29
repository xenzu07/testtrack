import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { ArchiveAcceptedNote, ArchiveSwitch, useArchiveInfo } from '../archive';
import { PRIORITIES, PRIORITY_FROM_URGENCY, PRIORITY_LABEL, formatDateTime, timeAgo } from '../format';
import { useRealtime } from '../socket';
import { Breadcrumb, ErrorBox, FilterTabs, RefreshButton, FormStatusBadge, UrgencyAsPriority } from '../ui';
import type { FormStatus, JobOrderFormView, PriorityLevel } from '../types';

const STATUSES: FormStatus[] = ['SUBMITTED', 'RECEIVED', 'RETURNED', 'APPROVED'];
const LABEL: Record<FormStatus, string> = {
  SUBMITTED: 'New',
  RECEIVED: 'Received',
  RETURNED: 'Returned',
  APPROVED: 'Accepted',
};

// Job Order Forms signed and sent by reporters, newest first.
export default function FormsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // the archive: accepted forms moved out of the everyday list
  const archived = params.get('view') === 'archived';
  const { info: archiveInfo, reload: reloadArchive } = useArchiveInfo();
  const status = (params.get('status') ?? '') as FormStatus | '';
  const [search, setSearch] = useState(params.get('q') ?? '');
  const priority = (PRIORITIES as string[]).includes(params.get('priority') ?? '') ? (params.get('priority') as PriorityLevel) : '';
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const [forms, setForms] = useState<JobOrderFormView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setForms(
        (await api.get<JobOrderFormView[]>('/job-order-forms', { params: archived ? { archived: 'true' } : undefined })).data,
      );
    } catch (e) {
      setError(errorMessage(e));
    }
    setLoading(false);
  }, [archived]);

  useEffect(() => {
    void load();
  }, [load]);
  useRealtime((e) => {
    if (e.kind === 'form.submitted' || e.kind === 'form.updated') void load();
  });

  const counts = useMemo(
    () => Object.fromEntries(STATUSES.map((s) => [s, forms.filter((f) => f.status === s).length])) as Record<FormStatus, number>,
    [forms],
  );
  // the tab counts always reflect the full list; search and priority narrow the rows
  const matching = useMemo(() => {
    const q = search.trim().toLowerCase();
    return forms.filter(
      (f) =>
        (!status || f.status === status) &&
        (!q ||
          [
            f.formNo,
            f.requesterName,
            f.department,
            f.contactNumber,
            f.categoryName,
            f.locationText,
            f.workRequested,
            f.report?.jobOrder?.jobOrderNo ?? '',
          ].some((v) => (v ?? '').toLowerCase().includes(q))),
    );
  }, [forms, status, search]);
  // how many of the forms in view have each priority (shown in the menu)
  const byPriority = useMemo(
    () =>
      Object.fromEntries(
        PRIORITIES.map((p) => [p, matching.filter((f) => PRIORITY_FROM_URGENCY[f.urgency] === p).length]),
      ) as Record<PriorityLevel, number>,
    [matching],
  );
  const shown = priority ? matching.filter((f) => PRIORITY_FROM_URGENCY[f.urgency] === priority) : matching;
  const narrowed = Boolean(search.trim() || priority);

  return (
    <div>
      {archived && <Breadcrumb parent="Forms" to="/forms" current="Archive" />}
      <div className="page-head" style={archived ? { marginTop: 8 } : undefined}>
        <div>
          <h1>{archived ? 'Archived forms' : 'Job Order Forms'}</h1>
          <p className="muted subtitle">
            {archived
              ? 'Accepted forms moved out of the list. Open one to see it or restore it.'
              : 'Signed requests from reporters. Receive, accept or return each one.'}
          </p>
        </div>
        <div className="page-actions">
          <ArchiveSwitch
            archived={archived}
            count={archiveInfo?.formsArchived}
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
        <FilterTabs
          label="Status"
          value={status}
          onChange={(v) => setParam('status', v)}
          items={[
            { value: '', label: 'All', count: forms.length },
            ...STATUSES.map((s) => ({ value: s, label: LABEL[s], count: counts[s], alert: s === 'SUBMITTED' })),
          ]}
        />
      )}
      {!archived && status === 'APPROVED' && (
        <ArchiveAcceptedNote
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
          placeholder="Search forms"
          aria-label="Search form number, requester, department, issue, place or job order"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setParam('q', e.target.value);
          }}
        />
        <select aria-label="Priority" value={priority} onChange={(e) => setParam('priority', e.target.value)}>
          <option value="">All priorities</option>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p} {PRIORITY_LABEL[p]} ({byPriority[p]})
            </option>
          ))}
        </select>
        {narrowed && (
          <button
            className="btn btn-ghost"
            onClick={() => {
              setSearch('');
              const next = new URLSearchParams(params);
              next.delete('q');
              next.delete('priority');
              setParams(next, { replace: true });
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {error && <ErrorBox message={error} onRetry={() => void load()} />}
      {!error && shown.length > 0 && <p className="click-hint">Select a row to open the form.</p>}
      {!error && (
        <div className="card table-wrap">
          <table className="table table-responsive table-clickable">
            <thead>
              <tr>
                <th>Form</th>
                <th>Requester</th>
                <th>Work requested</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Job order</th>
                <th>Submitted</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((f) => (
                <tr key={f.id} onClick={() => navigate(`/forms/${f.id}`)}>
                  <td data-label="Form">
                    <Link to={`/forms/${f.id}`} onClick={(e) => e.stopPropagation()}>
                      {f.formNo}
                    </Link>
                    {f.revision > 1 && <div className="cell-sub">revision {f.revision}</div>}
                  </td>
                  <td data-label="Requester">
                    {f.requesterName}
                    <div className="cell-sub">{f.department}</div>
                  </td>
                  <td data-label="Work requested" className="wrap">
                    {f.categoryName} · {f.locationText}
                  </td>
                  <td data-label="Priority">
                    <UrgencyAsPriority urgency={f.urgency} />
                  </td>
                  <td data-label="Status">
                    {f.archivedAt ? <span className="badge f-ARCHIVED">Archived</span> : <FormStatusBadge status={f.status} />}
                  </td>
                  <td data-label="Job order">
                    {f.report?.jobOrder && f.report.jobOrder.status !== 'CANCELLED' ? f.report.jobOrder.jobOrderNo : <span className="muted">Not yet issued</span>}
                  </td>
                  <td data-label="Submitted" className="muted" title={formatDateTime(f.submittedAt)}>
                    {timeAgo(f.submittedAt)}
                  </td>
                </tr>
              ))}
              {!loading && shown.length === 0 && (
                <tr className="row-empty">
                  <td colSpan={7} className="muted center">
                    {forms.length === 0
                      ? archived
                        ? 'Nothing archived yet. Accepted forms arrive here automatically or when you archive them.'
                        : 'No Job Order Forms yet.'
                      : narrowed
                        ? `No ${priority ? `${priority} ${PRIORITY_LABEL[priority]} ` : ''}forms${search.trim() ? ` match “${search.trim()}”` : ''}${status ? ` in ${LABEL[status]}` : ''}.`
                        : 'No forms with this status.'}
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
