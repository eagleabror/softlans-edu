import { useState } from "react";
import { Link } from "react-router-dom";
import {
  CalendarClock,
  TrendingDown,
  TriangleAlert,
  UserMinus,
} from "lucide-react";
import type {
  AtRiskView,
  ChurnSignal,
  ChurnSummaryView,
  StudentLeaveReason,
} from "@softlans/contracts";
import {
  DataTable,
  EmptyState,
  PageHeading,
  Stat,
  StatusBadge,
} from "../../components/ui";
import { Loaded, useLoad } from "../learning/shared";
import { leaveReasonLabels } from "./leaveReasons";
import "./Churn.css";

const reasonLabel = (r: StudentLeaveReason | "unknown" | null) =>
  r && r !== "unknown" ? leaveReasonLabels[r] : "Sabab ko‘rsatilmagan";
const signalLabels: Record<ChurnSignal, string> = {
  low_attendance: "Davomat past",
  absent_streak: "Oxirgi 3 darsda yo‘q",
  overdue_debt: "To‘lov kechikkan",
  no_group: "Guruhga biriktirilmagan",
  paused: "Vaqtincha to‘xtatilgan",
};
const money = (n: number) => `${n.toLocaleString("uz-UZ")} UZS`;
const percent = (n: number | null) => (n === null ? "—" : `${n}%`);
const date = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(
    new Date(iso),
  );

function AtRisk({ risk }: { risk: ReturnType<typeof useLoad<AtRiskView>> }) {
  return (
    <section className="panel" aria-labelledby="churn-risk-title">
      <h2 id="churn-risk-title">Ketish xavfi bor o‘quvchilar</h2>
      <p className="muted">
        Oxirgi 30 kunlik davomat, muddati o‘tgan to‘lovlar va guruh holati
        bo‘yicha. Ular bilan bog‘lanib, sababini bilib oling.
      </p>
      <Loaded resource={risk}>
        {(data) =>
          !data.students.length ? (
            <EmptyState title="Hozircha xavf belgisi bor o‘quvchi yo‘q" />
          ) : (
            <DataTable
              caption="Ketish xavfi bor o‘quvchilar"
              headings={["O‘quvchi", "Xavf", "Belgilar", "Davomat", "Qarz"]}
            >
              {data.students.map((s) => (
                <tr key={s.studentId}>
                  <td>
                    <Link to={`/students/${s.studentId}`}>{s.name}</Link>
                    {(s.phone || s.parentPhone) && (
                      <p className="muted small">
                        {s.phone || `Ota-ona: ${s.parentPhone}`}
                      </p>
                    )}
                  </td>
                  <td>
                    <span className={`churn-level churn-level-${s.level}`}>
                      {s.level === "high" ? "Yuqori" : "O‘rta"}
                    </span>
                  </td>
                  <td>
                    <ul className="churn-signals">
                      {s.signals.map((signal) => (
                        <li key={signal}>
                          <StatusBadge>{signalLabels[signal]}</StatusBadge>
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="numeric">
                    {percent(s.attendanceRate)}
                    {s.absences > 0 && (
                      <p className="muted small">
                        {s.absences} ta dars qoldirgan
                      </p>
                    )}
                  </td>
                  <td className="numeric">
                    {s.overdueAmount > 0 ? money(s.overdueAmount) : "—"}
                    {s.overdueAmount > 0 && (
                      <p className="muted small">
                        {s.overdueDays} kun kechikkan
                      </p>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
          )
        }
      </Loaded>
    </section>
  );
}

export function Churn() {
  const [months, setMonths] = useState(6);
  const summary = useLoad<ChurnSummaryView>(`/churn/summary?months=${months}`);
  const risk = useLoad<AtRiskView>("/churn/at-risk");
  return (
    <section className="churn-module">
      <PageHeading
        eyebrow="CRM VA JAMOA"
        title="O‘quvchilar ketishi"
        description="Har oy qancha o‘quvchi ketayotgani, nima sababdan ketgani va kim ketish xavfida ekanini kuzating."
      />
      <div className="panel churn-filters">
        <label htmlFor="churn-months">
          Davr
          <select
            id="churn-months"
            className="plain-input"
            value={months}
            onChange={(e) => setMonths(Number(e.target.value))}
          >
            <option value={3}>Oxirgi 3 oy</option>
            <option value={6}>Oxirgi 6 oy</option>
            <option value={12}>Oxirgi 12 oy</option>
          </select>
        </label>
        <p className="muted">
          Churn — oy davomida arxivlangan o‘quvchilarning oy boshidagi
          o‘quvchilarga nisbati. Vaqtincha to‘xtatilganlar hali ketgan
          hisoblanmaydi.
        </p>
      </div>
      <Loaded resource={summary}>
        {(data) => {
          const current = data.months.at(-1)!;
          const rates = data.months
            .map((m) => m.churnRate)
            .filter((r): r is number => r !== null);
          const left = data.months.reduce((t, m) => t + m.left, 0);
          const atRisk = risk.data?.students ?? [];
          return (
            <>
              <div className="stats-grid churn-stats">
                <Stat
                  title="Shu oy ketganlar"
                  value={current.left}
                  icon={<UserMinus aria-hidden="true" />}
                  note={`Churn: ${percent(current.churnRate)}`}
                />
                <Stat
                  title="O‘rtacha oylik churn"
                  value={percent(
                    rates.length
                      ? Math.round(
                          (rates.reduce((t, r) => t + r, 0) / rates.length) *
                            10,
                        ) / 10
                      : null,
                  )}
                  icon={<TrendingDown aria-hidden="true" />}
                  note={`${data.months.length} oyda ${left} ta o‘quvchi ketgan`}
                />
                <Stat
                  title="Ketish xavfida"
                  value={risk.data ? atRisk.length : "…"}
                  icon={<TriangleAlert aria-hidden="true" />}
                  note={`${atRisk.filter((s) => s.level === "high").length} tasi yuqori xavfda`}
                />
                <Stat
                  title="O‘rtacha o‘qish muddati"
                  value={
                    data.averageTenureMonths === null
                      ? "—"
                      : `${data.averageTenureMonths} oy`
                  }
                  icon={<CalendarClock aria-hidden="true" />}
                  note="Ketgan o‘quvchilar qancha o‘qigan"
                />
              </div>
              <div className="churn-columns">
                <section className="panel" aria-labelledby="churn-months-title">
                  <h2 id="churn-months-title">Oylar kesimida</h2>
                  <DataTable
                    caption="Oylik churn"
                    headings={[
                      "Oy",
                      "Oy boshida",
                      "Qo‘shildi",
                      "Ketdi",
                      "Churn",
                    ]}
                  >
                    {[...data.months].reverse().map((m) => (
                      <tr key={m.month}>
                        <td className="numeric">{m.month}</td>
                        <td className="numeric">{m.activeAtStart}</td>
                        <td className="numeric">{m.joined}</td>
                        <td className="numeric">{m.left}</td>
                        <td className="numeric">
                          <strong>{percent(m.churnRate)}</strong>
                        </td>
                      </tr>
                    ))}
                  </DataTable>
                </section>
                <section
                  className="panel"
                  aria-labelledby="churn-reasons-title"
                >
                  <h2 id="churn-reasons-title">Ketish sabablari</h2>
                  {!data.reasons.length ? (
                    <EmptyState title="Bu davrda hech kim ketmagan" />
                  ) : (
                    <ul className="churn-reasons">
                      {data.reasons.map((r) => (
                        <li key={r.reason}>
                          <span>{reasonLabel(r.reason)}</span>
                          <strong>
                            {r.count} ta · {Math.round((r.count / left) * 100)}%
                          </strong>
                          <span
                            className="churn-bar"
                            aria-hidden="true"
                            style={{ width: `${(r.count / left) * 100}%` }}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
              <AtRisk risk={risk} />
              <section className="panel" aria-labelledby="churn-recent-title">
                <h2 id="churn-recent-title">Yaqinda ketganlar</h2>
                {!data.recent.length ? (
                  <EmptyState title="Bu davrda hech kim ketmagan" />
                ) : (
                  <DataTable
                    caption="Yaqinda ketgan o‘quvchilar"
                    headings={["O‘quvchi", "Ketgan sana", "Sabab", "Izoh"]}
                  >
                    {data.recent.map((r) => (
                      <tr key={r.studentId}>
                        <td>
                          <Link to={`/students/${r.studentId}`}>{r.name}</Link>
                        </td>
                        <td className="numeric">{date(r.leftAt)}</td>
                        <td>{reasonLabel(r.reason)}</td>
                        <td>{r.note || "—"}</td>
                      </tr>
                    ))}
                  </DataTable>
                )}
              </section>
            </>
          );
        }}
      </Loaded>
    </section>
  );
}
