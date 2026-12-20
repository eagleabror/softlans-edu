import type mongoose from "mongoose";
import { AppError } from "../core/errors.js";
import { Branch } from "./branch-models.js";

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
