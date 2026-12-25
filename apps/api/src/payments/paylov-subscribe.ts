import mongoose, { Types } from "mongoose";
import type { Config } from "../core/config.js";
import { AppError } from "../core/errors.js";
import { Charge } from "../billing/billing-models.js";
import { lockBilling } from "../billing/billing-lock.js";
import { openPaymentSecret } from "./payment-crypto.js";
import {
  paylovClient,
  PaylovApiError,
  PaylovUnavailable,
  type PaylovClient,
  type PaylovCredentials,
} from "./paylov-api.js";
import { recordPaylovPayment } from "./paylov-callbacks.js";
import {
  TuitionCardBinding,
  TuitionGateway,
  TuitionGatewayTransaction,
  TuitionOrder,
  TuitionSavedCard,
  type TuitionGatewayDoc,
  type TuitionOrderDoc,
  type TuitionSavedCardDoc,
} from "./tuition-models.js";
import {
  createTuitionOrder,
  paylovApiBinding,
  tuitionOrderView,
  tuitionStore,
} from "./tuition-service.js";

type Fetch = typeof fetch;
let fetcher: Fetch | undefined;
/** Test hook: route Paylov API calls through a fake fetch. */
export function setPaylovFetch(f: Fetch | undefined) {
  fetcher = f;
}

const missing = () => new AppError(404, "NOT_FOUND", "Ma’lumot topilmadi.");
const unavailable = () =>
  new AppError(
    503,
    "CARD_PAYMENTS_UNAVAILABLE",
    "Karta orqali to‘lov markazda sozlanmagan.",
  );
// The merchant-side user ID Paylov binds cards to: one per student.
const paylovUser = (studentId: Types.ObjectId) => `student-${studentId}`;

const refusalText: Record<string, string> = {
  insufficient_funds: "Kartada mablag‘ yetarli emas.",
  card_expired: "Karta muddati tugagan.",
  card_is_blocked: "Karta bloklangan.",
  card_temporarily_blocked: "Karta vaqtincha bloklangan.",
  card_not_active: "Karta faol emas.",
  card_not_found: "Karta topilmadi. Uni qayta bog‘lang.",
  limit_exceeded: "Karta limiti tugagan.",
  daily_limit_used_for_this_card: "Kartaning kunlik limiti tugagan.",
};
export const refusalMessage = (code: string) =>
  refusalText[code] ??
  "To‘lov amalga oshmadi. Keyinroq urinib ko‘ring yoki boshqa usuldan foydalaning.";

/** The center's Paylov gateway with Subscribe API credentials, or null. */
export async function subscribeGateway(
  tenantId: Types.ObjectId,
  config: Config,
  gatewayId?: Types.ObjectId,
): Promise<{ gateway: TuitionGatewayDoc; client: PaylovClient } | null> {
  if (!config.PAYMENT_CREDENTIALS_ENCRYPTION_KEY) return null;
  const gateway = await TuitionGateway.findOne({
    tenantId,
    provider: "paylov",
    enabled: true,
    ...(gatewayId ? { _id: gatewayId } : {}),
  }).select("+apiCredentials");
  if (!gateway?.apiCredentials) return null;
  let credentials: PaylovCredentials;
  try {
    credentials = JSON.parse(
      openPaymentSecret(
        gateway.apiCredentials,
        paylovApiBinding(gateway),
        config,
      ),
    ) as PaylovCredentials;
  } catch {
    return null;
  }
  return {
    gateway,
    client: paylovClient(
      config,
      credentials,
      `${gateway._id}:${gateway.revision}`,
      fetcher,
    ),
  };
}

export function savedCardView(c: TuitionSavedCardDoc) {
  return {
    id: c._id.toString(),
    number: c.number,
    vendor: c.vendor,
    expireDate: c.expireDate,
    autopay: c.autopay,
    createdAt: c.createdAt.toISOString(),
  };
}

type Scope = { tenantId: Types.ObjectId; studentId: Types.ObjectId };

export async function startCardBinding(
  scope: Scope,
  actorId: Types.ObjectId,
  config: Config,
) {
  const api = await subscribeGateway(scope.tenantId, config);
  if (!api) throw unavailable();
  const id = new Types.ObjectId();
  let link: Awaited<ReturnType<PaylovClient["createBindLink"]>>;
  try {
    link = await api.client.createBindLink(
      paylovUser(scope.studentId),
      `${config.APP_ORIGIN}/student/payments?cardBinding=${id}`,
    );
  } catch (error) {
    throw providerFailure(error);
  }
  await TuitionCardBinding.create({
    _id: id,
    ...scope,
    gatewayId: api.gateway._id,
    token: link.token,
    expiresAt: link.expiresAt ?? new Date(Date.now() + 20 * 60_000),
    createdBy: actorId,
  });
  return { bindingId: id.toString(), bindUrl: link.bindUrl };
}

/** Polls Paylov for a bind session and stores the card once confirmed. */
export async function checkCardBinding(
  scope: Scope,
  bindingId: string,
  actorId: Types.ObjectId,
  config: Config,
) {
  const binding = await TuitionCardBinding.findOne({
    ...scope,
    _id: bindingId,
  }).select("+token");
  if (!binding) throw missing();
  if (binding.state === "confirmed" && binding.savedCardId) {
    const card = await TuitionSavedCard.findById(binding.savedCardId);
    return { state: "confirmed", card: card ? savedCardView(card) : null };
  }
  if (binding.state === "expired") return { state: "expired", card: null };
  const api = await subscribeGateway(scope.tenantId, config, binding.gatewayId);
  if (!api) throw unavailable();
  let status: Awaited<ReturnType<PaylovClient["bindStatus"]>>;
  try {
    status = await api.client.bindStatus(binding.token);
  } catch (error) {
    if (error instanceof PaylovApiError && error.code === "link_expired") {
      binding.state = "expired";
      await binding.save();
      return { state: "expired", card: null };
    }
    throw providerFailure(error);
  }
  if (status.state !== "confirmed" || !status.card) {
    if (binding.expiresAt <= new Date()) {
      binding.state = "expired";
      await binding.save();
      return { state: "expired", card: null };
    }
    return { state: "pending", card: null };
  }
  const found = status.card;
  const existing = await TuitionSavedCard.findOne({
    gatewayId: binding.gatewayId,
    paylovCardId: found.cardId,
  });
  if (existing && !existing.studentId.equals(scope.studentId))
    throw new AppError(
      409,
      "CARD_OWNED",
      "Bu karta boshqa o‘quvchiga bog‘langan.",
    );
  const card =
    existing ??
    new TuitionSavedCard({
      ...scope,
      gatewayId: binding.gatewayId,
      paylovCardId: found.cardId,
      createdBy: actorId,
    });
  card.set({
    number: found.number.slice(0, 32),
    vendor: (found.vendor ?? found.processing ?? "").slice(0, 32),
    expireDate: (found.expireDate ?? "").slice(0, 8),
    active: true,
    removedAt: null,
  });
  await card.save();
  binding.state = "confirmed";
  binding.savedCardId = card._id;
  await binding.save();
  return { state: "confirmed", card: savedCardView(card) };
}

export async function listSavedCards(scope: Scope, config: Config) {
  const api = await subscribeGateway(scope.tenantId, config);
  if (!api) return { available: false, cards: [] };
  const cards = await TuitionSavedCard.find({
    ...scope,
    gatewayId: api.gateway._id,
    active: true,
  }).sort({ createdAt: 1 });
  return { available: true, cards: cards.map(savedCardView) };
}

async function ownCard(scope: Scope, id: string) {
  const card = await TuitionSavedCard.findOne({
    ...scope,
    _id: id,
    active: true,
  });
  if (!card) throw missing();
  return card;
}

export async function setAutopay(scope: Scope, id: string, autopay: boolean) {
  const card = await ownCard(scope, id);
  // One card pays automatically; switching it on elsewhere turns this one off.
  if (autopay)
    await TuitionSavedCard.updateMany(
      { ...scope, _id: { $ne: card._id } },
      { $set: { autopay: false } },
    );
  card.autopay = autopay;
  await card.save();
  return savedCardView(card);
}

export async function removeSavedCard(
  scope: Scope,
  id: string,
  config: Config,
) {
  const card = await ownCard(scope, id);
  const api = await subscribeGateway(scope.tenantId, config, card.gatewayId);
  if (api) {
    try {
      await api.client.deleteCard(card.paylovCardId);
    } catch (error) {
      if (!(error instanceof PaylovApiError && error.code === "card_not_found"))
        throw providerFailure(error);
    }
  }
  card.set({ active: false, autopay: false, removedAt: new Date() });
  await card.save();
}

function providerFailure(error: unknown) {
  if (error instanceof AppError) return error;
  if (error instanceof PaylovApiError)
    return new AppError(
      502,
      "PAYLOV_REFUSED",
      "Paylov so‘rovni rad etdi. Keyinroq urinib ko‘ring.",
    );
  if (error instanceof PaylovUnavailable)
    return new AppError(
      503,
      "PAYLOV_UNAVAILABLE",
      "Paylov hozir javob bermayapti. Keyinroq urinib ko‘ring.",
    );
  return error;
}

export type CardChargeResult = {
  state: "paid" | "failed" | "processing";
  code?: string;
  order: ReturnType<typeof tuitionOrderView>;
};

async function closeOrder(order: TuitionOrderDoc, code: string) {
  const updated = await TuitionOrder.findOneAndUpdate(
    { _id: order._id, status: "pending" },
    { $set: { status: "cancelled", lastError: code.slice(0, 100) } },
    { returnDocument: "after" },
  );
  return updated ?? (await TuitionOrder.findById(order._id))!;
}

function result(order: TuitionOrderDoc): CardChargeResult {
  return {
    state:
      order.status === "paid"
        ? "paid"
        : order.status === "pending"
          ? "processing"
          : "failed",
    ...(order.lastError ? { code: order.lastError } : {}),
    order: tuitionOrderView(order),
  };
}

const failedStatuses = ["failed", "cancel", "cancelled", "refunded"];
/**
 * Settles a saved-card order from Paylov's own transaction record, the only
 * source of truth for whether the payer was debited.
 */
async function reconcileCardOrder(
  orderId: Types.ObjectId,
  client: PaylovClient,
  config: Config,
  options: { closeUnpaidReceipt: boolean },
) {
  let order = (await TuitionOrder.findById(orderId))!;
  if (order.status !== "pending" || !order.providerTransactionId) return order;
  const transactionId = order.providerTransactionId;
  let tx: Awaited<ReturnType<PaylovClient["transaction"]>>;
  try {
    tx = await client.transaction(transactionId);
  } catch {
    return order; // Unknown: retried by the scheduler.
  }
  if (!tx) {
    return options.closeUnpaidReceipt
      ? closeOrder(order, "transaction_not_found")
      : order;
  }
  if (failedStatuses.includes(tx.status))
    return closeOrder(
      order,
      tx.status === "failed" ? "payment_failed" : tx.status,
    );
  if (tx.status === "created")
    return options.closeUnpaidReceipt ? closeOrder(order, "not_paid") : order;
  if (tx.status !== "payed") return order; // transfer/pending/waiting
  const tiyin =
    typeof tx.amount_in_tiyin === "number"
      ? tx.amount_in_tiyin
      : typeof tx.amount === "number"
        ? Math.round(tx.amount * 100)
        : null;
  const account = tx.account as { order_id?: unknown } | null | undefined;
  const matches =
    tiyin === order.amountUZS * 100 &&
    (account?.order_id === undefined ||
      String(account.order_id) === order._id.toString());
  const store = tuitionStore(config, "paylov");
  await mongoose.connection.transaction(async (session) => {
    const current = await TuitionOrder.findById(order._id).session(session);
    if (!current || current.status !== "pending") return;
    await lockBilling(current.tenantId, session);
    if (
      await TuitionGatewayTransaction.exists({
        gatewayId: current.gatewayId,
        providerId: transactionId,
      }).session(session)
    )
      return;
    if (!matches) {
      // Debited, but not what we asked for: keep it for staff review.
      current.status = "paid";
      current.paidAt = new Date();
      current.fulfillmentError = "AMOUNT_MISMATCH";
      await current.save({ session });
      return;
    }
    await recordPaylovPayment(
      store,
      current.gatewayId,
      current as never,
      transactionId,
      session,
    );
  });
  order = (await TuitionOrder.findById(order._id))!;
  return order;
}

/** Charges the whole remaining balance of one charge to a saved card. */
export async function payWithSavedCard(
  scope: Scope,
  input: { cardId: string; chargeId: string; idempotencyKey: string },
  actorId: Types.ObjectId,
  config: Config,
  origin: "card" | "autopay" = "card",
): Promise<CardChargeResult> {
  const card = await ownCard(scope, input.cardId);
  const api = await subscribeGateway(scope.tenantId, config, card.gatewayId);
  if (!api) throw unavailable();
  const order = await createTuitionOrder(
    {
      chargeId: input.chargeId,
      provider: "paylov",
      idempotencyKey: input.idempotencyKey,
    },
    scope.tenantId,
    actorId,
    config,
    scope.studentId,
    { origin, savedCardId: card._id },
  );
  return chargeOrder(order, card, api.client, config);
}

async function chargeOrder(
  order: TuitionOrderDoc,
  card: TuitionSavedCardDoc,
  client: PaylovClient,
  config: Config,
): Promise<CardChargeResult> {
  if (order.status !== "pending") return result(order);
  if (order.providerTransactionId)
    return result(
      await reconcileCardOrder(order._id, client, config, {
        closeUnpaidReceipt: false,
      }),
    );
  // Claim the order once: concurrent requests never create two receipts.
  const claimed = await TuitionOrder.findOneAndUpdate(
    {
      _id: order._id,
      status: "pending",
      chargeStartedAt: null,
      providerTransactionId: "",
      expiresAt: { $gt: new Date() },
    },
    { $set: { chargeStartedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!claimed) return result((await TuitionOrder.findById(order._id))!);
  const userId = paylovUser(card.studentId);
  let transactionId: string;
  try {
    transactionId = await client.createReceipt(userId, claimed.amountUZS, {
      order_id: claimed._id.toString(),
    });
  } catch (error) {
    // No receipt was paid, so no money moved: close the attempt.
    return result(
      await closeOrder(
        claimed,
        error instanceof PaylovApiError ? error.code : "paylov_unavailable",
      ),
    );
  }
  await TuitionOrder.updateOne(
    { _id: claimed._id },
    { $set: { providerTransactionId: transactionId } },
  );
  let refused: PaylovApiError | undefined;
  try {
    await client.payReceipt(transactionId, card.paylovCardId, userId);
  } catch (error) {
    if (error instanceof PaylovApiError) refused = error;
    // Unavailable: outcome unknown; the transaction status decides below.
  }
  const settled = await reconcileCardOrder(claimed._id, client, config, {
    // A definite refusal closes a receipt Paylov reports as unpaid. A pending
    // or in-transfer transaction stays open for the scheduler to settle.
    closeUnpaidReceipt: Boolean(refused),
  });
  if (
    refused &&
    settled.status === "cancelled" &&
    ["not_paid", "transaction_not_found"].includes(settled.lastError)
  )
    await TuitionOrder.updateOne(
      { _id: settled._id },
      { $set: { lastError: refused.code.slice(0, 100) } },
    );
  return result((await TuitionOrder.findById(claimed._id))!);
}

export type AutopayReport = {
  cards: number;
  attempted: number;
  paid: number;
  failed: number;
  processing: number;
  reconciled: number;
};

const dayKey = (now: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(now);

/**
 * Daily: settle saved-card orders whose outcome was unknown, then charge due
 * balances of students who switched autopay on. At most one attempt per charge
 * per Tashkent day and three attempts per charge in total.
 */
export async function runPaylovAutopay(
  config: Config,
  now = new Date(),
): Promise<AutopayReport> {
  const report: AutopayReport = {
    cards: 0,
    attempted: 0,
    paid: 0,
    failed: 0,
    processing: 0,
    reconciled: 0,
  };
  const clients = new Map<string, PaylovClient | null>();
  const clientFor = async (
    tenantId: Types.ObjectId,
    gatewayId: Types.ObjectId,
  ) => {
    const key = gatewayId.toString();
    if (!clients.has(key))
      clients.set(
        key,
        (await subscribeGateway(tenantId, config, gatewayId))?.client ?? null,
      );
    return clients.get(key)!;
  };
  // 1. Orders whose charge started but whose result we never learned.
  const stale = await TuitionOrder.find({
    provider: "paylov",
    status: "pending",
    chargeStartedAt: { $ne: null, $lte: new Date(now.getTime() - 2 * 60_000) },
  }).limit(500);
  for (const order of stale) {
    if (!order.providerTransactionId) {
      // Crashed before a receipt ID was stored: no receipt can have been paid.
      if (order.chargeStartedAt! <= new Date(now.getTime() - 10 * 60_000)) {
        await closeOrder(order, "interrupted");
        report.reconciled++;
      }
      continue;
    }
    const client = await clientFor(order.tenantId, order.gatewayId);
    if (!client) continue;
    const after = await reconcileCardOrder(order._id, client, config, {
      closeUnpaidReceipt:
        order.chargeStartedAt! <= new Date(now.getTime() - 60 * 60_000),
    });
    if (after.status !== "pending") report.reconciled++;
  }
  // 2. Autopay for due balances.
  const cards = await TuitionSavedCard.find({
    active: true,
    autopay: true,
  }).limit(5000);
  report.cards = cards.length;
  const today = dayKey(now);
  for (const card of cards) {
    const client = await clientFor(card.tenantId, card.gatewayId);
    if (!client) continue;
    const charges = await Charge.find({
      tenantId: card.tenantId,
      studentId: card.studentId,
      cancelled: false,
      dueDate: { $lte: now },
      $expr: { $lt: ["$paidAmount", "$finalAmount"] },
    })
      .sort({ dueDate: 1 })
      .limit(12);
    for (const charge of charges) {
      const attempts = await TuitionOrder.find({
        tenantId: card.tenantId,
        chargeId: charge._id,
        origin: "autopay",
      }).select("createdAt idempotencyKey");
      if (
        attempts.length >= 3 ||
        attempts.some((a) => a.idempotencyKey.endsWith(`:${today}`))
      )
        continue;
      report.attempted++;
      try {
        const outcome = await payWithSavedCard(
          { tenantId: card.tenantId, studentId: card.studentId },
          {
            cardId: card._id.toString(),
            chargeId: charge._id.toString(),
            idempotencyKey: `autopay:${charge._id}:${today}`,
          },
          card.createdBy,
          config,
          "autopay",
        );
        report[
          outcome.state === "paid"
            ? "paid"
            : outcome.state === "failed"
              ? "failed"
              : "processing"
        ]++;
        // A refused card is not retried for other charges today.
        if (outcome.state === "failed") break;
      } catch (error) {
        // Business refusals (nothing to pay, order in progress, inactive
        // student) are skipped; log only the code.
        report.failed++;
        console.error(
          JSON.stringify({
            event: "paylov_autopay",
            code:
              error instanceof AppError ? error.code : (error as Error)?.name,
          }),
        );
      }
    }
  }
  return report;
}
