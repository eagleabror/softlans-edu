import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, NavLink, useNavigate, useParams } from "react-router-dom";
import type {
  GradebookView,
  HomeworkDetailView,
  HomeworkGradeInput,
  HomeworkListView,
  HomeworkView,
} from "@softlans/contracts";
import { api } from "../../api";
import {
  DataTable,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeading,
  StatusBadge,
} from "../../components/ui";
import "./Homework.css";

type GroupOption = { id: string; name: string; courseName: string };

export const tashkentToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
/** Date-only values are calendar days; format them without a timezone shift. */
export const dayLabel = (date: string) =>
  `${Number(date.slice(8, 10))}.${date.slice(5, 7)}.${date.slice(0, 4)}`;
export const timeLabel = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat("uz-UZ", {
        timeZone: "Asia/Tashkent",
        dateStyle: "short",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";

function useLoad<T>(path: string | null) {
  const [state, setState] = useState<{
    path: string | null;
    data: T | null;
    error: string;
  }>({ path, data: null, error: "" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!path) return;
    let active = true;
    setState({ path, data: null, error: "" });
    api<T>(path)
      .then((data) => active && setState({ path, data, error: "" }))
      .catch(
        (e) =>
          active && setState({ path, data: null, error: (e as Error).message }),
      );
    return () => {
      active = false;
    };
  }, [path, attempt]);
  return {
    data: state.path === path ? state.data : null,
    error: state.path === path ? state.error : "",
    reload: () => setAttempt((n) => n + 1),
  };
}
function Loaded<T>({
  resource,
  children,
}: {
  resource: ReturnType<typeof useLoad<T>>;
  children: (data: T) => ReactNode;
}) {
  return resource.error ? (
    <ErrorState message={resource.error} onRetry={resource.reload} />
  ) : resource.data ? (
    children(resource.data)
  ) : (
    <LoadingSkeleton />
  );
}
function Tabs() {
  return (
    <nav className="homework-tabs" aria-label="Uy vazifalari bo‘limlari">
      <NavLink to="/homework" end>
        Vazifalar
      </NavLink>
      <NavLink to="/homework/gradebook">Baholar jurnali</NavLink>
    </nav>
  );
}
function GroupSelect({
  groups,
  value,
  onChange,
  allLabel,
  id,
}: {
  groups: GroupOption[];
  value: string;
  onChange: (value: string) => void;
  allLabel?: string;
  id: string;
}) {
  return (
    <label htmlFor={id} className="homework-field">
      Guruh
      <select
        id={id}
        className="plain-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {allLabel !== undefined && <option value="">{allLabel}</option>}
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name} · {g.courseName}
          </option>
        ))}
      </select>
    </label>
  );
}

function HomeworkForm({
  groups,
  current,
  onSaved,
  onCancel,
}: {
  groups: GroupOption[];
  current?: HomeworkView;
  onSaved: (homework: HomeworkView) => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (k: string) => String(form.get(k) ?? "").trim();
    const body = {
      title: value("title"),
      description: value("description"),
      dueDate: value("dueDate"),
      maxScore: Number(value("maxScore")),
    };
    setBusy(true);
    setError("");
    try {
      const saved = await api<{ homework: HomeworkView }>(
        current ? `/homework/${current.id}` : "/homework",
        {
          method: current ? "PATCH" : "POST",
          body: JSON.stringify(
            current ? body : { ...body, groupId: value("groupId") },
          ),
        },
      );
      onSaved(saved.homework);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const prefix = current ? "edit" : "new";
  return (
    <form
      className="panel student-form homework-form"
      onSubmit={submit}
      aria-labelledby={`${prefix}-homework-title`}
    >
      <h2 id={`${prefix}-homework-title`}>
        {current ? "Vazifani tahrirlash" : "Yangi uy vazifasi"}
      </h2>
      <div className="student-form-grid">
        {!current && (
          <label htmlFor="homework-group">
            Guruh
            <select
              id="homework-group"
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
        <label htmlFor={`${prefix}-homework-name`}>
          Mavzu
          <input
            id={`${prefix}-homework-name`}
            name="title"
            className="plain-input"
            required
            maxLength={200}
            defaultValue={current?.title}
          />
        </label>
        <label htmlFor={`${prefix}-homework-due`}>
          Topshirish muddati
          <input
            id={`${prefix}-homework-due`}
            name="dueDate"
            type="date"
            className="plain-input"
            required
            defaultValue={current?.dueDate ?? tashkentToday()}
          />
        </label>
        <label htmlFor={`${prefix}-homework-max`}>
          Maksimal ball
          <input
            id={`${prefix}-homework-max`}
            name="maxScore"
            type="number"
            min={1}
            max={1000}
            step={1}
            className="plain-input"
            required
            defaultValue={current?.maxScore ?? 10}
          />
        </label>
      </div>
      <label htmlFor={`${prefix}-homework-description`}>
        Topshiriq matni
        <textarea
          id={`${prefix}-homework-description`}
          name="description"
          className="plain-input"
          rows={4}
          maxLength={5000}
          defaultValue={current?.description}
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
        <button type="button" className="button light" onClick={onCancel}>
          Bekor qilish
        </button>
      </div>
    </form>
  );
}

export function HomeworkList() {
  const navigate = useNavigate();
  const groups = useLoad<{ groups: GroupOption[] }>("/homework/groups");
  const [groupId, setGroupId] = useState(""),
    [status, setStatus] = useState<"active" | "archived">("active"),
    [page, setPage] = useState(1),
    [creating, setCreating] = useState(false);
  const list = useLoad<HomeworkListView>(
    `/homework?status=${status}&page=${page}${groupId ? `&groupId=${groupId}` : ""}`,
  );
  return (
    <section className="homework-module">
      <PageHeading
        eyebrow="O‘QUV JARAYONI"
        title="Uy vazifalari"
        description="Guruhlarga vazifa bering, javoblarni ko‘ring va baholang."
      >
        {groups.data?.groups.length ? (
          <button
            type="button"
            className="button primary"
            onClick={() => setCreating(true)}
            disabled={creating}
          >
            Yangi vazifa
          </button>
        ) : null}
      </PageHeading>
      <Tabs />
      <Loaded resource={groups}>
        {({ groups: options }) =>
          !options.length ? (
            <EmptyState title="Sizga biriktirilgan faol guruh yo‘q" />
          ) : (
            <>
              {creating && (
                <HomeworkForm
                  groups={options}
                  onCancel={() => setCreating(false)}
                  onSaved={(h) => navigate(`/homework/${h.id}`)}
                />
              )}
              <div className="panel homework-filters">
                <GroupSelect
                  id="homework-filter-group"
                  groups={options}
                  value={groupId}
                  allLabel="Barcha guruhlar"
                  onChange={(v) => {
                    setGroupId(v);
                    setPage(1);
                  }}
                />
                <label
                  htmlFor="homework-filter-status"
                  className="homework-field"
                >
                  Holat
                  <select
                    id="homework-filter-status"
                    className="plain-input"
                    value={status}
                    onChange={(e) => {
                      setStatus(e.target.value as "active" | "archived");
                      setPage(1);
                    }}
                  >
                    <option value="active">Faol</option>
                    <option value="archived">Arxiv</option>
                  </select>
                </label>
              </div>
              <section className="panel">
                <Loaded resource={list}>
                  {(data) =>
                    !data.homework.length ? (
                      <EmptyState
                        title={
                          groupId || status === "archived"
                            ? "Tanlangan filtr bo‘yicha vazifa yo‘q"
                            : "Hali uy vazifasi berilmagan"
                        }
                      />
                    ) : (
                      <>
                        <DataTable
                          caption="Uy vazifalari ro‘yxati"
                          headings={[
                            "Mavzu",
                            "Guruh",
                            "Muddat",
                            "Topshirgan",
                            "Baholangan",
                          ]}
                        >
                          {data.homework.map((h) => (
                            <tr key={h.id}>
                              <td>
                                <Link to={`/homework/${h.id}`}>{h.title}</Link>
                              </td>
                              <td>{h.groupName}</td>
                              <td>
                                {dayLabel(h.dueDate)}
                                {h.dueDate < tashkentToday() && (
                                  <p className="muted">Muddat o‘tgan</p>
                                )}
                              </td>
                              <td className="numeric">
                                {h.submittedCount} / {h.rosterCount}
                              </td>
                              <td className="numeric">{h.gradedCount}</td>
                            </tr>
                          ))}
                        </DataTable>
                        {data.total > data.pageSize && (
                          <nav
                            className="pagination"
                            aria-label="Vazifalar sahifalari"
                          >
                            <span>
                              {data.total} ta vazifa · {data.page}-sahifa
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

type Draft = Record<string, { score: string; feedback: string }>;
function GradingTable({
  detail,
  onSaved,
}: {
  detail: HomeworkDetailView;
  onSaved: () => void;
}) {
  const { homework, students } = detail;
  const initial = (): Draft =>
    Object.fromEntries(
      students.map((s) => [
        s.studentId,
        {
          score: s.score === null ? "" : String(s.score),
          feedback: s.feedback,
        },
      ]),
    );
  const [draft, setDraft] = useState<Draft>(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const archived = homework.status === "archived";
  const changed = students.filter((s) => {
    const d = draft[s.studentId]!;
    return (
      d.score !== (s.score === null ? "" : String(s.score)) ||
      d.feedback !== s.feedback
    );
  });
  function update(id: string, field: "score" | "feedback", value: string) {
    setSaved(false);
    setDraft((d) => ({ ...d, [id]: { ...d[id]!, [field]: value } }));
  }
  async function save() {
    const grades: HomeworkGradeInput[] = changed.map((s) => ({
      studentId: s.studentId,
      score:
        draft[s.studentId]!.score === ""
          ? null
          : Number(draft[s.studentId]!.score),
      feedback: draft[s.studentId]!.feedback.trim(),
    }));
    if (
      grades.some(
        (g) =>
          g.score !== null &&
          (!Number.isInteger(g.score) ||
            g.score < 0 ||
            g.score > homework.maxScore),
      )
    ) {
      setError(`Baho 0 dan ${homework.maxScore} gacha butun son bo‘lsin.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/homework/${homework.id}/grades`, {
        method: "PUT",
        body: JSON.stringify({ grades }),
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
        caption={`${homework.title}: javoblar va baholar`}
        headings={[
          "O‘quvchi",
          "Javob",
          `Baho (0–${homework.maxScore})`,
          "Izoh",
        ]}
      >
        {students.map((s) => (
          <tr key={s.studentId}>
            <td>
              {s.name}
              {!s.member && <p className="muted">Guruhdan chiqqan</p>}
            </td>
            <td className="homework-answer">
              {s.submittedAt ? (
                <>
                  <p>{s.answer}</p>
                  <p className="muted">
                    {timeLabel(s.submittedAt)}
                    {s.late && " · "}
                    {s.late && <StatusBadge>Kechikkan</StatusBadge>}
                  </p>
                </>
              ) : (
                <span className="muted">Topshirilmagan</span>
              )}
            </td>
            <td>
              <input
                className="plain-input homework-score"
                type="number"
                inputMode="numeric"
                min={0}
                max={homework.maxScore}
                step={1}
                aria-label={`${s.name} bahosi`}
                value={draft[s.studentId]!.score}
                disabled={archived || busy}
                onChange={(e) => update(s.studentId, "score", e.target.value)}
              />
            </td>
            <td>
              <input
                className="plain-input homework-feedback"
                maxLength={2000}
                aria-label={`${s.name} uchun izoh`}
                value={draft[s.studentId]!.feedback}
                disabled={archived || busy}
                onChange={(e) =>
                  update(s.studentId, "feedback", e.target.value)
                }
              />
            </td>
          </tr>
        ))}
      </DataTable>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {saved && !changed.length && (
        <p className="success-note" role="status">
          Baholar saqlandi.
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
            {busy ? "Saqlanmoqda…" : "Baholarni saqlash"}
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

export function HomeworkDetail() {
  const { id = "" } = useParams();
  const detail = useLoad<HomeworkDetailView>(`/homework/${id}`);
  const [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function setStatus(status: "active" | "archived") {
    setBusy(true);
    setError("");
    try {
      await api(`/homework/${id}`, {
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
      <Link className="text-button homework-back" to="/homework">
        ← Uy vazifalari
      </Link>
      <Loaded resource={detail}>
        {(data) => {
          const h = data.homework;
          return (
            <>
              <PageHeading
                eyebrow={h.groupName}
                title={h.title}
                description={`Muddat: ${dayLabel(h.dueDate)} · Maksimal ball: ${h.maxScore} · Topshirgan: ${h.submittedCount} / ${h.rosterCount}`}
              >
                <div className="homework-actions">
                  {h.status === "archived" && (
                    <StatusBadge>Arxivda</StatusBadge>
                  )}
                  {h.status === "active" && (
                    <button
                      type="button"
                      className="button light"
                      onClick={() => setEditing(true)}
                      disabled={editing}
                    >
                      Tahrirlash
                    </button>
                  )}
                  <button
                    type="button"
                    className="button light"
                    disabled={busy}
                    onClick={() =>
                      setStatus(h.status === "active" ? "archived" : "active")
                    }
                  >
                    {h.status === "active"
                      ? "Arxivga o‘tkazish"
                      : "Arxivdan chiqarish"}
                  </button>
                </div>
              </PageHeading>
              {error && (
                <p className="notice" role="alert">
                  {error}
                </p>
              )}
              {editing && (
                <HomeworkForm
                  groups={[]}
                  current={h}
                  onCancel={() => setEditing(false)}
                  onSaved={() => {
                    setEditing(false);
                    detail.reload();
                  }}
                />
              )}
              {h.description && (
                <section className="panel">
                  <h2>Topshiriq</h2>
                  <p className="homework-text">{h.description}</p>
                </section>
              )}
              <section className="panel">
                <h2>Javoblar va baholar</h2>
                {h.status === "archived" && (
                  <p className="muted">
                    Arxivdagi vazifa o‘quvchilarga ko‘rinmaydi va baholanmaydi.
                  </p>
                )}
                <GradingTable
                  key={`${h.id}:${h.gradedCount}:${h.submittedCount}:${h.status}`}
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

export function Gradebook() {
  const groups = useLoad<{ groups: GroupOption[] }>("/homework/groups");
  const [groupId, setGroupId] = useState("");
  const selected = groupId || groups.data?.groups[0]?.id || "";
  const book = useLoad<GradebookView>(
    selected ? `/homework/gradebook?groupId=${selected}` : null,
  );
  return (
    <section className="homework-module">
      <PageHeading
        eyebrow="O‘QUV JARAYONI"
        title="Baholar jurnali"
        description="Guruhdagi har bir o‘quvchining uy vazifasi baholari va o‘rtacha natijasi."
      />
      <Tabs />
      <Loaded resource={groups}>
        {({ groups: options }) =>
          !options.length ? (
            <EmptyState title="Sizga biriktirilgan faol guruh yo‘q" />
          ) : (
            <>
              <div className="panel homework-filters">
                <GroupSelect
                  id="gradebook-group"
                  groups={options}
                  value={selected}
                  onChange={setGroupId}
                />
              </div>
              <section className="panel">
                <Loaded resource={book}>
                  {(data) =>
                    !data.homework.length ? (
                      <EmptyState title="Bu guruhda faol uy vazifasi yo‘q" />
                    ) : !data.students.length ? (
                      <EmptyState title="Guruhda o‘quvchi yo‘q" />
                    ) : (
                      <DataTable
                        caption={`${data.groupName}: baholar jurnali`}
                        headings={[
                          "O‘quvchi",
                          ...data.homework.map(
                            (h) =>
                              `${h.title} (${dayLabel(h.dueDate)}, ${h.maxScore})`,
                          ),
                          "O‘rtacha",
                        ]}
                      >
                        {data.students.map((s) => (
                          <tr key={s.studentId}>
                            <td>{s.name}</td>
                            {s.scores.map((score, i) => (
                              <td
                                className="numeric"
                                key={data.homework[i]!.id}
                              >
                                {score ?? "—"}
                              </td>
                            ))}
                            <td className="numeric">
                              <strong>
                                {s.averagePercent === null
                                  ? "—"
                                  : `${s.averagePercent}%`}
                              </strong>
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
