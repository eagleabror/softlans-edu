import type { ClientSession, Types } from "mongoose";
import { Group, Membership } from "../groups/group-models.js";
import { Student } from "../core/models.js";
import {
  DiscountRule,
  StudentDiscount,
  type DiscountRuleDoc,
} from "./discount-models.js";

export type AppliedDiscount = {
  amount: number;
  ruleId: Types.ObjectId;
  label: string;
};

/** Rule or assignment window covers the billing month. */
const covers = (
  w: { startMonth: string; endMonth?: string | null },
  month: string,
) => w.startMonth <= month && (!w.endMonth || w.endMonth >= month);

/** UZS amount a rule takes off a charge, never more than the charge. */
export function discountValue(
  rule: { kind: string; value: number },
  amount: number,
) {
  const raw =
    rule.kind === "percent"
      ? Math.round((amount * rule.value) / 100)
      : rule.value;
  return Math.max(0, Math.min(raw, amount));
}

/** Not the first child (by enrollment) among active students of one parent phone. */
async function laterSibling(
  tenantId: Types.ObjectId,
  studentId: Types.ObjectId,
  tx: ClientSession,
) {
  const student = await Student.findOne({ tenantId, _id: studentId })
    .session(tx)
    .select("parentPhone");
  const phone = student?.parentPhone?.trim();
  if (!phone) return false;
  const family = await Student.find({
    tenantId,
    parentPhone: phone,
    status: "active",
  })
    .session(tx)
    .sort({ enrollmentDate: 1, _id: 1 })
    .select("_id")
    .limit(50);
  const first = family[0];
  return family.length > 1 && !!first && !first._id.equals(studentId);
}

/**
 * The group is not the student's dearest one. The billed group counts as a
 * membership, so an enrollment quote sees the group being joined.
 */
async function secondaryGroup(
  tenantId: Types.ObjectId,
  studentId: Types.ObjectId,
  groupId: Types.ObjectId,
  tx: ClientSession,
) {
  const members = await Membership.find({
    tenantId,
    studentId,
    status: "active",
  })
    .session(tx)
    .select("groupId enrolledAt");
  const ids = [
    ...new Set([
      ...members.map((m) => m.groupId.toString()),
      groupId.toString(),
    ]),
  ];
  if (ids.length < 2) return false;
  const groups = await Group.find({
    tenantId,
    _id: { $in: ids },
    status: "active",
  })
    .session(tx)
    .select("monthlyFee");
  if (groups.length < 2) return false;
  const enrolled = (id: string) =>
    members.find((m) => m.groupId.toString() === id)?.enrolledAt.getTime() ??
    Number.MAX_SAFE_INTEGER;
  const main = [...groups].sort(
    (a, b) =>
      b.monthlyFee - a.monthlyFee ||
      enrolled(a.id as string) - enrolled(b.id as string) ||
      (a.id as string).localeCompare(b.id as string),
  )[0]!;
  return !main._id.equals(groupId);
}

/**
 * The discount for one student's monthly charge in a group: the largest of the
 * rules that apply (discounts do not stack). Null when none applies.
 */
export async function discountFor(
  tenantId: Types.ObjectId,
  studentId: Types.ObjectId,
  groupId: Types.ObjectId,
  month: string,
  amount: number,
  tx: ClientSession,
): Promise<AppliedDiscount | null> {
  if (amount <= 0) return null;
  const rules = (
    await DiscountRule.find({ tenantId, status: "active" })
      .session(tx)
      .sort({ createdAt: 1, _id: 1 })
  ).filter((r) => covers(r, month));
  if (!rules.length) return null;
  const candidates: DiscountRuleDoc[] = [];
  const manual = rules.filter((r) => r.trigger === "manual");
  if (manual.length) {
    const assigned = await StudentDiscount.find({
      tenantId,
      studentId,
      status: "active",
      ruleId: { $in: manual.map((r) => r._id) },
      groupId: { $in: [null, groupId] },
    }).session(tx);
    for (const a of assigned.filter((a) => covers(a, month)))
      candidates.push(manual.find((r) => r._id.equals(a.ruleId))!);
  }
  const sibling = rules.filter((r) => r.trigger === "sibling");
  if (sibling.length && (await laterSibling(tenantId, studentId, tx)))
    candidates.push(...sibling);
  const multi = rules.filter((r) => r.trigger === "multi_group");
  if (multi.length && (await secondaryGroup(tenantId, studentId, groupId, tx)))
    candidates.push(...multi);
  let best: AppliedDiscount | null = null;
  for (const rule of candidates) {
    const value = discountValue(rule, amount);
    if (value > (best?.amount ?? 0))
      best = { amount: value, ruleId: rule._id, label: rule.name };
  }
  return best;
}
