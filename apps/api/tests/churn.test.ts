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
import { Charge } from "../src/billing/billing-models.js";
import {
  AttendanceRecord,
  LessonSession,
} from "../src/attendance/attendance-models.js";
import { Branch } from "../src/branches/branch-models.js";
import { createSession } from "../src/auth/security.js";
import {
  currentBillingMonth,
  monthBounds,
} from "../src/billing/billing-validation.js";
import { monthsEnding } from "../src/churn/churn.js";

const origin = "http://localhost:5173";
const config = parseConfig({
  NODE_ENV: "test",
  APP_ORIGIN: origin,
  JWT_SECRET: randomBytes(48).toString("hex"),
  MONGODB_URI: "mongodb://localhost/test",
});
const app = createApp(config);
const DAY = 86_400_000;
let repl: MongoMemoryReplSet, tenant: mongoose.Types.ObjectId;
let owner: string, ownerId: mongoose.Types.ObjectId;

async function actor(
  role: "business_owner" | "admin" | "teacher",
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
const patch = (path: string, body: object, cookie = owner) =>
  request(app)
    .patch(`/api${path}`)
    .set("Cookie", cookie)
    .set("Origin", origin)
    .send(body);
const twoYearsAgo = () => new Date(Date.now() - 730 * DAY);
async function student(firstName: string, extra: Record<string, unknown> = {}) {
  return (
    await Student.create({
      tenantId: tenant,
      firstName,
      lastName: "Oquvchi",
      createdBy: ownerId,
      enrollmentDate: twoYearsAgo(),
      ...extra,
    })
  )._id;
}
const localDate = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(d);

beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: "7.0.24" },
  });
  await connectDatabase(repl.getUri("softlans_churn_test"));
  await ensureIndexes();
});
afterAll(async () => {
  await mongoose.disconnect();
  await repl?.stop();
});
beforeEach(async () => {
  await Promise.all(
    [
      Student,
      User,
      Tenant,
      Group,
      Membership,
      Charge,
      LessonSession,
      AttendanceRecord,
      Branch,
    ].map((m) => (m as mongoose.Model<unknown>).deleteMany({})),
  );
  tenant = (await Tenant.create({ name: "Sinov" }))._id;
  const o = await actor("business_owner");
  owner = o.cookie;
  ownerId = o.id;
});

describe("leave reasons", () => {
  it("records why a student left when archiving", async () => {
    const id = await student("Ali");
    expect(
      (
        await patch(`/students/${id}/status`, {
          status: "paused",
          leaveReason: "price",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await patch(`/students/${id}/status`, {
          status: "archived",
          leaveReason: "unknown",
        })
      ).status,
    ).toBe(400);
    const archived = await patch(`/students/${id}/status`, {
      status: "archived",
      leaveReason: "price",
      leaveNote: "Narx qimmat",
    });
    expect(archived.status).toBe(200);
    expect(archived.body.student).toMatchObject({
      status: "archived",
      leaveReason: "price",
      leaveNote: "Narx qimmat",
    });
    const back = await patch(`/students/${id}/status`, { status: "active" });
    expect(back.body.student).toMatchObject({
      leaveReason: null,
      leaveNote: "",
    });
    // Archiving again without a reason does not keep the old one.
    const again = await patch(`/students/${id}/status`, {
      status: "archived",
    });
    expect(again.body.student.leaveReason).toBeNull();
  });
});

describe("churn summary", () => {
  it("counts students on the books, joiners and leavers per month", async () => {
    const months = monthsEnding(currentBillingMonth(), 6);
    const previous = monthBounds(months[4]!),
      current = monthBounds(months[5]!);
    const inPrevious = new Date(previous.start.getTime() + 2 * DAY);
    const inCurrent = new Date(current.start.getTime() + 3600_000);
    await student("Doimiy");
    await student("Narx", {
      status: "archived",
      archivedAt: inPrevious,
      leaveReason: "price",
      leaveNote: "Qimmat",
    });
    await student("Yangi", { enrollmentDate: inCurrent });
    await student("Sababsiz", { status: "archived", archivedAt: inCurrent });
    await student("Eski", {
      status: "archived",
      archivedAt: new Date(Date.now() - 400 * DAY),
    });

    expect((await get("/churn/summary?months=13")).status).toBe(400);
    const res = await get("/churn/summary");
    expect(res.status).toBe(200);
    expect(res.body.months).toHaveLength(6);
    expect(res.body.months[4]).toEqual({
      month: months[4],
      activeAtStart: 3,
      joined: 0,
      left: 1,
      churnRate: 33.3,
    });
    expect(res.body.months[5]).toEqual({
      month: months[5],
      activeAtStart: 2,
      joined: 1,
      left: 1,
      churnRate: 50,
    });
    expect(res.body.reasons).toEqual(
      expect.arrayContaining([
        { reason: "price", count: 1 },
        { reason: "unknown", count: 1 },
      ]),
    );
    expect(res.body.reasons).toHaveLength(2);
    expect(res.body.averageTenureMonths).toBeGreaterThan(20);
    expect(res.body.recent.map((r: { name: string }) => r.name)).toEqual([
      "Sababsiz Oquvchi",
      "Narx Oquvchi",
    ]);
    expect(res.body.recent[1]).toMatchObject({
      reason: "price",
      note: "Qimmat",
    });
  });

  it("is for the owner and admins only", async () => {
    const admin = (await actor("admin")).cookie;
    const teacher = (await actor("teacher")).cookie;
    expect((await get("/churn/summary", admin)).status).toBe(200);
    expect((await get("/churn/summary", teacher)).status).toBe(403);
    expect((await get("/churn/at-risk", teacher)).status).toBe(403);
  });
});

describe("students at risk", () => {
  it("flags absences, overdue debt, missing groups and pauses", async () => {
    const g = await Group.create({
      tenantId: tenant,
      name: "Ingliz",
      courseName: "Fan",
      teacherId: ownerId,
      capacity: 10,
      monthlyFee: 1000,
      startDate: "2025-01-01",
    });
    const absent = await student("Kelmaydi");
    const debtor = await student("Qarzdor");
    const fine = await student("Yaxshi");
    const loose = await student("Guruhsiz");
    const paused = await student("Toxtagan", { status: "paused" });
    for (const s of [absent, debtor, fine])
      await Membership.create({
        tenantId: tenant,
        groupId: g._id,
        studentId: s,
      });
    for (let i = 1; i <= 4; i++) {
      const session = await LessonSession.create({
        tenantId: tenant,
        groupId: g._id,
        scheduleId: new mongoose.Types.ObjectId(),
        teacherId: ownerId,
        lessonDate: localDate(new Date(Date.now() - i * 3 * DAY)),
        startTime: "10:00",
        endTime: "11:00",
        groupName: "Ingliz",
        roster: [absent, debtor, fine],
        status: "completed",
      });
      for (const [s, status] of [
        [absent, i === 4 ? "present" : "absent"],
        [debtor, "present"],
        [fine, "present"],
      ] as const)
        await AttendanceRecord.create({
          tenantId: tenant,
          sessionId: session._id,
          studentId: s,
          status,
          markedBy: ownerId,
          markedAt: new Date(),
        });
    }
    await Charge.create({
      tenantId: tenant,
      studentId: debtor,
      groupId: g._id,
      generatedBy: ownerId,
      billingMonth: "2025-01",
      originalAmount: 1000,
      finalAmount: 1000,
      paidAmount: 400,
      dueDate: new Date(Date.now() - 10 * DAY),
    });
    // A paid or future charge is not a risk.
    await Charge.create({
      tenantId: tenant,
      studentId: fine,
      groupId: g._id,
      generatedBy: ownerId,
      billingMonth: "2025-01",
      originalAmount: 1000,
      finalAmount: 1000,
      dueDate: new Date(Date.now() + 5 * DAY),
    });

    const res = await get("/churn/at-risk");
    expect(res.status).toBe(200);
    const rows = res.body.students as {
      studentId: string;
      level: string;
      signals: string[];
      attendanceRate: number | null;
      absences: number;
      overdueAmount: number;
      overdueDays: number;
    }[];
    const row = (id: mongoose.Types.ObjectId) =>
      rows.find((r) => r.studentId === id.toString());
    expect(row(fine)).toBeUndefined();
    expect(row(absent)).toMatchObject({
      level: "high",
      signals: ["low_attendance", "absent_streak"],
      attendanceRate: 25,
      absences: 3,
    });
    expect(row(debtor)).toMatchObject({
      level: "medium",
      signals: ["overdue_debt"],
      overdueAmount: 600,
      overdueDays: 10,
    });
    expect(row(loose)).toMatchObject({ signals: ["no_group"] });
    expect(row(paused)).toMatchObject({ signals: ["paused"] });
    expect(rows[0]!.studentId).toBe(absent.toString());
  });

  it("limits a branch manager to their students", async () => {
    const branch = await Branch.create({
      tenantId: tenant,
      name: "Chilonzor",
      nameKey: "chilonzor",
    });
    const manager = (await actor("admin", { branchId: branch._id })).cookie;
    const mine = await student("Mening", { branchId: branch._id });
    await student("Begona");
    const res = await get("/churn/at-risk", manager);
    expect(
      res.body.students.map((r: { studentId: string }) => r.studentId),
    ).toEqual([mine.toString()]);
    expect((await get("/churn/at-risk")).body.students).toHaveLength(2);
  });
});
