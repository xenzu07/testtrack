import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, errorMessage } from "../api";
import { formatDateTime, locationText } from "../format";
import { Breadcrumb, ErrorBox, PriorityBadge, RefreshButton } from "../ui";
import {
  ChartCard,
  ColumnChart,
  bucketLabel,
  formatHours,
  pct,
} from "../charts";
import { PeriodFilter, exportedLine, periodText, rangeQuery } from "./AnalyticsPage";
import { useAuth } from "../auth";
import { useNavSection } from "../navSection";
import { ExportMenu } from "../ExportMenu";
import { downloadCsv, downloadXlsx, fileStem } from "../export";
import type { Cell, Sheet } from "../export";
import type { TechnicianAnalytics } from "../types";

const ANSWER: Record<string, string> = {
  PENDING: "Waiting for reply",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  CANCELLED: "Withdrawn",
};

const HISTORY_HEADERS = [
  "Job order",
  "Job order status",
  "Issue type",
  "Location",
  "Priority",
  "Answer",
  "Decline reason",
  "Offered",
  "Answered",
  "Completed",
  "Hours to complete",
];

const historyRow = (h: TechnicianAnalytics["history"][number]): Cell[] => [
  h.jobOrder.jobOrderNo,
  h.jobOrder.status.replace("_", " ").toLowerCase(),
  h.jobOrder.report.category.name,
  locationText(h.jobOrder.report.location),
  h.jobOrder.report.priority,
  ANSWER[h.status] ?? h.status,
  h.declineReason,
  { dt: h.assignedAt },
  h.respondedAt ? { dt: h.respondedAt } : null,
  h.completedAt ? { dt: h.completedAt } : null,
  h.hoursToComplete,
];

export default function TechnicianAnalyticsPage() {
  const { user } = useAuth();
  useNavSection("/technicians"); // its breadcrumb is Technicians
  const { id } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<TechnicianAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const query = params.toString();

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.get<TechnicianAnalytics>(
        `/analytics/technicians/${id}`,
        {
          params: rangeQuery(new URLSearchParams(query)),
        },
      );
      setData(res.data);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id, query]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorBox message={error} onRetry={() => void load()} />;
  if (!data) return <p className="muted">Loading...</p>;
  const g = data.range.granularity;
  const j = data.jobs;
  const name = data.technician.fullName;
  const stem = fileStem(`${name} performance`, data.range.from, data.range.to);
  const round1 = (h: number | null) => (h === null ? null : Math.round(h * 10) / 10);

  const sheets = (): Sheet[] => [
    {
      name: "Summary",
      intro: [
        `${name}: performance`,
        `${data.technician.tradeUnit?.name ?? "No trade unit"} · ${periodText(data.range.from, data.range.to)}`,
        exportedLine(user?.fullName),
      ],
      headers: ["Measure", "Value", "How it is counted"],
      widths: [34, 12, 60],
      rows: [
        ["Jobs completed", j.completed, "Jobs whose work was completed in the period"],
        ["Offers", data.offers.total, "Jobs offered in the period"],
        ["Accepted", data.offers.accepted, ""],
        ["Declined", data.offers.declined, ""],
        ["Waiting for reply", data.offers.waiting, ""],
        ["Withdrawn", data.offers.withdrawn, ""],
        ["Active now", j.active, "Jobs assigned right now (any period)"],
        ["Completion rate (%)", j.completionRate === null ? null : Math.round(j.completionRate * 100), "Of the jobs accepted in the period, the share now completed"],
        ["Average time to complete (hours)", round1(j.completionTime.avgHours), "From accepting the job to completing it"],
        ["Median time to complete (hours)", round1(j.completionTime.medianHours), ""],
        ["Reporter rating (1-5)", data.rating.average, `${data.rating.count} ratings in the period`],
        ["Reporter rating, all time (1-5)", data.rating.allTimeAverage, `${data.rating.allTimeCount} ratings`],
      ],
    },
    {
      name: "Over time",
      intro: ["Jobs accepted and completed", `Per ${g} · ${periodText(data.range.from, data.range.to)}`],
      headers: [g === "day" ? "Day" : g === "week" ? "Week starting" : "Month starting", "Accepted", "Completed"],
      rows: data.series.keys.map((k, i) => [{ day: k }, data.series.accepted[i], data.series.completed[i]]),
    },
    {
      name: "Job history",
      intro: ["Job history", "Latest 50 assignments, any period"],
      headers: HISTORY_HEADERS,
      rows: data.history.map(historyRow),
    },
  ];

  return (
    <div className="analytics">
      <Breadcrumb parent="Technicians" to="/technicians" current={data.technician.fullName} />
      <div className="print-only print-head">
        <h1>{name}: performance</h1>
        <p>
          {data.technician.tradeUnit?.name ?? "No trade unit"} · {periodText(data.range.from, data.range.to)}
        </p>
        <p className="muted">{exportedLine(user?.fullName)}</p>
      </div>
      <div className="page-head" style={{ marginTop: 8 }}>
        <div>
          <h1>{data.technician.fullName}</h1>
          <p className="muted subtitle">
            {data.technician.tradeUnit?.name ?? "No trade unit"}
            {data.technician.roles.length > 0 &&
              ` · survey roles: ${data.technician.roles.map((r) => r.name).join(", ")}`}
            {" · "}
            {bucketLabel(data.range.from, "day", true)} to{" "}
            {bucketLabel(data.range.to, "day", true)}
          </p>
        </div>
        <div className="page-actions">
          <ExportMenu
            options={[
              {
                label: "Excel workbook (.xlsx)",
                hint: "Summary, jobs over time and job history",
                icon: "sheet",
                run: () => downloadXlsx(stem, sheets()),
              },
              {
                label: "Job history (.csv)",
                hint: "The latest 50 assignments",
                icon: "csv",
                run: () => downloadCsv(`${stem}_jobs`, HISTORY_HEADERS, data.history.map(historyRow)),
              },
              {
                label: "Print or save as PDF",
                hint: "A clean printable page",
                icon: "print",
                run: () => {
                  setTimeout(() => window.print(), 50);
                },
              },
            ]}
          />
          <RefreshButton onClick={() => void load()} />
        </div>
      </div>

      <div className="filters">
        <PeriodFilter
          params={params}
          setParams={(p) => setParams(p, { replace: true })}
        />
      </div>

      <div className="kpis">
        <div className="kpi kpi-hero">
          <span className="kpi-label">Jobs completed</span>
          <strong className="kpi-value">{j.completed}</strong>
          <span className="kpi-sub">in this period</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Assigned (offers)</span>
          <strong className="kpi-value">{data.offers.total}</strong>
          <span className="kpi-sub">
            {data.offers.accepted} accepted · {data.offers.declined} declined
            {data.offers.waiting > 0 && ` · ${data.offers.waiting} waiting`}
            {data.offers.withdrawn > 0 &&
              ` · ${data.offers.withdrawn} withdrawn`}
          </span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Active now</span>
          <strong className="kpi-value">{j.active}</strong>
          <span className="kpi-sub">pending work, any period</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Completion rate</span>
          <strong className="kpi-value">{pct(j.completionRate)}</strong>
          <span className="kpi-sub">
            of {j.acceptedInPeriod} {j.acceptedInPeriod === 1 ? 'job' : 'jobs'} accepted in this period
          </span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Time to complete</span>
          <strong className="kpi-value">
            {formatHours(j.completionTime.avgHours)}
          </strong>
          <span className="kpi-sub">
            average from acceptance · median{" "}
            {formatHours(j.completionTime.medianHours)}
          </span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Reporter rating</span>
          <strong className="kpi-value">
            {data.rating.average == null ? "—" : `${data.rating.average.toFixed(1)}`}
            {data.rating.average != null && <span className="kpi-unit"> / 5</span>}
          </strong>
          <span className="kpi-sub">
            {data.rating.count > 0
              ? `from ${data.rating.count} ${data.rating.count === 1 ? "reporter" : "reporters"} in this period`
              : "no ratings in this period"}
            {data.rating.allTimeCount > data.rating.count &&
              ` · all time ${data.rating.allTimeAverage!.toFixed(1)}`}
          </span>
        </div>
      </div>

      <ChartCard
        title="Jobs completed over time"
        subtitle={`Per ${g}; the table view also lists jobs accepted`}
        csvName={`${stem}_over-time`}
        table={{
          headers: [
            g === "day" ? "Day" : g === "week" ? "Week of" : "Month",
            "Accepted",
            "Completed",
          ],
          rows: data.series.keys.map((k, i) => [
            bucketLabel(k, g, true),
            data.series.accepted[i],
            data.series.completed[i],
          ]),
        }}
      >
        <ColumnChart
          keys={data.series.keys}
          values={data.series.completed}
          label="Jobs completed"
          granularity={g}
        />
      </ChartCard>

      <div className="card">
        <div className="card-head">
          <h2>Job history</h2>
          <span className="muted small">latest 50 assignments, any period</span>
        </div>
        <div className="table-wrap">
          <table className="table table-responsive">
            <thead>
              <tr>
                <th>Job order</th>
                <th>Issue</th>
                <th>Priority</th>
                <th>Answer</th>
                <th>Offered</th>
                <th>Completed</th>
                <th className="num">Time to complete</th>
              </tr>
            </thead>
            <tbody>
              {data.history.map((h) => (
                <tr key={h.id}>
                  <td data-label="Job order">
                    <Link to={`/reports/${h.jobOrder.reportId}`}>
                      {h.jobOrder.jobOrderNo}
                    </Link>
                    <div className="cell-sub">
                      {h.jobOrder.status.replace("_", " ").toLowerCase()}
                    </div>
                  </td>
                  <td data-label="Issue">
                    {h.jobOrder.report.category.name}
                    <div className="cell-sub">
                      {locationText(h.jobOrder.report.location)}
                    </div>
                  </td>
                  <td data-label="Priority">
                    <PriorityBadge priority={h.jobOrder.report.priority} />
                  </td>
                  <td data-label="Answer">
                    {ANSWER[h.status] ?? h.status}
                    {h.declineReason && (
                      <div className="cell-sub">“{h.declineReason}”</div>
                    )}
                  </td>
                  <td data-label="Offered">{formatDateTime(h.assignedAt)}</td>
                  <td data-label="Completed">
                    {h.completedAt ? formatDateTime(h.completedAt) : "—"}
                  </td>
                  <td data-label="Time" className="num">
                    {formatHours(h.hoursToComplete)}
                  </td>
                </tr>
              ))}
              {data.history.length === 0 && (
                <tr className="row-empty">
                  <td colSpan={7} className="muted center">
                    No assignments yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
