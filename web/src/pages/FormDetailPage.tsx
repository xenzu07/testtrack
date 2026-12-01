import { useCallback, useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { formatDateTime } from '../format';
import { useRealtime } from '../socket';
import { Breadcrumb, CvsuLetterhead, ErrorBox, Flag, FormStatusBadge, UrgencyAsPriority, RefreshButton } from '../ui';
import { ArchiveIcon, useArchiveInfo } from '../archive';
import type { JobOrderFormView } from '../types';

export default function FormDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [form, setForm] = useState<JobOrderFormView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'approve' | 'decline' | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      setForm((await api.get<JobOrderFormView>(`/job-order-forms/${id}`)).data);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);
  useRealtime((e) => {
    if (form && e.reportId === form.reportId) void load();
  });

  async function act(action: 'receive' | 'approve' | 'decline') {
    setBusy(true);
    setActionError(null);
    try {
      const body = action === 'decline' ? { reason: note } : action === 'approve' ? { note } : undefined;
      setForm((await api.post<JobOrderFormView>(`/job-order-forms/${id}/${action}`, body)).data);
      setMode(null);
      setNote('');
    } catch (e) {
      setActionError(errorMessage(e));
      void load();
    }
    setBusy(false);
  }

  async function downloadPdf() {
    setActionError(null);
    try {
      const res = await api.get<Blob>(`/job-order-forms/${id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${form?.formNo ?? 'job-order-form'}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      setActionError(errorMessage(e));
    }
  }

  if (error) return <ErrorBox message={error} onRetry={() => void load()} />;
  if (!form) return <p className="muted">Loading...</p>;

  const open = form.status === 'SUBMITTED' || form.status === 'RECEIVED';
  const job = form.report?.jobOrder && form.report.jobOrder.status !== 'CANCELLED' ? form.report.jobOrder : null;

  return (
    <div>
      <Breadcrumb
        parent="Forms"
        to="/forms"
        middle={form.archivedAt ? { label: 'Archive', to: '/forms?view=archived' } : undefined}
        current={form.formNo}
      />
      <div className="page-head" style={{ marginTop: 8 }}>
        <div>
          <h1>
            {form.formNo}
            {form.revision > 1 && <span className="muted small"> revision {form.revision}</span>}
          </h1>
          <p className="muted subtitle">
            Job Order Form from {form.requesterName} · <Link to={`/reports/${form.reportId}`}>open the report</Link>
          </p>
        </div>
        <div className="head-badges">
          {form.archivedAt ? <span className="badge f-ARCHIVED">Archived</span> : <FormStatusBadge status={form.status} />}
          <RefreshButton onClick={() => void load()} />
        </div>
      </div>

      <div className="card letterhead-card">
        <CvsuLetterhead />
        <div className="letterhead-title">Job Order Request Form</div>
      </div>

      <div className="grid-2">
        <div>
          <div className="card">
            <h2>Requesting party</h2>
            <dl className="kv" style={{ marginTop: 0 }}>
              <dt>Name</dt>
              <dd>{form.requesterName}</dd>
              <dt>Position</dt>
              <dd>{form.requesterType ?? 'Not specified'}</dd>
              <dt>Department / office</dt>
              <dd>{form.department}</dd>
              <dt>Contact number</dt>
              <dd>{form.contactNumber}</dd>
              <dt>Email</dt>
              <dd>{form.requesterEmail}</dd>
            </dl>
          </div>

          <div className="card">
            <h2>Work requested</h2>
            <dl className="kv" style={{ marginTop: 0 }}>
              <dt>Category</dt>
              <dd>{form.categoryName}</dd>
              <dt>Location</dt>
              <dd>{form.locationText}</dd>
              <dt>Priority</dt>
              <dd>
                <UrgencyAsPriority urgency={form.urgency} long />
              </dd>
              <dt>Description</dt>
              <dd>{form.workRequested}</dd>
              {form.notes && (
                <>
                  <dt>Notes</dt>
                  <dd>{form.notes}</dd>
                </>
              )}
            </dl>
          </div>

          <div className="card">
            <h2>Signature</h2>
            {form.signatureUrl ? (
              <img className="signature" src={form.signatureUrl} alt={`Signature of ${form.requesterName}`} />
            ) : (
              <p className="muted">Signature unavailable right now. Reload to try again.</p>
            )}
            <div className="head-badges" style={{ justifyContent: 'flex-start' }}>
              {form.integrityOk ? (
                <Flag kind="ok">Unchanged since signing</Flag>
              ) : (
                <Flag kind="danger">Changed after signing: do not rely on this form</Flag>
              )}
              <span className="muted small">
                Signed by {form.requesterName} on {formatDateTime(form.signedAt)} · certified true and correct
              </span>
            </div>
          </div>
        </div>

        <div>
          <div className="card">
            <div className="card-head">
              <h2>Processing</h2>
              {open && <span className="action-tag">Action needed</span>}
            </div>
            <ol className="timeline">
              <li style={{ '--dot': 'var(--st-assigned)' } as CSSProperties}>
                <div className="tl-head">
                  <span className="tl-status">Submitted</span>
                  <span className="tl-time">{formatDateTime(form.submittedAt)}</span>
                </div>
                <p>Revision {form.revision}</p>
              </li>
              {form.receivedAt ? (
                <li style={{ '--dot': 'var(--st-review)' } as CSSProperties}>
                  <div className="tl-head">
                    <span className="tl-status">Received</span>
                    <span className="tl-time">{formatDateTime(form.receivedAt)}</span>
                  </div>
                  {form.receivedBy && <p>{form.receivedBy.fullName}</p>}
                </li>
              ) : (
                open && (
                  <li style={{ '--dot': 'var(--st-cancelled)' } as CSSProperties}>
                    <div className="tl-head">
                      <span className="tl-status" style={{ color: 'var(--muted)' }}>Received</span>
                      <span className="tl-time">Not yet</span>
                    </div>
                  </li>
                )
              )}
              {form.decidedAt && (
                <li
                  style={{ '--dot': form.status === 'APPROVED' ? 'var(--st-completed)' : 'var(--st-cancelled)' } as CSSProperties}
                >
                  <div className="tl-head">
                    <span className="tl-status">{form.status === 'APPROVED' ? 'Approved' : form.status === 'RETURNED' ? 'Returned for changes' : 'Declined'}</span>
                    <span className="tl-time">{formatDateTime(form.decidedAt)}</span>
                  </div>
                  {form.decidedBy && <p>{form.decidedBy.fullName}</p>}
                  {form.decisionNote && <p>“{form.decisionNote}”</p>}
                </li>
              )}
            </ol>
            <p className="small">
              Job order: {job ? <Link to={`/reports/${form.reportId}`}>{job.jobOrderNo}</Link> : 'not yet created'}
            </p>

            {open && !mode && (
              <div className="btn-row">
                <button className="btn btn-primary" disabled={busy} onClick={() => setMode('approve')}>
                  Approve
                </button>
                {form.status === 'SUBMITTED' && (
                  <button className="btn" disabled={busy} onClick={() => void act('receive')}>
                    Mark received
                  </button>
                )}
                <button className="btn btn-ghost" disabled={busy} onClick={() => setMode('decline')}>
                  Decline request
                </button>
              </div>
            )}
            {open && mode && (
              <div className="section">
                <label className="field">
                  {mode === 'decline' ? 'Why is the request declined? The reporter will see this. (required)' : 'Remarks (optional)'}
                  <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
                </label>
                <div className="btn-row">
                  <button
                    className="btn btn-primary"
                    disabled={busy || (mode === 'decline' && note.trim().length < 5)}
                    onClick={() => void act(mode)}
                  >
                    {mode === 'decline' ? 'Decline and notify reporter' : 'Approve form'}
                  </button>
                  <button className="btn btn-ghost" disabled={busy} onClick={() => setMode(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {form.status === 'DECLINED' && (
              <p className="notice">This request was declined and the reporter was notified. No job order will be made.</p>
            )}
            {actionError && <p className="error-text">{actionError}</p>}
          </div>

          {(form.status === 'APPROVED' || form.status === 'DECLINED') && <FormArchiveCard form={form} onChanged={() => void load()} />}

          <div className="card">
            <h2>Printable copy</h2>
            <p className="muted">The signed form with its fingerprint, ready to print for the GSO file.</p>
            <button type="button" className="btn" onClick={() => void downloadPdf()}>
              Download printable form (PDF)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// An accepted form leaves the Forms list some days after acceptance, or now.
function FormArchiveCard({ form, onChanged }: { form: JobOrderFormView; onChanged: () => void }) {
  const { info } = useArchiveInfo();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const days = info?.formAutoAfterDays ?? 0;

  async function change(archive: boolean) {
    setBusy(true);
    setError(null);
    try {
      if (archive) await api.post(`/archive/forms/${form.id}`);
      else await api.delete(`/archive/forms/${form.id}`);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  return (
    <div className="card">
      <div className="card-head">
        <h2>Archive</h2>
        {form.archivedAt && <span className="badge f-ARCHIVED">Archived</span>}
      </div>
      {form.archivedAt ? (
        <>
          <p className="muted">
            Archived {formatDateTime(form.archivedAt)}
            {form.archivedBy ? ` by ${form.archivedBy.fullName}` : ' automatically'}. It is hidden from the Forms list; the
            report and its job order are not affected.
          </p>
          <button type="button" className="btn" disabled={busy} onClick={() => void change(false)}>
            {busy ? 'Restoring...' : 'Restore to list'}
          </button>
          {days > 0 && <p className="muted small" style={{ margin: '10px 0 0' }}>Restored forms are archived again {days} days later.</p>}
        </>
      ) : (
        <>
          <p className="muted">
            {days > 0 ? `Accepted forms move to the archive automatically ${days} days after acceptance. ` : ''}
            Archive it now to take it out of the Forms list; the report and its job order are not affected.
          </p>
          <button type="button" className="btn" disabled={busy} onClick={() => void change(true)}>
            <ArchiveIcon />
            {busy ? 'Archiving...' : 'Archive now'}
          </button>
        </>
      )}
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}
