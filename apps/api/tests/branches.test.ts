import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/core/config.js";
import { connectDatabase } from "../src/core/db.js";
import { ensureIndexes, Student, Tenant, User } from "../src/core/models.js";
import { Group, Membership } from "../src/groups/group-models.js";
import {
  Charge,
  Payment,
  PaymentReversal,
} from "../src/billing/billing-models.js";
import { createSession } from "../src/auth/security.js";
import { currentBillingMonth } from "../src/billing/billing-validation.js";

const origin = "http://localhost:5173";
const config = parseConfig({
  NODE_ENV: "test",
  APP_ORIGIN: origin,
  JWT_SECRET: randomBytes(48).toString("hex"),
  MONGODB_URI: "mongodb://localhost/test",
});
const app = createApp(config);
let repl: MongoMemoryReplSet;
let tenant: mongoose.Types.ObjectId;
let owner: string, admin: string, teacher: string, other: string;
let ownerId: string, teacherId: string;

async function actor(
  role: "business_owner" | "admin" | "teacher",
  tenantId: mongoose.Types.ObjectId,
) {
  const u = await User.create({
    role,
    tenantId,
    name: "Synthetic Test",
    email: `${new mongoose.Types.ObjectId()}@example.test`,
    passwordHash: "unused",
  });
  return {
    id: u.id as string,
    cookie: `softlans_session=${await createSession(u, config)}`,
  };
}
const get = (path: string, c = owner) =>
  request(app)
    .get("/api" + path)
    .set("Cookie", c);
const send = (
  method: "post" | "patch",
  path: string,
  body: object,
  c = owner,
) =>
  (method === "post"
    ? request(app).post("/api" + path)
    : request(app).patch("/api" + path)
  )
    .set("Cookie", c)
    .set("Origin", origin)
    .send(body);
const groupBody = (extra: object = {}) => ({
  name: "A1 guruh",
  courseName: "Ingliz tili",
  teacherId,
  capacity: 10,
  monthlyFee: 300000,
  startDate: "2026-01-01",
  ...extra,
});
async function branch(name: string) {
  const r = await send("post", "/branches", { name, address: "Toshkent" });
  expect(r.status).toBe(201);
  return r.body.branch.id as string;
}

beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: "7.0.24" },
  });
  await connectDatabase(repl.getUri("softlans_branches_test"));
  await ensureIndexes();
});
beforeEach(async () => {
  await Promise.all(
    Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})),
  );
  tenant = (await Tenant.create({ name: "Sinov markazi" }))._id;
  const otherTenant = (await Tenant.create({ name: "Boshqa markaz" }))._id;
  const o = await actor("business_owner", tenant);
  owner = o.cookie;
  ownerId = o.id;
  admin = (await actor("admin", tenant)).cookie;
  const t = await actor("teacher", tenant);
  teacher = t.cookie;
  teacherId = t.id;
  other = (await actor("business_owner", otherTenant)).cookie;
});
afterAll(async () => {
  await mongoose.disconnect();
  await repl?.stop();
});

it("lets the owner manage branches and keeps them inside the center", async () => {
  const chilonzor = await branch("Chilonzor");
  expect(
    (await send("post", "/branches", { name: "  chilonzor " })).body.error.code,
  ).toBe("BRANCH_CONFLICT");
  expect((await send("post", "/branches", { name: "" })).status).toBe(400);
  expect(
    (await send("post", "/branches", { name: "Yunusobod" }, admin)).status,
  ).toBe(403);
  expect((await get("/branches", teacher)).status).toBe(403);

  const list = await get("/branches", admin);
  expect(list.status).toBe(200);
  expect(list.body.branches).toEqual([
    expect.objectContaining({
      id: chilonzor,
      name: "Chilonzor",
      address: "Toshkent",
      phone: "",
      status: "active",
    }),
  ]);
  expect((await get("/branches", other)).body.branches).toEqual([]);
  expect(
    (await send("patch", `/branches/${chilonzor}`, { phone: "+998" }, other))
      .status,
  ).toBe(404);

  const renamed = await send("patch", `/branches/${chilonzor}`, {
    name: "Chilonzor filiali",
    phone: "+998 90 000 00 00",
  });
  expect(renamed.body.branch).toMatchObject({
    name: "Chilonzor filiali",
    phone: "+998 90 000 00 00",
  });
});

it("assigns groups and rooms to branches and filters by them", async () => {
  const a = await branch("Chilonzor");
  const b = await branch("Yunusobod");
  const foreign = (await send("post", "/branches", { name: "Begona" }, other))
    .body.branch.id as string;

  expect(
    (await send("post", "/groups", groupBody({ branchId: foreign }))).status,
  ).toBe(404);
  const g1 = await send("post", "/groups", groupBody({ branchId: a }));
  expect(g1.status).toBe(201);
  expect(g1.body.group.branchId).toBe(a);
  const g2 = (await send("post", "/groups", groupBody({ name: "B guruh" })))
    .body.group;
  expect(g2.branchId).toBeNull();

  const ids = async (query: string) =>
    ((await get(`/groups?${query}`)).body.groups as { id: string }[]).map(
      (g) => g.id,
    );
  expect(await ids(`branchId=${a}`)).toEqual([g1.body.group.id]);
  expect(await ids("branchId=none")).toEqual([g2.id]);
  expect((await get("/groups?branchId=bad")).status).toBe(400);

  const room = await send("post", "/classrooms", {
    name: "1-xona",
    branchId: b,
  });
  expect(room.body.classroom.branchId).toBe(b);
  expect(
    (await get(`/classrooms?branchId=${b}`)).body.classrooms.map(
      (c: { id: string }) => c.id,
    ),
  ).toEqual([room.body.classroom.id]);

  // A lesson cannot use a room from another branch.
  const lesson = {
    groupId: g1.body.group.id,
    teacherId,
    classroomId: room.body.classroom.id,
    dayOfWeek: 1,
    startTime: "10:00",
    endTime: "11:00",
  };
  const mismatch = await send("post", "/schedules", lesson);
  expect(mismatch.status).toBe(409);
  expect(mismatch.body.error.message).toBe(
    "Xona guruh filialidan boshqa filialda joylashgan.",
  );
  await send("patch", `/classrooms/${room.body.classroom.id}`, {
    branchId: a,
  });
  expect((await send("post", "/schedules", lesson)).status).toBe(201);

  // A branch with active groups or rooms cannot be archived.
  const busy = await send("patch", `/branches/${a}`, { status: "archived" });
  expect(busy.status).toBe(409);
  expect(busy.body.error.code).toBe("BRANCH_IN_USE");
  const archived = await send("patch", `/branches/${b}`, {
    status: "archived",
  });
  expect(archived.body.branch.status).toBe("archived");
  expect(
    (await send("patch", `/groups/${g2.id}`, { branchId: b })).status,
  ).toBe(404);
  // Groups can be moved back to "no branch".
  const cleared = await send("patch", `/groups/${g1.body.group.id}`, {
    branchId: null,
  });
  expect(cleared.status).toBe(200);
  expect(cleared.body.group.branchId).toBeNull();
});

it("summarises students, collections and debt per branch", async () => {
  const a = await branch("Chilonzor");
  const b = await branch("Yunusobod");
  const month = currentBillingMonth();
  const makeGroup = (name: string, branchId: string | null) =>
    Group.create({
      tenantId: tenant,
      teacherId,
      branchId,
      name,
      courseName: "Test",
      capacity: 10,
      monthlyFee: 100000,
      startDate: "2026-01-01",
      activeMemberCount: 1,
    });
  const ga = await makeGroup("A guruh", a);
  const ga2 = await makeGroup("A2 guruh", a);
  const gb = await makeGroup("B guruh", b);
  const gn = await makeGroup("Filialsiz guruh", null);
  const student = (firstName: string) =>
    Student.create({
      tenantId: tenant,
      firstName,
      lastName: "Sinov",
      createdBy: new mongoose.Types.ObjectId(),
      enrollmentDate: "2020-01-01",
    });
  const ali = await student("Ali");
  const vali = await student("Vali");
  for (const [g, s] of [
    [ga, ali],
    [ga2, ali],
    [gb, ali],
    [gb, vali],
    [gn, vali],
  ] as const)
    await Membership.create({
      tenantId: tenant,
      groupId: g._id,
      studentId: s._id,
      enrolledAt: "2020-01-01",
    });
  const charge = (g: typeof ga, s: typeof ali, amount: number) =>
    Charge.create({
      tenantId: tenant,
      studentId: s._id,
      groupId: g._id,
      generatedBy: ownerId,
      billingMonth: month,
      originalAmount: amount,
      discountAmount: 0,
      finalAmount: amount,
      dueDate: "2020-02-10",
    });
  const pay = (c: Awaited<ReturnType<typeof charge>>, amount: number) =>
    Payment.create({
      tenantId: tenant,
      studentId: c.studentId,
      chargeId: c._id,
      amount,
      method: "cash",
      paidAt: new Date(),
      recordedBy: ownerId,
      idempotencyKey: randomUUID(),
      fingerprint: "synthetic",
    });
  const ca = await charge(ga, ali, 100000);
  await pay(ca, 60000);
  const cb = await charge(gb, vali, 200000);
  const reversed = await pay(cb, 50000);
  await PaymentReversal.create({
    tenantId: tenant,
    paymentId: reversed._id,
    reason: "Xato",
    recordedBy: ownerId,
  });
  const cn = await charge(gn, vali, 80000);
  await pay(cn, 80000);

  expect((await get("/branches/summary", teacher)).status).toBe(403);
  const summary = await get(`/branches/summary?month=${month}`, admin);
  expect(summary.status).toBe(200);
  expect(summary.body.month).toBe(month);
  expect(summary.body.activeStudentsTotal).toBe(2);
  const byName = Object.fromEntries(
    (summary.body.rows as { name: string }[]).map((r) => [r.name, r]),
  );
  expect(byName.Chilonzor).toMatchObject({
    branchId: a,
    activeGroups: 2,
    activeStudents: 1,
    collectedAmount: 60000,
    outstandingAmount: 40000,
    overdueAmount: 40000,
  });
  expect(byName.Yunusobod).toMatchObject({
    branchId: b,
    activeGroups: 1,
    activeStudents: 2,
    collectedAmount: 0,
    outstandingAmount: 200000,
  });
  expect(byName.Filialsiz).toMatchObject({
    branchId: null,
    activeGroups: 1,
    activeStudents: 1,
    collectedAmount: 80000,
    outstandingAmount: 0,
  });
  expect((await get("/branches/summary", other)).body.rows).toEqual([]);
});
