import type mongoose from "mongoose";
import { AppError } from "../core/errors.js";
import { tenantScope, type Principal } from "../auth/security.js";
import { Group, Membership } from "./group-models.js";
import { managedCondition } from "../branches/branch-access.js";

/**
 * Owners and center admins see every group of the center, branch managers
 * their branch groups, teachers only their own.
 */
export function groupScope(actor: Principal) {
  return {
    ...tenantScope(actor),
    ...managedCondition(actor),
    ...(actor.role === "teacher" ? { teacherId: actor.userId } : {}),
  };
}
export async function accessibleGroup(actor: Principal, groupId: string) {
  const group = await Group.findOne({ ...groupScope(actor), _id: groupId });
  if (!group) throw new AppError(404, "NOT_FOUND", "Guruh topilmadi.");
  return group;
}
/** Non-archived groups the actor may teach, for group pickers. */
export async function teachingGroups(actor: Principal) {
  const groups = await Group.find({
    ...groupScope(actor),
    status: { $ne: "archived" },
  })
    .sort({ name: 1, _id: 1 })
    .select("name courseName");
  return groups.map((g) => ({
    id: g.id as string,
    name: g.name,
    courseName: g.courseName,
  }));
}
export async function activeRoster(
  tenantId: mongoose.Types.ObjectId,
  groupId: mongoose.Types.ObjectId,
) {
  const members = await Membership.find({
    tenantId,
    groupId,
    status: "active",
  }).select("studentId");
  return members.map((m) => m.studentId);
}
export const studentName = (s: { firstName: string; lastName: string }) =>
  `${s.firstName} ${s.lastName}`;
/** Mean of score/max ratios as a 0–100 percentage with one decimal, or null. */
export const percent = (pairs: { score: number; max: number }[]) =>
  pairs.length
    ? Math.round(
        (pairs.reduce((s, p) => s + p.score / p.max, 0) / pairs.length) * 1000,
      ) / 10
    : null;
