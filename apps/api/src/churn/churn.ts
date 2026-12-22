import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import type {
  AtRiskStudentView,
  AtRiskView,
  ChurnMonthView,
  ChurnSignal,
  ChurnSummaryView,
  StudentLeaveReason,
} from "@softlans/contracts";
import { Student } from "../core/models.js";
import { Membership } from "../groups/group-models.js";
import { Charge } from "../billing/billing-models.js";
import {
  AttendanceRecord,
  LessonSession,
} from "../attendance/attendance-models.js";
import {
  currentBillingMonth,
  monthBounds,
} from "../billing/billing-validation.js";
import { principal, requireRoles, tenantScope } from "../auth/security.js";
import { managedStudentCondition } from "../branches/branch-access.js";

const DAY = 86_400_000;
const localDate = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(d);
/** The `count` months ending with `last`, oldest first (YYYY-MM). */
export function monthsEnding(last: string, count: number) {
  const [y, m] = last.split("-").map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (count - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

/** Risk weights; a student at 2+ is listed, at 4+ the risk is high. */
export function riskScore(input: {
  status: "active" | "paused";
  marked: number;
  attendanceRate: number | null;
  streak: boolean;
  overdueAmount: number;
  overdueDays: number;
  hasGroup: boolean;
}) {
  const signals: ChurnSignal[] = [];
  let score = 0;
  if (input.marked >= 3 && input.attendanceRate !== null) {
    if (input.attendanceRate < 50) score += 3;
    else if (input.attendanceRate < 70) score += 2;
    if (input.attendanceRate < 70) signals.push("low_attendance");
  }
  if (input.streak) {
    score += 3;
    signals.push("absent_streak");
  }
  if (input.overdueAmount > 0) {
    score += input.overdueDays > 30 ? 3 : 2;
    signals.push("overdue_debt");
  }
  if (!input.hasGroup && input.status === "active") {
    score += 2;
    signals.push("no_group");
  }
  if (input.status === "paused") {
    score += 2;
    signals.push("paused");
  }
  return { score, signals };
}

export const churnRouter = Router();
churnRouter.use(requireRoles("business_owner", "admin"));

churnRouter.get("/summary", async (req, res) => {
  const q = z
    .object({ months: z.coerce.number().int().min(1).max(12).default(6) })
    .strict()
    .parse(req.query);
  const actor = principal(req);
  const base = {
    ...tenantScope(actor),
    ...(await managedStudentCondition(actor)),
  };
  const months = monthsEnding(currentBillingMonth(), q.months);
  const rows: ChurnMonthView[] = await Promise.all(
    months.map(async (month) => {
      const { start, end } = monthBounds(month);
      const [activeAtStart, joined, left] = await Promise.all([
        Student.countDocuments({
          ...base,
          enrollmentDate: { $lt: start },
          $nor: [{ status: "archived", archivedAt: { $lt: start } }],
        }),
        Student.countDocuments({
          ...base,
          enrollmentDate: { $gte: start, $lt: end },
        }),
        Student.countDocuments({
          ...base,
          status: "archived",
          archivedAt: { $gte: start, $lt: end },
        }),
      ]);
      return {
        month,
        activeAtStart,
        joined,
        left,
        churnRate: activeAtStart
          ? Math.round((left / activeAtStart) * 1000) / 10
          : null,
      };
    }),
  );
  const window = {
    ...base,
    status: "archived" as const,
    archivedAt: {
      $gte: monthBounds(months[0]!).start,
      $lt: monthBounds(months.at(-1)!).end,
    },
  };
  const leavers = await Student.find(window)
    .select(
      "firstName lastName enrollmentDate archivedAt leaveReason leaveNote",
    )
    .sort({ archivedAt: -1, _id: -1 });
  const counts = new Map<StudentLeaveReason | "unknown", number>();
  for (const s of leavers) {
    const reason = (s.leaveReason ?? "unknown") as
      StudentLeaveReason | "unknown";
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  const tenure = leavers.map(
    (s) =>
      (s.archivedAt!.getTime() - s.enrollmentDate.getTime()) / (30.44 * DAY),
  );
  const view: ChurnSummaryView = {
    timezone: "Asia/Tashkent",
    months: rows,
    reasons: [...counts]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count),
    averageTenureMonths: tenure.length
      ? Math.round(
          (tenure.reduce((t, v) => t + Math.max(0, v), 0) / tenure.length) * 10,
        ) / 10
      : null,
    recent: leavers.slice(0, 50).map((s) => ({
      studentId: s.id as string,
      name: `${s.firstName} ${s.lastName}`,
      leftAt: s.archivedAt!.toISOString(),
      reason: (s.leaveReason ?? null) as StudentLeaveReason | null,
      note: s.leaveNote ?? "",
    })),
  };
  res.json(view);
});

churnRouter.get("/at-risk", async (req, res) => {
  z.object({}).strict().parse(req.query);
  const actor = principal(req);
  const tenant = tenantScope(actor);
  const now = new Date();
  const from = localDate(new Date(now.getTime() - 30 * DAY));
  const today = localDate(now);
  const students = await Student.find({
    ...tenant,
    ...(await managedStudentCondition(actor)),
    status: { $in: ["active", "paused"] },
  }).select("firstName lastName phone parentPhone status");
  const ids = students.map((s) => s._id);
  const sessions = await LessonSession.find({
    ...tenant,
    lessonDate: { $gte: from, $lte: today },
    status: { $ne: "cancelled" },
  }).select("lessonDate startTime");
  const lessonKey = new Map(
    sessions.map((s) => [s.id as string, `${s.lessonDate} ${s.startTime}`]),
  );
  const [records, memberships, overdue] = await Promise.all([
    AttendanceRecord.find({
      ...tenant,
      studentId: { $in: ids },
      sessionId: { $in: sessions.map((s) => s._id) },
    }).select("studentId sessionId status"),
    Membership.find({
      ...tenant,
      studentId: { $in: ids },
      status: "active",
    }).distinct("studentId"),
    Charge.aggregate<{
      _id: mongoose.Types.ObjectId;
      amount: number;
      oldest: Date;
    }>([
      {
        $match: {
          ...tenant,
          studentId: { $in: ids },
          cancelled: { $ne: true },
          dueDate: { $lt: now },
          $expr: { $gt: ["$finalAmount", "$paidAmount"] },
        },
      },
      {
        $group: {
          _id: "$studentId",
          amount: { $sum: { $subtract: ["$finalAmount", "$paidAmount"] } },
          oldest: { $min: "$dueDate" },
        },
      },
    ]),
  ]);
  const grouped = new Set(memberships.map(String));
  const byStudent = new Map<string, { key: string; status: string }[]>();
  for (const r of records) {
    const list = byStudent.get(r.studentId.toString()) ?? [];
    list.push({
      key: lessonKey.get(r.sessionId.toString()) ?? "",
      status: r.status,
    });
    byStudent.set(r.studentId.toString(), list);
  }
  const rows: AtRiskStudentView[] = [];
  for (const s of students) {
    const id = s.id as string;
    const marks = (byStudent.get(id) ?? []).sort((a, b) =>
      a.key.localeCompare(b.key),
    );
    const counted = marks.filter((m) => m.status !== "excused");
    const attended = counted.filter(
      (m) => m.status === "present" || m.status === "late",
    ).length;
    const absences = marks.filter((m) => m.status === "absent").length;
    const last = counted.slice(-3);
    const debt = overdue.find((o) => o._id.equals(s._id));
    const attendanceRate = counted.length
      ? Math.round((attended / counted.length) * 1000) / 10
      : null;
    const overdueDays = debt
      ? Math.floor((now.getTime() - debt.oldest.getTime()) / DAY)
      : 0;
    const { score, signals } = riskScore({
      status: s.status as "active" | "paused",
      marked: counted.length,
      attendanceRate,
      streak: last.length === 3 && last.every((m) => m.status === "absent"),
      overdueAmount: debt?.amount ?? 0,
      overdueDays,
      hasGroup: grouped.has(id),
    });
    if (score < 2) continue;
    rows.push({
      studentId: id,
      name: `${s.firstName} ${s.lastName}`,
      phone: s.phone ?? "",
      parentPhone: s.parentPhone ?? "",
      status: s.status as "active" | "paused",
      score,
      level: score >= 4 ? "high" : "medium",
      signals,
      attendanceRate,
      absences,
      overdueAmount: debt?.amount ?? 0,
      overdueDays,
    });
  }
  rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const view: AtRiskView = { from, students: rows.slice(0, 200) };
  res.json(view);
});
