import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import type { Role } from "@softlans/contracts";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/core/config.js";
import { connectDatabase } from "../src/core/db.js";
import { ensureIndexes, Student, Tenant, User } from "../src/core/models.js";
import { Group, Membership } from "../src/groups/group-models.js";
import { ExamResult } from "../src/exams/exam-models.js";
import { createSession } from "../src/auth/security.js";
import { addDays, localDate } from "../src/schedules/schedule-time.js";

const origin = "http://localhost:5173";
const config = parseConfig({
  NODE_ENV: "test",
  APP_ORIGIN: origin,
  MONGODB_URI: "mongodb://localhost:27017/test",
  JWT_SECRET: randomBytes(48).toString("hex"),
});
const app = createApp(config);
let repl: MongoMemoryReplSet;
let tenant: mongoose.Types.ObjectId, foreignTenant: mongoose.Types.ObjectId;
let owner: string,
  teacher: string,
  otherTeacher: string,
  foreign: string,
  alice: string,
  bob: string,
  outsider: string;
let teacherId: mongoose.Types.ObjectId;
let aliceId: mongoose.Types.ObjectId,
  bobId: mongoose.Types.ObjectId,
  outsiderId: mongoose.Types.ObjectId;
let group: InstanceType<typeof Group>, otherGroup: InstanceType<typeof Group>;

const send = (
  method: "post" | "patch" | "put",
  path: string,
  body: object,
  cookie: string,
) => {
  const agent = request(app);
  const req =
    method === "post"
      ? agent.post(path)
      : method === "patch"
        ? agent.patch(path)
        : agent.put(path);
  return req.set("Cookie", cookie).set("Origin", origin).send(body);
};
const get = (path: string, cookie: string) =>
  request(app).get(path).set("Cookie", cookie);

async function actor(
  role: Role,
  tenantId: mongoose.Types.ObjectId,
  studentId?: mongoose.Types.ObjectId,
) {
  const user = await User.create({
    role,
    tenantId,
    ...(studentId ? { studentId } : {}),
    name: "Sun’iy hisob",
    email: `${new mongoose.Types.ObjectId()}@synthetic.test`,
    passwordHash: "x",
  });
  return {
    user,
    cookie: `softlans_session=${await createSession(user, config)}`,
  };
}
async function makeStudent(firstName: string) {
  return Student.create({
    tenantId: tenant,
    firstName,
    lastName: "Sinov",
    createdBy: new mongoose.Types.ObjectId(),
    enrollmentDate: "2020-01-01",
  });
}
async function makeGroup(teacher: mongoose.Types.ObjectId, name: string) {
  return Group.create({
    tenantId: tenant,
    teacherId: teacher,
    name,
    courseName: "Ingliz tili",
    capacity: 20,
    monthlyFee: 300000,
    status: "active",
    startDate: "2020-01-01",
    activeMemberCount: 2,
  });
}
async function exam(extra: object = {}, cookie = teacher) {
  const res = await send(
    "post",
    "/api/exams",
    {
      groupId: group.id,
      title: "Oraliq nazorat",
      examDate: addDays(localDate(), 3),
      startTime: "10:00",
      durationMinutes: 90,
      sections: [
        { name: "Listening", maxScore: 40 },
        { name: "Reading", maxScore: 60 },
      ],
      passPercent: 60,
      ...extra,
    },
    cookie,
  );
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.exam as { id: string; [key: string]: unknown };
}
const results = (id: string, rows: object[], cookie = teacher) =>
  send("put", `/api/exams/${id}/results`, { results: rows }, cookie);

beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: "7.0.24" },
  });
  await connectDatabase(repl.getUri("softlans_exams_test"));
  await ensureIndexes();
});
beforeEach(async () => {
  await Promise.all(
    Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})),
  );
  tenant = (await Tenant.create({ name: "Sinov markazi" }))._id;
  foreignTenant = (await Tenant.create({ name: "Boshqa markaz" }))._id;
  owner = (await actor("business_owner", tenant)).cookie;
  const t = await actor("teacher", tenant);
  teacher = t.cookie;
  teacherId = t.user._id;
  const t2 = await actor("teacher", tenant);
  otherTeacher = t2.cookie;
  foreign = (await actor("business_owner", foreignTenant)).cookie;
  group = await makeGroup(teacherId, "A1 guruh");
  otherGroup = await makeGroup(t2.user._id, "B2 guruh");
  aliceId = (await makeStudent("Alisa"))._id;
  bobId = (await makeStudent("Bobur"))._id;
  outsiderId = (await makeStudent("Begona"))._id;
  for (const studentId of [aliceId, bobId])
    await Membership.create({
      tenantId: tenant,
      groupId: group._id,
      studentId,
      enrolledAt: "2020-01-01",
    });
  await Membership.create({
    tenantId: tenant,
    groupId: otherGroup._id,
    studentId: outsiderId,
    enrolledAt: "2020-01-01",
  });
  alice = (await actor("student", tenant, aliceId)).cookie;
  bob = (await actor("student", tenant, bobId)).cookie;
  outsider = (await actor("student", tenant, outsiderId)).cookie;
});
afterAll(async () => {
  await mongoose.disconnect();
  await repl?.stop();
});

it("scopes exams to the teacher's own groups and the center", async () => {
  const created = await exam();
  expect(created).toMatchObject({
    groupName: "A1 guruh",
    status: "scheduled",
    maxTotal: 100,
    rosterCount: 2,
    resultCount: 0,
    publishedAt: null,
  });
  expect((await get(`/api/exams/${created.id}`, otherTeacher)).status).toBe(
    404,
  );
  expect((await get(`/api/exams/${created.id}`, foreign)).status).toBe(404);
  expect((await get("/api/exams", alice)).status).toBe(403);
  expect((await get("/api/exams", otherTeacher)).body.total).toBe(0);
  expect((await get("/api/exams", owner)).body.total).toBe(1);
  expect(
    (
      await send(
        "post",
        "/api/exams",
        {
          groupId: group.id,
          title: "x",
          examDate: localDate(),
          sections: [{ name: "Test", maxScore: 10 }],
        },
        otherTeacher,
      )
    ).status,
  ).toBe(404);
  // Unknown fields and bad sections are rejected.
  expect(
    (
      await send(
        "patch",
        `/api/exams/${created.id}`,
        { tenantId: String(foreignTenant) },
        teacher,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await send(
        "post",
        "/api/exams",
        {
          groupId: group.id,
          title: "x",
          examDate: localDate(),
          sections: [],
        },
        teacher,
      )
    ).status,
  ).toBe(400);
});

it("records section scores, hides results until published and computes stats", async () => {
  const e = await exam();
  expect(
    (await results(e.id, [{ studentId: String(aliceId), scores: [41, 0] }]))
      .body.error.code,
  ).toBe("SCORE_ABOVE_MAX");
  expect(
    (await results(e.id, [{ studentId: String(aliceId), scores: [10] }])).body
      .error.code,
  ).toBe("SECTIONS_MISMATCH");
  expect(
    (await results(e.id, [{ studentId: String(outsiderId), scores: [1, 1] }]))
      .body.error.code,
  ).toBe("STUDENT_NOT_IN_GROUP");
  const saved = await results(e.id, [
    { studentId: String(aliceId), scores: [36, 48], comment: "Yaxshi" },
    { studentId: String(bobId), scores: [5, 7], absent: true },
  ]);
  expect(saved.status, JSON.stringify(saved.body)).toBe(204);
  const detail = await get(`/api/exams/${e.id}`, teacher);
  expect(
    detail.body.students.map(
      (s: {
        name: string;
        scores: unknown[];
        total: number | null;
        percent: number | null;
        passed: boolean | null;
        absent: boolean;
      }) => [s.name, s.scores, s.total, s.percent, s.passed, s.absent],
    ),
  ).toEqual([
    ["Alisa Sinov", [36, 48], 84, 84, true, false],
    // Absent students have their scores cleared and fail.
    ["Bobur Sinov", [null, null], null, null, false, true],
  ]);
  expect(detail.body.stats).toEqual({
    entered: 1,
    absent: 1,
    passed: 1,
    averagePercent: 84,
    highestPercent: 84,
  });

  // The exam is visible to group members, but results stay hidden until published.
  const before = await get("/api/student/exams", alice);
  expect(before.body.exams[0]).toMatchObject({ id: e.id, result: null });
  expect((await get("/api/student/exams", outsider)).body.total).toBe(0);
  const published = await send(
    "patch",
    `/api/exams/${e.id}`,
    { status: "published" },
    teacher,
  );
  expect(published.body.exam.publishedAt).not.toBeNull();
  const mine = await get("/api/student/exams", alice);
  expect(mine.body.exams[0].result).toMatchObject({
    scores: [36, 48],
    total: 84,
    percent: 84,
    passed: true,
    comment: "Yaxshi",
  });
  expect(JSON.stringify(mine.body)).not.toContain("Bobur");
  expect(
    (await get("/api/student/exams", bob)).body.exams[0].result,
  ).toMatchObject({ absent: true, passed: false });

  // Sections are locked once results exist, and maxima cannot drop below scores.
  expect(
    (
      await send(
        "patch",
        `/api/exams/${e.id}`,
        { sections: [{ name: "Umumiy", maxScore: 100 }] },
        teacher,
      )
    ).body.error.code,
  ).toBe("RESULTS_EXIST");
  expect(
    (
      await send(
        "patch",
        `/api/exams/${e.id}`,
        {
          sections: [
            { name: "Listening", maxScore: 30 },
            { name: "Reading", maxScore: 60 },
          ],
        },
        teacher,
      )
    ).body.error.code,
  ).toBe("SCORE_ABOVE_MAX");

  // Partial scores have no percentage; an emptied row removes the result.
  await results(e.id, [{ studentId: String(aliceId), scores: [30, null] }]);
  const partial = await get(`/api/exams/${e.id}`, teacher);
  expect(partial.body.students[0]).toMatchObject({
    total: 30,
    percent: null,
    passed: null,
  });
  await results(e.id, [{ studentId: String(aliceId), scores: [null, null] }]);
  expect(await ExamResult.countDocuments()).toBe(1);

  // Archived exams leave the student list and cannot be changed.
  await send("patch", `/api/exams/${e.id}`, { status: "archived" }, owner);
  expect((await get("/api/student/exams", alice)).body.total).toBe(0);
  expect(
    (await results(e.id, [{ studentId: String(aliceId), scores: [1, 1] }])).body
      .error.code,
  ).toBe("EXAM_ARCHIVED");
  expect((await get("/api/exams", owner)).body.total).toBe(0);
  expect((await get("/api/exams?status=archived", owner)).body.total).toBe(1);
});
