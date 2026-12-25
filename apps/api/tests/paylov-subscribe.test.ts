import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import request from "supertest";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/core/config.js";
import { connectDatabase } from "../src/core/db.js";
import { ensureIndexes, Student, Tenant, User } from "../src/core/models.js";
import { createSession } from "../src/auth/security.js";
import { Charge, Payment } from "../src/billing/billing-models.js";
import { CashAccount, CashMovement } from "../src/cash/cash-models.js";
import {
  TuitionGateway,
  TuitionOrder,
  TuitionSavedCard,
} from "../src/payments/tuition-models.js";
import { resetPaylovTokens } from "../src/payments/paylov-api.js";
import {
  runPaylovAutopay,
  setPaylovFetch,
} from "../src/payments/paylov-subscribe.js";

const origin = "http://localhost:5173",
  password = "Subscribe-testing-only-123!",
  secret = "synthetic-callback-pass-123",
  schedulerSecret = "q".repeat(48),
  merchant = "3f2c9a5e-8d1b-4c7a-9e6f-1a2b3c4d5e6f";
const config = parseConfig({
  NODE_ENV: "test",
  APP_ORIGIN: origin,
  MONGODB_URI: "mongodb://localhost/test",
  JWT_SECRET: "s".repeat(48),
  PAYMENT_CREDENTIALS_ENCRYPTION_KEY: "ab".repeat(32),
  MFA_ENCRYPTION_KEY: "cd".repeat(32),
  BILLING_SCHEDULER_SECRET: schedulerSecret,
  PAYLOV_AUTOPAY_ENABLED: "true",
});

// A fake Paylov merchant API: receipts, payments and bind sessions.
type FakeTx = {
  id: string;
  userId: string;
  amount: number;
  account: Record<string, string>;
  status: string;
};
const paylov = {
  receipts: new Map<string, FakeTx>(),
  bindState: "confirmed" as string,
  // What receipts/pay does: debit, refuse, or debit but lose the response.
  pay: "ok" as "ok" | "insufficient" | "timeout" | "pending",
  calls: [] as string[],
  deleted: [] as string[],
};
const fakeFetch = (async (input: string | URL, init: RequestInit = {}) => {
  const url = new URL(String(input));
  const path = url.pathname;
  paylov.calls.push(`${init.method} ${path}`);
  const body = init.body ? JSON.parse(String(init.body)) : {};
  const json = (status: number, value: unknown) =>
    new Response(JSON.stringify(value), { status });
  if (path === "/merchant/oauth2/token/")
    return json(200, { access_token: "at", expires_in: 3600 });
  if (path === "/merchant/userCard/createBindLink/")
    return json(200, {
      result: {
        token: "bind-token",
        bindUrl: "https://my.paylov.uz/card-bind/?token=bind-token",
        expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
      },
      error: null,
    });
  if (path.startsWith("/merchant/userCard/bindSession/"))
    return json(200, {
      result: {
        state: paylov.bindState,
        card:
          paylov.bindState === "confirmed"
            ? {
                cardId: "card-uuid-1",
                userId: "x",
                number: "860012******9012",
                expireDate: "2812",
                vendor: "uzcard",
              }
            : null,
      },
      error: null,
    });
  if (path === "/merchant/userCard/deleteUserCard/") {
    paylov.deleted.push(url.searchParams.get("userCardId")!);
    return json(200, { result: true, error: null });
  }
  if (path === "/merchant/receipts/create/") {
    const id = randomUUID();
    paylov.receipts.set(id, {
      id,
      userId: body.userId,
      amount: body.amount,
      account: body.account,
      status: "created",
    });
    return json(200, { transactionId: id });
  }
  if (path === "/merchant/receipts/pay/") {
    const tx = paylov.receipts.get(body.transactionId)!;
    if (paylov.pay === "insufficient")
      return json(400, {
        result: null,
        error: { code: "insufficient_funds", message: "insufficient_funds" },
      });
    tx.status = paylov.pay === "pending" ? "pending" : "payed";
    if (paylov.pay === "timeout") throw new Error("TimeoutError");
    return json(200, { result: { transactionId: tx.id }, error: null });
  }
  if (path === "/merchant/getTransactions/") {
    const tx = paylov.receipts.get(url.searchParams.get("id")!);
    return json(200, {
      result: {
        totalTransaction: tx ? 1 : 0,
        transactions: tx
          ? [
              {
                id: tx.id,
                status: tx.status,
                amount: tx.amount,
                amount_in_tiyin: tx.amount * 100,
                account: tx.account,
              },
            ]
          : [],
      },
      error: null,
    });
  }
  return json(404, { result: null, error: { code: "not_found" } });
}) as typeof fetch;

let repl: MongoMemoryReplSet, app: ReturnType<typeof createApp>, hash: string;
let tenant: mongoose.Types.ObjectId,
  studentId: mongoose.Types.ObjectId,
  bankId: mongoose.Types.ObjectId,
  owner: string,
  student: string,
  otherStudent: string;

const send = (
  method: "post" | "patch" | "delete",
  path: string,
  body: object,
  cookie: string,
) =>
  (method === "post"
    ? request(app).post(path)
    : method === "patch"
      ? request(app).patch(path)
      : request(app).delete(path)
  )
    .set("Cookie", cookie)
    .set("Origin", origin)
    .send(body);
const get = (path: string, cookie: string) =>
  request(app).get(path).set("Cookie", cookie);
async function actor(
  role: string,
  tenantId: mongoose.Types.ObjectId,
  extra: object = {},
) {
  const u = await User.create({
    name: "Test",
    email: `${randomUUID()}@example.test`,
    role,
    tenantId,
    passwordHash: hash,
    ...extra,
  });
  return `softlans_session=${await createSession(u, config)}`;
}
async function charge(amount = 300000, dueDate = new Date("2026-12-10")) {
  return Charge.create({
    tenantId: tenant,
    studentId,
    groupId: new mongoose.Types.ObjectId(),
    billingMonth: "2026-12",
    generatedBy: new mongoose.Types.ObjectId(),
    originalAmount: amount,
    finalAmount: amount,
    dueDate,
  });
}
async function configure(extra: object = {}) {
  const res = await send(
    "patch",
    "/api/tuition-payments/gateways/paylov",
    {
      merchantId: merchant,
      login: "softlans",
      secret,
      cashAccountId: String(bankId),
      enabled: true,
      sandbox: false,
      revision: 0,
      password,
      apiConsumerKey: "consumer-key",
      apiConsumerSecret: "consumer-secret-value",
      apiUsername: "merchant-user",
      apiPassword: "Merchant-pass-123!",
      ...extra,
    },
    owner,
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.gateway;
}
async function bindCard(cookie = student) {
  const started = await send(
    "post",
    "/api/student/online-payments/cards/bind",
    {},
    cookie,
  );
  expect(started.status, JSON.stringify(started.body)).toBe(201);
  const checked = await send(
    "post",
    `/api/student/online-payments/cards/bind/${started.body.bindingId}/check`,
    {},
    cookie,
  );
  return { started: started.body, checked: checked.body };
}
const pay = (cardId: string, chargeId: string, key = randomUUID()) =>
  send(
    "post",
    `/api/student/online-payments/cards/${cardId}/pay`,
    { chargeId, idempotencyKey: key },
    student,
  );

beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: "7.0.24" },
  });
  await connectDatabase(repl.getUri("paylov_subscribe_test"));
  await ensureIndexes();
  hash = await bcrypt.hash(password, 4);
  app = createApp(config);
  setPaylovFetch(fakeFetch);
});
afterAll(async () => {
  setPaylovFetch(undefined);
  await mongoose.disconnect();
  await repl?.stop();
});
beforeEach(async () => {
  for (const m of Object.values(mongoose.models))
    await m.collection.deleteMany({});
  resetPaylovTokens();
  Object.assign(paylov, {
    receipts: new Map(),
    bindState: "confirmed",
    pay: "ok",
    calls: [],
    deleted: [],
  });
  tenant = (await Tenant.create({ name: "Center" }))._id;
  const creator = new mongoose.Types.ObjectId();
  studentId = (
    await Student.create({
      tenantId: tenant,
      firstName: "Ali",
      lastName: "Valiyev",
      createdBy: creator,
    })
  )._id;
  const other = await Student.create({
    tenantId: tenant,
    firstName: "Vali",
    lastName: "Aliyev",
    createdBy: creator,
  });
  bankId = (
    await CashAccount.create({
      tenantId: tenant,
      name: "Bank",
      kind: "bank",
      openingDate: "2020-01-01",
      createdBy: creator,
    })
  )._id;
  owner = await actor("business_owner", tenant);
  student = await actor("student", tenant, { studentId });
  otherStudent = await actor("student", tenant, { studentId: other._id });
});

it("stores Subscribe API credentials sealed and never returns them", async () => {
  const g = await configure();
  expect(g.subscribeConfigured).toBe(true);
  const list = await get("/api/tuition-payments/gateways", owner);
  const text = JSON.stringify(list.body);
  for (const value of ["consumer-secret-value", "Merchant-pass-123!"])
    expect(text).not.toContain(value);
  const stored = await TuitionGateway.findOne().select("+apiCredentials");
  expect(stored!.apiCredentials).toMatch(/^v1:/);
  expect(stored!.apiCredentials).not.toContain("consumer-secret-value");
  // Incomplete credentials on a fresh gateway are refused.
  await TuitionGateway.deleteMany({});
  const partial = await send(
    "patch",
    "/api/tuition-payments/gateways/paylov",
    {
      merchantId: merchant,
      login: "softlans",
      secret,
      cashAccountId: String(bankId),
      enabled: true,
      sandbox: false,
      revision: 0,
      password,
      apiConsumerKey: "only-key",
    },
    owner,
  );
  expect(partial.body.error.code).toBe("API_CREDENTIALS_INCOMPLETE");
  // Payme cannot carry Paylov API fields.
  const payme = await send(
    "patch",
    "/api/tuition-payments/gateways/payme",
    {
      merchantId: "a".repeat(24),
      login: "Paycom",
      secret,
      cashAccountId: String(bankId),
      enabled: true,
      sandbox: false,
      revision: 0,
      password,
      apiUsername: "x",
    },
    owner,
  );
  expect(payme.body.error.code).toBe("INVALID_PROVIDER_FIELDS");
});

it("binds a card through Paylov's hosted page and keeps only the masked card", async () => {
  await configure();
  const portal = await get("/api/student/online-payments", student);
  expect(portal.body).toMatchObject({ cardPayments: true, cards: [] });
  paylov.bindState = "card_pending";
  const { started, checked } = await bindCard();
  expect(started.bindUrl).toBe(
    "https://my.paylov.uz/card-bind/?token=bind-token",
  );
  expect(checked.state).toBe("pending");
  paylov.bindState = "confirmed";
  const confirmed = await send(
    "post",
    `/api/student/online-payments/cards/bind/${started.bindingId}/check`,
    {},
    student,
  );
  expect(confirmed.body).toMatchObject({
    state: "confirmed",
    card: { number: "860012******9012", vendor: "uzcard", autopay: false },
  });
  // Another student can neither see nor check this binding.
  expect(
    (
      await send(
        "post",
        `/api/student/online-payments/cards/bind/${started.bindingId}/check`,
        {},
        otherStudent,
      )
    ).status,
  ).toBe(404);
  expect(
    (await get("/api/student/online-payments", otherStudent)).body.cards,
  ).toEqual([]);
  const cardId = confirmed.body.card.id as string;
  const toggled = await send(
    "patch",
    `/api/student/online-payments/cards/${cardId}`,
    { autopay: true },
    student,
  );
  expect(toggled.body.card.autopay).toBe(true);
  const removed = await send(
    "delete",
    `/api/student/online-payments/cards/${cardId}`,
    {},
    student,
  );
  expect(removed.status).toBe(204);
  expect(paylov.deleted).toEqual(["card-uuid-1"]);
  expect(
    (await get("/api/student/online-payments", student)).body.cards,
  ).toEqual([]);
});

it("pays a charge with a saved card once, even when the request repeats", async () => {
  await configure();
  const cardId = (await bindCard()).checked.card.id as string;
  const c = await charge(300000);
  const key = randomUUID();
  const first = await pay(cardId, c.id, key);
  expect(first.body, JSON.stringify(first.body)).toMatchObject({
    state: "paid",
    order: { status: "paid", origin: "card", amountUZS: 300000 },
  });
  const again = await pay(cardId, c.id, key);
  expect(again.body.state).toBe("paid");
  expect(paylov.calls.filter((x) => x.endsWith("/receipts/pay/"))).toHaveLength(
    1,
  );
  const receipt = [...paylov.receipts.values()][0]!;
  expect(receipt).toMatchObject({
    userId: `student-${studentId}`,
    amount: 300000,
    account: { order_id: first.body.order.id },
  });
  expect(await Payment.find()).toMatchObject([
    { method: "paylov_online", amount: 300000 },
  ]);
  expect(await CashMovement.countDocuments({ accountId: bankId })).toBe(1);
  expect((await Charge.findById(c._id))!.paidAmount).toBe(300000);
  // A late Checkout-style perform callback for the same receipt is a no-op.
  const gatewayId = (await TuitionGateway.findOne())!._id.toString();
  const perform = await request(app)
    .post(`/api/integrations/tuition/paylov/${gatewayId}`)
    .set(
      "Authorization",
      `Basic ${Buffer.from(`softlans:${secret}`).toString("base64")}`,
    )
    .send({
      jsonrpc: "2.0",
      id: 1,
      method: "transaction.perform",
      params: {
        transaction_id: receipt.id,
        account: { order_id: first.body.order.id },
        amount: 300000,
        amount_tiyin: 30000000,
        currency: 860,
      },
    });
  expect(perform.body.result.status).toBe("0");
  expect(await Payment.countDocuments()).toBe(1);
});

it("reports a refused card without recording money and allows a retry", async () => {
  await configure();
  const cardId = (await bindCard()).checked.card.id as string;
  const c = await charge(250000);
  paylov.pay = "insufficient";
  const refused = await pay(cardId, c.id);
  expect(refused.body).toMatchObject({
    state: "failed",
    code: "insufficient_funds",
    message: "Kartada mablag‘ yetarli emas.",
    order: { status: "cancelled" },
  });
  expect(await Payment.countDocuments()).toBe(0);
  paylov.pay = "ok";
  expect((await pay(cardId, c.id)).body.state).toBe("paid");
  expect(await Payment.countDocuments()).toBe(1);
});

it("keeps an unknown outcome pending and settles it from Paylov's record later", async () => {
  await configure();
  const cardId = (await bindCard()).checked.card.id as string;
  const c = await charge(200000);
  paylov.pay = "pending";
  const pending = await pay(cardId, c.id);
  expect(pending.body.state).toBe("processing");
  const orderId = pending.body.order.id as string;
  expect(await Payment.countDocuments()).toBe(0);
  // A checkout link cannot start while the card charge is open.
  const link = await send(
    "post",
    "/api/student/online-payments/orders",
    { chargeId: c.id, provider: "paylov", idempotencyKey: randomUUID() },
    student,
  );
  expect(link.body.error.code).toBe("ORDER_IN_PROGRESS");
  // Paylov completes the debit; the scheduler settles the order.
  for (const tx of paylov.receipts.values()) tx.status = "payed";
  await TuitionOrder.updateOne(
    { _id: orderId },
    { $set: { chargeStartedAt: new Date(Date.now() - 5 * 60_000) } },
  );
  const report = await request(app)
    .post("/api/internal/billing/autopay")
    .set("Authorization", `Bearer ${schedulerSecret}`)
    .send({});
  expect(report.status, JSON.stringify(report.body)).toBe(200);
  expect(report.body.reconciled).toBe(1);
  expect((await TuitionOrder.findById(orderId))!.status).toBe("paid");
  expect(await Payment.countDocuments({ method: "paylov_online" })).toBe(1);
  // The scheduler endpoint requires its secret.
  expect(
    (
      await request(app)
        .post("/api/internal/billing/autopay")
        .set("Authorization", "Bearer wrong")
        .send({})
    ).status,
  ).toBe(401);
});

it("a lost response after a successful debit is still recorded", async () => {
  await configure();
  const cardId = (await bindCard()).checked.card.id as string;
  const c = await charge(150000);
  paylov.pay = "timeout";
  const outcome = await pay(cardId, c.id);
  expect(outcome.body.state).toBe("paid");
  expect(await Payment.countDocuments({ method: "paylov_online" })).toBe(1);
});

it("autopay charges due balances once per day and skips future ones", async () => {
  await configure();
  const cardId = (await bindCard()).checked.card.id as string;
  await send(
    "patch",
    `/api/student/online-payments/cards/${cardId}`,
    { autopay: true },
    student,
  );
  const due = await charge(300000, new Date("2026-12-10"));
  await charge(300000, new Date("2027-01-10"));
  const now = new Date("2026-12-20T06:00:00Z");
  const first = await runPaylovAutopay(config, now);
  expect(first).toMatchObject({ cards: 1, attempted: 1, paid: 1 });
  expect((await Charge.findById(due._id))!.paidAmount).toBe(300000);
  const orders = await TuitionOrder.find();
  expect(orders).toMatchObject([{ origin: "autopay", status: "paid" }]);
  // Nothing left to pay and the future charge is not due yet.
  expect(await runPaylovAutopay(config, now)).toMatchObject({ attempted: 0 });

  // A refused autopay is attempted once that day only.
  const next = await charge(100000, new Date("2026-12-15"));
  paylov.pay = "insufficient";
  expect(await runPaylovAutopay(config, now)).toMatchObject({
    attempted: 1,
    failed: 1,
  });
  expect(await runPaylovAutopay(config, now)).toMatchObject({ attempted: 0 });
  paylov.pay = "ok";
  const tomorrow = new Date("2026-12-21T06:00:00Z");
  expect(await runPaylovAutopay(config, tomorrow)).toMatchObject({ paid: 1 });
  expect((await Charge.findById(next._id))!.paidAmount).toBe(100000);
  // Removing the card stops autopay.
  await TuitionSavedCard.updateMany({}, { $set: { active: false } });
  expect(await runPaylovAutopay(config, tomorrow)).toMatchObject({ cards: 0 });
});
