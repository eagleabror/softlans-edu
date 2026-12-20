import { useState, type FormEvent } from "react";
import {
  Banknote,
  Building2,
  GraduationCap,
  TriangleAlert,
} from "lucide-react";
import type {
  BranchListView,
  BranchSummaryView,
  BranchView,
} from "@softlans/contracts";
import { api } from "../../api";
import { useAuth } from "../../app/common";
import {
  DataTable,
  EmptyState,
  PageHeading,
  Stat,
  StatusBadge,
} from "../../components/ui";
import { Loaded, useLoad } from "../learning/shared";
import "./Branches.css";

const money = (n: number) => `${n.toLocaleString("uz-UZ")} UZS`;
const thisMonth = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());

function BranchForm({
  branch,
  onSaved,
  onCancel,
}: {
  branch: BranchView | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (k: string) => String(form.get(k) ?? "").trim();
    setBusy(true);
    setError("");
    try {
      await api(branch ? `/branches/${branch.id}` : "/branches", {
        method: branch ? "PATCH" : "POST",
        body: JSON.stringify({
          name: value("name"),
          address: value("address"),
          phone: value("phone"),
          ...(branch ? { status: value("status") } : {}),
        }),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const title = branch ? `${branch.name}: tahrirlash` : "Yangi filial";
  return (
    <form
      className="panel student-form branch-form"
      onSubmit={submit}
      aria-label={title}
    >
      <h2>{title}</h2>
      <div className="student-form-grid">
        <label htmlFor="branch-name">
          Filial nomi
          <input
            id="branch-name"
            name="name"
            className="plain-input"
            required
            maxLength={120}
            defaultValue={branch?.name}
            placeholder="Masalan, Chilonzor"
          />
        </label>
        <label htmlFor="branch-phone">
          Telefon (ixtiyoriy)
          <input
            id="branch-phone"
            name="phone"
            type="tel"
            className="plain-input"
            maxLength={30}
            defaultValue={branch?.phone}
          />
        </label>
        <label htmlFor="branch-address">
          Manzil (ixtiyoriy)
          <input
            id="branch-address"
            name="address"
            className="plain-input"
            maxLength={300}
            defaultValue={branch?.address}
          />
        </label>
        {branch && (
          <label htmlFor="branch-status">
            Holat
            <select
              id="branch-status"
              name="status"
              className="plain-input"
              defaultValue={branch.status}
            >
              <option value="active">Faol</option>
              <option value="archived">Arxivlangan</option>
            </select>
          </label>
        )}
      </div>
      {branch && (
        <p className="muted">
          Faol guruh yoki xonasi bor filialni arxivlab bo‘lmaydi: avval ularni
          boshqa filialga o‘tkazing.
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="branch-actions">
        <button className="button primary" disabled={busy}>
          {busy ? "Saqlanmoqda…" : "Saqlash"}
        </button>
        <button type="button" className="button light" onClick={onCancel}>
          Bekor qilish
        </button>
      </div>
    </form>
  );
}

export function Branches() {
  const { session } = useAuth();
  const isOwner = session.user.role === "business_owner";
  const [month, setMonth] = useState(thisMonth);
  const [editing, setEditing] = useState<BranchView | "new" | null>(null);
  const summary = useLoad<BranchSummaryView>(
    month ? `/branches/summary?month=${month}` : null,
  );
  const list = useLoad<BranchListView>("/branches");
  const reload = () => {
    setEditing(null);
    summary.reload();
    list.reload();
  };
  return (
    <section className="branches-module">
      <PageHeading
        eyebrow="CRM VA JAMOA"
        title="Filiallar"
        description="Har bir filialning guruhlari, o‘quvchilari, tushumi va qarzini bir joyda solishtiring."
      >
        {isOwner && (
          <button
            type="button"
            className="button primary"
            onClick={() => setEditing("new")}
            disabled={editing === "new"}
          >
            Filial qo‘shish
          </button>
        )}
      </PageHeading>
      {editing && (
        <BranchForm
          key={editing === "new" ? "new" : editing.id}
          branch={editing === "new" ? null : editing}
          onSaved={reload}
          onCancel={() => setEditing(null)}
        />
      )}
      <div className="panel branch-filters">
        <label htmlFor="branch-month">
          Tushum oyi
          <input
            id="branch-month"
            type="month"
            className="plain-input"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </label>
        <p className="muted">
          Qarz bugungi holat bo‘yicha. Tushum tanlangan oyda qabul qilingan va
          bekor qilinmagan to‘lovlar.
        </p>
      </div>
      <Loaded resource={summary}>
        {(data) => {
          const sum = (
            k: "collectedAmount" | "outstandingAmount" | "overdueAmount",
          ) => data.rows.reduce((t, r) => t + r[k], 0);
          const branches = list.data?.branches ?? [];
          return (
            <>
              <div className="stats-grid branch-stats">
                <Stat
                  title="Faol filiallar"
                  value={branches.filter((b) => b.status === "active").length}
                  icon={<Building2 aria-hidden="true" />}
                  note={`Jami ${branches.length} ta filial`}
                />
                <Stat
                  title="Faol o‘quvchilar"
                  value={data.activeStudentsTotal}
                  icon={<GraduationCap aria-hidden="true" />}
                  note="Bir nechta filialda o‘qisa ham bir marta"
                />
                <Stat
                  title="Oy tushumi"
                  value={money(sum("collectedAmount"))}
                  icon={<Banknote aria-hidden="true" />}
                  note={`${data.month} bo‘yicha`}
                />
                <Stat
                  title="Qarz"
                  value={money(sum("outstandingAmount"))}
                  icon={<TriangleAlert aria-hidden="true" />}
                  note={`Muddati o‘tgan: ${money(sum("overdueAmount"))}`}
                />
              </div>
              <section className="panel" aria-labelledby="branch-table-title">
                <h2 id="branch-table-title" className="saas-sr-only">
                  Filiallar ro‘yxati
                </h2>
                {!data.rows.length ? (
                  <EmptyState title="Hali filial qo‘shilmagan">
                    <p className="muted">
                      {isOwner
                        ? "“Filial qo‘shish” tugmasi bilan birinchi filialni yarating, so‘ng guruh va xonalarni unga biriktiring."
                        : "Filiallarni markaz rahbari qo‘shadi."}
                    </p>
                  </EmptyState>
                ) : (
                  <DataTable
                    caption="Filiallar bo‘yicha ko‘rsatkichlar"
                    headings={[
                      "Filial",
                      "Guruhlar",
                      "O‘quvchilar",
                      "Xonalar",
                      "Oy tushumi",
                      "Qarz",
                      ...(isOwner ? ["Amal"] : []),
                    ]}
                  >
                    {data.rows.map((r) => {
                      const branch = branches.find((b) => b.id === r.branchId);
                      return (
                        <tr key={r.branchId ?? "none"}>
                          <td>
                            <strong>{r.name}</strong>
                            {(r.branchId === null ||
                              r.status === "archived") && (
                              <>
                                {" "}
                                <StatusBadge>
                                  {r.branchId === null
                                    ? "Biriktirilmagan"
                                    : "Arxivlangan"}
                                </StatusBadge>
                              </>
                            )}
                            {branch?.address && (
                              <p className="muted small">{branch.address}</p>
                            )}
                          </td>
                          <td className="numeric">{r.activeGroups}</td>
                          <td className="numeric">{r.activeStudents}</td>
                          <td className="numeric">{r.activeClassrooms}</td>
                          <td className="numeric">
                            {money(r.collectedAmount)}
                          </td>
                          <td className="numeric">
                            {money(r.outstandingAmount)}
                            {r.overdueAmount > 0 && (
                              <p className="muted small">
                                Muddati o‘tgan: {money(r.overdueAmount)}
                              </p>
                            )}
                          </td>
                          {isOwner && (
                            <td>
                              {branch && (
                                <button
                                  type="button"
                                  className="button light"
                                  aria-label={`${r.name} filialini tahrirlash`}
                                  onClick={() => setEditing(branch)}
                                >
                                  Tahrirlash
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </DataTable>
                )}
              </section>
            </>
          );
        }}
      </Loaded>
    </section>
  );
}
