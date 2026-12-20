import {
  createTuitionCharge,
  tuitionCalculation,
  previewKey,
} from "../billing/tuition-service.js";
import {
  monthBounds,
  currentBillingMonth,
} from "../billing/billing-validation.js";
import { assertQuota } from "../saas/saas-entitlements.js";
import { Charge } from "../billing/billing-models.js";
import { discountFor } from "../discounts/discount-service.js";
import { lockBilling } from "../billing/billing-lock.js";
import { lockScheduling } from "../schedules/schedule-lock.js";
import { Schedule } from "../schedules/schedule-models.js";
import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Group, Membership, type GroupRecord } from "./group-models.js";
import { Student, User } from "../core/models.js";
import { principal, requireRoles, tenantScope } from "../auth/security.js";
import { AppError } from "../core/errors.js";
import {
  assertAssignableBranch,
  branchCondition,
  managedBranch,
  managedBranchInput,
  managedCondition,
  managedStudentCondition,
} from "../branches/branch-access.js";
import type { Principal } from "../auth/security.js";
import {
  groupCreateSchema,
  groupUpdateSchema,
  groupListSchema,
  memberListSchema,
  objectId,
} from "./group-validation.js";
export function groupView(g: GroupRecord) {
  return {
    id: g._id.toString(),
    name: g.name,
    courseName: g.courseName,
    teacherId: g.teacherId.toString(),
    branchId: g.branchId?.toString() ?? null,
    capacity: g.capacity,
    monthlyFee: g.monthlyFee,
    billingPolicy: g.billingPolicy,
    billingDueDay: g.billingDueDay,
    status: g.status,
    startDate: g.startDate.toISOString().slice(0, 10),
    description: g.description ?? "",
    activeMemberCount: g.activeMemberCount,
    createdAt: g.createdAt.toISOString(),
    updatedAt: g.updatedAt.toISOString(),
  };
}
const missing = () => new AppError(404, "NOT_FOUND", "Ma’lumot topilmadi.");
const conflict = (message: string) =>
  new AppError(409, "GROUP_CONFLICT", message);
const manage = requireRoles("business_owner", "admin");
export const groupsRouter = Router();
groupsRouter.use(requireRoles("business_owner", "admin", "teacher"));
function scope(req: Parameters<typeof principal>[0]) {
  const actor = principal(req);
  return {
    ...tenantScope(actor),
    ...(actor.role === "teacher" ? { teacherId: actor.userId } : {}),
    ...managedCondition(actor),
  };
}
/** Branch managers work with their branch teachers and shared (unassigned) ones. */
function teacherBranch(actor: Principal) {
  const branchId = managedBranch(actor);
  return branchId ? { branchId: { $in: [branchId, null] } } : {};
}
async function validateTeacher(teacherId: string, actor: Principal) {
  if (
    !(await User.exists({
      _id: teacherId,
      ...tenantScope(actor),
      ...teacherBranch(actor),
      role: "teacher",
      active: true,
    }))
  )
    throw missing();
}
groupsRouter.get("/teachers", manage, async (req, res) => {
  const q = z
    .object({
      search: z.string().trim().max(100).default(""),
      page: z.coerce.number().int().min(1).max(10000).default(1),
    })
    .strict()
    .parse(req.query);
  const filter = {
    ...tenantScope(principal(req)),
    ...teacherBranch(principal(req)),
    role: "teacher" as const,
    active: true,
    ...(q.search
      ? {
          name: new RegExp(
            q.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
            "i",
          ),
        }
      : {}),
  };
  const [teachers, total] = await Promise.all([
    User.find(filter)
      .select("name")
      .sort({ name: 1, _id: 1 })
      .skip((q.page - 1) * 20)
      .limit(20),
    User.countDocuments(filter),
  ]);
  res.json({
    teachers: teachers.map((t) => ({ id: t._id.toString(), name: t.name })),
    total,
    page: q.page,
    pageSize: 20,
  });
});
groupsRouter.get("/", async (req, res) => {
  const q = groupListSchema.parse(req.query);
  const filter: mongoose.QueryFilter<GroupRecord> = {
    ...(q.status ? { status: q.status } : {}),
    ...branchCondition(q.branchId),
    // Applied last so a branch manager's own branch wins over the filter.
    ...scope(req),
  };
  if (q.teacherId && principal(req).role !== "teacher")
    filter.teacherId = q.teacherId;
  if (q.search) {
    const re = new RegExp(q.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: re }, { courseName: re }];
  }
  const [groups, total] = await Promise.all([
    Group.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize),
    Group.countDocuments(filter),
  ]);
  res.json({
    groups: groups.map(groupView),
    total,
    page: q.page,
    pageSize: q.pageSize,
  });
});
groupsRouter.post("/", manage, async (req, res) => {
  const actor = principal(req),
    input = groupCreateSchema.parse(req.body),
    tenant = tenantScope(actor);
  input.branchId = managedBranchInput(actor, input.branchId);
  await validateTeacher(input.teacherId, actor);
  await assertAssignableBranch(tenant.tenantId, input.branchId);
  const group = await mongoose.connection.transaction(async (session) => {
    await assertQuota(
      tenant.tenantId,
      "group",
      (input.status ?? "active") === "active" ? 1 : 0,
      session,
    );
    const [created] = await Group.create([{ ...input, ...tenant }], {
      session,
    });
    return created!;
  });
  res.status(201).json({ group: groupView(group) });
});
groupsRouter.use("/:id", (req, _res, next) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) throw missing();
  next();
});
groupsRouter.get("/:id", async (req, res) => {
  const group = await Group.findOne({ _id: req.params.id, ...scope(req) });
  if (!group) throw missing();
  const teacher = await User.findOne({
    _id: group.teacherId,
    ...tenantScope(principal(req)),
  }).select("name");
  res.json({
    group: { ...groupView(group), teacherName: teacher?.name ?? "—" },
  });
});
for (const mode of ["update", "archive", "teacher"] as const) {
  const path =
    mode === "update"
      ? "/:id"
      : mode === "archive"
        ? "/:id/archive"
        : "/:id/teacher";
  const handler: import("express").RequestHandler = async (req, res) => {
    const input =
      mode === "archive"
        ? (z.object({}).strict().parse(req.body),
          { status: "archived" as const })
        : mode === "teacher"
          ? z.object({ teacherId: objectId }).strict().parse(req.body)
          : groupUpdateSchema.parse(req.body);
    const actor = principal(req),
      tenant = tenantScope(actor);
    if ("branchId" in input) managedBranchInput(actor, input.branchId);
    if ("teacherId" in input && input.teacherId)
      await validateTeacher(input.teacherId, actor);
    const result = await mongoose.connection.transaction(async (session) => {
      await lockScheduling(tenant.tenantId, session);
      await lockBilling(tenant.tenantId, session);
      const g = await Group.findOne({
        _id: req.params.id,
        ...tenant,
        ...managedCondition(actor),
      }).session(session);
      if (!g) throw missing();
      // Keeping the current branch is allowed even after it was archived.
      if (
        "branchId" in input &&
        (input.branchId ?? null) !== (g.branchId?.toString() ?? null)
      )
        await assertAssignableBranch(tenant.tenantId, input.branchId, session);
      await assertQuota(
        tenant.tenantId,
        "group",
        "status" in input && input.status === "active" && g.status !== "active"
          ? 1
          : 0,
        session,
      );
      if (
        "capacity" in input &&
        input.capacity !== undefined &&
        input.capacity < g.activeMemberCount
      )
        throw conflict("Sig‘im a’zolar sonidan kam bo‘lmasin.");
      if (
        (("teacherId" in input &&
          input.teacherId &&
          input.teacherId !== g.teacherId.toString()) ||
          ("status" in input && input.status !== "active")) &&
        (await Schedule.exists({
          ...tenant,
          groupId: g._id,
          status: "active",
        }).session(session))
      )
        throw conflict(
          "Avval guruhning faol dars jadvallarini o‘chiring yoki yakunlang.",
        );
      // Preserve legacy charge ownership before changing the current teacher.
      if ("teacherId" in input && input.teacherId !== g.teacherId.toString())
        await Charge.updateMany(
          { ...tenant, groupId: g._id, payrollTeacherId: null },
          { $set: { payrollTeacherId: g.teacherId } },
          { session },
        );
      g.set(input);
      await g.save({ session });
      return groupView(g);
    });
    res.json({ group: result });
  };
  if (mode === "archive") groupsRouter.post(path, manage, handler);
  else groupsRouter.patch(path, manage, handler);
}
groupsRouter.get("/:id/members", async (req, res) => {
  const q = memberListSchema.parse(req.query),
    tenant = tenantScope(principal(req));
  if (!(await Group.exists({ _id: req.params.id, ...scope(req) })))
    throw missing();
  if (principal(req).role === "teacher" && q.status !== "active")
    throw new AppError(403, "FORBIDDEN", "Ruxsat yo‘q.");
  const filter = { ...tenant, groupId: req.params.id, status: q.status };
  const [members, total] = await Promise.all([
    Membership.find(filter)
      .sort({ enrolledAt: -1, _id: -1 })
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize),
    Membership.countDocuments(filter),
  ]);
  const students = await Student.find({
    ...tenant,
    _id: { $in: members.map((m) => m.studentId) },
  }).select("firstName lastName status");
  res.json({
    members: members.map((m) => {
      const s = students.find((s) => s._id.equals(m.studentId));
      return {
        id: m._id.toString(),
        studentId: m.studentId.toString(),
        enrolledAt: m.enrolledAt.toISOString(),
        status: m.status,
        student: s
          ? {
              id: s._id.toString(),
              firstName: s.firstName,
              lastName: s.lastName,
              status: s.status,
            }
          : null,
      };
    }),
    total,
    page: q.page,
    pageSize: q.pageSize,
  });
});
groupsRouter.get("/:id/billing-preview", manage, async (req, res) => {
  const { studentId } = z
    .object({ studentId: objectId })
    .strict()
    .parse(req.query);
  const tenant = tenantScope(principal(req)),
    now = new Date(),
    month = currentBillingMonth(now);
  const preview = await mongoose.connection.transaction(async (tx) => {
    await lockBilling(tenant.tenantId, tx);
    const g = await Group.findOne({
      ...tenant,
      ...managedCondition(principal(req)),
      _id: req.params.id,
      status: { $ne: "archived" },
    }).session(tx);
    const student = await Student.findOne({
      ...tenant,
      ...(await managedStudentCondition(principal(req), tx)),
      _id: studentId,
      status: { $ne: "archived" },
    }).session(tx);
    if (!g || !student) throw missing();
    const existing = await Charge.findOne({
      ...tenant,
      groupId: g._id,
      studentId,
      billingMonth: month,
    }).session(tx);
    const calculation = await tuitionCalculation(
      g,
      { studentId: student._id, enrolledAt: now },
      month,
      tx,
    );
    const discount = await discountFor(
      tenant.tenantId,
      student._id,
      g._id,
      month,
      calculation.calculatedAmount,
      tx,
    );
    return {
      calculation,
      previewKey: previewKey(calculation),
      discount: discount && {
        amount: discount.amount,
        label: discount.label,
        finalAmount: calculation.calculatedAmount - discount.amount,
      },
      existingCharge: !!existing,
      automatic:
        calculation.readiness === "ready" &&
        g.status === "active" &&
        student.status === "active" &&
        g.startDate < monthBounds(month).end,
    };
  });
  res.json(preview);
});
groupsRouter.post("/:id/members", manage, async (req, res) => {
  const { studentId, billingPreviewKey } = z
      .object({
        studentId: objectId,
        billingPreviewKey: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
      })
      .strict()
      .parse(req.body),
    tenant = tenantScope(principal(req));
  const enrolledAt = new Date();
  const member = await mongoose.connection.transaction(async (session) => {
    await lockBilling(tenant.tenantId, session);
    // Write the student too: concurrent archival must serialize with enrollment.
    const student = await Student.findOneAndUpdate(
      {
        _id: studentId,
        ...tenant,
        ...(await managedStudentCondition(principal(req), session)),
        status: { $ne: "archived" },
      },
      { $inc: { membershipRevision: 1 } },
      { session, returnDocument: "after" },
    );
    if (!student) throw missing();
    if (
      await Membership.exists({
        ...tenant,
        groupId: req.params.id,
        studentId,
        status: "active",
      }).session(session)
    )
      throw conflict("O‘quvchi allaqachon guruhda.");
    const g = await Group.findOneAndUpdate(
      {
        _id: req.params.id,
        ...tenant,
        ...managedCondition(principal(req)),
        status: { $ne: "archived" },
        $expr: { $lt: ["$activeMemberCount", "$capacity"] },
      },
      { $inc: { activeMemberCount: 1 } },
      { session, returnDocument: "after" },
    );
    if (!g) {
      if (
        !(await Group.exists({
          _id: req.params.id,
          ...tenant,
          ...managedCondition(principal(req)),
        }).session(session))
      )
        throw missing();
      throw conflict("Guruh arxivlangan yoki sig‘im to‘lgan.");
    }
    const [m] = await Membership.create(
      [{ ...tenant, groupId: g._id, studentId, enrolledAt }],
      { session },
    );
    const month = currentBillingMonth(enrolledAt);
    if (billingPreviewKey) {
      const calculation = await tuitionCalculation(g, m!, month, session);
      if (billingPreviewKey !== previewKey(calculation))
        throw conflict(
          "Hisoblash o‘zgardi. To‘lov ko‘rinishini yangilang va qayta tasdiqlang.",
        );
    }
    await createTuitionCharge(
      g,
      m!,
      month,
      principal(req).userId,
      session,
      "enrollment",
    );
    return { id: m!._id.toString(), studentId, status: m!.status };
  });
  res.status(201).json({ membership: member });
});
groupsRouter.post(
  "/:id/members/:studentId/remove",
  manage,
  async (req, res) => {
    z.object({}).strict().parse(req.body);
    if (!mongoose.isObjectIdOrHexString(req.params.studentId)) throw missing();
    const tenant = tenantScope(principal(req));
    await mongoose.connection.transaction(async (session) => {
      await lockBilling(tenant.tenantId, session);
      const m = await Membership.findOneAndUpdate(
        {
          ...tenant,
          groupId: req.params.id,
          studentId: req.params.studentId,
          status: "active",
        },
        { $set: { status: "removed", removedAt: new Date() } },
        { session, returnDocument: "after" },
      );
      if (!m) throw missing();
      const g = await Group.findOneAndUpdate(
        {
          _id: req.params.id,
          ...tenant,
          ...managedCondition(principal(req)),
          activeMemberCount: { $gt: 0 },
        },
        { $inc: { activeMemberCount: -1 } },
        { session },
      );
      if (!g) throw missing();
    });
    res.status(204).end();
  },
);
export async function groupStatistics(
  tenant: { tenantId: mongoose.Types.ObjectId },
  branchId: mongoose.Types.ObjectId | null = null,
) {
  const branch = branchId ? { branchId } : {};
  const groupIds = branchId
    ? await Group.find({ ...tenant, ...branch }).distinct("_id")
    : null;
  const [total, active, activeMemberships] = await Promise.all([
    Group.countDocuments({ ...tenant, ...branch }),
    Group.countDocuments({ ...tenant, ...branch, status: "active" }),
    Membership.countDocuments({
      ...tenant,
      status: "active",
      ...(groupIds ? { groupId: { $in: groupIds } } : {}),
    }),
  ]);
  return { total, active, activeMemberships };
}
