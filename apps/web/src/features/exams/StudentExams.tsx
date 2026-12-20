import { useState } from "react";
import type { StudentExamItem, StudentExamsView } from "@softlans/contracts";
import { EmptyState, PageHeading, StatusBadge } from "../../components/ui";
import { Loaded, tashkentToday, useLoad } from "../learning/shared";
import { examWhen } from "./format";
import "./Exams.css";

function ExamCard({ exam }: { exam: StudentExamItem }) {
  const r = exam.result;
  const upcoming = exam.examDate >= tashkentToday();
  return (
    <li className="panel student-homework-card">
      <header>
        <h2>{exam.title}</h2>
        <StatusBadge>
          {r
            ? r.absent
              ? "Kelmagan"
              : r.passed === null
                ? "Natija to‘liq emas"
                : r.passed
                  ? "O‘tdi"
                  : "O‘tmadi"
            : upcoming
              ? "Kutilmoqda"
              : "Natija hali e’lon qilinmagan"}
        </StatusBadge>
      </header>
      <p className="muted">
        {exam.groupName} · {examWhen(exam)} · Jami {exam.maxTotal} ball · O‘tish
        chegarasi {exam.passPercent}%
      </p>
      {exam.description && <p>{exam.description}</p>}
      <ul
        className="student-exam-sections"
        aria-label={r ? "Bo‘limlar bo‘yicha natija" : "Imtihon bo‘limlari"}
      >
        {exam.sections.map((s, i) => (
          <li key={i}>
            {s.name}:{" "}
            {r && !r.absent
              ? `${r.scores[i] ?? "—"} / ${s.maxScore}`
              : `${s.maxScore} ball`}
          </li>
        ))}
      </ul>
      {r && (
        <div className="student-homework-grade">
          {r.absent ? (
            <p>Siz imtihonga kelmagansiz.</p>
          ) : (
            <p>
              Natija:{" "}
              <strong>
                {r.total ?? "—"} / {exam.maxTotal}
              </strong>
              {r.percent !== null && ` · ${r.percent}%`}
            </p>
          )}
          {r.comment && <p>O‘qituvchi izohi: {r.comment}</p>}
        </div>
      )}
    </li>
  );
}

export function StudentExams() {
  const [page, setPage] = useState(1);
  const resource = useLoad<StudentExamsView>(`/student/exams?page=${page}`);
  return (
    <section className="student-homework">
      <PageHeading
        eyebrow="O‘QUV JARAYONI"
        title="Imtihonlarim"
        description="Guruhlaringizdagi imtihonlar va e’lon qilingan natijalaringiz."
      />
      <Loaded resource={resource}>
        {(data) => (
          <>
            {!data.exams.length ? (
              <EmptyState title="Hozircha imtihon belgilanmagan" />
            ) : (
              <ul className="student-homework-list">
                {data.exams.map((exam) => (
                  <ExamCard key={exam.id} exam={exam} />
                ))}
              </ul>
            )}
            {data.total > data.pageSize && (
              <nav className="pagination" aria-label="Imtihonlar sahifalari">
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
      </Loaded>
    </section>
  );
}
