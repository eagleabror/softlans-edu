import mongoose, { type ClientSession, type Types } from "mongoose";
import { createHash } from "node:crypto";
import type { Config } from "../core/config.js";
import { AppError } from "../core/errors.js";
import { Student } from "../core/models.js";
import { Charge, Payment, PaymentReversal } from "../billing/billing-models.js";
import { lockBilling } from "../billing/billing-lock.js";
import { allocateCash, reverseAllocatedCash } from "../cash/cash-service.js";
import { openPaymentSecret } from "./payment-crypto.js";
import { ORDER_LIFETIME } from "./payment-service.js";
import {
  TuitionGateway,
  TuitionGatewayTransaction,
  TuitionOrder,
  type TuitionGatewayDoc,
  type TuitionOrderDoc,
} from "./tuition-models.js";
import type { ProtocolStore } from "./payment-callbacks.js";

export type TuitionProvider = "payme" | "click" | "paylov";
export const onlineMethod = {
  payme: "payme_online",
  click: "click_online",
  paylov: "paylov_online",
} as const;

export const tuitionBinding = (g: {
  _id: Types.ObjectId;
  tenantId: Types.ObjectId;
  provider: string;
}) => `tuition:${g.tenantId}:${g._id}:${g.provider}`;

/** Separate AAD for the Paylov Subscribe API credentials of one gateway. */
export const paylovApiBinding = (g: Parameters<typeof tuitionBinding>[0]) =>
  `${tuitionBinding(g)}:subscribe-api`;

const conflict = (code: string, message: string) =>
  new AppError(409, code, message);

/** Live, reversal-aware amount already paid against a charge. */
async function paidFor(
  charge: InstanceType<typeof Charge>,
  session: ClientSession,
) {
  const payments = await Payment.find({
    tenantId: charge.tenantId,
    chargeId: charge._id,
  }).session(session);
  const reversals = await PaymentReversal.find({
    tenantId: charge.tenantId,
    paymentId: { $in: payments.map((p) => p._id) },
  }).session(session);
  return payments
    .filter((p) => !reversals.some((r) => r.paymentId.equals(p._id)))
    .reduce((sum, p) => sum + p.amount, 0);
}

export function tuitionOrderView(o: TuitionOrderDoc) {
  return {
    id: o._id.toString(),
    studentId: o.studentId.toString(),
    chargeId: o.chargeId.toString(),
    provider: o.provider,
    sandbox: o.sandbox,
    amountUZS: o.amountUZS,
    status:
      o.status === "pending" && o.expiresAt <= new Date()
        ? "expired"
        : o.status,
    createdAt: o.createdAt.toISOString(),
    expiresAt: o.expiresAt.toISOString(),
    paidAt: o.paidAt?.toISOString() ?? null,
    refundedAt: o.refundedAt?.toISOString() ?? null,
    needsReview: Boolean(o.fulfillmentError) && !o.reviewResolvedAt,
    origin: o.origin,
    lastError: o.lastError,
    reviewResolvedAt: o.reviewResolvedAt?.toISOString() ?? null,
  };
}

/** Providers a payer can currently use in this center. */
export async function availableTuitionProviders(
  tenantId: Types.ObjectId,
  config: Config,
) {
  if (!config.PAYMENT_CREDENTIALS_ENCRYPTION_KEY) return [];
  const rows = await TuitionGateway.find({ tenantId, enabled: true }).select(
    "+secret",
  );
  return rows
    .filter((g) => {
      try {
        openPaymentSecret(g.secret, tuitionBinding(g), config);
        return true;
      } catch {
        return false;
      }
    })
    .map((g) => ({ provider: g.provider, sandbox: g.sandbox }));
}

/** The whole remaining balance of one charge is paid by one order. */
export async function createTuitionOrder(
  input: {
    chargeId: string;
    provider: TuitionProvider;
    idempotencyKey: string;
  },
  tenantId: Types.ObjectId,
  actorId: Types.ObjectId,
  config: Config,
  studentId?: Types.ObjectId,
  via: {
    origin: "checkout" | "card" | "autopay";
    savedCardId?: Types.ObjectId;
  } = { origin: "checkout" },
) {
  return mongoose.connection.transaction(async (session) => {
    const prior = await TuitionOrder.findOne({
      tenantId,
      idempotencyKey: input.idempotencyKey,
    }).session(session);
    if (prior) {
      if (
        !prior.chargeId.equals(input.chargeId) ||
        prior.provider !== input.provider ||
        prior.origin !== via.origin ||
        (studentId && !prior.studentId.equals(studentId))
      )
        throw conflict(
          "IDEMPOTENCY_CONFLICT",
          "Bu kalit boshqa to‘lovga tegishli.",
        );
      return prior;
    }
    const gateway = await TuitionGateway.findOneAndUpdate(
      { tenantId, provider: input.provider, enabled: true },
      { $set: { used: true }, $inc: { activityRevision: 1 } },
      { session, returnDocument: "after" },
    ).select("+secret");
    if (!gateway)
      throw new AppError(
        503,
        "PROVIDER_UNAVAILABLE",
        "Bu to‘lov tizimi markazda yoqilmagan.",
      );
    openPaymentSecret(gateway.secret, tuitionBinding(gateway), config);
    // Same lock order as callbacks: gateway, then tenant billing.
    await lockBilling(tenantId, session);
    const charge = await Charge.findOne({
      tenantId,
      _id: input.chargeId,
      cancelled: false,
      ...(studentId ? { studentId } : {}),
    }).session(session);
    if (!charge) throw new AppError(404, "NOT_FOUND", "Hisob topilmadi.");
    if (
      !(await Student.exists({
        tenantId,
        _id: charge.studentId,
        status: "active",
      }).session(session))
    )
      throw conflict("STUDENT_INACTIVE", "O‘quvchi faol emas.");
    const remaining = charge.finalAmount - (await paidFor(charge, session));
    if (remaining <= 0 || !Number.isSafeInteger(remaining * 100))
      throw conflict("NOTHING_TO_PAY", "Bu hisob bo‘yicha qarz qolmagan.");
    // One live checkout per charge: a second payer must not double-pay it.
    const live = await TuitionOrder.findOne({
      tenantId,
      chargeId: charge._id,
      status: "pending",
      expiresAt: { $gt: new Date() },
    }).session(session);
    if (live) {
      // A checkout link and a saved-card charge must never race on one charge.
      if (
        live.provider === input.provider &&
        live.amountUZS === remaining &&
        live.origin === via.origin &&
        String(live.savedCardId ?? "") === String(via.savedCardId ?? "")
      )
        return live;
      throw conflict(
        "ORDER_IN_PROGRESS",
        "Bu hisob uchun to‘lov jarayoni allaqachon boshlangan. Birozdan so‘ng urinib ko‘ring.",
      );
    }
    const [order] = await TuitionOrder.create(
      [
        {
          tenantId,
          studentId: charge.studentId,
          chargeId: charge._id,
          gatewayId: gateway._id,
          provider: input.provider,
          sandbox: gateway.sandbox,
          createdBy: actorId,
          idempotencyKey: input.idempotencyKey,
          amountUZS: remaining,
          expiresAt: new Date(Date.now() + ORDER_LIFETIME),
          origin: via.origin,
          savedCardId: via.savedCardId ?? null,
        },
      ],
      { session },
    );
    return order!;
  });
}

export async function tuitionCheckoutUrl(o: TuitionOrderDoc, config: Config) {
  if (o.status !== "pending" || o.expiresAt <= new Date()) return null;
  if (o.origin !== "checkout") return null;
  const gateway = await TuitionGateway.findOne({
    _id: o.gatewayId,
    tenantId: o.tenantId,
  });
  if (!gateway?.enabled) return null;
  const back = `${config.APP_ORIGIN}/student/payments?tuitionOrder=${o._id}`;
  if (o.provider === "payme") {
    const params = `m=${gateway.merchantId};ac.order_id=${o._id};a=${o.amountUZS * 100};l=uz;c=${back}`;
    return `https://${o.sandbox ? "test.paycom.uz" : "checkout.paycom.uz"}/${Buffer.from(params).toString("base64")}`;
  }
  if (o.provider === "paylov") {
    // Paylov Checkout: base64 of a query string; amount in so'm, UZS (860).
    const query = new URLSearchParams({
      merchant_id: gateway.merchantId,
      amount: String(o.amountUZS),
      "account.order_id": o._id.toString(),
      return_url: back,
    }).toString();
    return `https://my.paylov.uz/checkout/create/${Buffer.from(query).toString("base64")}`;
  }
  const url = new URL("https://my.click.uz/services/pay");
  url.search = new URLSearchParams({
    service_id: gateway.serviceId,
    merchant_id: gateway.merchantId,
    amount: String(o.amountUZS),
    transaction_param: o._id.toString(),
    return_url: back,
  }).toString();
  return url.toString();
}

async function compatible(o: TuitionOrderDoc, session: ClientSession) {
  const charge = await Charge.findOne({
    tenantId: o.tenantId,
    _id: o.chargeId,
    cancelled: false,
  }).session(session);
  if (!charge) throw conflict("CHARGE_CLOSED", "Hisob bekor qilingan.");
  const remaining = charge.finalAmount - (await paidFor(charge, session));
  if (o.amountUZS > remaining)
    throw conflict("CHARGE_ALREADY_PAID", "Hisob boshqa usulda to‘langan.");
  return charge;
}

async function settle(o: TuitionOrderDoc, session: ClientSession) {
  if (o.status !== "pending")
    throw conflict("ORDER_CLOSED", "To‘lov buyurtmasi yopilgan.");
  const charge = await compatible(o, session);
  const now = new Date();
  if (!o.sandbox) {
    const gateway = await TuitionGateway.findOne({
      _id: o.gatewayId,
      tenantId: o.tenantId,
    }).session(session);
    const method = onlineMethod[o.provider as TuitionProvider];
    const reference = `${o.provider}:${o._id}`;
    const [payment] = await Payment.create(
      [
        {
          tenantId: o.tenantId,
          studentId: o.studentId,
          chargeId: o.chargeId,
          amount: o.amountUZS,
          method,
          paidAt: now,
          reference,
          note: "Onlayn to‘lov",
          recordedBy: o.createdBy,
          idempotencyKey: `online:${o._id}`,
          fingerprint: createHash("sha256").update(reference).digest("hex"),
        },
      ],
      { session },
    );
    await allocateCash(
      o.tenantId,
      o.createdBy,
      gateway?.cashAccountId?.toString(),
      payment!.id,
      o.amountUZS,
      now,
      method,
      "payment",
      session,
    );
    charge.paidAmount = await paidFor(charge, session);
    await charge.save({ session });
    o.paymentId = payment!._id;
  }
  o.status = "paid";
  o.paidAt = now;
  await o.save({ session });
}

async function cancel(o: TuitionOrderDoc, session: ClientSession) {
  const paid = o.status === "paid";
  if (paid && o.paymentId) {
    const reason = `${o.provider} to‘lovni bekor qildi`;
    if (
      !(await PaymentReversal.exists({
        tenantId: o.tenantId,
        paymentId: o.paymentId,
      }).session(session))
    ) {
      await PaymentReversal.create(
        [
          {
            tenantId: o.tenantId,
            paymentId: o.paymentId,
            recordedBy: o.createdBy,
            reason,
          },
        ],
        { session },
      );
      await reverseAllocatedCash(
        o.tenantId,
        o.createdBy,
        o.paymentId.toString(),
        "payment",
        reason,
        session,
      );
      const charge = await Charge.findOne({
        tenantId: o.tenantId,
        _id: o.chargeId,
      }).session(session);
      if (charge) {
        charge.paidAmount = await paidFor(charge, session);
        await charge.save({ session });
      }
    }
  }
  o.status = paid ? "refunded" : "cancelled";
  if (paid) o.refundedAt = new Date();
  await o.save({ session });
}

/** Binds a provider protocol engine to one center's merchant. */
export function tuitionStore(
  config: Config,
  provider: TuitionProvider,
): ProtocolStore {
  return {
    async gateway(key, session) {
      if (!/^[a-f0-9]{24}$/i.test(key)) return null;
      const gateway: TuitionGatewayDoc | null = await TuitionGateway.findOne({
        _id: key,
        provider,
      })
        .select("+secret")
        .session(session);
      if (!gateway) return null;
      return {
        gateway,
        secret: openPaymentSecret(
          gateway.secret,
          tuitionBinding(gateway),
          config,
        ),
      };
    },
    provider: TuitionGateway,
    order: TuitionOrder as unknown as ProtocolStore["order"],
    transaction: TuitionGatewayTransaction,
    lock: (order, session) => lockBilling(order.tenantId, session),
    compatible: (order, session) =>
      compatible(order as unknown as TuitionOrderDoc, session),
    settle: (order, session) =>
      settle(order as unknown as TuitionOrderDoc, session),
    cancel: (order, session) =>
      cancel(order as unknown as TuitionOrderDoc, session),
    // fulfillmentError is already stored on the order; staff review it in CRM.
    needsReview: async () => undefined,
  };
}
