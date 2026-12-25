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
import {
  Charge,
  Payment,
  PaymentReversal,
} from "../src/billing/billing-models.js";
import { CashAccount, CashMovement } from "../src/cash/cash-models.js";
import {
  TuitionGateway,
  TuitionOrder,
} from "../src/payments/tuition-models.js";
import { clickSignature } from "../src/payments/payment-callbacks.js";

const origin = "http://localhost:5173",
  password = "Tuition-testing-only-123!",
  secret = "synthetic-center-secret-123456";
const config = parseConfig({
  NODE_ENV: "test",
  APP_ORIGIN: origin,
  MONGODB_URI: "mongodb://localhost/test",
  JWT_SECRET: "s".repeat(48),
  PAYMENT_CREDENTIALS_ENCRYPTION_KEY: "ab".repeat(32),
  MFA_ENCRYPTION_KEY: "cd".repeat(32),
});
let repl: MongoMemoryReplSet, app: ReturnType<typeof createApp>, hash: string;
let tenant: mongoose.Types.ObjectId,
  studentId: mongoose.Types.ObjectId,
  bankId: mongoose.Types.ObjectId,
  owner: string,
  admin: string,
  teacher: string,
  student: string,
  otherStudent: string;

const send = (
  method: "post" | "patch",
  path: string,
  body: object,
  cookie: string,
) =>
  (method === "post" ? request(app).post(path) : request(app).patch(path))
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
async function charge(amount = 500000, paid = 0) {
  return Charge.create({
    tenantId: tenant,
    studentId,
    groupId: new mongoose.Types.ObjectId(),
    billingMonth: "2026-12",
    generatedBy: new mongoose.Types.ObjectId(),
    originalAmount: amount,
    finalAmount: amount,
    paidAmount: paid,
    dueDate: new Date("2026-12-10"),
  });
}
const paylovMerchant = "3f2c9a5e-8d1b-4c7a-9e6f-1a2b3c4d5e6f";
async function gateway(
  provider: "payme" | "click" | "paylov",
  extra: Record<string, unknown> = {},
) {
  const res = await send(
    "patch",
    `/api/tuition-payments/gateways/${provider}`,
    {
      merchantId:
        provider === "payme"
          ? "a".repeat(24)
          : provider === "paylov"
            ? paylovMerchant
            : "100",
      ...(provider === "payme"
        ? { login: "Paycom" }
        : provider === "paylov"
          ? { login: "softlans" }
          : { serviceId: "200" }),
      secret,
      cashAccountId: String(bankId),
      enabled: true,
      sandbox: false,
      revision: 0,
      password,
      ...extra,
    },
    owner,
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.gateway;
}
async function studentOrder(
  chargeId: string,
  provider = "payme",
  cookie = student,
) {
  return send(
    "post",
    "/api/student/online-payments/orders",
    { chargeId, provider, idempotencyKey: randomUUID() },
    cookie,
  );
}
const rpc = (gatewayId: string, method: string, params: object) =>
  request(app)
    .post(`/api/integrations/tuition/payme/${gatewayId}`)
    .set(
      "Authorization",
      `Basic ${Buffer.from(`Paycom:${secret}`).toString("base64")}`,
    )
    .send({ jsonrpc: "2.0", id: 1, method, params });
const paylov = (
  gatewayId: string,
  method: string,
  params: object,
  login = "softlans",
) =>
  request(app)
    .post(`/api/integrations/tuition/paylov/${gatewayId}`)
    .set(
      "Authorization",
      `Basic ${Buffer.from(`${login}:${secret}`).toString("base64")}`,
    )
    .send({ jsonrpc: "2.0", id: 7, method, params });
function clickBody(id: string, amount: string, extra: object = {}) {
  const body = {
    click_trans_id: "777",
    service_id: "200",
    click_paydoc_id: "777",
    merchant_trans_id: id,
    amount,
    action: "0",
    error: "0",
    sign_time: "2026-12-19 12:00:00",
    ...extra,
  };
  return { ...body, sign_string: clickSignature(body, secret) };
}

beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: "7.0.24" },
  });
  await connectDatabase(repl.getUri("tuition_payments_test"));
  await ensureIndexes();
  hash = await bcrypt.hash(password, 4);
  app = createApp(config);
});
afterAll(async () => {
  await mongoose.disconnect();
  await repl?.stop();
});
beforeEach(async () => {
  for (const m of Object.values(mongoose.models))
    await m.collection.deleteMany({});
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
  admin = await actor("admin", tenant);
  teacher = await actor("teacher", tenant);
  student = await actor("student", tenant, { studentId });
  otherStudent = await actor("student", tenant, { studentId: other._id });
});

it("lets only the owner configure a center merchant with password and a bank account", async () => {
  const body = {
    merchantId: "a".repeat(24),
    login: "Paycom",
    secret,
    cashAccountId: String(bankId),
    enabled: true,
    sandbox: false,
    revision: 0,
    password,
  };
  for (const cookie of [admin, teacher, student])
    expect(
      (
        await send(
          "patch",
          "/api/tuition-payments/gateways/payme",
          body,
          cookie,
        )
      ).status,
    ).toBe(403);
  expect(
    (
      await send(
        "patch",
        "/api/tuition-payments/gateways/payme",
        { ...body, password: "wrong-password-123" },
        owner,
      )
    ).status,
  ).toBeGreaterThanOrEqual(400);
  const cash = await CashAccount.create({
    tenantId: tenant,
    name: "Kassa",
    kind: "cash",
    openingDate: "2020-01-01",
    createdBy: new mongoose.Types.ObjectId(),
  });
  expect(
    (
      await send(
        "patch",
        "/api/tuition-payments/gateways/payme",
        { ...body, cashAccountId: String(cash._id) },
        owner,
      )
    ).body.error.code,
  ).toBe("CASH_ACCOUNT_REQUIRED");
  const g = await gateway("payme");
  expect(g).toMatchObject({
    enabled: true,
    revision: 1,
    secretConfigured: true,
  });
  expect(g.callbackUrl).toMatch(
    /\/api\/integrations\/tuition\/payme\/[a-f0-9]{24}$/,
  );
  expect(JSON.stringify(g)).not.toContain(secret);
  const list = await get("/api/tuition-payments/gateways", owner);
  expect(JSON.stringify(list.body)).not.toContain(secret);
  expect(
    (await get("/api/student/online-payments", student)).body.providers,
  ).toEqual([{ provider: "payme", sandbox: false }]);
});

it("pays the remaining balance through Payme, records a payment and cash, and reverses on cancel", async () => {
  const g = await gateway("payme");
  const id = (await TuitionGateway.findOne())!._id.toString();
  expect(g.callbackUrl.endsWith(id)).toBe(true);
  const c = await charge(500000, 0);
  await Charge.updateOne({ _id: c._id }, { $set: { paidAmount: 0 } });
  // Another student cannot pay this charge.
  expect(
    (await studentOrder(String(c._id), "payme", otherStudent)).status,
  ).toBe(404);
  const created = await studentOrder(String(c._id));
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  expect(created.body.order.amountUZS).toBe(500000);
  expect(created.body.checkoutUrl).toMatch(/^https:\/\/checkout\.paycom\.uz\//);
  const orderId = created.body.order.id;
  // A second checkout for the same charge reuses the live order.
  expect((await studentOrder(String(c._id))).body.order.id).toBe(orderId);
  expect((await studentOrder(String(c._id), "click")).status).toBe(503);

  expect(
    (
      await rpc(id, "CheckPerformTransaction", {
        amount: 100,
        account: { order_id: orderId },
      })
    ).body.error.code,
  ).toBe(-31001);
  const tx = randomUUID(),
    time = Date.now();
  const check = await rpc(id, "CheckPerformTransaction", {
    amount: 50000000,
    account: { order_id: orderId },
  });
  expect(check.body.result, JSON.stringify(check.body)).toEqual({
    allow: true,
  });
  const create = await rpc(id, "CreateTransaction", {
    id: tx,
    time,
    amount: 50000000,
    account: { order_id: orderId },
  });
  expect(create.body.result?.state, JSON.stringify(create.body)).toBe(1);
  const perform = await Promise.all([
    rpc(id, "PerformTransaction", { id: tx }),
    rpc(id, "PerformTransaction", { id: tx }),
  ]);
  expect(perform.map((r) => r.body.result?.state)).toEqual([2, 2]);
  expect(await Payment.countDocuments()).toBe(1);
  const payment = (await Payment.findOne())!;
  expect(payment).toMatchObject({ amount: 500000, method: "payme_online" });
  expect((await Charge.findById(c._id))!.paidAmount).toBe(500000);
  expect(
    await CashMovement.countDocuments({
      sourceId: payment.id,
      kind: "payment",
    }),
  ).toBe(1);
  const status = await get(
    `/api/student/online-payments/orders/${orderId}`,
    student,
  );
  expect(status.body.order.status).toBe("paid");
  expect(status.body.checkoutUrl).toBeNull();
  // Nothing remains to pay.
  expect((await studentOrder(String(c._id))).body.error.code).toBe(
    "NOTHING_TO_PAY",
  );

  const cancel = await rpc(id, "CancelTransaction", { id: tx, reason: 5 });
  expect(cancel.body.result?.state).toBe(-2);
  expect(await PaymentReversal.countDocuments({ paymentId: payment._id })).toBe(
    1,
  );
  expect((await Charge.findById(c._id))!.paidAmount).toBe(0);
  expect((await TuitionOrder.findById(orderId))!.status).toBe("refunded");
  expect(
    await CashMovement.countDocuments({
      sourceId: payment.id,
      kind: "payment_reversal",
    }),
  ).toBe(1);
});

it("rejects Payme perform when the charge was paid in cash meanwhile", async () => {
  await gateway("payme");
  const id = (await TuitionGateway.findOne())!._id.toString();
  const c = await charge(300000);
  const orderId = (await studentOrder(String(c._id))).body.order.id;
  const tx = randomUUID();
  await rpc(id, "CreateTransaction", {
    id: tx,
    time: Date.now(),
    amount: 30000000,
    account: { order_id: orderId },
  });
  const manual = await send(
    "post",
    "/api/billing/payments",
    {
      chargeId: String(c._id),
      amount: 300000,
      method: "cash",
      paidAt: new Date().toISOString(),
      idempotencyKey: randomUUID(),
      confirmed: true,
    },
    admin,
  );
  expect(manual.status, JSON.stringify(manual.body)).toBe(201);
  expect(
    (await rpc(id, "PerformTransaction", { id: tx })).body.error.code,
  ).toBe(-31008);
  expect(await Payment.countDocuments({ method: "payme_online" })).toBe(0);
});

it("completes Click payments and flags already-debited money for review", async () => {
  await gateway("click");
  const id = (await TuitionGateway.findOne())!._id.toString();
  const click = (body: object) =>
    request(app)
      .post(`/api/integrations/tuition/click/${id}`)
      .type("form")
      .send(body);
  const c = await charge(200000);
  const orderId = (await studentOrder(String(c._id), "click")).body.order.id;
  expect(
    (
      await click({
        ...clickBody(orderId, "200000.00"),
        sign_string: "0".repeat(32),
      })
    ).body.error,
  ).toBe(-1);
  const prepared = await click(clickBody(orderId, "200000.00"));
  expect(prepared.body.error, JSON.stringify(prepared.body)).toBe(0);
  const done = await click(
    clickBody(orderId, "200000.00", {
      action: "1",
      merchant_prepare_id: String(prepared.body.merchant_prepare_id),
    }),
  );
  expect(done.body.error).toBe(0);
  expect((await Payment.findOne())!.method).toBe("click_online");
  expect((await Charge.findById(c._id))!.paidAmount).toBe(200000);

  // Second charge: cash arrives between Prepare and Complete.
  const c2 = await charge(100000);
  await Charge.updateOne(
    { _id: c2._id },
    { $set: { billingMonth: "2026-11" } },
  );
  const o2 = (await studentOrder(String(c2._id), "click")).body.order.id;
  const p2 = await click(clickBody(o2, "100000.00", { click_trans_id: "778" }));
  expect(p2.body.error).toBe(0);
  await send(
    "post",
    "/api/billing/payments",
    {
      chargeId: String(c2._id),
      amount: 100000,
      method: "cash",
      paidAt: new Date().toISOString(),
      idempotencyKey: randomUUID(),
      confirmed: true,
    },
    admin,
  );
  const late = await click(
    clickBody(o2, "100000.00", {
      click_trans_id: "778",
      action: "1",
      merchant_prepare_id: String(p2.body.merchant_prepare_id),
    }),
  );
  expect(late.body.error).toBe(0);
  const flagged = await get("/api/tuition-payments/orders?review=true", owner);
  expect(flagged.body.orders).toHaveLength(1);
  expect(flagged.body.orders[0]).toMatchObject({
    id: o2,
    status: "paid",
    needsReview: true,
    studentName: "Ali Valiyev",
  });
  expect(await Payment.countDocuments({ method: "click_online" })).toBe(1);
  expect(
    (
      await send(
        "post",
        `/api/tuition-payments/orders/${o2}/resolve`,
        { note: "Click kabinetida qaytarildi", confirmed: true },
        admin,
      )
    ).status,
  ).toBe(403);
  const resolved = await send(
    "post",
    `/api/tuition-payments/orders/${o2}/resolve`,
    { note: "Click kabinetida qaytarildi", confirmed: true },
    owner,
  );
  expect(resolved.body.order.needsReview).toBe(false);
});

it("staff can create a payment link; sandbox gateways never record money", async () => {
  await gateway("payme", { sandbox: true });
  const id = (await TuitionGateway.findOne())!._id.toString();
  const c = await charge(100000);
  expect(
    (
      await send(
        "post",
        "/api/tuition-payments/orders",
        {
          chargeId: String(c._id),
          provider: "payme",
          idempotencyKey: randomUUID(),
        },
        teacher,
      )
    ).status,
  ).toBe(403);
  const link = await send(
    "post",
    "/api/tuition-payments/orders",
    {
      chargeId: String(c._id),
      provider: "payme",
      idempotencyKey: randomUUID(),
    },
    admin,
  );
  expect(link.status, JSON.stringify(link.body)).toBe(201);
  expect(link.body.checkoutUrl).toMatch(/^https:\/\/test\.paycom\.uz\//);
  const tx = randomUUID();
  await rpc(id, "CreateTransaction", {
    id: tx,
    time: Date.now(),
    amount: 10000000,
    account: { order_id: link.body.order.id },
  });
  expect(
    (await rpc(id, "PerformTransaction", { id: tx })).body.result.state,
  ).toBe(2);
  expect(await Payment.countDocuments()).toBe(0);
  expect((await Charge.findById(c._id))!.paidAmount).toBe(0);
  expect((await TuitionOrder.findById(link.body.order.id))!.status).toBe(
    "paid",
  );
});

it("isolates merchants: another center's gateway ID cannot settle this center's order", async () => {
  await gateway("payme");
  const c = await charge(100000);
  const orderId = (await studentOrder(String(c._id))).body.order.id;
  const foreign = new mongoose.Types.ObjectId().toString();
  expect(
    (
      await rpc(foreign, "CheckPerformTransaction", {
        amount: 10000000,
        account: { order_id: orderId },
      })
    ).body.error.code,
  ).toBe(-32504);
});

it("requires a UUID merchant and a callback login for Paylov", async () => {
  const base = {
    secret,
    cashAccountId: String(bankId),
    enabled: true,
    sandbox: false,
    revision: 0,
    password,
  };
  for (const body of [
    { ...base, merchantId: "not-a-uuid", login: "softlans" },
    { ...base, merchantId: paylovMerchant },
    { ...base, merchantId: paylovMerchant, login: "x", serviceId: "1" },
  ])
    expect(
      (
        await send(
          "patch",
          "/api/tuition-payments/gateways/paylov",
          body,
          owner,
        )
      ).body.error.code,
    ).toBe("INVALID_PROVIDER_FIELDS");
  const g = await gateway("paylov");
  expect(g.callbackUrl).toMatch(
    /\/api\/integrations\/tuition\/paylov\/[a-f0-9]{24}$/,
  );
  expect(
    (await get("/api/student/online-payments", student)).body.providers,
  ).toEqual([{ provider: "paylov", sandbox: false }]);
});

it("pays through Paylov checkout: check, perform once, retries are idempotent", async () => {
  await gateway("paylov");
  const id = (await TuitionGateway.findOne())!._id.toString();
  const c = await charge(500000, 200000);
  const created = await studentOrder(c.id, "paylov");
  expect(created.status).toBe(201);
  const orderId = created.body.order.id as string;
  expect(created.body.order.amountUZS).toBe(300000);
  const url = new URL(created.body.checkoutUrl);
  expect(url.host).toBe("my.paylov.uz");
  const query = new URLSearchParams(
    Buffer.from(url.pathname.split("/").pop()!, "base64").toString(),
  );
  expect(Object.fromEntries(query)).toMatchObject({
    merchant_id: paylovMerchant,
    amount: "300000",
    "account.order_id": orderId,
  });
  expect(query.get("return_url")).toContain(`tuitionOrder=${orderId}`);

  const account = { order_id: orderId };
  const params = {
    account,
    amount: 300000,
    amount_tiyin: 30000000,
    currency: 860,
  };
  // Wrong credentials never reach the order.
  const denied = await paylov(id, "transaction.check", params, "intruder");
  expect(denied.status).toBe(401);
  expect(
    (
      await paylov(id, "transaction.check", {
        ...params,
        amount: 1,
        amount_tiyin: 100,
      })
    ).body.result.status,
  ).toBe("5");
  expect(
    (
      await paylov(id, "transaction.check", {
        ...params,
        account: { order_id: "b".repeat(24) },
      })
    ).body.result.status,
  ).toBe("303");
  const check = await paylov(id, "transaction.check", params);
  expect(check.body).toEqual({
    jsonrpc: "2.0",
    id: 7,
    result: { status: "0", statusText: "OK" },
  });
  expect(await Payment.countDocuments()).toBe(0);

  const transaction_id = randomUUID();
  const perform = await paylov(id, "transaction.perform", {
    ...params,
    transaction_id,
  });
  expect(perform.body.result.status).toBe("0");
  const again = await paylov(id, "transaction.perform", {
    ...params,
    transaction_id,
  });
  expect(again.body.result.status).toBe("0");
  expect(await Payment.find()).toMatchObject([
    { method: "paylov_online", amount: 300000, reference: `paylov:${orderId}` },
  ]);
  expect(await CashMovement.countDocuments({ accountId: bankId })).toBe(1);
  expect((await Charge.findById(c._id))!.paidAmount).toBe(500000);
  expect((await TuitionOrder.findById(orderId))!.status).toBe("paid");
  // A second Paylov transaction for the same order is refused.
  expect(
    (
      await paylov(id, "transaction.perform", {
        ...params,
        transaction_id: randomUUID(),
      })
    ).body.result.status,
  ).toBe("1");
  expect(
    (await paylov(id, "transaction.check", params)).body.result.status,
  ).toBe("1");
  expect(await Payment.countDocuments()).toBe(1);
  const g = await TuitionGateway.findById(id);
  expect(g!.lastCallbackAt).not.toBeNull();
});

it("keeps a Paylov payment for review when the charge was paid in cash meanwhile", async () => {
  await gateway("paylov");
  const id = (await TuitionGateway.findOne())!._id.toString();
  const c = await charge(400000);
  const orderId = (await studentOrder(c.id, "paylov")).body.order.id as string;
  const manual = await send(
    "post",
    "/api/billing/payments",
    {
      chargeId: String(c._id),
      amount: 400000,
      method: "cash",
      paidAt: new Date().toISOString(),
      idempotencyKey: randomUUID(),
      confirmed: true,
    },
    admin,
  );
  expect(manual.status, JSON.stringify(manual.body)).toBe(201);
  const params = {
    account: { order_id: orderId },
    amount: 400000,
    amount_tiyin: 40000000,
    currency: 860,
  };
  expect(
    (await paylov(id, "transaction.check", params)).body.result.status,
  ).toBe("1");
  const perform = await paylov(id, "transaction.perform", {
    ...params,
    transaction_id: randomUUID(),
  });
  expect(perform.body.result.status).toBe("0");
  const order = await TuitionOrder.findById(orderId);
  expect(order).toMatchObject({
    status: "paid",
    fulfillmentError: "CHARGE_ALREADY_PAID",
  });
  expect(await Payment.countDocuments({ method: "paylov_online" })).toBe(0);
  const review = await get("/api/tuition-payments/orders?review=true", owner);
  expect(review.body.orders).toMatchObject([
    { id: orderId, provider: "paylov", needsReview: true },
  ]);
});
