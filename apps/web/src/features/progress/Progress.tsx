import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Printer } from "lucide-react";
import type {
  ProgressAttendance,
  ProgressGroupView,
  ProgressHomework,
  ProgressStudentView,
} from "@softlans/contracts";
import { DataTable, EmptyState, PageHeading } from "../../components/ui";
import {
  dayLabel,
  GroupSelect,
  Loaded,
  tashkentToday,
  useLoad,
  type GroupOption,
} from "../learning/shared";
import "./Progress.css";

const monthNames = [
  "yanvar",
  "fevral",
  "mart",
  "aprel",
  "may",
  "iyun",
  "iyul",
  "avgust",
  "sentabr",
  "oktabr",
  "noyabr",
  "dekabr",
];
export const monthLabel = (month: string) =>
  `${month.slice(0, 4)}-yil ${monthNames[Number(month.slice(5, 7)) - 1]}`;
/** The previous calendar month: the report a parent asks about first. */
const lastMonth = () => {
  const [y, m] = tashkentToday().split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};
const pct = (v: number | null) => (v === null ? "—" : `${v}%`);
const attendanceText = (a: ProgressAttendance) =>
  a.lessons
    ? `${pct(a.percent)} · ${a.present + a.late}/${a.lessons} dars`
    : "Dars bo‘lmagan";
const homeworkText = (h: ProgressHomework) =>
  h.assigned
    ? `${h.submitted}/${h.assigned} topshirildi · ${pct(h.averagePercent)}`
    : "Vazifa berilmagan";

function MonthField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label htmlFor={id} className="homework-field">
      Oy
      <input
        id={id}
        type="month"
        className="plain-input"
        value={value}
        max={tashkentToday().slice(0, 7)}
        required
        onChange={(e) => e.target.value && onChange(e.target.value)}
      />
    </label>
  );
}

/** Staff overview: every student of a group for one month. */
export function ProgressList() {
  const [params, setParams] = useSearchParams();
  const groups = useLoad<{ groups: GroupOption[] }>("/homework/groups");
  const month = /^\d{4}-\d{2}$/.test(params.get("month") ?? "")
    ? params.get("month")!
    : lastMonth();
  const [groupId, setGroupId] = useState(params.get("groupId") ?? "");
  const selected = groupId || groups.data?.groups[0]?.id || "";
  const report = useLoad<ProgressGroupView>(
    selected ? `/progress?groupId=${selected}&month=${month}` : null,
  );
  const update = (next: { groupId?: string; month?: string }) => {
    const g = next.groupId ?? selected;
    if (next.groupId !== undefined) setGroupId(next.groupId);
    setParams({ groupId: g, month: next.month ?? month }, { replace: true });
  };
  return (
    <section className="homework-module">
      <PageHeading
        eyebrow="O‘QUV JARAYONI"
        title="O‘zlashtirish"
        description="Oy bo‘yicha davomat, uy vazifalari va imtihon natijalari. O‘quvchi ismini bosib, ota-onaga beriladigan hisobotni oching."
      />
      <Loaded resource={groups}>
        {({ groups: options }) =>
          !options.length ? (
            <EmptyState title="Sizga biriktirilgan faol guruh yo‘q" />
          ) : (
            <>
              <div className="panel homework-filters">
                <GroupSelect
                  id="progress-group"
                  groups={options}
                  value={selected}
                  onChange={(v) => update({ groupId: v })}
                />
                <MonthField
                  id="progress-month"
                  value={month}
                  onChange={(v) => update({ month: v })}
                />
              </div>
              <section className="panel">
                <Loaded resource={report}>
                  {(data) =>
                    !data.students.length ? (
                      <EmptyState title="Bu oyda guruhda o‘quvchi yo‘q" />
                    ) : (
                      <DataTable
                        caption={`${data.groupName}: ${monthLabel(data.month)} o‘zlashtirishi`}
                        headings={[
                          "O‘quvchi",
                          "Davomat",
                          "Uy vazifalari",
                          "Imtihonlar",
                        ]}
                      >
                        {data.students.map((s) => (
                          <tr key={s.studentId}>
                            <td>
                              <Link
                                to={`/progress/students/${s.studentId}?month=${data.month}`}
                              >
                                {s.name}
                              </Link>
                            </td>
                            <td>{attendanceText(s.attendance)}</td>
                            <td>{homeworkText(s.homework)}</td>
                            <td>
                              {s.exams.taken
                                ? `${s.exams.passed}/${s.exams.taken} o‘tdi · ${pct(s.exams.averagePercent)}`
                                : "—"}
                            </td>
                          </tr>
                        ))}
                      </DataTable>
                    )
                  }
                </Loaded>
              </section>
            </>
          )
        }
      </Loaded>
    </section>
  );
}

/** Printable one-student report for a parent meeting. */
export function ProgressStudent() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const month = /^\d{4}-\d{2}$/.test(params.get("month") ?? "")
    ? params.get("month")!
    : lastMonth();
  const report = useLoad<ProgressStudentView>(
    /^[a-f\d]{24}$/i.test(id)
      ? `/progress/students/${id}?month=${month}`
      : null,
  );
  return (
    <section className="homework-module">
      <div className="progress-toolbar">
        <Link to="/progress" className="button light">
          ← O‘zlashtirish
        </Link>
        <MonthField
          id="progress-student-month"
          value={month}
          onChange={(v) => setParams({ month: v }, { replace: true })}
        />
        <button
          type="button"
          className="button primary"
          onClick={() => window.print()}
        >
          <Printer size={18} aria-hidden="true" /> Chop etish
        </button>
      </div>
      <Loaded resource={report}>
        {(data) => (
          <article className="panel progress-sheet">
            <header>
              <p className="progress-center">{data.centerName}</p>
              <h1>Oylik o‘zlashtirish hisoboti</h1>
              <p>
                <strong>{data.student.name}</strong> · {monthLabel(data.month)}
              </p>
            </header>
            {data.groups.map((g) => (
              <section key={g.groupId} className="progress-group">
                <h2>
                  {g.groupName}
                  {g.courseName && (
                    <span className="muted"> · {g.courseName}</span>
                  )}
                </h2>
                <dl className="progress-stats">
                  <div>
                    <dt>Davomat</dt>
                    <dd>{pct(g.attendance.percent)}</dd>
                    <dd className="progress-detail">
                      {g.attendance.lessons} ta dars: {g.attendance.present}{" "}
                      keldi, {g.attendance.late} kechikdi, {g.attendance.absent}{" "}
                      kelmadi, {g.attendance.excused} sababli
                    </dd>
                  </div>
                  <div>
                    <dt>Uy vazifalari</dt>
                    <dd>{pct(g.homework.averagePercent)}</dd>
                    <dd className="progress-detail">
                      {g.homework.assigned} tadan {g.homework.submitted} tasi
                      topshirildi, {g.homework.graded} tasi baholandi
                    </dd>
                  </div>
                </dl>
                {g.exams.length > 0 && (
                  <DataTable
                    caption={`${g.groupName}: imtihonlar`}
                    headings={["Imtihon", "Sana", "Natija", "Holat"]}
                  >
                    {g.exams.map((e) => (
                      <tr key={e.examId}>
                        <td>{e.title}</td>
                        <td>{dayLabel(e.examDate)}</td>
                        <td>{e.absent ? "—" : pct(e.percent)}</td>
                        <td>
                          {e.absent
                            ? "Qatnashmadi"
                            : e.passed === null
                              ? "Natija kiritilmagan"
                              : e.passed
                                ? "O‘tdi"
                                : "O‘tmadi"}
                        </td>
                      </tr>
                    ))}
                  </DataTable>
                )}
              </section>
            ))}
            <footer className="muted">
              Davomat foizi: kelgan va kechikkan darslar belgilangan darslarga
              nisbatan. Uy vazifasi foizi: baholangan ishlarning o‘rtachasi.
            </footer>
          </article>
        )}
      </Loaded>
    </section>
  );
}
