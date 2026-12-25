import express, { Router, type ErrorRequestHandler } from "express";
import mongoose, { type ClientSession, type Types } from "mongoose";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { AppError } from "../core/errors.js";
import { secretMatches } from "./payment-crypto.js";
import type { ProtocolStore } from "./payment-callbacks.js";

// Paylov Checkout callbacks (JSON-RPC 2.0, Basic Auth):
//   transaction.check   — before the payer is debited: may this order be paid?
//   transaction.perform — after the payer was debited: settle the order.
// Paylov documents these result statuses: "0" OK, "3" technical works,
// "5" incorrect amount, "303" order not found; any other positive code is a
// merchant-specific refusal described by statusText.
export const paylovStatus = {
  ok: "0",
  unavailable: "3",
  amount: "5",
  notFound: "303",
  closed: "1",
} as const;
const statusText: Record<string, string> = {
  "0": "OK",
  "3": "Technical works",
  "5": "Incorrect amount",
  "303": "Order not found",
  "1": "Order is not payable",
};
class PaylovRefusal extends Error {
  constructor(public status: string) {
    super("Paylov refusal");
  }
}
const orderId = z.string().regex(/^[a-f0-9]{24}$/i);
const money = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const params = z.object({
  account: z.object({ order_id: z.union([orderId, z.number()]) }).loose(),
  amount: money.optional(),
  amount_tiyin: money.optional(),
  currency: z.number().int().optional(),
  transaction_id: z.string().uuid().optional(),
});
const envelope = z.object({
  jsonrpc: z.literal("2.0").optional(),
  id: z.union([z.string().max(100), z.number(), z.null()]).optional(),
  method: z.string().max(64),
  params: z.record(z.string(), z.unknown()),
});

/** Amount in tiyin from a callback, preferring the exact tiyin field. */
export function paylovAmountTiyin(p: {
  amount?: number;
  amount_tiyin?: number;
}) {
  if (p.amount_tiyin !== undefined) return p.amount_tiyin;
  if (p.amount !== undefined && Number.isSafeInteger(p.amount * 100))
    return p.amount * 100;
  return null;
}

type PaidOrder = Parameters<ProtocolStore["settle"]>[0];
/**
 * Records one debited Paylov transaction against a pending order: the gateway
 * transaction (unique per provider ID and per order) and the settlement. Shared
 * by Checkout callbacks and saved-card charges, so either path is idempotent.
 */
export async function recordPaylovPayment(
  store: ProtocolStore,
  gatewayId: Types.ObjectId,
  order: PaidOrder,
  transactionId: string,
  session: ClientSession,
) {
  const now = Date.now();
  await store.transaction.create(
    [
      {
        gatewayId,
        orderId: order._id,
        providerId: transactionId,
        providerTime: now,
        createTime: now,
        performTime: now,
        state: 2,
        amountUZS: order.amountUZS,
      },
    ],
    { session },
  );
  try {
    await store.settle(order, session);
  } catch (error) {
    // The money has already left the payer: a business conflict (the charge
    // was paid in cash meanwhile) is kept for staff review instead of
    // pretending the order is unpaid.
    if (!(error instanceof AppError) || error.status !== 409) throw error;
    order.status = "paid";
    order.paidAt = new Date();
    order.fulfillmentError = error.code;
    await order.save({ session });
    await store.needsReview(order, error.code, session);
  }
}

export function paylovCallbacks(store: ProtocolStore) {
  const router = Router();
  router.use(
    rateLimit({
      windowMs: 60_000,
      limit: 3000,
      standardHeaders: "draft-8",
      legacyHeaders: false,
    }),
    express.json({ limit: "16kb" }),
  );
  router.post("/:key", async (req, res) => {
    const rpcId =
      typeof req.body?.id === "string" || typeof req.body?.id === "number"
        ? req.body.id
        : null;
    let authenticatedGateway: string | undefined;
    let status: string = paylovStatus.ok;
    let unauthorized = false;
    try {
      const key = z.string().min(1).max(64).parse(req.params.key);
      await mongoose.connection.transaction(async (session) => {
        const resolved = await store.gateway(key, session);
        const expected = resolved
          ? `Basic ${Buffer.from(`${resolved.gateway.login}:${resolved.secret}`).toString("base64")}`
          : "";
        if (
          !resolved ||
          !secretMatches(req.get("Authorization") ?? "", expected)
        ) {
          unauthorized = true;
          return;
        }
        const { gateway } = resolved;
        authenticatedGateway = gateway._id.toString();
        // Serialize callback processing with key rotation and settings changes.
        await store.provider.updateOne(
          { _id: gateway._id },
          { $inc: { activityRevision: 1 } },
          { session },
        );
        const request = envelope.parse(req.body);
        if (
          !["transaction.check", "transaction.perform"].includes(request.method)
        )
          throw new PaylovRefusal(paylovStatus.unavailable);
        const parsed = params.safeParse(request.params);
        if (!parsed.success) {
          const account = (request.params as { account?: unknown }).account;
          throw new PaylovRefusal(
            orderId.safeParse(
              (account as { order_id?: unknown } | undefined)?.order_id,
            ).success
              ? paylovStatus.amount
              : paylovStatus.notFound,
          );
        }
        const p = parsed.data;
        if (typeof p.account.order_id !== "string")
          throw new PaylovRefusal(paylovStatus.notFound);
        const order = await store.order
          .findOne({ _id: p.account.order_id, gatewayId: gateway._id })
          .session(session);
        if (!order) throw new PaylovRefusal(paylovStatus.notFound);
        if (
          (p.currency !== undefined && p.currency !== 860) ||
          paylovAmountTiyin(p) !== order.amountUZS * 100
        )
          throw new PaylovRefusal(paylovStatus.amount);
        await store.lock(order, session);
        if (request.method === "transaction.check") {
          // Saved-card orders are charged by us, never through hosted checkout.
          const origin = (order as { origin?: string }).origin;
          if (
            order.status !== "pending" ||
            order.expiresAt <= new Date() ||
            (origin && origin !== "checkout")
          )
            throw new PaylovRefusal(paylovStatus.closed);
          await store.compatible(order, session);
          return;
        }
        if (!p.transaction_id) throw new PaylovRefusal(paylovStatus.notFound);
        const tx = await store.transaction
          .findOne({ gatewayId: gateway._id, providerId: p.transaction_id })
          .session(session);
        if (tx) {
          // Paylov retried a perform that was already applied.
          if (!tx.orderId.equals(order._id) || tx.state !== 2)
            throw new PaylovRefusal(paylovStatus.closed);
          return;
        }
        // The payer has been debited; a pending order is honoured even if its
        // link expired meanwhile. One order is settled by one transaction.
        if (
          order.status !== "pending" ||
          (await store.transaction
            .exists({ orderId: order._id })
            .session(session))
        )
          throw new PaylovRefusal(paylovStatus.closed);
        await recordPaylovPayment(
          store,
          gateway._id,
          order,
          p.transaction_id,
          session,
        );
      });
    } catch (error) {
      if (error instanceof PaylovRefusal) status = error.status;
      else if (error instanceof AppError && error.status === 409)
        status = paylovStatus.closed;
      else {
        // Log only the class and code: never the payload, Authorization or secret.
        if (!(error instanceof z.ZodError))
          console.error(
            JSON.stringify({
              event: "payment_callback",
              provider: "paylov",
              name: (error as Error)?.name,
              code:
                error instanceof AppError
                  ? error.code
                  : ((error as { codeName?: string })?.codeName ?? null),
            }),
          );
        status = paylovStatus.unavailable;
      }
    }
    if (unauthorized) {
      res.status(401).json({
        jsonrpc: "2.0",
        id: rpcId,
        error: { code: -32504, message: "Unauthorized" },
      });
      return;
    }
    if (authenticatedGateway)
      await Promise.resolve(
        store.provider.updateOne(
          { _id: authenticatedGateway },
          {
            $set: {
              lastCallbackAt: new Date(),
              lastError: status === paylovStatus.ok ? "" : status,
            },
          },
        ),
      ).catch(() => {});
    res.json({
      jsonrpc: "2.0",
      id: rpcId,
      result: { status, statusText: statusText[status] },
    });
  });
  const parseError: ErrorRequestHandler = (_error, _req, res, _next) => {
    res.status(400).json({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
  };
  router.use(parseError);
  return router;
}
