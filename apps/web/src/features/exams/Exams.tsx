import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ClipboardCheck, Percent, Trophy, UserX } from "lucide-react";
import type {
  ExamDetailView,
  ExamListView,
  ExamResultInput,
  ExamSection,
  ExamView,
} from "@softlans/contracts";
import { api } from "../../api";
import {
  DataTable,
  EmptyState,
  PageHeading,
  Stat,
  StatusBadge,
} from "../../components/ui";
import {
  GroupSelect,
  Loaded,
  tashkentToday,
  useLoad,
  type GroupOption,
} from "../learning/shared";
import "./Exams.css";
import { examStatuses, examWhen } from "./format";

function SectionsField({
  sections,
  onChange,
  locked,
}: {
  sections: ExamSection[];
  onChange: (next: ExamSection[]) => void;
  locked: boolean;
}) {
  const update = (i: number, patch: Partial<ExamSection>) =>
    onChange(sections.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <fieldset className="exam-sections">
      <legend>Bo‘limlar va maksimal ballar</legend>
      {locked && (
        <p className="muted">
          Natijalar kiritilgan: bo‘limlar sonini o‘zgartirib bo‘lmaydi.
        </p>
      )}
      {sections.map((s, i) => (
        <div className="exam-section-row" key={i}>
          <label htmlFor={`exam-section-name-${i}`}>
            {i + 1}-bo‘lim nomi
            <input
              id={`exam-section-name-${i}`}
              className="plain-input"
              required
              maxLength={80}
              value={s.name}
              onChange={(e) => update(i, { name: e.target.value })}
            />
          </label>
          <label htmlFor={`exam-section-max-${i}`}>
            Maksimal ball
            <input
              id={`exam-section-max-${i}`}
              className="plain-input"
              type="number"
              min={1}
              max={1000}
              step={1}
              required
              value={s.maxScore}
              onChange={(e) => update(i, { maxScore: Number(e.target.value) })}
            />
          </label>
          {!locked && sections.length > 1 && (
            <button
              type="button"
              className="button light"
              aria-label={`${i + 1}-bo‘limni olib tashlash`}
              onClick={() => onChange(sections.filter((_, j) => j !== i))}
            >
              Olib tashlash
            </button>
          )}
        </div>
      ))}
      {!locked && sections.length < 10 && (
        <button
          type="button"
          className="button light"
          onClick={() => onChange([...sections, { name: "", maxScore: 10 }])}
        >
          Bo‘lim qo‘shish
        </button>
      )}
    </fieldset>
  );
}

function ExamForm({
  groups,
  current,
  onSaved,
  onCancel,
}: {
  groups: GroupOption[];
  current?: ExamView;
  onSaved: (exam: ExamView) => void;
  onCancel: () => void;
}) {
  const [sections, setSections] = useState<ExamSection[]>(
    current?.sections ?? [{ name: "Umumiy", maxScore: 100 }],
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (k: string) => String(form.get(k) ?? "").trim();
    const body = {
      title: value("title"),
      description: value("description"),
      examDate: value("examDate"),
      startTime: value("startTime"),
      durationMinutes: value("durationMinutes")
        ? Number(value("durationMinutes"))
        : null,
      passPercent: Number(value("passPercent")),
      sections: sections.map((s) => ({
        name: s.name.trim(),
        maxScore: s.maxScore,
      })),
    };
    setBusy(true);
    setError("");
    try {
      const saved = await api<{ exam: ExamView }>(
        current ? `/exams/${current.id}` : "/exams",
        {
          method: current ? "PATCH" : "POST",
          body: JSON.stringify(
            current ? body : { ...body, groupId: value("groupId") },
          ),
        },
      );
      onSaved(saved.exam);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const p = current ? "edit" : "new";
  const total = sections.reduce((s, x) => s + (x.maxScore || 0), 0);
  return (
    <form
      className="panel student-form homework-form"
      onSubmit={submit}
      aria-labelledby={`${p}-exam-title`}
    >
      <h2 id={`${p}-exam-title`}>
        {current ? "Imtihonni tahrirlash" : "Yangi imtihon"}
      </h2>
      <div className="student-form-grid">
        {!current && (
          <label htmlFor="exam-group">
            Guruh
            <select
              id="exam-group"
              name="groupId"
              className="plain-input"
              required
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} · {g.courseName}
                </option>
              ))}
            </select>
          </label>
        )}
        <label htmlFor={`${p}-exam-name`}>
          Nomi
          <input
            id={`${p}-exam-name`}
            name="title"
            className="plain-input"
            required
            maxLength={200}
            defaultValue={current?.title}
          />
        </label>
        <label htmlFor={`${p}-exam-date`}>
          Sana
          <input
            id={`${p}-exam-date`}
            name="examDate"
            type="date"
            className="plain-input"
            required
            defaultValue={current?.examDate ?? tashkentToday()}
          />
        </label>
        <label htmlFor={`${p}-exam-time`}>
          Boshlanish vaqti (ixtiyoriy)
          <input
            id={`${p}-exam-time`}
            name="startTime"
            type="time"
            className="plain-input"
            defaultValue={current?.startTime}
          />
        </label>
        <label htmlFor={`${p}-exam-duration`}>
          Davomiyligi, daqiqa (ixtiyoriy)
          <input
            id={`${p}-exam-duration`}
            name="durationMinutes"
            type="number"
            min={1}
            max={1440}
            step={1}
            className="plain-input"
            defaultValue={current?.durationMinutes ?? ""}
          />
        </label>
        <label htmlFor={`${p}-exam-pass`}>
          O‘tish chegarasi, %
          <input
            id={`${p}-exam-pass`}
            name="passPercent"
            type="number"
            min={0}
            max={100}
            step="any"
            className="plain-input"
            required
            defaultValue={current?.passPercent ?? 60}
          />
        </label>
      </div>
      <label htmlFor={`${p}-exam-description`}>
        Izoh (mavzular, xona, kerakli narsalar)
        <textarea
          id={`${p}-exam-description`}
          name="description"
          className="plain-input"
          rows={3}
          maxLength={2000}
          defaultValue={current?.description}
        />
      </label>
      <SectionsField
        sections={sections}
        onChange={setSections}
        locked={Boolean(current?.resultCount)}
      />
      <p className="muted">Jami maksimal ball: {total}</p>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="homework-actions">
        <button className="button primary" disabled={busy}>
          {busy ? "Saqlanmoqda…" : "Saqlash"}
        </button>
        <button type="button" className="button light" onClick={onCancel}>
          Bekor qilish
        </button>
      </div>
    </form>
  );
}

export function ExamList() {
  const navigate = useNavigate();
  const groups = useLoad<{ groups: GroupOption[] }>("/exams/groups");
  const [groupId, setGroupId] = useState(""),
    [status, setStatus] = useState(""),
    [page, setPage] = useState(1),
    [creating, setCreating] = useState(false);
  const list = useLoad<ExamListView>(
    `/exams?page=${page}${status ? `&status=${status}` : ""}${groupId ? `&groupId=${groupId}` : ""}`,
  );
  return (
    <section className="homework-module">
      <PageHeading
        eyebrow="O‘QUV JARAYONI"
        title="Imtihonlar"
        description="Imtihon belgilang, bo‘limlar bo‘yicha ball kiriting va natijalarni e’lon qiling."
      >
        {groups.data?.groups.length ? (
          <button
            type="button"
            className="button primary"
            onClick={() => setCreating(true)}
            disabled={creating}
          >
            Yangi imtihon
          </button>
        ) : null}
      </PageHeading>
      <Loaded resource={groups}>
        {({ groups: options }) =>
          !options.length ? (
            <EmptyState title="Sizga biriktirilgan faol guruh yo‘q" />
          ) : (
            <>
              {creating && (
                <ExamForm
                  groups={options}
                  onCancel={() => setCreating(false)}
                  onSaved={(e) => navigate(`/exams/${e.id}`)}
                />
              )}
              <div className="panel homework-filters">
                <GroupSelect
                  id="exam-filter-group"
                  groups={options}
                  value={groupId}
                  allLabel="Barcha guruhlar"
                  onChange={(v) => {
                    setGroupId(v);
                    setPage(1);
                  }}
                />
                <label htmlFor="exam-filter-status" className="homework-field">
                  Holat
                  <select
                    id="exam-filter-status"
                    className="plain-input"
                    value={status}
                    onChange={(e) => {
                      setStatus(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">Arxivdan tashqari barchasi</option>
                    <option value="scheduled">Rejalashtirilgan</option>
                    <option value="published">E’lon qilingan</option>
                    <option value="archived">Arxiv</option>
                  </select>
                </label>
              </div>
              <section className="panel">
                <Loaded resource={list}>
                  {(data) =>
                    !data.exams.length ? (
                      <EmptyState
                        title={
                          groupId || status
                            ? "Tanlangan filtr bo‘yicha imtihon yo‘q"
                            : "Hali imtihon belgilanmagan"
                        }
                      />
                    ) : (
                      <>
                        <DataTable
                          caption="Imtihonlar ro‘yxati"
                          headings={[
                            "Imtihon",
                            "Guruh",
                            "Sana",
                            "Natija kiritilgan",
                            "Holat",
                          ]}
                        >
                          {data.exams.map((e) => (
                            <tr key={e.id}>
                              <td>
                                <Link to={`/exams/${e.id}`}>{e.title}</Link>
                                <p className="muted">
                                  {e.sections.length} bo‘lim · {e.maxTotal} ball
                                </p>
                              </td>
                              <td>{e.groupName}</td>
                              <td>{examWhen(e)}</td>
                              <td className="numeric">
                                {e.resultCount} / {e.rosterCount}
                              </td>
                              <td>
                                <StatusBadge>
                                  {examStatuses[e.status]}
                                </StatusBadge>
                              </td>
                            </tr>
                          ))}
                        </DataTable>
                        {data.total > data.pageSize && (
                          <nav
                            className="pagination"
                            aria-label="Imtihonlar sahifalari"
                          >
                            <span>
                              {data.total} ta imtihon · {data.page}-sahifa
                            </span>
                            <div>
                              <button
                                type="button"
                                className="button light"
                                disabled={data.page <= 1}
                                onClick={() => setPage(data.page - 1)}
                              >
                                Oldingi
                              </button>
                              <button
                                type="button"
                                className="button light"
                                disabled={
                                  data.page * data.pageSize >= data.total
                                }
                                onClick={() => setPage(data.page + 1)}
                              >
                                Keyingi
                              </button>
                            </div>
                          </nav>
                        )}
                      </>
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

type Row = { scores: string[]; absent: boolean; comment: string };
function ResultsTable({
  detail,
  onSaved,
}: {
  detail: ExamDetailView;
  onSaved: () => void;
}) {
  const { exam, students } = detail;
  const toRow = (s: ExamDetailView["students"][number]): Row => ({
    scores: s.scores.map((v) => (v === null ? "" : String(v))),
    absent: s.absent,
    comment: s.comment,
  });
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(students.map((s) => [s.studentId, toRow(s)])),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const archived = exam.status === "archived";
  const changed = students.filter(
    (s) => JSON.stringify(rows[s.studentId]) !== JSON.stringify(toRow(s)),
  );
  function update(id: string, patch: Partial<Row>) {
    setSaved(false);
    setRows((r) => ({ ...r, [id]: { ...r[id]!, ...patch } }));
  }
  const totalOf = (row: Row) => {
    if (row.absent) return null;
    const entered = row.scores.filter((v) => v !== "").map(Number);
    return entered.length ? entered.reduce((a, b) => a + b, 0) : null;
  };
  async function save() {
    const results: ExamResultInput[] = changed.map((s) => {
      const row = rows[s.studentId]!;
      return {
        studentId: s.studentId,
        scores: row.scores.map((v) => (v === "" ? null : Number(v))),
        absent: row.absent,
        comment: row.comment.trim(),
      };
    });
    const bad = results.find((r) =>
      r.scores.some(
        (v, i) =>
          v !== null &&
          (!Number.isInteger(v) || v < 0 || v > exam.sections[i]!.maxScore),
      ),
    );
    if (bad) {
      setError(
        "Har bir bo‘lim uchun 0 dan shu bo‘limning maksimal balligacha butun son kiriting.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/exams/${exam.id}/results`, {
        method: "PUT",
        body: JSON.stringify({ results }),
      });
      setSaved(true);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!students.length)
    return <EmptyState title="Guruhda faol o‘quvchi yo‘q" />;
  return (
    <>
      <DataTable
        caption={`${exam.title}: natijalar`}
        headings={[
          "O‘quvchi",
          ...exam.sections.map((s) => `${s.name} (${s.maxScore})`),
          "Kelmadi",
          `Jami (${exam.maxTotal})`,
          "Izoh",
        ]}
      >
        {students.map((s) => {
          const row = rows[s.studentId]!;
          const total = totalOf(row);
          const complete =
            !row.absent && row.scores.every((v) => v !== "") && total !== null;
          const pct = complete
            ? Math.round((total / exam.maxTotal) * 1000) / 10
            : null;
          return (
            <tr key={s.studentId}>
              <td>
                {s.name}
                {!s.member && <p className="muted">Guruhdan chiqqan</p>}
              </td>
              {exam.sections.map((section, i) => (
                <td key={i}>
                  <input
                    className="plain-input homework-score"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={section.maxScore}
                    step={1}
                    aria-label={`${s.name}: ${section.name} bali`}
                    value={row.scores[i] ?? ""}
                    disabled={archived || busy || row.absent}
                    onChange={(e) =>
                      update(s.studentId, {
                        scores: row.scores.map((v, j) =>
                          j === i ? e.target.value : v,
                        ),
                      })
                    }
                  />
                </td>
              ))}
              <td>
                <input
                  type="checkbox"
                  className="exam-absent"
                  aria-label={`${s.name} imtihonga kelmadi`}
                  checked={row.absent}
                  disabled={archived || busy}
                  onChange={(e) =>
                    update(s.studentId, {
                      absent: e.target.checked,
                      scores: e.target.checked
                        ? row.scores.map(() => "")
                        : row.scores,
                    })
                  }
                />
              </td>
              <td className="numeric">
                {row.absent ? (
                  <StatusBadge>Kelmadi</StatusBadge>
                ) : total === null ? (
                  "—"
                ) : (
                  <>
                    <strong>{total}</strong>
                    {pct !== null && (
                      <p
                        className={
                          pct >= exam.passPercent ? "exam-pass" : "exam-fail"
                        }
                      >
                        {pct}% · {pct >= exam.passPercent ? "O‘tdi" : "O‘tmadi"}
                      </p>
                    )}
                  </>
                )}
              </td>
              <td>
                <input
                  className="plain-input homework-feedback"
                  maxLength={1000}
                  aria-label={`${s.name} uchun izoh`}
                  value={row.comment}
                  disabled={archived || busy}
                  onChange={(e) =>
                    update(s.studentId, { comment: e.target.value })
                  }
                />
              </td>
            </tr>
          );
        })}
      </DataTable>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {saved && !changed.length && (
        <p className="success-note" role="status">
          Natijalar saqlandi.
        </p>
      )}
      {!archived && (
        <div className="homework-actions">
          <button
            type="button"
            className="button primary"
            disabled={busy || !changed.length}
            onClick={save}
          >
            {busy ? "Saqlanmoqda…" : "Natijalarni saqlash"}
          </button>
          {changed.length > 0 && (
            <span className="muted" role="status">
              {changed.length} ta o‘zgarish saqlanmagan
            </span>
          )}
        </div>
      )}
    </>
  );
}

export function ExamDetail() {
  const { id = "" } = useParams();
  const detail = useLoad<ExamDetailView>(`/exams/${id}`);
  const [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function setStatus(status: ExamView["status"]) {
    setBusy(true);
    setError("");
    try {
      await api(`/exams/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      detail.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="homework-module">
      <Link className="text-button homework-back" to="/exams">
        ← Imtihonlar
      </Link>
      <Loaded resource={detail}>
        {(data) => {
          const e = data.exam;
          return (
            <>
              <PageHeading
                eyebrow={e.groupName}
                title={e.title}
                description={`${examWhen(e)} · Jami ${e.maxTotal} ball · O‘tish chegarasi ${e.passPercent}%`}
              >
                <div className="homework-actions">
                  <StatusBadge>{examStatuses[e.status]}</StatusBadge>
                  {e.status !== "archived" && (
                    <button
                      type="button"
                      className="button light"
                      onClick={() => setEditing(true)}
                      disabled={editing}
                    >
                      Tahrirlash
                    </button>
                  )}
                  {e.status === "scheduled" && (
                    <button
                      type="button"
                      className="button primary"
                      disabled={busy}
                      onClick={() => setStatus("published")}
                    >
                      Natijalarni e’lon qilish
                    </button>
                  )}
                  {e.status === "published" && (
                    <button
                      type="button"
                      className="button light"
                      disabled={busy}
                      onClick={() => setStatus("scheduled")}
                    >
                      E’lonni bekor qilish
                    </button>
                  )}
                  <button
                    type="button"
                    className="button light"
                    disabled={busy}
                    onClick={() =>
                      setStatus(
                        e.status === "archived" ? "scheduled" : "archived",
                      )
                    }
                  >
                    {e.status === "archived"
                      ? "Arxivdan chiqarish"
                      : "Arxivga o‘tkazish"}
                  </button>
                </div>
              </PageHeading>
              {error && (
                <p className="notice" role="alert">
                  {error}
                </p>
              )}
              {e.status === "scheduled" && (
                <p className="muted">
                  Natijalar e’lon qilinmaguncha o‘quvchilar faqat imtihon sanasi
                  va bo‘limlarini ko‘radi.
                </p>
              )}
              {editing && (
                <ExamForm
                  groups={[]}
                  current={e}
                  onCancel={() => setEditing(false)}
                  onSaved={() => {
                    setEditing(false);
                    detail.reload();
                  }}
                />
              )}
              <div className="stats-grid">
                <Stat
                  title="Natija kiritilgan"
                  value={`${data.stats.entered} / ${e.rosterCount}`}
                  icon={<ClipboardCheck aria-hidden="true" />}
                  note="Barcha bo‘limlari to‘liq kiritilgan"
                />
                <Stat
                  title="O‘tganlar"
                  value={data.stats.passed}
                  icon={<Trophy aria-hidden="true" />}
                  note={`Chegara: ${e.passPercent}%`}
                />
                <Stat
                  title="O‘rtacha natija"
                  value={
                    data.stats.averagePercent === null
                      ? null
                      : `${data.stats.averagePercent}%`
                  }
                  icon={<Percent aria-hidden="true" />}
                  note={
                    data.stats.highestPercent === null
                      ? "Eng yuqori natija: —"
                      : `Eng yuqori natija: ${data.stats.highestPercent}%`
                  }
                />
                <Stat
                  title="Kelmaganlar"
                  value={data.stats.absent}
                  icon={<UserX aria-hidden="true" />}
                  note="Kelmagan o‘quvchi o‘tmagan hisoblanadi"
                />
              </div>
              {e.description && (
                <section className="panel">
                  <h2>Izoh</h2>
                  <p className="homework-text">{e.description}</p>
                </section>
              )}
              <section className="panel">
                <h2>Natijalar</h2>
                <ResultsTable
                  key={`${e.id}:${e.status}:${JSON.stringify(e.sections)}`}
                  detail={data}
                  onSaved={detail.reload}
                />
              </section>
            </>
          );
        }}
      </Loaded>
    </section>
  );
}
