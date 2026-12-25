import type { Types } from "mongoose";
import type {
  ProgressAttendance,
  ProgressExamItem,
  ProgressHomework,
} from "@softlans/contracts";
import {
  AttendanceRecord,
  LessonSession,
} from "../attendance/attendance-models.js";
import { attendanceTotals } from "../attendance/attendance-service.js";
import { Homework, HomeworkSubmission } from "../homework/homework-models.js";
import { Exam, ExamResult } from "../exams/exam-models.js";
import { summary as examSummary } from "../exams/exams.js";
import { Membership } from "../groups/group-models.js";
import { percent } from "../groups/teaching-access.js";

/** Tashkent calendar month "YYYY-MM": its first day and the next month's. */
export function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next =
    m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { from: `${month}-01`, to: `${next}-01` };
}
export function previousMonth(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export interface StudentGroupProgress {
  attendance: ProgressAttendance;
  homework: ProgressHomework;
  exams: ProgressExamItem[];
}
const round = (v: number) => Math.round(v * 10) / 10;

/**
 * One group's month for the given students: attendance of non-cancelled
 * lessons the student was rostered on, homework due that month, and published
 * exams held that month. Bounded by the group's monthly volume.
 */
export async function groupMonthProgress(
  tenantId: Types.ObjectId,
  groupId: Types.ObjectId,
  month: string,
  studentIds: Types.ObjectId[],
) {
  const { from, to } = monthBounds(month);
  const scope = { tenantId, groupId };
  const [sessions, homework, exams] = await Promise.all([
    LessonSession.find({
      ...scope,
      lessonDate: { $gte: from, $lt: to },
      status: { $ne: "cancelled" },
    })
      .select("roster")
      .limit(400),
    Homework.find({
      ...scope,
      status: "active",
      dueDate: { $gte: from, $lt: to },
    })
      .select("maxScore")
      .limit(400),
    Exam.find({
      ...scope,
      status: "published",
      examDate: { $gte: from, $lt: to },
    })
      .sort({ examDate: 1, _id: 1 })
      .limit(100),
  ]);
  const ids = studentIds.map((id) => id.toString());
  const [records, submissions, results] = await Promise.all([
    AttendanceRecord.find({
      tenantId,
      sessionId: { $in: sessions.map((s) => s._id) },
      studentId: { $in: studentIds },
    }).select("sessionId studentId status"),
    HomeworkSubmission.find({
      tenantId,
      homeworkId: { $in: homework.map((h) => h._id) },
      studentId: { $in: studentIds },
    }).select("homeworkId studentId submittedAt score"),
    ExamResult.find({
      tenantId,
      examId: { $in: exams.map((e) => e._id) },
      studentId: { $in: studentIds },
    }),
  ]);
  const out = new Map<string, StudentGroupProgress>();
  for (const id of ids) {
    const rostered = sessions.filter((s) =>
      s.roster.some((r) => r.toString() === id),
    );
    const statuses = records
      .filter(
        (r) =>
          r.studentId.toString() === id &&
          rostered.some((s) => s._id.equals(r.sessionId)),
      )
      .map((r) => r.status);
    const mine = submissions.filter((s) => s.studentId.toString() === id);
    const graded = mine.flatMap((s) => {
      const h = homework.find((x) => x._id.equals(s.homeworkId));
      return s.score == null || !h ? [] : [{ score: s.score, max: h.maxScore }];
    });
    const totals = attendanceTotals(statuses, rostered.length);
    out.set(id, {
      attendance: {
        lessons: rostered.length,
        present: totals.present,
        late: totals.late,
        absent: totals.absent,
        excused: totals.excused,
        percent: totals.attendancePercentage,
      },
      homework: {
        assigned: homework.length,
        submitted: mine.filter((s) => s.submittedAt).length,
        graded: graded.length,
        averagePercent: percent(graded),
      },
      exams: exams.map((e) => {
        const r = examSummary(
          e,
          results.find(
            (x) => x.examId.equals(e._id) && x.studentId.toString() === id,
          ),
        );
        return {
          examId: e.id as string,
          title: e.title,
          examDate: e.examDate,
          percent: r.percent,
          passed: r.passed,
          absent: r.absent,
        };
      }),
    });
  }
  return out;
}

/** Students active in the group now, plus anyone rostered on its lessons that month. */
export async function groupMonthStudents(
  tenantId: Types.ObjectId,
  groupId: Types.ObjectId,
  month: string,
) {
  const { from, to } = monthBounds(month);
  const [members, rostered] = await Promise.all([
    Membership.find({ tenantId, groupId, status: "active" }).select(
      "studentId",
    ),
    LessonSession.distinct("roster", {
      tenantId,
      groupId,
      lessonDate: { $gte: from, $lt: to },
      status: { $ne: "cancelled" },
    }),
  ]);
  return [
    ...new Set([
      ...members.map((m) => m.studentId.toString()),
      ...rostered.map(String),
    ]),
  ];
}

/** Totals across a student's groups, for the parent summary. */
export function combineProgress(rows: StudentGroupProgress[]) {
  const sum = (f: (r: StudentGroupProgress) => number) =>
    rows.reduce((s, r) => s + f(r), 0);
  const attended = sum((r) => r.attendance.present + r.attendance.late),
    marked = sum(
      (r) =>
        r.attendance.present +
        r.attendance.late +
        r.attendance.absent +
        r.attendance.excused,
    );
  const exams = rows.flatMap((r) => r.exams).filter((e) => e.percent !== null);
  const gradedRows = rows.filter((r) => r.homework.averagePercent !== null);
  const gradedCount = sum((r) => r.homework.graded);
  return {
    lessons: sum((r) => r.attendance.lessons),
    attended,
    attendancePercent: marked ? round((attended / marked) * 100) : null,
    homeworkAssigned: sum((r) => r.homework.assigned),
    homeworkSubmitted: sum((r) => r.homework.submitted),
    // Weighted by graded submissions, so a group with one grade does not dominate.
    homeworkPercent: gradedCount
      ? round(
          gradedRows.reduce(
            (s, r) => s + r.homework.averagePercent! * r.homework.graded,
            0,
          ) / gradedCount,
        )
      : null,
    examsTaken: exams.length,
    examsPassed: exams.filter((e) => e.passed).length,
    examPercent: exams.length
      ? round(exams.reduce((s, e) => s + e.percent!, 0) / exams.length)
      : null,
  };
}

/** A student's month across every group they studied in, or null if idle. */
export async function studentMonthSummary(
  tenantId: Types.ObjectId,
  studentId: Types.ObjectId,
  month: string,
) {
  const { from, to } = monthBounds(month);
  const [members, rostered] = await Promise.all([
    Membership.distinct("groupId", { tenantId, studentId, status: "active" }),
    LessonSession.distinct("groupId", {
      tenantId,
      roster: studentId,
      lessonDate: { $gte: from, $lt: to },
    }),
  ]);
  const groupIds = [
    ...new Map(
      [...members, ...rostered].map((g) => [String(g), g as Types.ObjectId]),
    ).values(),
  ].slice(0, 20);
  const rows = await Promise.all(
    groupIds.map(async (g) =>
      (await groupMonthProgress(tenantId, g, month, [studentId])).get(
        studentId.toString(),
      )!,
    ),
  );
  const total = combineProgress(rows);
  return total.lessons || total.homeworkAssigned || total.examsTaken
    ? total
    : null;
}

const monthNames = {
  uz: [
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
  ],
  ru: [
    "январь",
    "февраль",
    "март",
    "апрель",
    "май",
    "июнь",
    "июль",
    "август",
    "сентябрь",
    "октябрь",
    "ноябрь",
    "декабрь",
  ],
};
const pct = (v: number | null) => (v === null ? "—" : `${v}%`);

/** Short guardian message: first name and counts only, no notes or comments. */
export function progressMessage(
  language: "uz" | "ru",
  month: string,
  firstName: string,
  t: ReturnType<typeof combineProgress>,
) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const name = monthNames[language][m - 1];
  if (language === "ru")
    return [
      `Здравствуйте! Успеваемость за ${name} ${y} г.`,
      `Ученик: ${firstName}`,
      ...(t.lessons
        ? [
            `Посещаемость: ${pct(t.attendancePercent)} (посетил ${t.attended} из ${t.lessons} занятий)`,
          ]
        : []),
      ...(t.homeworkAssigned
        ? [
            `Домашние задания: сдано ${t.homeworkSubmitted} из ${t.homeworkAssigned}, средняя оценка ${pct(t.homeworkPercent)}`,
          ]
        : []),
      ...(t.examsTaken
        ? [
            `Экзамены: ${t.examsTaken}, сдано ${t.examsPassed}, средний результат ${pct(t.examPercent)}`,
          ]
        : []),
      "Подробности — в учебном центре.",
    ].join("\n");
  return [
    `Assalomu alaykum! ${y}-yil ${name} oyi bo‘yicha o‘zlashtirish.`,
    `O‘quvchi: ${firstName}`,
    ...(t.lessons
      ? [
          `Davomat: ${pct(t.attendancePercent)} (${t.lessons} ta darsdan ${t.attended} tasida qatnashdi)`,
        ]
      : []),
    ...(t.homeworkAssigned
      ? [
          `Uy vazifalari: ${t.homeworkAssigned} tadan ${t.homeworkSubmitted} tasi topshirildi, o‘rtacha baho ${pct(t.homeworkPercent)}`,
        ]
      : []),
    ...(t.examsTaken
      ? [
          `Imtihonlar: ${t.examsTaken} ta, o‘tdi: ${t.examsPassed}, o‘rtacha natija ${pct(t.examPercent)}`,
        ]
      : []),
    "Batafsil ma’lumot uchun markaz bilan bog‘laning.",
  ].join("\n");
}
