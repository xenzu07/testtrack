import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { PRIORITIES, PRIORITY_LABEL, REVIEW_FLAG_LABEL, locationText, timeAgo } from '../format';
import { useRealtime } from '../socket';
import { ErrorBox, RefreshButton, Flag, PriorityBadge } from '../ui';
import type { RoutingQueue, RoutingQueueItem } from '../types';

// Reports waiting for a job order, most important first, each with the
// recommended trade unit and technician. Each opens on its report page, where
// the coordinator accepts the reporter's signed request and assigns it.
export default function RoutingQueuePage() {
  const [queue, setQueue] = useState<RoutingQueue | null>(null);
  const [loading, setLoading] = useState(true);
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  // P1-P4, or "none" for reports the system has not scored yet
  const priority = params.get('priority') ?? '';
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      setQueue((await api.get<RoutingQueue>('/routing/queue')).data);
    } catch (e) {
      setError(errorMessage(e));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtime(() => {
    void load();
  });

  const all = useMemo(() => queue?.items ?? [], [queue]);
  // search first, so the priority menu can say how many of those match
  const matching = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return all;
    return all.filter((r) =>
      [
        r.category.name,
        locationText(r.location),
        r.reporter.fullName,
        r.description,
        r.proposedTradeUnit.name,
        r.recommendedTechnician?.fullName ?? '',
      ].some((v) => v.toLowerCase().includes(q)),
    );
  }, [all, search]);
  const countOf = (p: string) => matching.filter((r) => (r.priority ?? 'none') === p).length;
  const items = priority ? matching.filter((r) => (r.priority ?? 'none') === priority) : matching;
  const narrowed = Boolean(search.trim() || priority);
  const priorityText = priority === 'none' ? 'not scored' : priority ? `${priority} ${PRIORITY_LABEL[priority as keyof typeof PRIORITY_LABEL]}` : '';

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Pending Reports</h1>
          <p className="muted subtitle">
            Reports waiting for a job order, highest priority first. Open one to accept its request
            and assign it.
          </p>
        </div>
        <div className="page-actions">
          <RefreshButton onClick={() => void load()} loading={loading} />
        </div>
      </div>

      {error && <ErrorBox message={error} onRetry={() => void load()} />}
      {queue && queue.linkedDuplicatesWaiting > 0 && (
        <p className="muted">
          {queue.linkedDuplicatesWaiting === 1 ? '1 report linked as a duplicate is' : `${queue.linkedDuplicatesWaiting} reports linked as duplicates are`} not listed: they are
          handled with their original report.
        </p>
      )}

      {all.length > 0 && (
        <div className="filters">
          <input
            className="search"
            type="search"
            placeholder="Search pending reports"
            aria-label="Search issue, place, reporter, description, trade unit or technician"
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
                {p} {PRIORITY_LABEL[p]} ({countOf(p)})
              </option>
            ))}
            {(countOf('none') > 0 || priority === 'none') && <option value="none">Not scored ({countOf('none')})</option>}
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
          {narrowed && (
            <span className="muted small">
              Showing {items.length} of {all.length}
            </span>
          )}
        </div>
      )}

      {queue && all.length === 0 && (
        <div className="card">
          <p className="muted center">Nothing waiting. Every report has a job order.</p>
        </div>
      )}
      {queue && all.length > 0 && items.length === 0 && (
        <div className="card">
          <p className="muted center">
            No {priorityText ? `${priorityText} ` : ''}pending reports{search.trim() ? ` match “${search.trim()}”` : ''}.
          </p>
        </div>
      )}

      <div className="qlist">
        {items.map((r) => {
          const reasons = [
            ...(r.needsReview ? r.reviewFlags.map((f) => REVIEW_FLAG_LABEL[f] ?? f) : []),
            ...(r.openDuplicateFlags > 0 && !r.reviewFlags.includes('possible_duplicate')
              ? [REVIEW_FLAG_LABEL.possible_duplicate]
              : []),
          ];
          const why = impactTags(r);
          const tech = r.recommendedTechnician;
          return (
            <article key={r.id} className="card qcard">
              <div className="q-head">
                <div className="q-titlewrap">
                  <div className="q-title">
                    <PriorityBadge priority={r.priority} />
                    <Link to={`/reports/${r.id}`}>{r.category.name}</Link>
                  </div>
                  <p className="q-loc">
                    {locationText(r.location)} · {r.reporter.fullName} · {timeAgo(r.createdAt)}
                  </p>
                </div>
                <div className="q-act">
                  {reasons.length > 0 ? (
                    <Link className="btn btn-primary btn-small" to={`/reports/${r.id}`} title={reasons.join(' · ')}>
                      Review first
                    </Link>
                  ) : (
                    <Link className="btn btn-primary btn-small" to={`/reports/${r.id}`}>
                      Open
                    </Link>
                  )}
                </div>
              </div>

              <div className="q-body">
                {why.length > 0 && (
                  <div className="why">
                    {why.map((w) => (
                      <span key={w.label}>
                        <QIcon name={w.icon} size={15} />
                        {w.label}
                      </span>
                    ))}
                  </div>
                )}
                <p className="q-desc">{r.description}</p>
              </div>

              <div className="q-foot">
                <div className="q-cell">
                  <span className="q-ic">
                    <QIcon name="tool" size={16} />
                  </span>
                  <span>
                    <span className="q-k">Trade unit</span>
                    <strong>{r.proposedTradeUnit.name}</strong>
                  </span>
                </div>
                <div className="q-cell">
                  {tech ? (
                    <span className="q-av" aria-hidden="true" style={{ background: TRADE_COLOR[r.proposedTradeUnit.name] ?? '#4f6258' }}>
                      {initials(tech.fullName)}
                    </span>
                  ) : (
                    <span className="q-av q-none" aria-hidden="true">?</span>
                  )}
                  <span>
                    <span className="q-k">Recommended technician</span>
                    {tech ? (
                      <>
                        <strong>{tech.fullName}</strong>
                        <span className="q-m">{tech.reasons.join(' · ')}</span>
                      </>
                    ) : (
                      <>
                        <strong className="muted">No qualified technician available</strong>
                        <span className="q-m">You can assign one later</span>
                      </>
                    )}
                  </span>
                </div>
                {(r.needsReview || r.openDuplicateFlags > 0 || r._count.duplicates > 0) && (
                  <div className="q-flags">
                    {r.needsReview && <Flag kind="warn">Needs review</Flag>}
                    {r.openDuplicateFlags > 0 && (
                      <Flag kind="danger">May be the same problem as another report</Flag>
                    )}
                    {r._count.duplicates > 0 && (
                      <Flag kind="info">
                        {r._count.duplicates} linked {r._count.duplicates === 1 ? 'report' : 'reports'}
                      </Flag>
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w) && !w.endsWith('.'))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';

// avatar colour by trade, as on the technician app's trade icons
const TRADE_COLOR: Record<string, string> = {
  Electrical: '#2f6fe0',
  Plumbing: '#12927a',
  Mechanical: '#7b55d9',
  Carpentry: '#4f6258',
  Masonry: '#d6456a',
  Painting: '#d9711a',
};

const PEOPLE_TAG = ['Just the reporter', '2–10 people affected', '11–50 people affected', 'More than 50 people affected'];

// neutral reason tags: what the reporter said about the impact
function impactTags(r: RoutingQueueItem): { icon: string; label: string }[] {
  const tags: { icon: string; label: string }[] = [];
  if (r.safetyHazard) tags.push({ icon: 'hazard', label: 'Safety hazard' });
  if (r.blocksUse === true) tags.push({ icon: 'blocked', label: 'Area unusable' });
  else if (r.blocksUse === false) tags.push({ icon: 'ok', label: 'Area still usable' });
  const people = PEOPLE_TAG[r.affectedPeople ?? -1];
  if (people) tags.push({ icon: 'people', label: people });
  return tags;
}

const Q_ICONS: Record<string, ReactNode> = {
  hazard: <><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></>,
  blocked: <><circle cx="12" cy="12" r="9" /><path d="m5.6 5.6 12.8 12.8" /></>,
  ok: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
  people: <><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21 20c0-2.8-1.7-5.1-4-5.8" /></>,
  tool: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" />,
};

function QIcon({ name, size }: { name: string; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {Q_ICONS[name]}
    </svg>
  );
}
