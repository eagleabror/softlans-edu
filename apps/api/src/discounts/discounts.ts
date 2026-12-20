import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import type {
  DiscountRuleView,
  StudentDiscountView,
} from "@softlans/contracts";
import { Student } from "../core/models.js";
import { Group } from "../groups/group-models.js";
import { Charge } from "../billing/billing-models.js";
import { currentBillingMonth } from "../billing/billing-validation.js";
import { principal, requireRoles, tenantScope } from "../auth/security.js";
import { AppError } from "../core/errors.js";
import {
  managedStudentCondition,
  managedStudentIds,
} from "../branches/branch-access.js";
import {
  DiscountRule,
  StudentDiscount,
  discountKinds,
  discountTriggers,
  type DiscountRuleDoc,
  type StudentDiscountDoc,
} from "./discount-models.js";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Oy YYYY-MM bo‘lsin.");
const missing = (what = "Chegirma") =>
  new AppError(404, "NOT_FOUND", `${what} topilmadi.`);
const id = (value: unknown, what?: string) => {
  if (!mongoose.isObjectIdOrHexString(value)) throw missing(what);
  return String(value);
};
const value = z.number().int().min(1).max(1_000_000_000);
const windowRefine = (v: { startMonth?: string; endMonth?: string | null }) =>
  !v.startMonth || !v.endMonth || v.endMonth >= v.startMonth;
const windowMessage = {
  message: "Tugash oyi boshlanishdan oldin bo‘lmasin.",
  path: ["endMonth"],
};

async function ruleViews(
  rules: DiscountRuleDoc[],
): Promise<DiscountRuleView[]> {
  if (!rules.length) return [];
  const tenantId = rules[0]!.tenantId;
  const ids = rules.map((r) => r._id);
  const [assigned, charges] = await Promise.all([
    StudentDiscount.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { tenantId, ruleId: { $in: ids }, status: "active" } },
      { $group: { _id: "$ruleId", count: { $sum: 1 } } },
    ]),
    Charge.aggregate<{
      _id: mongoose.Types.ObjectId;
      count: number;
      amount: number;
    }>([
      {
        $match: {
          tenantId,
          discountRuleId: { $in: ids },
          billingMonth: currentBillingMonth(),
          cancelled: { $ne: true },
        },
      },
      {
        $group: {
          _id: "$discountRuleId",
          count: { $sum: 1 },
          amount: { $sum: "$discountAmount" },
        },
      },
    ]),
  ]);
  return rules.map((r) => {
    const a = assigned.find((x) => x._id.equals(r._id));
    const c = charges.find((x) => x._id.equals(r._id));
    return {
      id: r.id as string,
      name: r.name,
      kind: r.kind,
      value: r.value,
      trigger: r.trigger,
      startMonth: r.startMonth,
      endMonth: r.endMonth ?? null,
      status: r.status,
      assignedCount: a?.count ?? 0,
      monthCharges: c?.count ?? 0,
      monthAmount: c?.amount ?? 0,
      createdAt: r.get("createdAt").toISOString(),
    };
  });
}
async function assignmentViews(
  rows: StudentDiscountDoc[],
): Promise<StudentDiscountView[]> {
  if (!rows.length) return [];
  const tenantId = rows[0]!.tenantId;
  const [students, rules, groups] = await Promise.all([
    Student.find({
      tenantId,
      _id: { $in: rows.map((r) => r.studentId) },
    }).select("firstName lastName"),
    DiscountRule.find({ tenantId, _id: { $in: rows.map((r) => r.ruleId) } }),
    Group.find({
      tenantId,
      _id: { $in: rows.flatMap((r) => (r.groupId ? [r.groupId] : [])) },
    }).select("name"),
  ]);
  return rows.map((r) => {
    const s = students.find((x) => x._id.equals(r.studentId));
    const rule = rules.find((x) => x._id.equals(r.ruleId));
    const g = r.groupId ? groups.find((x) => x._id.equals(r.groupId!)) : null;
    return {
      id: r.id as string,
      studentId: r.studentId.toString(),
      studentName: s ? `${s.firstName} ${s.lastName}` : "O‘quvchi",
      ruleId: r.ruleId.toString(),
      ruleName: rule?.name ?? "Chegirma",
      kind: rule?.kind ?? "percent",
      value: rule?.value ?? 0,
      groupId: r.groupId?.toString() ?? null,
      groupName: r.groupId ? (g?.name ?? "Guruh") : null,
      startMonth: r.startMonth,
      endMonth: r.endMonth ?? null,
      note: r.note,
      status: r.status,
      createdAt: r.get("createdAt").toISOString(),
    };
  });
}

export const discountsRouter = Router();
discountsRouter.use(requireRoles("business_owner", "admin"));
// Prices are the owner's decision; admins see what applies.
const owner = requireRoles("business_owner");

discountsRouter.get("/rules", async (req, res) => {
  const q = z
    .object({ status: z.enum(["active", "archived"]).default("active") })
    .strict()
    .parse(req.query);
  const rules = await DiscountRule.find({
    ...tenantScope(principal(req)),
    status: q.status,
  }).sort({ createdAt: 1, _id: 1 });
  res.json({ rules: await ruleViews(rules) });
});

discountsRouter.post("/rules", owner, async (req, res) => {
  const input = z
    .object({
      name: z.string().trim().min(1).max(120),
      kind: z.enum(discountKinds),
      value,
      trigger: z.enum(discountTriggers),
      startMonth: month.default(() => currentBillingMonth()),
      endMonth: month.nullable().default(null),
    })
    .strict()
    .refine((v) => v.kind !== "percent" || v.value <= 100, {
      message: "Foiz 100 dan oshmasin.",
      path: ["value"],
    })
    .refine(windowRefine, windowMessage)
    .parse(req.body);
  const actor = principal(req);
  const rule = await DiscountRule.create({
    ...input,
    ...tenantScope(actor),
    createdBy: actor.userId,
  });
  res.status(201).json({ rule: (await ruleViews([rule]))[0] });
});

discountsRouter.patch("/rules/:id", owner, async (req, res) => {
  const input = z
    .object({
      name: z.string().trim().min(1).max(120),
      value,
      startMonth: month,
      endMonth: month.nullable(),
      status: z.enum(["active", "archived"]),
    })
    .partial()
    .strict()
    .refine((v) => Object.keys(v).length > 0, "O‘zgarish yo‘q.")
    .parse(req.body);
  const rule = await DiscountRule.findOne({
    ...tenantScope(principal(req)),
    _id: id(req.params.id),
  });
  if (!rule) throw missing();
  rule.set(input);
  if (rule.kind === "percent" && rule.value > 100)
    throw new AppError(400, "VALIDATION_ERROR", "Foiz 100 dan oshmasin.");
  if (rule.endMonth && rule.endMonth < rule.startMonth)
    throw new AppError(400, "VALIDATION_ERROR", windowMessage.message);
  await rule.save();
  res.json({ rule: (await ruleViews([rule]))[0] });
});

discountsRouter.get("/assignments", async (req, res) => {
  const q = z
    .object({
      studentId: objectId.optional(),
      ruleId: objectId.optional(),
      status: z.enum(["active", "ended"]).default("active"),
    })
    .strict()
    .parse(req.query);
  const actor = principal(req);
  const visible = await managedStudentIds(actor);
  const rows = await StudentDiscount.find({
    ...tenantScope(actor),
    status: q.status,
    ...(q.ruleId ? { ruleId: q.ruleId } : {}),
    ...(q.studentId || visible
      ? {
          $and: [
            ...(q.studentId ? [{ studentId: q.studentId }] : []),
            ...(visible ? [{ studentId: { $in: visible } }] : []),
          ],
        }
      : {}),
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(500);
  res.json({ assignments: await assignmentViews(rows) });
});

discountsRouter.post("/assignments", owner, async (req, res) => {
  const input = z
    .object({
      studentId: objectId,
      ruleId: objectId,
      groupId: objectId.nullable().default(null),
      startMonth: month.default(() => currentBillingMonth()),
      endMonth: month.nullable().default(null),
      note: z.string().trim().max(500).default(""),
    })
    .strict()
    .refine(windowRefine, windowMessage)
    .parse(req.body);
  const actor = principal(req);
  const tenant = tenantScope(actor);
  const [student, rule, group] = await Promise.all([
    Student.exists({
      ...tenant,
      ...(await managedStudentCondition(actor)),
      _id: input.studentId,
      status: { $ne: "archived" },
    }),
    DiscountRule.findOne({ ...tenant, _id: input.ruleId, status: "active" }),
    input.groupId ? Group.exists({ ...tenant, _id: input.groupId }) : true,
  ]);
  if (!student) throw missing("O‘quvchi");
  if (!rule) throw missing();
  if (!group) throw missing("Guruh");
  if (rule.trigger !== "manual")
    throw new AppError(
      409,
      "AUTOMATIC_DISCOUNT",
      "Bu chegirma avtomatik qo‘llanadi, uni o‘quvchiga biriktirish shart emas.",
    );
  if (
    await StudentDiscount.exists({
      ...tenant,
      studentId: input.studentId,
      ruleId: input.ruleId,
      groupId: input.groupId,
      status: "active",
    })
  )
    throw new AppError(
      409,
      "DISCOUNT_ASSIGNED",
      "Bu chegirma o‘quvchiga allaqachon biriktirilgan.",
    );
  const row = await StudentDiscount.create({
    ...input,
    ...tenant,
    createdBy: actor.userId,
  });
  res.status(201).json({ assignment: (await assignmentViews([row]))[0] });
});

discountsRouter.patch("/assignments/:id", owner, async (req, res) => {
  const input = z
    .object({
      endMonth: month.nullable(),
      note: z.string().trim().max(500),
      status: z.literal("ended"),
    })
    .partial()
    .strict()
    .refine((v) => Object.keys(v).length > 0, "O‘zgarish yo‘q.")
    .parse(req.body);
  const row = await StudentDiscount.findOne({
    ...tenantScope(principal(req)),
    _id: id(req.params.id),
  });
  if (!row) throw missing();
  row.set(input);
  await row.save();
  res.json({ assignment: (await assignmentViews([row]))[0] });
});
