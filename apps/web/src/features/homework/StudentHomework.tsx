import { useEffect, useState, type FormEvent } from "react";
import { BookOpenCheck, ClipboardList, Star } from "lucide-react";
import type {
  StudentHomeworkItem,
  StudentHomeworkView,
} from "@softlans/contracts";
import { api } from "../../api";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeading,
  Stat,
  StatusBadge,
} from "../../components/ui";
import { dayLabel, tashkentToday, timeLabel } from "../learning/shared";
import "./Homework.css";

function AnswerForm({
  item,
  onSaved,
}: {
  item: StudentHomeworkItem;
  onSaved: () => void;
}) {
  const [answer, setAnswer] = useState(item.answer),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!answer.trim()) {
      setError("Javob matnini kiriting.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/student/homework/${item.id}/submission`, {
        method: "PUT",
        body: JSON.stringify({ answer }),
      });
      setSaved(true);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const id = `homework-answer-${item.id}`;
  return (
    <form className="student-homework-form" onSubmit={submit}>
      <label htmlFor={id}>
        Javobingiz
        <textarea
          id={id}
          className="plain-input"
          rows={4}
          maxLength={5000}
          value={answer}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => {
            setAnswer(e.target.value);
            setSaved(false);
          }}
        />
      </label>
      {error && (
        <p id={`${id}-error`} className="notice" role="alert">
          {error}
        </p>
      )}
      {saved && (
        <p className="success-note" role="status">
          Javob yuborildi.
        </p>
      )}
      <button className="button primary" disabled={busy}>
        {busy
          ? "Yuborilmoqda…"
          : item.submittedAt
            ? "Javobni yangilash"
            : "Javobni yuborish"}
      </button>
    </form>
  );
}

function HomeworkCard({
  item,
  onSaved,
}: {
  item: StudentHomeworkItem;
  onSaved: () => void;
}) {
  const overdue = !item.submittedAt && item.dueDate < tashkentToday();
  return (
    <li className="panel student-homework-card">
      <header>
        <h2>{item.title}</h2>
        <StatusBadge>
          {item.score !== null
            ? "Baholangan"
            : item.submittedAt
              ? item.late
                ? "Kechikib topshirilgan"
                : "Topshirilgan"
              : overdue
                ? "Muddati o‘tgan"
                : "Topshirilmagan"}
        </StatusBadge>
      </header>
      <p className="muted">
        {item.groupName} · Muddat: {dayLabel(item.dueDate)} · Maksimal ball:{" "}
        {item.maxScore}
      </p>
      {item.description && <p>{item.description}</p>}
      {item.score !== null ? (
        <div className="student-homework-grade">
          <p>
            Baho:{" "}
            <strong>
              {item.score} / {item.maxScore}
            </strong>
          </p>
          {item.feedback && <p>O‘qituvchi izohi: {item.feedback}</p>}
          {item.answer && <p className="muted">Javobingiz: {item.answer}</p>}
        </div>
      ) : (
        <>
          {item.submittedAt && (
            <p className="muted">Yuborilgan: {timeLabel(item.submittedAt)}</p>
          )}
          {item.feedback && <p>O‘qituvchi izohi: {item.feedback}</p>}
          <AnswerForm item={item} onSaved={onSaved} />
        </>
      )}
    </li>
  );
}

export function StudentHomework() {
  const [page, setPage] = useState(1),
    [attempt, setAttempt] = useState(0),
    [data, setData] = useState<StudentHomeworkView | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setError("");
    api<StudentHomeworkView>(`/student/homework?page=${page}`)
      .then((d) => active && setData(d))
      .catch((e) => active && setError((e as Error).message));
    return () => {
      active = false;
    };
  }, [page, attempt]);
  const reload = () => setAttempt((n) => n + 1);
  const open = data?.homework.filter((h) => h.score === null).length ?? null;
  return (
    <section className="student-homework">
      <PageHeading
        eyebrow="O‘QUV JARAYONI"
        title="Uy vazifalarim"
        description="Guruhlaringizga berilgan vazifalar, javoblaringiz va baholaringiz."
      />
      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <LoadingSkeleton />
      ) : (
        <>
          <div className="stats-grid portal-stats">
            <Stat
              title="O‘rtacha natija"
              value={
                data.averagePercent === null ? null : `${data.averagePercent}%`
              }
              icon={<Star aria-hidden="true" />}
              note="Baholangan barcha vazifalar bo‘yicha"
            />
            <Stat
              title="Jami vazifalar"
              value={data.total}
              icon={<ClipboardList aria-hidden="true" />}
              note="Faol guruhlaringizdagi vazifalar"
            />
            <Stat
              title="Baholanmagan"
              value={open}
              icon={<BookOpenCheck aria-hidden="true" />}
              note="Shu sahifadagi vazifalar"
            />
          </div>
          {!data.homework.length ? (
            <EmptyState title="Hozircha uy vazifasi yo‘q" />
          ) : (
            <ul className="student-homework-list">
              {data.homework.map((item) => (
                <HomeworkCard key={item.id} item={item} onSaved={reload} />
              ))}
            </ul>
          )}
          {data.total > data.pageSize && (
            <nav className="pagination" aria-label="Vazifalar sahifalari">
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
                  disabled={data.page * data.pageSize >= data.total}
                  onClick={() => setPage(data.page + 1)}
                >
                  Keyingi
                </button>
              </div>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
