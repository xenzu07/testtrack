import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { PRIORITY_LABEL, statusLabel, userTypeLabel } from '../format';
import { useRealtime } from '../socket';
import { ErrorBox, RefreshButton } from '../ui';
import { ChartCard, HBarList, LineChart, SegmentedBar, bucketLabel, formatHours, pct } from '../charts';
import { ExportMenu } from '../ExportMenu';
import { downloadCsv, downloadXlsx, fileStem } from '../export';
import type { Cell, Sheet } from '../export';
import type { AnalyticsOverview, AnalyticsReportRow, PriorityLevel } from '../types';

// date helpers for the period presets (campus time is close enough to the
// browser's for picking whole days; the server does the exact bucketing)
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return iso(d);
};
// the period shown when none is chosen
const DEFAULT_PRESET = '7';
const PRESETS = [
  { id: '7', label: 'Last 7 days', from: () => daysAgo(6) },
  { id: '30', label: 'Last 30 days', from: () => daysAgo(29) },
  { id: '90', label: 'Last 90 days', from: () => daysAgo(89) },
  { id: 'year', label: 'This year', from: () => `${new Date().getFullYear()}-01-01` },
];

export function PeriodFilter({
  params,
  setParams,
}: {
  params: URLSearchParams;
  setParams: (p: URLSearchParams) => void;
}) {
  const preset = params.get('period') ?? (params.get('from') ? 'custom' : DEFAULT_PRESET);
  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next);
  };
  return (
    <>
      <select
        aria-label="Period"
        value={preset}
        onChange={(e) => {
          const p = PRESETS.find((x) => x.id === e.target.value);
          if (p) set({ period: p.id === DEFAULT_PRESET ? null : p.id, from: null, to: null });
          else set({ period: 'custom', from: params.get('from') ?? daysAgo(29), to: params.get('to') ?? iso(new Date()) });
        }}
      >
        {PRESETS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
        <option value="custom">Custom range</option>
      </select>
      {preset === 'custom' && (
        <>
          <input
            type="date"
            aria-label="From"
            className="date-input"
            value={params.get('from') ?? ''}
            max={params.get('to') ?? undefined}
            onChange={(e) => set({ from: e.target.value })}
          />
          <input
            type="date"
            aria-label="To"
            className="date-input"
            value={params.get('to') ?? ''}
            min={params.get('from') ?? undefined}
            onChange={(e) => set({ to: e.target.value })}
          />
        </>
      )}
    </>
  );
}

// the from/to query for the API from the URL
export function rangeQuery(params: URLSearchParams): Record<string, string> {
  const preset = params.get('period');
  const p = PRESETS.find((x) => x.id === (preset ?? (params.get('from') ? null : DEFAULT_PRESET)));
  if (p) return { from: p.from(), to: iso(new Date()) };
  // a link with only from/to (e.g. from the analytics page) is a custom range
  if ((preset === 'custom' || !preset) && params.get('from') && params.get('to')) {
    return { from: params.get('from')!, to: params.get('to')! };
  }
  return { from: daysAgo(6), to: iso(new Date()) }; // last 7 days
}

/** "Nov 1, 2026 to Nov 30, 2026". */
export const periodText = (from: string, to: string) => `${bucketLabel(from, 'day', true)} to ${bucketLabel(to, 'day', true)}`;

/** "Exported Nov 29, 2026, 9:14 AM by GSO Coordinator". */
export function exportedLine(name?: string) {
  const when = new Date().toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });
  return `Exported ${when}${name ? ` by ${name}` : ''} from FaciliTrack`;
}

// change against the period before: "▲ 4 (+25%) vs previous period"
function Delta({ cur, prev, from, to }: { cur: number; prev: number; from: string; to: string }) {
  const diff = cur - prev;
  const tip = `Previous period (${periodText(from, to)}): ${prev}`;
  if (diff === 0)
    return (
      <span className="kpi-delta is-flat" title={tip}>
        Same as previous period
      </span>
    );
  const rel = prev > 0 ? ` (${diff > 0 ? '+' : ''}${Math.round((diff / prev) * 100)}%)` : '';
  return (
    <span className={`kpi-delta ${diff > 0 ? 'is-up' : 'is-down'}`} title={tip}>
      <span aria-hidden="true">{diff > 0 ? '▲' : '▼'}</span> {Math.abs(diff)}
      {rel} vs previous period
    </span>
  );
}

const STATUS_GROUP: Record<string, string> = { Pending: 'pending', Ongoing: 'ongoing', Completed: 'completed' };
const GROUP_LABEL: Record<string, string> = { pending: 'Pending', ongoing: 'Ongoing', completed: 'Completed' };

type Tech = AnalyticsOverview['technicians'][number];
const SORTS: { key: string; label: string; value: (t: Tech) => number | string; num?: boolean }[] = [
  { key: 'name', label: 'Technician', value: (t) => t.fullName.toLowerCase() },
  { key: 'active', label: 'Active now', value: (t) => t.active, num: true },
  { key: 'offered', label: 'Offered', value: (t) => t.offered, num: true },
  { key: 'accepted', label: 'Accepted', value: (t) => t.accepted, num: true },
  { key: 'declined', label: 'Declined', value: (t) => t.declined, num: true },
  { key: 'completed', label: 'Completed', value: (t) => t.completed, num: true },
  { key: 'rate', label: 'Completion rate', value: (t) => t.completionRate ?? -1, num: true },
  { key: 'time', label: 'Median time', value: (t) => t.completionTime.medianHours ?? Number.MAX_VALUE, num: true },
  { key: 'rating', label: 'Rating', value: (t) => t.rating?.average ?? -1, num: true },
];

const round1 = (h: number | null | undefined) => (h === null || h === undefined ? null : Math.round(h * 10) / 10);
const share = (n: number, total: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);

export default function AnalyticsPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: 'completed', desc: true });
  const query = params.toString();

  const apiParams = useCallback(() => {
    const p = new URLSearchParams(query);
    return {
      ...rangeQuery(p),
      categoryId: p.get('category') || undefined,
      building: p.get('building') || undefined,
      status: p.get('status') || undefined,
    };
  }, [query]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<AnalyticsOverview>('/analytics/overview', { params: apiParams() });
      setData(res.data);
    } catch (e) {
      setError(errorMessage(e));
    }
    setLoading(false);
  }, [apiParams]);

  useEffect(() => {
    void load();
  }, [load]);
  // figures follow live changes, without reloading on every event burst
  const [stale, setStale] = useState(false);
  useRealtime(() => setStale(true));

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const t = data?.totals;
  const g = data?.range.granularity ?? 'day';
  const categoryName = data?.options.categories.find((c) => c.id === params.get('category'))?.name;
  const chips = [
    categoryName && { key: 'category', label: categoryName },
    params.get('building') && { key: 'building', label: params.get('building')! },
    params.get('status') && { key: 'status', label: GROUP_LABEL[params.get('status')!] ?? params.get('status')! },
  ].filter(Boolean) as { key: string; label: string }[];
  const filterText = chips.length ? chips.map((c) => c.label).join(' · ') : 'All categories, buildings and statuses';

  const technicians = useMemo(() => {
    const s = SORTS.find((x) => x.key === sort.key) ?? SORTS[0];
    return [...(data?.technicians ?? [])].sort((a, b) => {
      const va = s.value(a);
      const vb = s.value(b);
      const c = va < vb ? -1 : va > vb ? 1 : a.fullName.localeCompare(b.fullName);
      return sort.desc ? -c : c;
    });
  }, [data, sort]);

  // ---------------------------------------------------------------- exports
  const stem = data ? fileStem('facilitrack-analytics', data.range.from, data.range.to) : 'facilitrack-analytics';

  function sheetsFor(d: AnalyticsOverview, reports: AnalyticsReportRow[], truncated: boolean): Sheet[] {
    const tt = d.totals;
    const intro = [
      'FaciliTrack analytics report',
      `CvSU Imus General Services Office · ${periodText(d.range.from, d.range.to)}`,
      `Filters: ${filterText}`,
      exportedLine(user?.fullName),
    ];
    const bucketHead = g === 'day' ? 'Day' : g === 'week' ? 'Week starting' : 'Month starting';
    const counted = (title: string, head: string, items: { label: string; count: number }[]): Sheet => {
      const total = items.reduce((s, i) => s + i.count, 0);
      return {
        name: title,
        intro: [title, periodText(d.range.from, d.range.to)],
        headers: [head, 'Reports', 'Share (%)'],
        rows: items.map((i) => [i.label, i.count, share(i.count, total)]),
      };
    };
    return [
      {
        name: 'Summary',
        intro,
        headers: ['Measure', 'This period', `Previous ${d.range.days} days`, 'How it is counted'],
        widths: [34, 14, 18, 60],
        rows: [
          ['Reports submitted', tt.submitted, d.previous.submitted, 'Reports created in the period'],
          ['Unique problems', tt.uniqueProblems, null, 'Submitted reports not linked as a duplicate'],
          ['Pending', tt.pending, d.previous.pending, 'Submitted or under review, no job order yet'],
          ['Ongoing', tt.ongoing, d.previous.ongoing, 'Assigned, in progress or delayed'],
          ['Completed', tt.completed, d.previous.completed, 'Completed or verified and closed'],
          ['Verified and closed', tt.verified, null, ''],
          [`Unresolved (over ${tt.unresolvedAfterDays} days)`, tt.unresolved, null, `Not completed and submitted more than ${tt.unresolvedAfterDays} days ago`],
          ['Median time to complete (hours)', round1(d.timing.toComplete.medianHours), null, 'From submission to completion'],
          ['Average time to complete (hours)', round1(d.timing.toComplete.avgHours), null, ''],
          ['Median time to first job order (hours)', round1(d.timing.toAssign.medianHours), null, 'From submission to the first job order'],
        ],
      },
      {
        name: 'Over time',
        intro: ['Reports over time', `Per ${g} · ${periodText(d.range.from, d.range.to)}`],
        headers: [bucketHead, 'Submitted', 'Completed'],
        rows: d.series.keys.map((k, i) => [{ day: k }, d.series.submitted[i], d.series.completed[i]]),
      },
      counted('Issue types', 'Issue type', d.byCategory),
      counted('Buildings', 'Building', d.byBuilding),
      counted('Top rooms', 'Room', d.topLocations),
      {
        ...counted('Priority', 'Priority', d.byPriority),
        rows: d.byPriority.map((p) => {
          const total = d.byPriority.reduce((s, i) => s + i.count, 0);
          const hint = PRIORITY_LABEL[p.label as PriorityLevel];
          return [hint ? `${p.label} ${hint}` : p.label, p.count, share(p.count, total)];
        }),
      },
      {
        name: 'Technicians',
        intro: ['Technician workload and completion', 'Active = assigned right now; the other columns are for the period'],
        headers: [
          'Technician',
          'Trade unit',
          'Active now',
          'Delayed',
          'Offered',
          'Accepted',
          'Declined',
          'Decline rate (%)',
          'Completed',
          'Completion rate (%)',
          'Median time to complete (hours)',
          'Average rating (1-5)',
          'Ratings',
        ],
        rows: d.technicians.map((x) => [
          x.fullName,
          x.tradeUnit,
          x.active,
          x.delayed,
          x.offered,
          x.accepted,
          x.declined,
          x.declineRate === null ? null : Math.round(x.declineRate * 100),
          x.completed,
          x.completionRate === null ? null : Math.round(x.completionRate * 100),
          round1(x.completionTime.medianHours),
          x.rating?.average ?? null,
          x.rating?.count ?? 0,
        ]),
      },
      {
        name: 'Reports',
        intro: [
          'Every report submitted in the period',
          truncated ? 'Only the first 5,000 reports are listed; choose a shorter period for the rest.' : `${reports.length} reports`,
        ],
        headers: REPORT_HEADERS,
        rows: reports.map(reportRow),
      },
    ];
  }

  async function fetchReports() {
    const res = await api.get<{ rows: AnalyticsReportRow[]; truncated: boolean }>('/analytics/reports', { params: apiParams() });
    return res.data;
  }

  const exportOptions = [
    {
      label: 'Excel workbook (.xlsx)',
      hint: 'Summary, every chart and the full report list, one sheet each',
      icon: 'sheet' as const,
      run: async () => {
        if (!data) return;
        const r = await fetchReports();
        await downloadXlsx(stem, sheetsFor(data, r.rows, r.truncated));
      },
    },
    {
      label: 'Report list (.csv)',
      hint: 'One row per report, for any spreadsheet app',
      icon: 'csv' as const,
      run: async () => {
        const r = await fetchReports();
        downloadCsv(`${stem}_reports`, REPORT_HEADERS, r.rows.map(reportRow));
      },
    },
    {
      label: 'Print or save as PDF',
      hint: 'A clean printable page of this report',
      icon: 'print' as const,
      run: () => {
        setTimeout(() => window.print(), 50);
      },
    },
  ];

  const sortBy = (key: string) =>
    setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== 'name' && key !== 'time' }));

  return (
    <div className="analytics">
      <div className="page-head">
        <div>
          <h1>Analytics</h1>
          <p className="muted subtitle">
            {data ? periodText(data.range.from, data.range.to) : 'Loading...'}
            {' · '}computed from live records
          </p>
        </div>
        <div className="page-actions">
          {stale && !loading && (
            <button
              type="button"
              className="stale-note"
              onClick={() => {
                setStale(false);
                void load();
              }}
            >
              New activity · update
            </button>
          )}
          <ExportMenu options={exportOptions} disabled={!data} />
          <RefreshButton
            onClick={() => {
              setStale(false);
              void load();
            }}
            loading={loading}
          />
        </div>
      </div>

      {/* printed pages: what this report covers */}
      {data && (
        <div className="print-only print-head">
          <h1>FaciliTrack analytics report</h1>
          <p>CvSU Imus General Services Office · {periodText(data.range.from, data.range.to)}</p>
          <p>Filters: {filterText}</p>
          <p className="muted">{exportedLine(user?.fullName)}</p>
        </div>
      )}

      {/* filters: one row above the charts */}
      <div className="filters analytics-filters">
        <PeriodFilter params={params} setParams={(p) => setParams(p, { replace: true })} />
        <select aria-label="Category" value={params.get('category') ?? ''} onChange={(e) => set('category', e.target.value)}>
          <option value="">All categories</option>
          {data?.options.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select aria-label="Building" value={params.get('building') ?? ''} onChange={(e) => set('building', e.target.value)}>
          <option value="">All buildings</option>
          {data?.options.buildings.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <select aria-label="Status" value={params.get('status') ?? ''} onChange={(e) => set('status', e.target.value)}>
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="ongoing">Ongoing</option>
          <option value="completed">Completed</option>
        </select>
        {[...params.keys()].length > 0 && (
          <button className="btn btn-ghost" onClick={() => setParams({}, { replace: true })}>
            Reset all
          </button>
        )}
      </div>
      {chips.length > 0 && (
        <div className="filter-chips" aria-label="Active filters">
          <span className="muted small">Showing only</span>
          {chips.map((c) => (
            <button key={c.key} type="button" className="filter-chip" onClick={() => set(c.key, '')} aria-label={`Remove filter ${c.label}`}>
              {c.label}
              <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}

      {error && <ErrorBox message={error} onRetry={() => void load()} />}

      {!data && loading && !error && (
        <div className="kpis" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={`kpi skeleton-kpi${i === 0 ? ' kpi-hero' : ''}`}>
              <span className="skeleton-line short" />
              <span className="skeleton-line tall" />
              <span className="skeleton-line" />
            </div>
          ))}
        </div>
      )}

      {data && t && (
        <div className={loading ? 'is-refreshing' : undefined} aria-busy={loading}>
          <div className="kpis">
            <div className="kpi kpi-hero">
              <span className="kpi-label">Reports submitted</span>
              <strong className="kpi-value">{t.submitted}</strong>
              <span className="kpi-sub">{t.uniqueProblems} unique problems (linked duplicates counted once)</span>
              <Delta cur={t.submitted} prev={data.previous.submitted} from={data.previous.from} to={data.previous.to} />
            </div>
            <div className="kpi">
              <span className="kpi-label">Pending</span>
              <strong className="kpi-value">{t.pending}</strong>
              <span className="kpi-sub">no job order yet</span>
              <Delta cur={t.pending} prev={data.previous.pending} from={data.previous.from} to={data.previous.to} />
            </div>
            <div className="kpi">
              <span className="kpi-label">Ongoing</span>
              <strong className="kpi-value">{t.ongoing}</strong>
              <span className="kpi-sub">assigned, in progress or delayed</span>
              <Delta cur={t.ongoing} prev={data.previous.ongoing} from={data.previous.from} to={data.previous.to} />
            </div>
            <div className="kpi">
              <span className="kpi-label">Completed</span>
              <strong className="kpi-value">{t.completed}</strong>
              <span className="kpi-sub">{t.verified} verified and closed</span>
              <Delta cur={t.completed} prev={data.previous.completed} from={data.previous.from} to={data.previous.to} />
            </div>
            <div className={`kpi${t.unresolved > 0 ? ' kpi-warn' : ''}`}>
              <span className="kpi-label">Unresolved</span>
              <strong className="kpi-value">{t.unresolved}</strong>
              <span className="kpi-sub">open for more than {t.unresolvedAfterDays} days</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Time to complete</span>
              <strong className="kpi-value">{formatHours(data.timing.toComplete.medianHours)}</strong>
              <span className="kpi-sub">
                median · average {formatHours(data.timing.toComplete.avgHours)} · to first job order{' '}
                {formatHours(data.timing.toAssign.medianHours)}
              </span>
            </div>
          </div>

          <h2 className="section-label">Reports</h2>
          {t.submitted === 0 && data.series.completed.every((n) => n === 0) ? (
            <div className="card empty-period">
              <strong>No reports in this period</strong>
              <p className="muted">
                {chips.length ? 'Nothing matches these filters. ' : ''}Try a longer period
                {chips.length ? ' or remove a filter' : ''}.
              </p>
              <div className="btn-row">
                <button type="button" className="btn" onClick={() => set('period', 'year')}>
                  Show this year
                </button>
                {chips.length > 0 && (
                  <button type="button" className="btn btn-ghost" onClick={() => setParams({}, { replace: true })}>
                    Reset all filters
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <ChartCard
                title="Status of reports submitted in this period"
                hint={params.get('status') ? undefined : 'Select a part of the bar to show only those reports'}
                csvName={`${stem}_status`}
                table={{
                  headers: ['Status', 'Reports'],
                  rows: [
                    ['Pending', t.pending],
                    ['Ongoing', t.ongoing],
                    ['Completed', t.completed],
                  ],
                }}
              >
                <SegmentedBar
                  parts={[
                    { label: 'Pending', value: t.pending, slot: 1 },
                    { label: 'Ongoing', value: t.ongoing, slot: 2 },
                    { label: 'Completed', value: t.completed, slot: 3 },
                  ]}
                  onSelect={params.get('status') ? undefined : (label) => set('status', STATUS_GROUP[label])}
                />
              </ChartCard>

              <ChartCard
                title="Reports over time"
                subtitle={`Submitted vs completed per ${g}`}
                csvName={`${stem}_over-time`}
                table={{
                  headers: [g === 'day' ? 'Day' : g === 'week' ? 'Week of' : 'Month', 'Submitted', 'Completed'],
                  rows: data.series.keys.map((k, i) => [bucketLabel(k, g, true), data.series.submitted[i], data.series.completed[i]]),
                }}
              >
                <LineChart
                  keys={data.series.keys}
                  granularity={g}
                  series={[
                    { label: 'Submitted', slot: 1, values: data.series.submitted },
                    { label: 'Completed', slot: 2, values: data.series.completed },
                  ]}
                />
              </ChartCard>
            </>
          )}

          {t.submitted > 0 && (
            <>
              <h2 className="section-label">What and where</h2>
              <div className="grid-2 viz-grid-2">
                <ChartCard
                  title="Most common issue types"
                  hint={categoryName ? undefined : 'Select one to show only that issue type'}
                  csvName={`${stem}_issue-types`}
                  table={{ headers: ['Category', 'Reports'], rows: data.byCategory.map((c) => [c.label, c.count]) }}
                >
                  <HBarList
                    items={data.byCategory}
                    onSelect={categoryName ? undefined : (it) => it.id && set('category', it.id)}
                    selectHint="Click to show only this issue type"
                  />
                </ChartCard>
                <ChartCard
                  title="By building"
                  hint={params.get('building') ? undefined : 'Select one to show only that building'}
                  csvName={`${stem}_buildings`}
                  table={{ headers: ['Building', 'Reports'], rows: data.byBuilding.map((b) => [b.label, b.count]) }}
                >
                  <HBarList
                    items={data.byBuilding}
                    onSelect={params.get('building') ? undefined : (it) => set('building', it.label)}
                    selectHint="Click to show only this building"
                  />
                </ChartCard>
                <ChartCard
                  title="Most reported rooms"
                  subtitle="Top 8 locations"
                  csvName={`${stem}_rooms`}
                  table={{ headers: ['Location', 'Reports'], rows: data.topLocations.map((l) => [l.label, l.count]) }}
                >
                  <HBarList items={data.topLocations} />
                </ChartCard>
                <ChartCard
                  title="By priority"
                  subtitle="Computed priority (P1 most important)"
                  csvName={`${stem}_priority`}
                  table={{ headers: ['Priority', 'Reports'], rows: data.byPriority.map((p) => [p.label, p.count]) }}
                >
                  <HBarList
                    items={data.byPriority.map((p) => ({
                      label: p.label,
                      hint: PRIORITY_LABEL[p.label as PriorityLevel],
                      count: p.count,
                    }))}
                  />
                </ChartCard>
              </div>
            </>
          )}

          <h2 className="section-label">Technicians</h2>
          <ChartCard title="Technician workload and completion" subtitle="Active = assigned to them right now; other columns are for this period" wide>
            <div className="table-wrap">
              <table className="table table-responsive tech-table">
                <thead>
                  <tr>
                    {SORTS.map((s) => (
                      <th
                        key={s.key}
                        className={s.num ? 'num' : ''}
                        aria-sort={sort.key === s.key ? (sort.desc ? 'descending' : 'ascending') : 'none'}
                      >
                        <button type="button" className={`th-sort${sort.key === s.key ? ' is-sorted' : ''}`} onClick={() => sortBy(s.key)}>
                          {s.label}
                          <span className="th-arrow" aria-hidden="true">
                            {sort.key === s.key ? (sort.desc ? '↓' : '↑') : '↕'}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {technicians.map((x) => (
                    <tr key={x.id}>
                      <td data-label="Technician">
                        <Link to={`/analytics/technicians/${x.id}?${new URLSearchParams(rangeQuery(params)).toString()}`}>
                          <strong>{x.fullName}</strong>
                        </Link>
                        <div className="cell-sub">{x.tradeUnit ?? 'No trade unit'}</div>
                      </td>
                      <td data-label="Active now" className="num">
                        <span>
                          {x.active}
                          {x.delayed > 0 && <span className="cell-sub block">{x.delayed} delayed</span>}
                        </span>
                      </td>
                      <td data-label="Offered" className="num">{x.offered}</td>
                      <td data-label="Accepted" className="num">{x.accepted}</td>
                      <td data-label="Declined" className="num">
                        <span>
                          {x.declined}
                          {x.declineRate !== null && x.declined > 0 && (
                            <span className="cell-sub block">{pct(x.declineRate)} of answers</span>
                          )}
                        </span>
                      </td>
                      <td data-label="Completed" className="num">{x.completed}</td>
                      <td data-label="Completion rate" className="num">
                        <span className="rate-cell">
                          {pct(x.completionRate)}
                          {x.completionRate !== null && (
                            <span className="rate-bar" aria-hidden="true">
                              <span style={{ width: `${Math.round(x.completionRate * 100)}%` }} />
                            </span>
                          )}
                        </span>
                      </td>
                      <td data-label="Median time" className="num">{formatHours(x.completionTime.medianHours)}</td>
                      <td data-label="Rating" className="num">
                        {x.rating?.average != null ? (
                          <span title={`${x.rating.count} ${x.rating.count === 1 ? 'rating' : 'ratings'} in this period`}>
                            <span className="star" aria-hidden="true">★</span> {x.rating.average.toFixed(1)}
                            <span className="cell-sub block">{x.rating.count} {x.rating.count === 1 ? 'rating' : 'ratings'}</span>
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>

          <details className="card definitions">
            <summary>How these numbers are calculated</summary>
            <ul>
              <li>All figures come from the live database for the selected period, in campus time.</li>
              <li><b>Pending</b>: submitted or under review. <b>Ongoing</b>: assigned, in progress or delayed. <b>Completed</b>: completed or verified.</li>
              <li>The small arrows compare with the same number of days just before this period, with the same filters.</li>
              <li><b>Unresolved</b>: not completed and submitted more than {t.unresolvedAfterDays} days ago.</li>
              <li><b>Completed over time</b> counts reports by the day their work was completed.</li>
              <li><b>Time to complete</b>: from submission to completion. <b>To first job order</b>: from submission to the first job order.</li>
              <li>Technician <b>completion rate</b>: of the jobs they accepted in this period, the share now completed. <b>Time to complete</b> starts when they accepted. <b>Rating</b>: reporters' 1 to 5 ratings given in this period.</li>
              <li>Job orders cancelled because two reports were the same problem are never counted.</li>
            </ul>
          </details>
        </div>
      )}
    </div>
  );
}

// one row per report, shared by the Excel sheet and the CSV file
const REPORT_HEADERS = [
  'Submitted',
  'Issue type',
  'Building',
  'Floor',
  'Room',
  'Reported by',
  'Reporter type',
  'Status',
  'Priority',
  'Linked duplicate',
  'Job Order Form',
  'Job order',
  'Trade unit',
  'Technician',
  'Job order created',
  'Target date',
  'Completed',
  'Verified',
  'Hours to complete',
  'Rating (1-5)',
];

function reportRow(r: AnalyticsReportRow): Cell[] {
  return [
    { dt: r.submittedAt },
    r.category,
    r.building,
    r.floor,
    r.room,
    r.reporter,
    r.reporterType ? userTypeLabel(r.reporterType) : null,
    r.linkedDuplicate ? 'Closed (linked duplicate)' : statusLabel(r.status),
    r.priority,
    r.linkedDuplicate,
    r.formNo,
    r.jobOrderNo,
    r.tradeUnit,
    r.technician,
    r.jobOrderAt ? { dt: r.jobOrderAt } : null,
    r.targetDate ? { day: r.targetDate } : null,
    r.completedAt ? { dt: r.completedAt } : null,
    r.verifiedAt ? { dt: r.verifiedAt } : null,
    r.hoursToComplete,
    r.rating,
  ];
}
