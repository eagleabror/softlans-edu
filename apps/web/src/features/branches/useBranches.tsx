import { useEffect, useState } from "react";
import type { BranchListView, BranchView } from "@softlans/contracts";
import { api } from "../../api";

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
) => (id ? (branches.find((b) => b.id === id)?.name ?? "—") : "Filialsiz");

/** Options for a record's branch: active ones, plus its current one if archived. */
export function BranchOptions({
  branches,
  current,
}: {
  branches: BranchView[];
  current?: string | null;
}) {
  return (
    <>
      <option value="">Filialsiz</option>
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
