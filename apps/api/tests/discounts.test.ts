import { beforeAll, afterAll, beforeEach, describe, it, expect } from "vitest";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/core/config.js";
import { connectDatabase } from "../src/core/db.js";
import { ensureIndexes, Student, Tenant, User } from "../src/core/models.js";
import { Group, Membership } from "../src/groups/group-models.js";
import { Charge, ChargeAdjustment } from "../src/billing/billing-models.js";
import { TuitionRun } from "../src/billing/tuition-run-model.js";
import { Schedule } from "../src/schedules/schedule-models.js";
import { Branch } from "../src/branches/branch-models.js";
import { createSession } from "../src/auth/security.js";
import {
  DiscountRule,
  StudentDiscount,
} from "../src/discounts/discount-models.js";

const origin = "http://localhost:5173";
const config = parseConfig({
  NODE_ENV: "test",
  APP_ORIGIN: origin,
  JWT_SECRET: randomBytes(48).toString("hex"),
  MONGODB_URI: "mongodb://localhost/test",
});
const app = createApp(config);
let repl: MongoMemoryReplSet, tenant: mongoose.Types.ObjectId;
let owner: string, admin: string, ownerId: mongoose.Types.ObjectId;

async function actor(
  role: "business_owner" | "admin",
  extra: Record<string, unknown> = {},
) {
  const u = await User.create({
    role,
    tenantId: tenant,
    name: "Sinov",
    email: `${new mongoose.Types.ObjectId()}@example.test`,
    passwordHash: "unused",
    ...extra,
  });
  return {
    id: u._id,
    cookie: `softlans_session=${await createSession(u, config)}`,
  };
}
const get = (path: string, cookie = owner) =>
  request(app).get(`/api${path}`).set("Cookie", cookie);
const send = (
  method: "post" | "patch",
  path: string,
  body: object,
  cookie = owner,
) =>
  (method === "post"
    ? request(app).post(`/api${path}`)
    : request(app).patch(`/api${path}`)
  )
    .set("Cookie", cookie)
    .set("Origin", origin)
    .send(body);
const generate = (month = "2025-02") =>
  send("post", "/billing/charges/generate", { month, confirmed: true });

async function student(firstName: string, extra: Record<string, unknown> = {}) {
  return (
    await Student.create({
      tenantId: tenant,
      firstName,
      lastName: "Oquvchi",
      createdBy: ownerId,
      enrollmentDate: "2025-01-01",
      ...extra,
    })
  )._id;
}
async function group(name: string, monthlyFee: number) {
  const g = await Group.create({
    tenantId: tenant,
    name,
    courseName: "Fan",
    teacherId: ownerId,
    capacity: 10,
    monthlyFee,
    startDate: "2025-01-01",
  });
  await Schedule.create({
    tenantId: tenant,
    groupId: g._id,
    teacherId: ownerId,
    classroomId: new mongoose.Types.ObjectId(),
    dayOfWeek: 1,
    startTime: "10:00",
    endTime: "11:00",
  });
  return g._id;
}
const enroll = (
  studentId: mongoose.Types.ObjectId,
  groupId: mongoose.Types.ObjectId,
  enrolledAt = "2025-01-01",
) => Membership.create({ tenantId: tenant, groupId, studentId, enrolledAt });
async function rule(body: Record<string, unknown>) {
  const r = await send("post", "/discounts/rules", {
    startMonth: "2025-01",
    ...body,
  });
  expect(r.status).toBe(201);
  return r.body.rule.id as string;
}

beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: "7.0.24" },
  });
  await connectDatabase(repl.getUri("softlans_discounts_test"));
  await ensureIndexes();
});
afterAll(async () => {
  await mongoose.disconnect();
  await repl?.stop();
});
beforeEach(async () => {
  await Promise.all(
    [
      TuitionRun,
      Schedule,
      Charge,
      ChargeAdjustment,
      Membership,
      Group,
      Student,
      User,
      Tenant,
      Branch,
      DiscountRule,
      StudentDiscount,
    ].map((m) => (m as mongoose.Model<unknown>).deleteMany({})),
  );
  tenant = (await Tenant.create({ name: "Sinov" }))._id;
  const o = await actor("business_owner");
  owner = o.cookie;
  ownerId = o.id;
  admin = (await actor("admin")).cookie;
});

describe("discount rules", () => {
  it("validates rules and keeps writes with the owner", async () => {
    expect(
      (
        await send("post", "/discounts/rules", {
          name: "Katta",
          kind: "percent",
          value: 120,
          trigger: "manual",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send("post", "/discounts/rules", {
          name: "Oyna",
          kind: "fixed",
          value: 100,
          trigger: "manual",
          startMonth: "2025-05",
          endMonth: "2025-04",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send(
          "post",
          "/discounts/rules",
          { name: "Admin", kind: "fixed", value: 100, trigger: "manual" },
          admin,
        )
      ).status,
    ).toBe(403);
    const id = await rule({
      name: "Aka-uka",
      kind: "percent",
      value: 10,
      trigger: "sibling",
    });
    const list = await get("/discounts/rules", admin);
    expect(list.status).toBe(200);
    expect(list.body.rules).toEqual([
      expect.objectContaining({
        id,
        name: "Aka-uka",
        kind: "percent",
        value: 10,
        trigger: "sibling",
        assignedCount: 0,
      }),
    ]);
    expect(
      (await send("patch", `/discounts/rules/${id}`, { value: 150 })).status,
    ).toBe(400);
    expect(
      (await send("patch", `/discounts/rules/${id}`, { kind: "fixed" })).status,
    ).toBe(400);
    const archived = await send("patch", `/discounts/rules/${id}`, {
      status: "archived",
    });
    expect(archived.body.rule.status).toBe("archived");
    expect((await get("/discounts/rules")).body.rules).toEqual([]);
    expect(
      (await get("/discounts/rules?status=archived")).body.rules,
    ).toHaveLength(1);
  });

  it("assigns manual discounts once and refuses automatic rules", async () => {
    const s = await student("Ali");
    const manual = await rule({
      name: "Ijtimoiy",
      kind: "fixed",
      value: 200,
      trigger: "manual",
    });
    const auto = await rule({
      name: "Ikkinchi guruh",
      kind: "percent",
      value: 20,
      trigger: "multi_group",
    });
    const body = { studentId: s.toString(), ruleId: manual, note: "Ariza" };
    expect(
      (await send("post", "/discounts/assignments", body, admin)).status,
    ).toBe(403);
    const created = await send("post", "/discounts/assignments", body);
    expect(created.status).toBe(201);
    expect(created.body.assignment).toMatchObject({
      studentName: "Ali Oquvchi",
      ruleName: "Ijtimoiy",
      status: "active",
    });
    expect(
      (await send("post", "/discounts/assignments", body)).body.error.code,
    ).toBe("DISCOUNT_ASSIGNED");
    expect(
      (
        await send("post", "/discounts/assignments", {
          studentId: s.toString(),
          ruleId: auto,
        })
      ).body.error.code,
    ).toBe("AUTOMATIC_DISCOUNT");
    expect(
      (await get(`/discounts/assignments?studentId=${s}`, admin)).body
        .assignments,
    ).toHaveLength(1);
    const ended = await send(
      "patch",
      `/discounts/assignments/${created.body.assignment.id}`,
      { status: "ended" },
    );
    expect(ended.body.assignment.status).toBe("ended");
    expect(
      (await get(`/discounts/assignments?studentId=${s}`)).body.assignments,
    ).toEqual([]);
  });
});

describe("discounts on generated charges", () => {
  it("applies the largest matching discount without stacking", async () => {
    const g = await group("Ingliz", 1000);
    const s = await student("Vali");
    await enroll(s, g);
    const manual = await rule({
      name: "Ijtimoiy",
      kind: "percent",
      value: 15,
      trigger: "manual",
    });
    await rule({
      name: "Doimiy",
      kind: "fixed",
      value: 100,
      trigger: "manual",
    });
    expect(
      (
        await send("post", "/discounts/assignments", {
          studentId: s.toString(),
          ruleId: manual,
          startMonth: "2025-01",
        })
      ).status,
    ).toBe(201);
    expect((await generate()).status).toBe(200);
    const [c] = (await get("/billing/charges")).body.charges;
    expect(c).toMatchObject({
      originalAmount: 1000,
      discountAmount: 150,
      finalAmount: 850,
      discountLabel: "Ijtimoiy",
    });
    expect(
      (await get("/discounts/rules")).body.rules.find(
        (r: { id: string }) => r.id === manual,
      ),
    ).toMatchObject({ assignedCount: 1 });
  });

  it("discounts later siblings and the cheaper of several groups", async () => {
    const english = await group("Ingliz", 2000);
    const maths = await group("Matematika", 1000);
    const elder = await student("Katta", { parentPhone: "+998901112233" });
    const younger = await student("Kichik", {
      parentPhone: "+998901112233",
      enrollmentDate: "2025-01-05",
    });
    await enroll(elder, english);
    await enroll(elder, maths);
    await enroll(younger, english);
    await rule({
      name: "Aka-uka",
      kind: "percent",
      value: 10,
      trigger: "sibling",
    });
    await rule({
      name: "Ikkinchi guruh",
      kind: "fixed",
      value: 300,
      trigger: "multi_group",
    });
    expect((await generate()).status).toBe(200);
    const charges = (await get("/billing/charges")).body.charges as {
      studentId: string;
      groupId: string;
      discountAmount: number;
      discountLabel: string;
      finalAmount: number;
    }[];
    const find = (s: mongoose.Types.ObjectId, g: mongoose.Types.ObjectId) =>
      charges.find(
        (c) => c.studentId === s.toString() && c.groupId === g.toString(),
      );
    expect(find(elder, english)).toMatchObject({
      discountAmount: 0,
      discountLabel: "",
      finalAmount: 2000,
    });
    expect(find(elder, maths)).toMatchObject({
      discountAmount: 300,
      discountLabel: "Ikkinchi guruh",
      finalAmount: 700,
    });
    expect(find(younger, english)).toMatchObject({
      discountAmount: 200,
      discountLabel: "Aka-uka",
      finalAmount: 1800,
    });
  });

  it("shows the discount in the enrollment preview and resets the label on manual edits", async () => {
    const g = await group("Ingliz", 1000);
    const s = await student("Ali");
    const manual = await rule({
      name: "Ijtimoiy",
      kind: "fixed",
      value: 250,
      trigger: "manual",
    });
    await send("post", "/discounts/assignments", {
      studentId: s.toString(),
      ruleId: manual,
      startMonth: "2020-01",
    });
    const preview = await get(`/groups/${g}/billing-preview?studentId=${s}`);
    expect(preview.status).toBe(200);
    // The preview prices the rest of the current month, which can be empty.
    if (preview.body.calculation.calculatedAmount > 0)
      expect(preview.body.discount).toMatchObject({
        label: "Ijtimoiy",
        finalAmount:
          preview.body.calculation.calculatedAmount -
          preview.body.discount.amount,
      });

    await enroll(s, g);
    await generate();
    const [c] = (await get("/billing/charges")).body.charges;
    expect(c.discountLabel).toBe("Ijtimoiy");
    const edited = await send("patch", `/billing/charges/${c.id}`, {
      originalAmount: 1000,
      discountAmount: 400,
      reason: "Direktor qarori",
    });
    expect(edited.status).toBe(200);
    expect(edited.body.charge).toMatchObject({
      discountAmount: 400,
      discountLabel: "Qo‘lda o‘zgartirilgan",
    });
    expect((await Charge.findById(c.id))!.discountRuleId).toBeNull();
  });

  it("limits a branch manager to their students' assignments", async () => {
    const branch = await Branch.create({
      tenantId: tenant,
      name: "Chilonzor",
      nameKey: "chilonzor",
    });
    const manager = (await actor("admin", { branchId: branch._id })).cookie;
    const mine = await student("Mening", { branchId: branch._id });
    const theirs = await student("Begona");
    const manual = await rule({
      name: "Ijtimoiy",
      kind: "fixed",
      value: 100,
      trigger: "manual",
    });
    for (const s of [mine, theirs])
      await send("post", "/discounts/assignments", {
        studentId: s.toString(),
        ruleId: manual,
      });
    const list = await get("/discounts/assignments", manager);
    expect(list.status).toBe(200);
    expect(
      list.body.assignments.map((a: { studentId: string }) => a.studentId),
    ).toEqual([mine.toString()]);
    expect((await get("/discounts/assignments")).body.assignments).toHaveLength(
      2,
    );
  });
});
