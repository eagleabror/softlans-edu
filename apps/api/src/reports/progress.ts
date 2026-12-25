import { Router } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import type {
  ProgressGroupView,
  ProgressStudentView,
} from "@softlans/contracts";
import { principal, requireRoles } from "../auth/security.js";
import { AppError } from "../core/errors.js";
import { Student, Tenant } from "../core/models.js";
import { Group, Membership } from "../groups/group-models.js";
import { LessonSession } from "../attendance/attendance-models.js";
import {
  accessibleGroup,
  groupScope,
  studentName,
} from "../groups/teaching-access.js";
import {
  groupMonthProgress,
  groupMonthStudents,
  monthBounds,
} from "./progress-report.js";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .refine((m) => m >= "2000-01" && m <= "2199-12");
const round = (v: number) => Math.round(v * 10) / 10;

/** Owners and admins see every group (branch-limited), teachers their own. */
export const progressRouter = Router();
progressRouter.use(requireRoles("business_owner", "admin", "teacher"));

progressRouter.get("/", async (req, res) => {
  const q = z.object({ groupId: objectId, month }).strict().parse(req.query);
  const group = await accessibleGroup(principal(req), q.groupId);
  const ids = await groupMonthStudents(group.tenantId, group._id, q.month);
  const students = await Student.find({
    tenantId: group.tenantId,
    _id: { $in: ids },
  })
    .sort({ lastName: 1, firstName: 1, _id: 1 })
    .select("firstName lastName")
    .limit(500);
  const progress = await groupMonthProgress(
    group.tenantId,
    group._id,
    q.month,
    students.map((s) => s._id),
  );
  res.json({
    groupId: group.id as string,
    groupName: group.name,
    month: q.month,
    students: students.map((s) => {
      const p = progress.get(s.id as string)!;
      const done = p.exams.filter((e) => e.percent !== null);
      return {
        studentId: s.id as string,
        name: studentName(s),
        attendance: p.attendance,
        homework: p.homework,
        exams: {
          taken: done.length,
          passed: done.filter((e) => e.passed).length,
          averagePercent: done.length
            ? round(done.reduce((a, e) => a + e.percent!, 0) / done.length)
            : null,
        },
      };
    }),
  } satisfies ProgressGroupView);
});

progressRouter.get("/students/:studentId", async (req, res) => {
  const { studentId } = z
    .object({ studentId: objectId })
    .strict()
    .parse(req.params);
  const q = z.object({ month }).strict().parse(req.query);
  const actor = principal(req);
  const { from, to } = monthBounds(q.month);
  const sid = new Types.ObjectId(studentId);
  const scope = groupScope(actor);
  // Only the groups this actor may see in which the student studied that month.
  const [memberGroups, rosterGroups] = await Promise.all([
    Membership.distinct("groupId", {
      tenantId: scope.tenantId,
      studentId: sid,
      status: "active",
    }),
    LessonSession.distinct("groupId", {
      tenantId: scope.tenantId,
      roster: sid,
      lessonDate: { $gte: from, $lt: to },
    }),
  ]);
  const [student, groups, tenant] = await Promise.all([
    Student.findOne({ tenantId: scope.tenantId, _id: sid }).select(
      "firstName lastName",
    ),
    Group.find({
      ...scope,
      _id: { $in: [...memberGroups, ...rosterGroups] },
    })
      .sort({ name: 1, _id: 1 })
      .select("name courseName tenantId")
      .limit(50),
    Tenant.findById(scope.tenantId).select("name"),
  ]);
  if (!student || !groups.length)
    throw new AppError(404, "NOT_FOUND", "O‘quvchi topilmadi.");
  const rows = await Promise.all(
    groups.map(async (g) => ({
      g,
      p: (await groupMonthProgress(g.tenantId, g._id, q.month, [sid])).get(
        studentId,
      )!,
    })),
  );
  res.json({
    month: q.month,
    centerName: tenant?.name ?? "",
    student: { id: studentId, name: studentName(student) },
    groups: rows.map(({ g, p }) => ({
      groupId: g.id as string,
      groupName: g.name,
      courseName: g.courseName,
      ...p,
    })),
  } satisfies ProgressStudentView);
});
