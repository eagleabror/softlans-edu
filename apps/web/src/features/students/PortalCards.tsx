import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "../../api";

export type SavedCard = {
  id: string;
  number: string;
  vendor: string;
  expireDate: string;
  autopay: boolean;
};
type PayOutcome = {
  state: "paid" | "failed" | "processing";
  message?: string;
};

const last4 = (number: string) => number.replace(/\D/g, "").slice(-4);
export const cardLabel = (card: SavedCard) =>
  `${card.vendor ? `${card.vendor.toUpperCase()} ` : ""}•••• ${last4(card.number)}`;
const expiry = (value: string) =>
  /^\d{4}$/.test(value) ? `${value.slice(2)}/${value.slice(0, 2)}` : "";

/** Paylov saved cards: bind on Paylov's page, autopay toggle, removal. */
export function SavedCards({
  cards,
  onChange,
}: {
  cards: SavedCard[];
  onChange: () => void;
}) {
  const [busy, setBusy] = useState(""),
    [error, setError] = useState("");
  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key);
    setError("");
    try {
      await action();
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  async function bind() {
    setBusy("bind");
    setError("");
    try {
      const r = await api<{ bindUrl: string }>(
        "/student/online-payments/cards/bind",
        { method: "POST", body: "{}" },
      );
      window.location.assign(r.bindUrl);
    } catch (e) {
      setError((e as Error).message);
      setBusy("");
    }
  }
  return (
    <section className="panel portal-cards" aria-labelledby="portal-cards">
      <div className="portal-cards-head">
        <div>
          <h2 id="portal-cards">Saqlangan kartalar</h2>
          <p className="muted">
            Karta Paylov sahifasida SMS kod bilan bog‘lanadi. Karta raqami
            markazda saqlanmaydi.
          </p>
        </div>
        <button
          type="button"
          className="button light"
          disabled={Boolean(busy)}
          onClick={() => void bind()}
        >
          Karta bog‘lash
        </button>
      </div>
      {cards.length === 0 ? (
        <p className="muted">Hali karta bog‘lanmagan.</p>
      ) : (
        <ul className="portal-card-list">
          {cards.map((card) => (
            <li key={card.id}>
              <div>
                <strong>{cardLabel(card)}</strong>
                {expiry(card.expireDate) && (
                  <span className="muted">
                    {" "}
                    · amal qiladi {expiry(card.expireDate)}
                  </span>
                )}
              </div>
              <label className="portal-autopay">
                <input
                  type="checkbox"
                  checked={card.autopay}
                  disabled={Boolean(busy)}
                  onChange={(e) =>
                    void run(card.id, () =>
                      api(`/student/online-payments/cards/${card.id}`, {
                        method: "PATCH",
                        body: JSON.stringify({ autopay: e.target.checked }),
                      }),
                    )
                  }
                />
                Avtomatik to‘lov
              </label>
              <button
                type="button"
                className="text-button"
                disabled={Boolean(busy)}
                aria-label={`${cardLabel(card)} kartasini o‘chirish`}
                onClick={() => {
                  if (window.confirm("Kartani o‘chirasizmi?"))
                    void run(card.id, () =>
                      api(`/student/online-payments/cards/${card.id}`, {
                        method: "DELETE",
                      }),
                    );
                }}
              >
                O‘chirish
              </button>
            </li>
          ))}
        </ul>
      )}
      {cards.some((c) => c.autopay) && (
        <p className="muted">
          Avtomatik to‘lov yoqilgan: to‘lov muddati kelgan hisoblar shu kartadan
          yechiladi (kuniga bir marta urinish).
        </p>
      )}
      {error && (
        <p className="portal-pay-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** After Paylov's bind page returns, confirm the card with the server. */
export function CardBindingReturn({ onDone }: { onDone: () => void }) {
  const location = useLocation(),
    navigate = useNavigate();
  const bindingId = new URLSearchParams(location.search).get("cardBinding");
  const [message, setMessage] = useState("");
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!bindingId || !/^[a-f0-9]{24}$/i.test(bindingId)) return;
    let active = true;
    setMessage("Karta tekshirilmoqda…");
    api<{ state: string }>(
      `/student/online-payments/cards/bind/${bindingId}/check`,
      { method: "POST", body: "{}" },
    )
      .then((r) => {
        if (!active) return;
        setMessage(
          r.state === "confirmed"
            ? "Karta bog‘landi."
            : r.state === "expired"
              ? "Havola muddati tugadi. Kartani qayta bog‘lang."
              : "Karta hali tasdiqlanmagan. SMS kodni kiritib bo‘lgach, sahifani yangilang.",
        );
        if (r.state === "confirmed") done.current();
        navigate(location.pathname, { replace: true });
      })
      .catch((e) => active && setMessage((e as Error).message));
    return () => {
      active = false;
    };
  }, [bindingId, location.pathname, navigate]);
  if (!message) return null;
  return (
    <p className="portal-pay-status" role="status">
      {message}
    </p>
  );
}

/** Pays one charge's remaining balance with a saved card. */
export function CardPay({
  chargeId,
  cards,
  onPaid,
}: {
  chargeId: string;
  cards: SavedCard[];
  onPaid: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState<{ text: string; error: boolean } | null>(
      null,
    );
  // One key per attempt: a double click never charges twice.
  const key = useRef<string | null>(null);
  async function pay(card: SavedCard) {
    if (
      !window.confirm(`Qolgan summa ${cardLabel(card)} kartadan yechilsinmi?`)
    )
      return;
    setBusy(true);
    setMessage(null);
    key.current ??= crypto.randomUUID();
    try {
      const r = await api<PayOutcome>(
        `/student/online-payments/cards/${card.id}/pay`,
        {
          method: "POST",
          body: JSON.stringify({ chargeId, idempotencyKey: key.current }),
        },
      );
      if (r.state !== "processing") key.current = null;
      if (r.state === "paid") {
        setMessage({ text: "To‘lov qabul qilindi.", error: false });
        onPaid();
      } else if (r.state === "processing")
        setMessage({
          text: "To‘lov tekshirilmoqda. Natija tez orada hisobda ko‘rinadi.",
          error: false,
        });
      else
        setMessage({
          text: r.message ?? "To‘lov amalga oshmadi.",
          error: true,
        });
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {cards.map((card) => (
        <button
          key={card.id}
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => void pay(card)}
        >
          {cardLabel(card)} bilan to‘lash
        </button>
      ))}
      {message && (
        <p
          className={message.error ? "portal-pay-error" : "portal-pay-note"}
          role={message.error ? "alert" : "status"}
        >
          {message.text}
        </p>
      )}
    </>
  );
}
