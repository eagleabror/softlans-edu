import type mongoose from "mongoose";
import type { RequestHandler } from "express";
import { principal, type Principal } from "../auth/security.js";
import { AppError } from "../core/errors.js";
import { Branch } from "./branch-models.js";
import { Group, Membership } from "../groups/group-models.js";
import { Student } from "../core/models.js";

/** A record may only be put in an active branch of its own center. */
export async function assertAssignableBranch(
  tenantId: mongoose.Types.ObjectId,
  branchId: string | null | undefined,
  session?: mongoose.ClientSession,
) {
  if (!branchId) return;
  const exists = await Branch.exists({
    tenantId,
    _id: branchId,
    status: "active",
  }).session(session ?? null);
  if (!exists) throw new AppError(404, "NOT_FOUND", "Filial topilmadi.");
}

/** Query condition for a list filter: a branch id, or "none" for unassigned. */
export const branchCondition = (branchId: string | undefined) =>
  branchId === undefined
    ? {}
    : { branchId: branchId === "none" ? null : branchId };

/**
 * A branch manager is an admin assigned to a branch. Owners, unassigned admins
 * and teachers return null and keep their usual center-wide or own-group scope.
 */
export function managedBranch(
  actor: Principal,
): mongoose.Types.ObjectId | null {
  return actor.role === "admin" ? (actor.user.branchId ?? null) : null;
}

export const branchScopeDenied = () =>
  new AppError(
    403,
    "BRANCH_SCOPE",
    "Bu amal faqat o‘z filialingiz doirasida mumkin.",
  );

/** Extra query condition limiting a branch manager to their branch records. */
export function managedCondition(actor: Principal) {
  const branchId = managedBranch(actor);
  return branchId ? { branchId } : {};
}

/**
 * The branch a branch manager may write: unset or their own; anything else is
 * refused. Other actors pass their requested value through.
 */
export function managedBranchInput(
  actor: Principal,
  requested: string | null | undefined,
): string | null | undefined {
  const branchId = managedBranch(actor);
  if (!branchId) return requested;
  if (requested !== undefined && requested !== branchId.toString())
    throw branchScopeDenied();
  return branchId.toString();
}

/** Center-wide money and staff pay stay with owners and center admins. */
export const denyBranchManager: RequestHandler = (req, _res, next) => {
  if (managedBranch(principal(req))) throw branchScopeDenied();
  next();
};

/** Ids of a branch manager's branch groups; null for everyone else. */
export async function managedGroupIds(
  actor: Principal,
  session?: mongoose.ClientSession,
): Promise<mongoose.Types.ObjectId[] | null> {
  const branchId = managedBranch(actor);
  if (!branchId) return null;
  return Group.find({ tenantId: actor.tenantId, branchId })
    .session(session ?? null)
    .distinct("_id");
}

/**
 * The groupId condition for charges and debts: a branch manager stays inside
 * their groups, and a requested group outside them matches nothing.
 */
export function groupCondition(
  groupIds: mongoose.Types.ObjectId[] | null,
  requested?: string,
): { groupId?: string | { $in: mongoose.Types.ObjectId[] } } {
  if (!groupIds) return requested ? { groupId: requested } : {};
  if (!requested) return { groupId: { $in: groupIds } };
  return {
    groupId: { $in: groupIds.filter((id) => id.equals(requested)) },
  };
}

/**
 * Students a branch manager may see and act on: those whose home branch is
 * theirs and those ever enrolled in one of their branch groups. Empty for
 * everyone else.
 */
export async function managedStudentCondition(
  actor: Principal,
  session?: mongoose.ClientSession,
): Promise<Record<string, unknown>> {
  const branchId = managedBranch(actor);
  if (!branchId) return {};
  const groupIds = (await managedGroupIds(actor, session)) ?? [];
  const enrolled = await Membership.find({
    tenantId: actor.tenantId,
    groupId: { $in: groupIds },
  })
    .session(session ?? null)
    .distinct("studentId");
  return { $or: [{ branchId }, { _id: { $in: enrolled } }] };
}

/**
 * Ids of the students a branch manager may see (see managedStudentCondition);
 * null for everyone else.
 */
export async function managedStudentIds(
  actor: Principal,
  session?: mongoose.ClientSession,
): Promise<mongoose.Types.ObjectId[] | null> {
  if (!managedBranch(actor)) return null;
  const condition = await managedStudentCondition(actor, session);
  return Student.find({ tenantId: actor.tenantId, ...condition })
    .session(session ?? null)
    .distinct("_id");
}

/**
 * Staff a branch manager may pick (assignees, teachers): their branch and
 * center-wide staff. Empty for everyone else.
 */
export function managedStaffCondition(actor: Principal) {
  const branchId = managedBranch(actor);
  return branchId ? { branchId: { $in: [branchId, null] } } : {};
}
