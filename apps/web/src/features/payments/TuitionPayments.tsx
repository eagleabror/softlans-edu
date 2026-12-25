import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api";
import {
  DataTable,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeading,
  StatusBadge,
} from "../../components/ui";

type Provider = "payme" | "click" | "paylov";
interface Gateway {
  provider: Provider;
  sandbox: boolean;
  enabled: boolean;
  merchantId: string;
  serviceId: string;
  login: string;
  cashAccountId: string;
  revision: number;
  used: boolean;
  lastCallbackAt: string | null;
  lastError: string;
  callbackUrl: string;
  subscribeConfigured?: boolean;
}
interface Account {
  id: string;
  name: string;
  kind: string;
  active: boolean;
  openingDate: string | null;
}
interface Order {
  id: string;
  studentName: string;
  provider: Provider;
  sandbox: boolean;
  amountUZS: number;
  status: string;
  createdAt: string;
  paidAt: string | null;
  needsReview: boolean;
  origin?: "checkout" | "card" | "autopay";
}
const names: Record<Provider, string> = {
  payme: "Payme",
  click: "Click",
  paylov: "Paylov",
};
const statuses: Record<string, string> = {
  pending: "Kutilmoqda",
  expired: "Muddati o‘tgan",
  paid: "To‘langan",
  cancelled: "Bekor qilingan",
  refunded: "Qaytarilgan",
};
const uzs = (v: number) => `${new Intl.NumberFormat("uz-UZ").format(v)} so‘m`;
const when = (v: string | null) =>
  v
    ? new Intl.DateTimeFormat("uz-UZ", {
        timeZone: "Asia/Tashkent",
        dateStyle: "short",
        timeStyle: "short",
      }).format(new Date(v))
    : "—";

function GatewayForm({
  provider,
  current,
  accounts,
  onSaved,
}: {
  provider: Provider;
  current?: Gateway;
  accounts: Account[];
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (k: string) => String(form.get(k) ?? "").trim();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(`/tuition-payments/gateways/${provider}`, {
        method: "PATCH",
        body: JSON.stringify({
          merchantId: value("merchantId"),
          ...(provider === "click"
            ? { serviceId: value("serviceId") }
            : {
                login: value("login") || (provider === "payme" ? "Paycom" : ""),
              }),
          ...(value("secret") ? { secret: value("secret") } : {}),
          cashAccountId: value("cashAccountId"),
          enabled: form.get("enabled") === "on",
          sandbox: form.get("sandbox") === "on",
          revision: current?.revision ?? 0,
          password: value("password"),
          ...(value("code") ? { code: value("code") } : {}),
          ...(provider === "paylov"
            ? Object.fromEntries(
                [
                  "apiConsumerKey",
                  "apiConsumerSecret",
                  "apiUsername",
                  "apiPassword",
                ]
                  .filter((k) => value(k))
                  .map((k) => [k, value(k)]),
              )
            : {}),
        }),
      });
      setMessage("Sozlamalar saqlandi.");
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const id = (k: string) => `${provider}-${k}`;
  return (
    <form className="panel" onSubmit={submit}>
      <h2>{names[provider]}</h2>
      {current && (
        <p className="muted">
          Callback manzili (provayder kabinetiga kiriting):{" "}
          <code className="break-all">{current.callbackUrl}</code>
          <br />
          Oxirgi callback: {when(current.lastCallbackAt)}
          {current.lastError ? ` · xato kodi ${current.lastError}` : ""}
        </p>
      )}
      <div className="grid sm:grid-cols-2 gap-4">
        <label htmlFor={id("merchantId")}>
          {provider === "paylov" ? "Merchant ID (UUID)" : "Merchant ID"}
          <input
            id={id("merchantId")}
            name="merchantId"
            className="plain-input w-full"
            required
            defaultValue={current?.merchantId}
            readOnly={current?.used}
          />
        </label>
        {provider !== "click" ? (
          <label htmlFor={id("login")}>
            Callback login
            <input
              id={id("login")}
              name="login"
              className="plain-input w-full"
              required={provider === "paylov"}
              autoComplete="off"
              defaultValue={
                current?.login || (provider === "payme" ? "Paycom" : "")
              }
            />
          </label>
        ) : (
          <label htmlFor={id("serviceId")}>
            Service ID
            <input
              id={id("serviceId")}
              name="serviceId"
              className="plain-input w-full"
              inputMode="numeric"
              required
              defaultValue={current?.serviceId}
              readOnly={current?.used}
            />
          </label>
        )}
        <label htmlFor={id("secret")}>
          {provider === "paylov" ? "Callback paroli" : "Maxfiy kalit"}
          <input
            id={id("secret")}
            name="secret"
            type="password"
            autoComplete="off"
            className="plain-input w-full"
            required={!current}
            placeholder={current ? "O‘zgartirmaslik uchun bo‘sh qoldiring" : ""}
          />
        </label>
        <label htmlFor={id("cashAccountId")}>
          Pul tushadigan bank hisobi
          <select
            id={id("cashAccountId")}
            name="cashAccountId"
            className="plain-input w-full"
            required
            defaultValue={current?.cashAccountId ?? ""}
          >
            <option value="" disabled>
              Tanlang
            </option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {provider === "paylov" && (
        <fieldset className="grid sm:grid-cols-2 gap-4">
          <legend className="font-semibold">
            Subscribe API (saqlangan karta va avtomatik to‘lov)
          </legend>
          <p className="muted sm:col-span-2">
            {current?.subscribeConfigured
              ? "Sozlangan. O‘zgartirmaslik uchun maxfiy maydonlarni bo‘sh qoldiring."
              : "Ixtiyoriy. Paylov onboarding’da bergan to‘rtala rekvizitni kiriting."}
          </p>
          <label htmlFor={id("apiConsumerKey")}>
            Consumer key
            <input
              id={id("apiConsumerKey")}
              name="apiConsumerKey"
              autoComplete="off"
              className="plain-input w-full"
            />
          </label>
          <label htmlFor={id("apiConsumerSecret")}>
            Consumer secret
            <input
              id={id("apiConsumerSecret")}
              name="apiConsumerSecret"
              type="password"
              autoComplete="off"
              className="plain-input w-full"
            />
          </label>
          <label htmlFor={id("apiUsername")}>
            API foydalanuvchi nomi
            <input
              id={id("apiUsername")}
              name="apiUsername"
              autoComplete="off"
              className="plain-input w-full"
            />
          </label>
          <label htmlFor={id("apiPassword")}>
            API paroli
            <input
              id={id("apiPassword")}
              name="apiPassword"
              type="password"
              autoComplete="new-password"
              className="plain-input w-full"
            />
          </label>
        </fieldset>
      )}
      <label className="flex items-center gap-3 py-2">
        <input
          type="checkbox"
          name="enabled"
          defaultChecked={current?.enabled ?? false}
        />
        Yoqilgan (o‘quvchilar onlayn to‘lay oladi)
      </label>
      <label className="flex items-center gap-3 py-2">
        <input
          type="checkbox"
          name="sandbox"
          defaultChecked={current?.sandbox ?? false}
          disabled={current?.used}
        />
        Test rejimi (to‘lovlar hisobga yozilmaydi)
      </label>
      <div className="grid sm:grid-cols-2 gap-4">
        <label htmlFor={id("password")}>
          Joriy parolingiz
          <input
            id={id("password")}
            name="password"
            type="password"
            autoComplete="current-password"
            className="plain-input w-full"
            required
          />
        </label>
        <label htmlFor={id("code")}>
          MFA kodi (yoqilgan bo‘lsa)
          <input
            id={id("code")}
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            className="plain-input w-full"
          />
        </label>
      </div>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <button className="button primary" disabled={busy}>
        Saqlash
      </button>
    </form>
  );
}

export function TuitionPayments({ owner }: { owner: boolean }) {
  const [gateways, setGateways] = useState<Gateway[] | null>(null),
    [encryption, setEncryption] = useState(true),
    [accounts, setAccounts] = useState<Account[]>([]),
    [orders, setOrders] = useState<{ orders: Order[]; total: number } | null>(
      null,
    ),
    [review, setReview] = useState(false),
    [page, setPage] = useState(1),
    [version, setVersion] = useState(0),
    [error, setError] = useState("");
  useEffect(() => {
    if (!owner) return;
    let active = true;
    Promise.all([
      api<{ encryptionAvailable: boolean; gateways: Gateway[] }>(
        "/tuition-payments/gateways",
      ),
      api<{ rows: Account[] }>("/cash/accounts"),
    ])
      .then(([g, a]) => {
        if (!active) return;
        setGateways(g.gateways);
        setEncryption(g.encryptionAvailable);
        setAccounts(
          a.rows.filter((r) => r.kind === "bank" && r.active && r.openingDate),
        );
      })
      .catch((e) => active && setError((e as Error).message));
    return () => {
      active = false;
    };
  }, [owner, version]);
  useEffect(() => {
    let active = true;
    setOrders(null);
    api<{ orders: Order[]; total: number }>(
      `/tuition-payments/orders?page=${page}${review ? "&review=true" : ""}`,
    )
      .then((d) => active && setOrders(d))
      .catch((e) => active && setError((e as Error).message));
    return () => {
      active = false;
    };
  }, [page, review, version]);
  async function resolve(order: Order) {
    const note = window.prompt(
      "Qanday hal qilindi? (masalan: provayder kabinetida qaytarildi)",
    );
    if (!note || note.trim().length < 3) return;
    try {
      await api(`/tuition-payments/orders/${order.id}/resolve`, {
        method: "POST",
        body: JSON.stringify({ note: note.trim(), confirmed: true }),
      });
      setVersion((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <PageHeading
        eyebrow="MOLIYA"
        title="Onlayn to‘lovlar"
        description="O‘quvchilar Payme, Click yoki Paylov orqali to‘laydi; pul markazning o‘z merchant hisobiga tushadi va hisob avtomatik yopiladi."
      />
      {error && (
        <ErrorState
          message={error}
          onRetry={() => {
            setError("");
            setVersion((v) => v + 1);
          }}
        />
      )}
      {owner &&
        (gateways === null ? (
          <LoadingSkeleton />
        ) : !encryption ? (
          <p className="notice" role="alert">
            Serverda PAYMENT_CREDENTIALS_ENCRYPTION_KEY sozlanmagan. Merchant
            kalitlarini saqlashdan oldin administrator uni o‘rnatishi kerak.
          </p>
        ) : (
          <>
            {!accounts.length && (
              <p className="notice" role="alert">
                Avval “Kassa va bank hisoblari” bo‘limida faol bank hisobini
                yarating va boshlang‘ich qoldig‘ini belgilang.
              </p>
            )}
            <div className="grid lg:grid-cols-2 gap-4">
              {(["payme", "click", "paylov"] as const).map((p) => (
                <GatewayForm
                  key={`${p}-${gateways.find((g) => g.provider === p)?.revision ?? 0}`}
                  provider={p}
                  current={gateways.find((g) => g.provider === p)}
                  accounts={accounts}
                  onSaved={() => setVersion((v) => v + 1)}
                />
              ))}
            </div>
          </>
        ))}
      <section className="panel">
        <div className="flex items-center justify-between gap-4">
          <h2>To‘lovlar jurnali</h2>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={review}
              onChange={(e) => {
                setReview(e.target.checked);
                setPage(1);
              }}
            />
            Faqat tekshiruv kerak bo‘lganlar
          </label>
        </div>
        {!orders ? (
          <LoadingSkeleton />
        ) : !orders.orders.length ? (
          <EmptyState title="Onlayn to‘lovlar hali yo‘q" />
        ) : (
          <DataTable
            caption="Onlayn to‘lovlar jurnali"
            headings={["O‘quvchi", "Tizim", "Summa", "Holat", "Sana", "Amal"]}
          >
            {orders.orders.map((o) => (
              <tr key={o.id}>
                <td>{o.studentName}</td>
                <td>
                  {names[o.provider]}
                  {o.origin === "card"
                    ? " · saqlangan karta"
                    : o.origin === "autopay"
                      ? " · avtomatik"
                      : ""}
                  {o.sandbox ? " (test)" : ""}
                </td>
                <td>{uzs(o.amountUZS)}</td>
                <td>
                  <StatusBadge>{statuses[o.status] ?? o.status}</StatusBadge>
                  {o.needsReview && (
                    <p className="small">
                      Tekshiruv kerak: pul yechilgan, hisob boshqa usulda
                      yopilgan
                    </p>
                  )}
                </td>
                <td>{when(o.paidAt ?? o.createdAt)}</td>
                <td>
                  {owner && o.needsReview ? (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => void resolve(o)}
                    >
                      Hal qilindi
                    </button>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
        )}
        {orders && orders.total > 20 && (
          <div className="flex gap-3">
            <button
              type="button"
              className="button light"
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Oldingi
            </button>
            <button
              type="button"
              className="button light"
              disabled={page * 20 >= orders.total}
              onClick={() => setPage((p) => p + 1)}
            >
              Keyingi
            </button>
          </div>
        )}
      </section>
    </>
  );
}
