import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import type {
  BranchListView,
  BranchSummaryRow,
  BranchSummaryView,
  BranchView,
} from "@softlans/contracts";
import { principal, requireRoles, tenantScope } from "../auth/security.js";
import { AppError } from "../core/errors.js";
import { Group, Membership } from "../groups/group-models.js";
import { Classroom } from "../schedules/schedule-models.js";
import { Charge, Payment } from "../billing/billing-models.js";
import { debtPipeline } from "../billing/debts.js";
import { debtInput } from "../billing/debt-validation.js";
import {
  billingMonth,
  currentBillingMonth,
  monthBounds,
} from "../billing/billing-validation.js";
import { validPayments } from "../reports/analytics.js";
import { objectId } from "../groups/group-validation.js";
import { User } from "../core/models.js";
import { Branch, type BranchDoc } from "./branch-models.js";
import { managedBranch } from "./branch-access.js";

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), "Belgilarni tekshiring.");
const branchInput = z
  .object({
    name: text(120).pipe(z.string().min(1)),
    address: text(300).default(""),
    phone: text(30).default(""),
  })
  .strict();
const branchUpdate = branchInput
  .partial()
  .extend({ status: z.enum(["active", "archived"]).optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0);
const missing = () => new AppError(404, "NOT_FOUND", "Filial topilmadi.");
const nameKey = (name: string) =>
  name.normalize("NFKC").toLocaleLowerCase("uz").replace(/\s+/g, " ");

const view = (b: BranchDoc): BranchView => ({
  id: b.id as string,
  name: b.name,
  address: b.address,
  phone: b.phone,
  status: b.status,
  createdAt: b.get("createdAt").toISOString(),
  updatedAt: b.get("updatedAt").toISOString(),
});

async function save(b: BranchDoc) {
  try {
    await b.save();
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      throw new AppError(409, "BRANCH_CONFLICT", "Bu nomdagi filial mavjud.");
    throw error;
  }
}

export const branchesRouter = Router();
const owner = requireRoles("business_owner");
branchesRouter.use(requireRoles("business_owner", "admin"));

branchesRouter.get("/", async (req, res) => {
  const q = z
    .object({ status: z.enum(["active", "archived"]).optional() })
    .strict()
    .parse(req.query);
  const own = managedBranch(principal(req));
  const rows = await Branch.find({
    ...tenantScope(principal(req)),
    ...(q.status ? { status: q.status } : {}),
    ...(own ? { _id: own } : {}),
  })
    .sort({ status: 1, name: 1, _id: 1 })
    .limit(500);
  res.json({ branches: rows.map(view) } satisfies BranchListView);
});

/** Students, groups, rooms, the month's collections and current debt per branch. */
branchesRouter.get("/summary", async (req, res) => {
  const q = z
    .object({ month: billingMonth.optional() })
    .strict()
    .parse(req.query);
  const month = q.month ?? currentBillingMonth();
  const { start, end } = monthBounds(month);
  const scope = tenantScope(principal(req));
  const [branches, groups, rooms] = await Promise.all([
    Branch.find(scope).sort({ status: 1, name: 1, _id: 1 }).limit(500),
    Group.find({ ...scope, status: { $ne: "archived" } })
      .select("branchId status")
      .lean(),
    Classroom.find({ ...scope, status: "active" })
      .select("branchId")
      .lean(),
  ]);
  const groupBranch = new Map(
    groups.map((g) => [g._id.toString(), g.branchId?.toString() ?? null]),
  );
  const activeGroupIds = groups
    .filter((g) => g.status === "active")
    .map((g) => g._id);
  const [members, collected, debt] = await Promise.all([
    Membership.find({
      ...scope,
      status: "active",
      groupId: { $in: activeGroupIds },
    })
      .select("groupId studentId")
      .lean(),
    Payment.aggregate<{ _id: mongoose.Types.ObjectId; amount: number }>([
      { $match: { ...scope, paidAt: { $gte: start, $lt: end } } },
      ...validPayments(scope),
      {
        $lookup: {
          from: Charge.collection.name,
          let: { charge: "$chargeId" },
          pipeline: [
            {
              $match: { ...scope, $expr: { $eq: ["$_id", "$$charge"] } },
            },
            { $project: { groupId: 1 } },
          ],
          as: "charge",
        },
      },
      {
        $group: {
          _id: { $arrayElemAt: ["$charge.groupId", 0] },
          amount: { $sum: "$amount" },
        },
      },
    ]).option({ maxTimeMS: 15000 }),
    Charge.aggregate<{
      _id: mongoose.Types.ObjectId;
      outstanding: number;
      overdue: number;
    }>([
      ...debtPipeline(scope, debtInput.parse({}), new Date()),
      {
        $group: {
          _id: "$groupId",
          outstanding: { $sum: "$remainingAmount" },
          overdue: {
            $sum: {
              $cond: [{ $gt: ["$daysOverdue", 0] }, "$remainingAmount", 0],
            },
          },
        },
      },
    ]).option({ maxTimeMS: 15000, allowDiskUse: true }),
  ]);
  // Archived groups still carry their branch for money that belongs to them.
  const archived = await Group.find({
    ...scope,
    status: "archived",
    _id: {
      $in: [...collected, ...debt]
        .map((r) => r._id)
        .filter((id) => id && !groupBranch.has(id.toString())),
    },
  })
    .select("branchId")
    .lean();
  for (const g of archived)
    groupBranch.set(g._id.toString(), g.branchId?.toString() ?? null);

  const empty = (): Omit<BranchSummaryRow, "branchId" | "name" | "status"> => ({
    activeGroups: 0,
    activeStudents: 0,
    activeClassrooms: 0,
    collectedAmount: 0,
    outstandingAmount: 0,
    overdueAmount: 0,
  });
  const totals = new Map<string, ReturnType<typeof empty>>();
  const row = (branchId: string | null | undefined) => {
    const key = branchId ?? "none";
    if (!totals.has(key)) totals.set(key, empty());
    return totals.get(key)!;
  };
  for (const g of groups)
    if (g.status === "active") row(g.branchId?.toString()).activeGroups += 1;
  for (const r of rooms) row(r.branchId?.toString()).activeClassrooms += 1;
  const seen = new Set<string>();
  for (const m of members) {
    const branchId = groupBranch.get(m.groupId.toString()) ?? null;
    const key = `${branchId ?? "none"}:${m.studentId.toString()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    row(branchId).activeStudents += 1;
  }
  for (const c of collected)
    row(c._id ? groupBranch.get(c._id.toString()) : null).collectedAmount +=
      c.amount;
  for (const d of debt) {
    const r = row(d._id ? groupBranch.get(d._id.toString()) : null);
    r.outstandingAmount += d.outstanding;
    r.overdueAmount += d.overdue;
  }
  const rows: BranchSummaryRow[] = branches.map((b) => ({
    branchId: b.id as string,
    name: b.name,
    status: b.status,
    ...(totals.get(b.id as string) ?? empty()),
  }));
  const unassigned = totals.get("none");
  if (unassigned && Object.values(unassigned).some((v) => v > 0))
    rows.push({
      branchId: null,
      name: "Filialsiz",
      status: "active",
      ...unassigned,
    });
  // A branch manager sees only their own branch row.
  const own = managedBranch(principal(req))?.toString();
  if (own) {
    const mine = rows.filter((r) => r.branchId === own);
    res.json({
      month,
      rows: mine,
      activeStudentsTotal: mine[0]?.activeStudents ?? 0,
    } satisfies BranchSummaryView);
    return;
  }
  // A student in two branches is counted in each; the total counts them once.
  const students = new Set(members.map((m) => m.studentId.toString())).size;
  res.json({
    month,
    rows,
    activeStudentsTotal: students,
  } satisfies BranchSummaryView);
});

branchesRouter.post("/", owner, async (req, res) => {
  const input = branchInput.parse(req.body);
  const b = new Branch({
    ...tenantScope(principal(req)),
    ...input,
    nameKey: nameKey(input.name),
  });
  await save(b);
  res.status(201).json({ branch: view(b) });
});

branchesRouter.patch("/:id", owner, async (req, res) => {
  const id = objectId.safeParse(req.params.id);
  if (!id.success) throw missing();
  const input = branchUpdate.parse(req.body);
  const scope = tenantScope(principal(req));
  const b = await Branch.findOne({ ...scope, _id: id.data });
  if (!b) throw missing();
  if (input.status === "archived" && b.status !== "archived") {
    const [groups, rooms, staff] = await Promise.all([
      Group.countDocuments({
        ...scope,
        branchId: b._id,
        status: { $ne: "archived" },
      }),
      Classroom.countDocuments({ ...scope, branchId: b._id, status: "active" }),
      User.countDocuments({
        ...scope,
        branchId: b._id,
        active: true,
        role: { $in: ["admin", "teacher"] },
      }),
    ]);
    if (groups || rooms || staff)
      throw new AppError(
        409,
        "BRANCH_IN_USE",
        `Filialda ${groups} ta faol guruh, ${rooms} ta faol xona va ${staff} ta xodim bor. Avval ularni boshqa filialga o‘tkazing yoki arxivlang.`,
      );
  }
  b.set(input);
  if (input.name) b.set("nameKey", nameKey(input.name));
  await save(b);
  res.json({ branch: view(b) });
});
