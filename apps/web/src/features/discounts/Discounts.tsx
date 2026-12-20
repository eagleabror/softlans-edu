import { useContext, useState, type FormEvent } from "react";
import { BadgePercent, Users, Wallet } from "lucide-react";
import type {
  DiscountKind,
  DiscountRuleView,
  DiscountTrigger,
  StudentDiscountView,
} from "@softlans/contracts";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { AuthContext, useAuth } from "../../app/common";
import {
  DataTable,
  EmptyState,
  PageHeading,
  Stat,
  StatusBadge,
} from "../../components/ui";
import { Loaded, useLoad } from "../learning/shared";
import "./Discounts.css";

const money = (n: number) => `${n.toLocaleString("uz-UZ")} UZS`;
const thisMonth = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());

export const triggerLabels: Record<DiscountTrigger, string> = {
  manual: "Qo‘lda biriktiriladi",
  sibling: "Aka-uka, opa-singil",
  multi_group: "Ikkinchi va keyingi guruh",
};
const triggerHelp: Record<DiscountTrigger, string> = {
  manual: "Faqat siz biriktirgan o‘quvchilarga qo‘llanadi.",
  sibling:
    "Ota-ona telefoni bir xil faol o‘quvchilardan birinchisidan boshqalariga avtomatik qo‘llanadi.",
  multi_group:
    "Bir nechta guruhda o‘qisa, eng qimmat guruhdan boshqa guruhlariga avtomatik qo‘llanadi.",
};
export const discountAmount = (kind: DiscountKind, value: number) =>
  kind === "percent" ? `${value}%` : money(value);
const period = (start: string, end: string | null) =>
  end ? `${start} – ${end}` : `${start} dan`;

function RuleForm({
  rule,
  onSaved,
  onCancel,
}: {
  rule: DiscountRuleView | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [kind, setKind] = useState<DiscountKind>(rule?.kind ?? "percent"),
    [trigger, setTrigger] = useState<DiscountTrigger>(
      rule?.trigger ?? "manual",
    );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (k: string) => String(form.get(k) ?? "").trim();
    setBusy(true);
    setError("");
    try {
      await api(rule ? `/discounts/rules/${rule.id}` : "/discounts/rules", {
        method: rule ? "PATCH" : "POST",
        body: JSON.stringify({
          name: text("name"),
          value: Number(text("value")),
          startMonth: text("startMonth"),
          endMonth: text("endMonth") || null,
          ...(rule ? {} : { kind, trigger }),
        }),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const title = rule ? `${rule.name}: tahrirlash` : "Yangi chegirma";
  return (
    <form
      className="panel student-form discount-form"
      onSubmit={submit}
      aria-label={title}
    >
      <h2>{title}</h2>
      <div className="student-form-grid">
        <label htmlFor="discount-name">
          Nomi
          <input
            id="discount-name"
            name="name"
            className="plain-input"
            required
            maxLength={120}
            defaultValue={rule?.name}
            placeholder="Masalan, Ijtimoiy chegirma"
          />
        </label>
        <label htmlFor="discount-trigger">
          Qachon qo‘llanadi
          <select
            id="discount-trigger"
            className="plain-input"
            value={trigger}
            disabled={!!rule}
            onChange={(e) => setTrigger(e.target.value as DiscountTrigger)}
          >
            {(Object.keys(triggerLabels) as DiscountTrigger[]).map((t) => (
              <option key={t} value={t}>
                {triggerLabels[t]}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor="discount-kind">
          Turi
          <select
            id="discount-kind"
            className="plain-input"
            value={kind}
            disabled={!!rule}
            onChange={(e) => setKind(e.target.value as DiscountKind)}
          >
            <option value="percent">Foiz</option>
            <option value="fixed">Qat’iy summa (UZS)</option>
          </select>
        </label>
        <label htmlFor="discount-value">
          {kind === "percent" ? "Foiz (1–100)" : "Summa, UZS"}
          <input
            id="discount-value"
            name="value"
            type="number"
            inputMode="numeric"
            className="plain-input"
            required
            min={1}
            max={kind === "percent" ? 100 : 1_000_000_000}
            step={1}
            defaultValue={rule?.value}
          />
        </label>
        <label htmlFor="discount-start">
          Boshlanish oyi
          <input
            id="discount-start"
            name="startMonth"
            type="month"
            className="plain-input"
            required
            defaultValue={rule?.startMonth ?? thisMonth()}
          />
        </label>
        <label htmlFor="discount-end">
          Tugash oyi (ixtiyoriy)
          <input
            id="discount-end"
            name="endMonth"
            type="month"
            className="plain-input"
            defaultValue={rule?.endMonth ?? ""}
          />
        </label>
      </div>
      <p className="muted">
        {triggerHelp[trigger]} Bir nechta chegirma mos kelsa, eng kattasi
        qo‘llanadi. O‘zgarish faqat keyin yaratiladigan to‘lovlarga ta’sir
        qiladi.
      </p>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="discount-actions">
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

export function Discounts() {
  const { session } = useAuth();
  const isOwner = session.user.role === "business_owner";
  const [status, setStatus] = useState<"active" | "archived">("active");
  const [editing, setEditing] = useState<DiscountRuleView | "new" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const rules = useLoad<{ rules: DiscountRuleView[] }>(
    `/discounts/rules?status=${status}`,
  );
  const assignments = useLoad<{ assignments: StudentDiscountView[] }>(
    "/discounts/assignments",
  );
  async function setRuleStatus(rule: DiscountRuleView) {
    const next = rule.status === "active" ? "archived" : "active";
    setError("");
    setMessage("");
    try {
      await api(`/discounts/rules/${rule.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: next }),
      });
      setMessage(
        next === "archived"
          ? `«${rule.name}» arxivlandi. Yangi to‘lovlarga qo‘llanmaydi.`
          : `«${rule.name}» qayta faollashtirildi.`,
      );
      rules.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  async function endAssignment(a: StudentDiscountView) {
    setError("");
    setMessage("");
    try {
      await api(`/discounts/assignments/${a.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "ended" }),
      });
      setMessage(`${a.studentName}: «${a.ruleName}» to‘xtatildi.`);
      assignments.reload();
      rules.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <section className="discounts-module">
      <PageHeading
        eyebrow="MOLIYA"
        title="Chegirmalar"
        description="Chegirma qoidalari oylik to‘lov yaratilganda avtomatik qo‘llanadi: aka-uka, ikkinchi guruh yoki siz tanlagan o‘quvchilar uchun."
      >
        {isOwner && (
          <button
            type="button"
            className="button primary"
            onClick={() => setEditing("new")}
            disabled={editing === "new"}
          >
            Chegirma qo‘shish
          </button>
        )}
      </PageHeading>
      {message && (
        <div className="student-success" role="status">
          {message}
        </div>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {editing && (
        <RuleForm
          key={editing === "new" ? "new" : editing.id}
          rule={editing === "new" ? null : editing}
          onSaved={() => {
            setEditing(null);
            setMessage("Chegirma saqlandi.");
            rules.reload();
          }}
          onCancel={() => setEditing(null)}
        />
      )}
      <Loaded resource={rules}>
        {({ rules: list }) => (
          <>
            {status === "active" && (
              <div className="stats-grid discount-stats">
                <Stat
                  title="Faol chegirmalar"
                  value={list.length}
                  icon={<BadgePercent aria-hidden="true" />}
                  note={`${list.filter((r) => r.trigger !== "manual").length} tasi avtomatik`}
                />
                <Stat
                  title="Shu oy chegirmali to‘lovlar"
                  value={list.reduce((t, r) => t + r.monthCharges, 0)}
                  icon={<Users aria-hidden="true" />}
                  note={`${thisMonth()} bo‘yicha`}
                />
                <Stat
                  title="Shu oy chegirma summasi"
                  value={money(list.reduce((t, r) => t + r.monthAmount, 0))}
                  icon={<Wallet aria-hidden="true" />}
                  note="Tushumdan kamaygan summa"
                />
              </div>
            )}
            <section className="panel" aria-labelledby="discount-rules-title">
              <div className="discount-panel-head">
                <h2 id="discount-rules-title">Chegirma qoidalari</h2>
                <label htmlFor="discount-status">
                  <span className="saas-sr-only">Holat</span>
                  <select
                    id="discount-status"
                    className="plain-input"
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as "active" | "archived")
                    }
                  >
                    <option value="active">Faol</option>
                    <option value="archived">Arxivlangan</option>
                  </select>
                </label>
              </div>
              {!list.length ? (
                <EmptyState
                  title={
                    status === "active"
                      ? "Hali chegirma yo‘q"
                      : "Arxivlangan chegirma yo‘q"
                  }
                >
                  {status === "active" && (
                    <p className="muted">
                      {isOwner
                        ? "“Chegirma qo‘shish” tugmasi bilan birinchi qoidani yarating."
                        : "Chegirmalarni markaz rahbari belgilaydi."}
                    </p>
                  )}
                </EmptyState>
              ) : (
                <DataTable
                  caption="Chegirma qoidalari"
                  headings={[
                    "Nomi",
                    "Qachon",
                    "Miqdori",
                    "Davr",
                    "Shu oy",
                    ...(isOwner ? ["Amal"] : []),
                  ]}
                >
                  {list.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.name}</strong>
                        {r.trigger === "manual" && (
                          <p className="muted small">
                            {r.assignedCount} ta o‘quvchiga biriktirilgan
                          </p>
                        )}
                      </td>
                      <td>
                        <StatusBadge>{triggerLabels[r.trigger]}</StatusBadge>
                      </td>
                      <td className="numeric">
                        {discountAmount(r.kind, r.value)}
                      </td>
                      <td className="numeric">
                        {period(r.startMonth, r.endMonth)}
                      </td>
                      <td className="numeric">
                        {r.monthCharges} ta · {money(r.monthAmount)}
                      </td>
                      {isOwner && (
                        <td>
                          <div className="discount-actions">
                            {r.status === "active" && (
                              <button
                                type="button"
                                className="button light"
                                aria-label={`${r.name} chegirmasini tahrirlash`}
                                onClick={() => setEditing(r)}
                              >
                                Tahrirlash
                              </button>
                            )}
                            <button
                              type="button"
                              className="button light"
                              aria-label={`${r.name} chegirmasini ${r.status === "active" ? "arxivlash" : "faollashtirish"}`}
                              onClick={() => setRuleStatus(r)}
                            >
                              {r.status === "active"
                                ? "Arxivlash"
                                : "Faollashtirish"}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </DataTable>
              )}
            </section>
          </>
        )}
      </Loaded>
      <section className="panel" aria-labelledby="discount-assigned-title">
        <h2 id="discount-assigned-title">Biriktirilgan o‘quvchilar</h2>
        <p className="muted">
          Qo‘lda beriladigan chegirmani o‘quvchi profilidagi “Chegirmalar”
          bo‘limidan biriktiring.
        </p>
        <Loaded resource={assignments}>
          {({ assignments: rows }) =>
            !rows.length ? (
              <EmptyState title="Hali hech kimga chegirma biriktirilmagan" />
            ) : (
              <DataTable
                caption="Qo‘lda biriktirilgan chegirmalar"
                headings={[
                  "O‘quvchi",
                  "Chegirma",
                  "Davr",
                  "Izoh",
                  ...(isOwner ? ["Amal"] : []),
                ]}
              >
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <Link to={`/students/${a.studentId}`}>
                        {a.studentName}
                      </Link>
                    </td>
                    <td>
                      {a.ruleName} · {discountAmount(a.kind, a.value)}
                      {a.groupName && (
                        <p className="muted small">Faqat: {a.groupName}</p>
                      )}
                    </td>
                    <td className="numeric">
                      {period(a.startMonth, a.endMonth)}
                    </td>
                    <td>{a.note || "—"}</td>
                    {isOwner && (
                      <td>
                        <button
                          type="button"
                          className="button light"
                          aria-label={`${a.studentName}: ${a.ruleName} chegirmasini to‘xtatish`}
                          onClick={() => endAssignment(a)}
                        >
                          To‘xtatish
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </DataTable>
            )
          }
        </Loaded>
      </section>
    </section>
  );
}

/** The discounts section of a student's profile (staff sessions only). */
export function StudentDiscounts({ studentId }: { studentId: string }) {
  const auth = useContext(AuthContext);
  if (!auth) return null;
  return (
    <StudentDiscountsPanel
      studentId={studentId}
      isOwner={auth.session.user.role === "business_owner"}
    />
  );
}
function StudentDiscountsPanel({
  studentId,
  isOwner,
}: {
  studentId: string;
  isOwner: boolean;
}) {
  const assigned = useLoad<{ assignments: StudentDiscountView[] }>(
    `/discounts/assignments?studentId=${studentId}`,
  );
  const rules = useLoad<{ rules: DiscountRuleView[] }>(
    isOwner ? "/discounts/rules" : null,
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const manual = (rules.data?.rules ?? []).filter(
    (r) => r.trigger === "manual",
  );
  async function assign(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const text = (k: string) => String(form.get(k) ?? "").trim();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api("/discounts/assignments", {
        method: "POST",
        body: JSON.stringify({
          studentId,
          ruleId: text("ruleId"),
          startMonth: text("startMonth"),
          endMonth: text("endMonth") || null,
          note: text("note"),
        }),
      });
      formEl.reset();
      setMessage("Chegirma biriktirildi. Keyingi oylik to‘lovda qo‘llanadi.");
      assigned.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function end(a: StudentDiscountView) {
    setError("");
    setMessage("");
    try {
      await api(`/discounts/assignments/${a.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "ended" }),
      });
      setMessage(`«${a.ruleName}» to‘xtatildi.`);
      assigned.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <section
      className="panel student-discounts"
      aria-labelledby="student-discounts-title"
    >
      <h2 id="student-discounts-title">Chegirmalar</h2>
      <p className="muted">
        Aka-uka va ikkinchi guruh chegirmalari avtomatik hisoblanadi. Bu yerda
        qo‘lda beriladiganlari ko‘rinadi.
      </p>
      {message && (
        <div className="student-success" role="status">
          {message}
        </div>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <Loaded resource={assigned}>
        {({ assignments: rows }) =>
          !rows.length ? (
            <p className="muted">Qo‘lda biriktirilgan chegirma yo‘q.</p>
          ) : (
            <ul className="discount-list">
              {rows.map((a) => (
                <li key={a.id}>
                  <div>
                    <strong>{a.ruleName}</strong> ·{" "}
                    {discountAmount(a.kind, a.value)}
                    <p className="muted small">
                      {period(a.startMonth, a.endMonth)}
                      {a.note ? ` · ${a.note}` : ""}
                    </p>
                  </div>
                  {isOwner && (
                    <button
                      type="button"
                      className="button light"
                      aria-label={`${a.ruleName} chegirmasini to‘xtatish`}
                      onClick={() => end(a)}
                    >
                      To‘xtatish
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {isOwner &&
        rules.data &&
        (manual.length ? (
          <form
            className="discount-assign"
            onSubmit={assign}
            aria-label="Chegirma biriktirish"
          >
            <div className="student-form-grid">
              <label htmlFor="assign-rule">
                Chegirma
                <select
                  id="assign-rule"
                  name="ruleId"
                  className="plain-input"
                  required
                >
                  {manual.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({discountAmount(r.kind, r.value)})
                    </option>
                  ))}
                </select>
              </label>
              <label htmlFor="assign-start">
                Boshlanish oyi
                <input
                  id="assign-start"
                  name="startMonth"
                  type="month"
                  className="plain-input"
                  required
                  defaultValue={thisMonth()}
                />
              </label>
              <label htmlFor="assign-end">
                Tugash oyi (ixtiyoriy)
                <input
                  id="assign-end"
                  name="endMonth"
                  type="month"
                  className="plain-input"
                />
              </label>
              <label htmlFor="assign-note">
                Izoh (ixtiyoriy)
                <input
                  id="assign-note"
                  name="note"
                  className="plain-input"
                  maxLength={500}
                  placeholder="Masalan, ariza asosida"
                />
              </label>
            </div>
            <button className="button primary" disabled={busy}>
              {busy ? "Saqlanmoqda…" : "Biriktirish"}
            </button>
          </form>
        ) : (
          <p className="muted">
            Qo‘lda beriladigan chegirma yo‘q.{" "}
            <Link to="/discounts">Chegirmalar</Link> sahifasida yarating.
          </p>
        ))}
    </section>
  );
}
