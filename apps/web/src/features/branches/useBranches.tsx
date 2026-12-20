import { useContext, useEffect, useState } from "react";
import type { BranchListView, BranchView } from "@softlans/contracts";
import { api } from "../../api";
import { AuthContext, managedBranchId } from "../../app/common";

/** The signed-in branch manager's branch, or null (also outside a session). */
export function useManagedBranch() {
  const auth = useContext(AuthContext);
  return auth ? managedBranchId(auth.session.user) : null;
}

/** Branches for selects and filters; only owners and admins may read them. */
export function useBranches(enabled: boolean) {
  const [branches, setBranches] = useState<BranchView[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    api<BranchListView>("/branches")
      .then(
        (d) =>
          active && setBranches(Array.isArray(d?.branches) ? d.branches : []),
      )
      // A missing list only hides the branch controls; the page still works.
      .catch(() => active && setBranches([]));
    return () => {
      active = false;
    };
  }, [enabled]);
  return branches;
}

export const branchName = (
  branches: BranchView[],
  id: string | null | undefined,
  unknown = "—",
) => (id ? (branches.find((b) => b.id === id)?.name ?? unknown) : "Filialsiz");

/** Options for a record's branch: active ones, plus its current one if archived. */
export function BranchOptions({
  branches,
  current,
  allowNone = true,
}: {
  branches: BranchView[];
  current?: string | null;
  /** Branch managers must keep records in their branch. */
  allowNone?: boolean;
}) {
  return (
    <>
      {allowNone && <option value="">Filialsiz</option>}
      {branches
        .filter((b) => b.status === "active" || b.id === current)
        .map((b) => (
          <option key={b.id} value={b.id}>
            {b.status === "archived" ? `${b.name} (arxivlangan)` : b.name}
          </option>
        ))}
    </>
  );
}
