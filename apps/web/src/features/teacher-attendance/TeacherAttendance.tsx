import { useEffect, useState, type FormEvent } from "react";
import { NavLink } from "react-router-dom";
import { UserCheck } from "lucide-react";
import type {
  TeacherAttendanceList,
  TeacherAttendanceReport,
  TeacherAttendanceRow,
  TeacherAttendanceStatus,
} from "@softlans/contracts";
import { api } from "../../api";
import { PageHeading } from "../../components/ui";
import { dayLabel, Loaded, tashkentToday, useLoad } from "../learning/shared";
import "./TeacherAttendance.css";

export const teacherStatusLabels: Record<TeacherAttendanceStatus, string> = {
  conducted: "Dars o‘tdi",
  late: "Kechikdi",
  absent: "Kelmadi",
  substituted: "O‘rinbosar o‘tdi",
};
const sourceLabels = {
  check_in: "O‘qituvchi o‘zi belgiladi",
  attendance: "Davomat olinganda",
  manual: "Administrator belgiladi",
};
type Teacher = { id: string; name: string };
/** Tashkent clock time (HH:MM) of a check-in. */
const clock = (value: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tashkent",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));

function Tabs({ manage }: { manage: boolean }) {
  return (
    <nav
      className="homework-tabs"
      aria-label="O‘qituvchilar davomati bo‘limlari"
    >
      <NavLink to="/teacher-attendance" end>
        {manage ? "Kunlik" : "Darslarim"}
      </NavLink>
      <NavLink to="/teacher-attendance/report">Oylik hisobot</NavLink>
    </nav>
  );
}
function Heading({ manage }: { manage: boolean }) {
  return (
    <PageHeading
      eyebrow="TA’LIM BOSHQARUVI · ASIA/TASHKENT"
      title={manage ? "O‘qituvchilar davomati" : "Mening davomatim"}
      description={
        manage
          ? "Har bir darsni o‘qituvchi o‘tdimi, kechikdimi yoki o‘rinbosar kerak bo‘ldimi."
          : "Darsga kelganingizni belgilang va oylik natijangizni kuzating."
      }
    />
  );
}
export function StatusBadge({ row }: { row: TeacherAttendanceRow }) {
  if (row.sessionStatus === "cancelled")
    return <span className="small-tag">Dars bekor qilingan</span>;
  if (!row.status) return <span className="teacher-status">Belgilanmagan</span>;
  return (
    <span className={`teacher-status teacher-status-${row.status}`}>
      {teacherStatusLabels[row.status]}
      {row.status === "late" && ` · ${row.lateMinutes} daq.`}
    </span>
  );
}

/** All active teachers the actor may pick (one request per page). */
function useTeachers(enabled: boolean) {
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    (async () => {
      const all: Teacher[] = [];
      for (let page = 1; ; page++) {
        const d = await api<{
          teachers: Teacher[];
          total: number;
          pageSize: number;
        }>(`/groups/teachers?page=${page}`);
        all.push(...d.teachers);
        if (page * d.pageSize >= d.total) break;
      }
      if (active) setTeachers(all);
    })().catch(() => active && setTeachers([]));
    return () => {
      active = false;
    };
  }, [enabled]);
  return teachers;
}

function MarkForm({
  row,
  teachers,
  onSaved,
  onCancel,
}: {
  row: TeacherAttendanceRow;
  teachers: Teacher[];
  onSaved: (row: TeacherAttendanceRow, note: string) => void;
  onCancel: () => void;
}) {
  const [status, setStatus] = useState<TeacherAttendanceStatus>(
    row.status ?? "conducted",
  );
  const [lateMinutes, setLateMinutes] = useState(
    row.status === "late" ? String(row.lateMinutes) : "10",
  );
  const [substitute, setSubstitute] = useState(row.substituteTeacherId ?? "");
  const [note, setNote] = useState(row.note);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function send(method: "PUT" | "DELETE", body: object, done: string) {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ row: TeacherAttendanceRow }>(
        `/teacher-attendance/sessions/${row.sessionId}`,
        { method, body: JSON.stringify(body) },
      );
      onSaved(r.row, done);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void send(
      "PUT",
      {
        status,
        note,
        ...(status === "late" ? { lateMinutes: Number(lateMinutes) } : {}),
        ...(status === "substituted"
          ? { substituteTeacherId: substitute }
          : {}),
      },
      "Saqlandi.",
    );
  }
  const others = teachers.filter((t) => t.id !== row.teacherId);
  return (
    <form
      className="panel homework-form teacher-mark-form"
      onSubmit={submit}
      aria-labelledby="teacher-mark-title"
    >
      <h2 id="teacher-mark-title">
        {row.groupName} · {dayLabel(row.lessonDate)} {row.startTime}–
        {row.endTime}
      </h2>
      <p className="muted">O‘qituvchi: {row.teacherName}</p>
      <fieldset className="teacher-status-choices">
        <legend>Holat</legend>
        {(Object.keys(teacherStatusLabels) as TeacherAttendanceStatus[]).map(
          (s) => (
            <label key={s}>
              <input
                type="radio"
                name="teacher-status"
                value={s}
                checked={status === s}
                onChange={() => setStatus(s)}
              />
              {teacherStatusLabels[s]}
            </label>
          ),
        )}
      </fieldset>
      {status === "late" && (
        <label>
          Necha daqiqa kechikdi
          <input
            className="plain-input"
            type="number"
            min={1}
            max={600}
            required
            value={lateMinutes}
            onChange={(e) => setLateMinutes(e.target.value)}
          />
        </label>
      )}
      {status === "substituted" && (
        <label>
          O‘rinbosar o‘qituvchi
          <select
            className="plain-input"
            required
            value={substitute}
            onChange={(e) => setSubstitute(e.target.value)}
          >
            <option value="">Tanlang</option>
            {others.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Izoh
        <textarea
          className="plain-input"
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="homework-actions">
        <button className="button primary" disabled={busy}>
          {busy ? "Saqlanmoqda…" : "Saqlash"}
        </button>
        {row.status && (
          <button
            type="button"
            className="button light"
            disabled={busy}
            onClick={() => send("DELETE", {}, "Belgi olib tashlandi.")}
          >
            Belgini olib tashlash
          </button>
        )}
        <button type="button" className="button light" onClick={onCancel}>
          Bekor qilish
        </button>
      </div>
    </form>
  );
}

/** Daily lessons: managers mark teachers, teachers check in to their own. */
export function TeacherAttendance({ manage }: { manage: boolean }) {
  const [date, setDate] = useState(tashkentToday),
    [teacher, setTeacher] = useState(""),
    [status, setStatus] = useState(""),
    [page, setPage] = useState(1);
  const [editing, setEditing] = useState<TeacherAttendanceRow | null>(null),
    [done, setDone] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState("");
  const teachers = useTeachers(manage);
  const q = new URLSearchParams({
    start: date,
    end: date,
    page: String(page),
    ...(teacher ? { teacherId: teacher } : {}),
    ...(status ? { status } : {}),
  });
  const list = useLoad<TeacherAttendanceList>(`/teacher-attendance?${q}`);
  const today = tashkentToday();
  async function checkIn(row: TeacherAttendanceRow) {
    setBusy(row.sessionId);
    setError("");
    setDone("");
    try {
      await api(`/teacher-attendance/sessions/${row.sessionId}/check-in`, {
        method: "POST",
        body: "{}",
      });
      setDone(`${row.groupName}: kelganingiz belgilandi.`);
      list.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  const filter = (set: (v: string) => void) => (v: string) => {
    set(v);
    setPage(1);
    setEditing(null);
  };
  return (
    <section className="homework-module teacher-attendance">
      <Heading manage={manage} />
      <Tabs manage={manage} />
      <div className="panel homework-filters">
        <label className="homework-field" htmlFor="teacher-attendance-date">
          Sana
          <input
            id="teacher-attendance-date"
            className="plain-input"
            type="date"
            value={date}
            max={today}
            onChange={(e) => e.target.value && filter(setDate)(e.target.value)}
          />
        </label>
        {manage && (
          <label
            className="homework-field"
            htmlFor="teacher-attendance-teacher"
          >
            O‘qituvchi
            <select
              id="teacher-attendance-teacher"
              className="plain-input"
              value={teacher}
              onChange={(e) => filter(setTeacher)(e.target.value)}
            >
              <option value="">Barcha o‘qituvchilar</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="homework-field" htmlFor="teacher-attendance-status">
          Holat
          <select
            id="teacher-attendance-status"
            className="plain-input"
            value={status}
            onChange={(e) => filter(setStatus)(e.target.value)}
          >
            <option value="">Barchasi</option>
            <option value="unmarked">Belgilanmagan</option>
            {Object.entries(teacherStatusLabels).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!manage && (
        <p className="muted">
          Kelganingizni dars boshlanishidan 30 daqiqa oldin va dars davomida
          belgilang. Boshlanishdan 5 daqiqadan keyin kelinsa, kechikish
          hisoblanadi. Davomat olganingizda dars o‘tgan deb belgilanadi.
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {done && (
        <p className="success-note" role="status">
          {done}
        </p>
      )}
      {editing && (
        <MarkForm
          key={editing.sessionId}
          row={editing}
          teachers={teachers}
          onCancel={() => setEditing(null)}
          onSaved={(row, note) => {
            setEditing(null);
            setDone(`${row.teacherName}, ${row.groupName}: ${note}`);
            list.reload();
          }}
        />
      )}
      <Loaded resource={list}>
        {(data) =>
          !data.total ? (
            <div className="panel empty-state">
              <UserCheck size={28} aria-hidden="true" />
              <p>Tanlangan kunda darslar topilmadi.</p>
            </div>
          ) : (
            <div className="panel">
              <div
                className="table-scroll"
                role="region"
                aria-label="Darslar va o‘qituvchilar davomati"
                tabIndex={0}
              >
                <table>
                  <caption className="sr-only">
                    {dayLabel(date)} darslari
                  </caption>
                  <thead>
                    <tr>
                      {[
                        "Vaqt",
                        "Guruh",
                        ...(manage ? ["O‘qituvchi"] : []),
                        "Holat",
                        "Tafsilot",
                        "Amal",
                      ].map((t) => (
                        <th scope="col" key={t}>
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.sessionId}>
                        <td className="numeric">
                          {r.startTime}–{r.endTime}
                        </td>
                        <td>{r.groupName}</td>
                        {manage && <td>{r.teacherName}</td>}
                        <td>
                          <StatusBadge row={r} />
                        </td>
                        <td>
                          {r.substituteTeacherName && (
                            <div>O‘rinbosar: {r.substituteTeacherName}</div>
                          )}
                          {r.checkedInAt && (
                            <div>Keldi: {clock(r.checkedInAt)}</div>
                          )}
                          {r.source && (
                            <div className="muted small">
                              {sourceLabels[r.source]}
                            </div>
                          )}
                          {r.note && <div>{r.note}</div>}
                          {!r.source && !r.note && "—"}
                        </td>
                        <td>
                          {r.sessionStatus === "cancelled" ? (
                            "—"
                          ) : manage ? (
                            <button
                              type="button"
                              className="button light"
                              aria-label={`${r.groupName}, ${r.startTime}: belgilash`}
                              onClick={() => {
                                setDone("");
                                setEditing(r);
                              }}
                            >
                              {r.status ? "O‘zgartirish" : "Belgilash"}
                            </button>
                          ) : !r.status && r.lessonDate === today ? (
                            <button
                              type="button"
                              className="button primary"
                              disabled={busy === r.sessionId}
                              aria-label={`${r.groupName}, ${r.startTime}: darsga keldim`}
                              onClick={() => checkIn(r)}
                            >
                              Darsga keldim
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="pagination">
                <span>
                  {data.total} ta dars · {page}-sahifa
                </span>
                <div>
                  <button
                    className="button light"
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Oldingi
                  </button>
                  <button
                    className="button light"
                    disabled={page * data.pageSize >= data.total}
                    onClick={() => setPage(page + 1)}
                  >
                    Keyingi
                  </button>
                </div>
              </div>
            </div>
          )
        }
      </Loaded>
    </section>
  );
}

export function TeacherAttendanceReportPage({ manage }: { manage: boolean }) {
  const [month, setMonth] = useState(() => tashkentToday().slice(0, 7));
  const report = useLoad<TeacherAttendanceReport>(
    `/teacher-attendance/report?month=${month}`,
  );
  return (
    <section className="homework-module teacher-attendance">
      <Heading manage={manage} />
      <Tabs manage={manage} />
      <div className="panel homework-filters">
        <label className="homework-field" htmlFor="teacher-report-month">
          Oy
          <input
            id="teacher-report-month"
            className="plain-input"
            type="month"
            value={month}
            max={tashkentToday().slice(0, 7)}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
          />
        </label>
      </div>
      <p className="muted">
        Bugungacha rejalashtirilgan darslar hisoblanadi, bekor qilinganlar
        kirmaydi. Qatnashish = (o‘tgan + kechikib o‘tgan) / belgilangan × 100.
        Belgilanmagan darslar kelmadi deb hisoblanmaydi.
      </p>
      <Loaded resource={report}>
        {(data) =>
          !data.rows.length ? (
            <div className="panel empty-state">
              <UserCheck size={28} aria-hidden="true" />
              <p>Bu oyda darslar topilmadi.</p>
            </div>
          ) : (
            <div className="panel">
              <div
                className="table-scroll"
                role="region"
                aria-label="O‘qituvchilar oylik hisoboti"
                tabIndex={0}
              >
                <table>
                  <caption className="sr-only">{month} oylik hisobot</caption>
                  <thead>
                    <tr>
                      {[
                        "O‘qituvchi",
                        "Darslar",
                        "O‘tdi",
                        "Kechikdi",
                        "Kelmadi",
                        "O‘rinbosar o‘tdi",
                        "Belgilanmagan",
                        "Boshqa o‘rniga",
                        "Kechikish, daq.",
                        "Qatnashish",
                      ].map((t) => (
                        <th scope="col" key={t}>
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.teacherId}>
                        <th scope="row">{r.teacherName}</th>
                        {[
                          r.lessons,
                          r.conducted,
                          r.late,
                          r.absent,
                          r.substituted,
                          r.unmarked,
                          r.coveredForOthers,
                          r.lateMinutes,
                        ].map((v, i) => (
                          <td className="numeric" key={i}>
                            {v}
                          </td>
                        ))}
                        <td className="numeric">
                          {r.presencePercentage === null
                            ? "—"
                            : `${r.presencePercentage}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        }
      </Loaded>
    </section>
  );
}
