import { assertQuota } from "../saas/saas-entitlements.js";
import { lockBilling } from "../billing/billing-lock.js";
import { Router } from "express";
import mongoose from "mongoose";
import { Student, User, type StudentRecord } from "../core/models.js";
import { principal, requireRoles, tenantScope } from "../auth/security.js";
import { AppError } from "../core/errors.js";
import {
  assertAssignableBranch,
  branchCondition,
  branchScopeDenied,
  managedBranch,
  managedBranchInput,
  managedStudentCondition,
} from "../branches/branch-access.js";
import {
  studentCreateSchema,
  studentUpdateSchema,
  studentStatusSchema,
  studentListSchema,
  normalizePhone,
  normalizeName,
} from "./student-validation.js";

export function studentView(s: StudentRecord) {
  return {
    id: s._id.toString(),
    firstName: s.firstName,
    lastName: s.lastName,
    phone: s.phone ?? "",
    parentName: s.parentName ?? "",
    parentPhone: s.parentPhone ?? "",
    birthDate: s.birthDate?.toISOString().slice(0, 10) ?? null,
    enrollmentDate: s.enrollmentDate.toISOString().slice(0, 10),
    status: s.status,
    leaveReason: s.status === "archived" ? (s.leaveReason ?? null) : null,
    leaveNote: s.status === "archived" ? (s.leaveNote ?? "") : "",
    notes: s.notes ?? "",
    branchId: s.branchId?.toString() ?? null,
    createdBy: s.createdBy.toString(),
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}
const notFound = () => new AppError(404, "NOT_FOUND", "O‘quvchi topilmadi.");
const escape = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const studentsRouter = Router();
studentsRouter.use(requireRoles("business_owner", "admin"));
studentsRouter.post("/", async (req, res) => {
  const input = studentCreateSchema.parse(req.body);
  const actor = principal(req);
  input.branchId = managedBranchInput(actor, input.branchId);
  await assertAssignableBranch(tenantScope(actor).tenantId, input.branchId);
  const student = await mongoose.connection.transaction(async (session) => {
    await lockBilling(tenantScope(actor).tenantId, session);
    await assertQuota(
      tenantScope(actor).tenantId,
      "student",
      (input.status ?? "active") === "active" ? 1 : 0,
      session,
    );
    const [created] = await Student.create(
      [
        {
          ...input,
          ...(input.status === "archived" ? { archivedAt: new Date() } : {}),
          ...tenantScope(actor),
          createdBy: actor.userId,
        },
      ],
      { session },
    );
    return created!;
  });
  res.status(201).json({ student: studentView(student) });
});
studentsRouter.get("/", async (req, res) => {
  const q = studentListSchema.parse(req.query);
  const visible = await managedStudentCondition(principal(req));
  const filter: mongoose.QueryFilter<StudentRecord> = {
    ...tenantScope(principal(req)),
    ...(q.status ? { status: q.status } : {}),
    ...branchCondition(q.branchId),
    // A branch manager's visibility is combined with the search below.
    ...(Object.keys(visible).length ? { $and: [visible] } : {}),
  };
  if (q.search) {
    const tokens = normalizeName(q.search).split(" ");
    const phone = normalizePhone(q.search);
    filter.$or = [
      {
        $and: tokens.map((token) => ({
          $or: [
            { firstName: new RegExp(escape(token), "i") },
            { lastName: new RegExp(escape(token), "i") },
          ],
        })),
      },
      ...(phone && /^\+?\d+$/.test(phone)
        ? [{ phone: new RegExp(escape(phone)) }]
        : []),
    ];
  }
  const direction = q.sort === "asc" ? 1 : -1;
  const [students, total] = await Promise.all([
    Student.find(filter)
      .sort({ enrollmentDate: direction, _id: direction })
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize),
    Student.countDocuments(filter),
  ]);
  res.json({
    students: students.map(studentView),
    total,
    page: q.page,
    pageSize: q.pageSize,
  });
});
studentsRouter.use("/:id", (req, _res, next) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) throw notFound();
  next();
});
studentsRouter.get("/:id", async (req, res) => {
  const student = await Student.findOne({
    _id: req.params.id,
    ...tenantScope(principal(req)),
    ...(await managedStudentCondition(principal(req))),
  });
  if (!student) throw notFound();
  res.json({ student: studentView(student) });
});
for (const statusOnly of [false, true]) {
  studentsRouter.patch(
    statusOnly ? "/:id/status" : "/:id",
    async (req, res) => {
      const input = (
        statusOnly ? studentStatusSchema : studentUpdateSchema
      ).parse(req.body);
      const actor = principal(req);
      if ("branchId" in input && input.branchId !== undefined)
        managedBranchInput(actor, input.branchId);
      const student = await mongoose.connection.transaction(async (session) => {
        await lockBilling(tenantScope(actor).tenantId, session);
        const current = await Student.findOne({
          _id: req.params.id,
          ...tenantScope(actor),
          ...(await managedStudentCondition(actor, session)),
        }).session(session);
        if (!current) throw notFound();
        // Keeping the current branch is allowed even after it was archived.
        if (
          "branchId" in input &&
          input.branchId !== undefined &&
          (input.branchId ?? null) !== (current.branchId?.toString() ?? null)
        ) {
          // A branch manager may claim an unassigned student, not another branch's.
          if (managedBranch(actor) && current.branchId)
            throw branchScopeDenied();
          await assertAssignableBranch(
            tenantScope(actor).tenantId,
            input.branchId,
            session,
          );
        }
        await assertQuota(
          tenantScope(principal(req)).tenantId,
          "student",
          current &&
            "status" in input &&
            input.status === "active" &&
            current.status !== "active"
            ? 1
            : 0,
          session,
        );
        const archive =
          "status" in input &&
          input.status === "archived" &&
          current?.status !== "archived"
            ? {
                archivedAt: new Date(),
                leaveReason:
                  ("leaveReason" in input ? input.leaveReason : undefined) ??
                  null,
                leaveNote:
                  ("leaveNote" in input ? input.leaveNote : undefined) ?? "",
              }
            : {};
        if (current && "status" in input && input.status === "archived") {
          await User.updateMany(
            {
              ...tenantScope(principal(req)),
              studentId: current._id,
              role: "student",
            },
            { $inc: { sessionVersion: 1 } },
            { session },
          );
        }
        return Student.findOneAndUpdate(
          { _id: req.params.id, ...tenantScope(principal(req)) },
          { $set: { ...input, ...archive } },
          { returnDocument: "after", runValidators: true, session },
        );
      });
      if (!student) throw notFound();
      res.json({ student: studentView(student) });
    },
  );
}
export async function studentStatistics(
  tenant: { tenantId: mongoose.Types.ObjectId },
  visible: Record<string, unknown> = {},
) {
  const scope = { ...tenant, ...visible };
  const now = new Date();
  const since = new Date(now.getTime() - 30 * 86400000);
  const [total, active, paused, recent] = await Promise.all([
    Student.countDocuments(scope),
    Student.countDocuments({ ...scope, status: "active" }),
    Student.countDocuments({ ...scope, status: "paused" }),
    Student.countDocuments({
      ...scope,
      enrollmentDate: { $gte: since, $lte: now },
    }),
  ]);
  return { total, active, paused, recent };
}
