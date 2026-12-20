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
import { HomeworkSubmission } from "../src/homework/homework-models.js";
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
async function homework(extra: object = {}, cookie = teacher) {
  const res = await send(
    "post",
    "/api/homework",
    {
      groupId: group.id,
      title: "Present Simple mashqlari",
      description: "Darslikning 12-sahifasi",
      dueDate: addDays(localDate(), 2),
      maxScore: 10,
      ...extra,
    },
    cookie,
  );
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.homework as { id: string; [key: string]: unknown };
}

beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: "7.0.24" },
  });
  await connectDatabase(repl.getUri("softlans_homework_test"));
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

it("lets teachers manage homework only in their own groups", async () => {
  const groups = await get("/api/homework/groups", teacher);
  expect(groups.body.groups.map((g: { name: string }) => g.name)).toEqual([
    "A1 guruh",
  ]);
  expect((await get("/api/homework/groups", owner)).body.groups).toHaveLength(
    2,
  );
  const created = await homework();
  expect(created).toMatchObject({
    groupName: "A1 guruh",
    maxScore: 10,
    status: "active",
    rosterCount: 2,
    submittedCount: 0,
    gradedCount: 0,
  });
  // Another teacher, a foreign center and students cannot see or change it.
  expect((await get(`/api/homework/${created.id}`, otherTeacher)).status).toBe(
    404,
  );
  expect((await get(`/api/homework/${created.id}`, foreign)).status).toBe(404);
  expect((await get("/api/homework", alice)).status).toBe(403);
  expect(
    (
      await send(
        "post",
        "/api/homework",
        {
          groupId: group.id,
          title: "x",
          dueDate: localDate(),
          maxScore: 5,
        },
        otherTeacher,
      )
    ).status,
  ).toBe(404);
  expect(
    (await get(`/api/homework?groupId=${group.id}`, otherTeacher)).status,
  ).toBe(404);
  expect((await get("/api/homework", otherTeacher)).body.total).toBe(0);
  expect((await get("/api/homework", owner)).body.total).toBe(1);
  // Unknown fields are rejected instead of being stored.
  expect(
    (
      await send(
        "patch",
        `/api/homework/${created.id}`,
        { tenantId: String(foreignTenant) },
        teacher,
      )
    ).status,
  ).toBe(400);
  const archived = await send(
    "patch",
    `/api/homework/${created.id}`,
    { status: "archived" },
    owner,
  );
  expect(archived.body.homework.status).toBe("archived");
  expect((await get("/api/homework", owner)).body.total).toBe(0);
  expect((await get("/api/homework?status=archived", owner)).body.total).toBe(
    1,
  );
});

it("collects student answers and keeps graded work locked", async () => {
  const hw = await homework();
  // Only members of the group see and answer it.
  expect((await get("/api/student/homework", outsider)).body.total).toBe(0);
  expect(
    (
      await send(
        "put",
        `/api/student/homework/${hw.id}/submission`,
        { answer: "Javob" },
        outsider,
      )
    ).status,
  ).toBe(404);
  const list = await get("/api/student/homework", alice);
  expect(list.body.homework[0]).toMatchObject({
    id: hw.id,
    groupName: "A1 guruh",
    answer: "",
    submittedAt: null,
    score: null,
  });
  const answered = await send(
    "put",
    `/api/student/homework/${hw.id}/submission`,
    { answer: "  I go to school.  " },
    alice,
  );
  expect(answered.status, JSON.stringify(answered.body)).toBe(200);
  expect(answered.body.submission).toMatchObject({
    answer: "I go to school.",
    late: false,
  });
  // Resubmitting before grading replaces the answer.
  await send(
    "put",
    `/api/student/homework/${hw.id}/submission`,
    { answer: "I go to school every day." },
    alice,
  );
  expect(await HomeworkSubmission.countDocuments()).toBe(1);

  const detail = await get(`/api/homework/${hw.id}`, teacher);
  expect(detail.body.homework.submittedCount).toBe(1);
  expect(
    detail.body.students.map((s: { name: string; answer: string }) => [
      s.name,
      s.answer,
    ]),
  ).toEqual([
    ["Alisa Sinov", "I go to school every day."],
    ["Bobur Sinov", ""],
  ]);

  expect(
    (
      await send(
        "put",
        `/api/homework/${hw.id}/grades`,
        { grades: [{ studentId: String(aliceId), score: 11, feedback: "" }] },
        teacher,
      )
    ).body.error.code,
  ).toBe("SCORE_ABOVE_MAX");
  expect(
    (
      await send(
        "put",
        `/api/homework/${hw.id}/grades`,
        {
          grades: [{ studentId: String(outsiderId), score: 5, feedback: "" }],
        },
        teacher,
      )
    ).body.error.code,
  ).toBe("STUDENT_NOT_IN_GROUP");
  const graded = await send(
    "put",
    `/api/homework/${hw.id}/grades`,
    {
      grades: [
        { studentId: String(aliceId), score: 9, feedback: "Juda yaxshi" },
        // Paper homework can be graded without an online answer.
        { studentId: String(bobId), score: 6, feedback: "" },
      ],
    },
    teacher,
  );
  expect(graded.status, JSON.stringify(graded.body)).toBe(204);
  expect(
    (
      await send(
        "put",
        `/api/student/homework/${hw.id}/submission`,
        { answer: "Late change" },
        alice,
      )
    ).body.error.code,
  ).toBe("ALREADY_GRADED");

  const mine = await get("/api/student/homework", alice);
  expect(mine.body.homework[0]).toMatchObject({
    score: 9,
    feedback: "Juda yaxshi",
    answer: "I go to school every day.",
  });
  expect(mine.body.averagePercent).toBe(90);
  // Students never see each other's work.
  expect(JSON.stringify(mine.body)).not.toContain("Bobur");
  expect((await get("/api/student/homework", bob)).body.homework[0].score).toBe(
    6,
  );

  // Lowering the maximum below a given score is refused.
  expect(
    (await send("patch", `/api/homework/${hw.id}`, { maxScore: 8 }, teacher))
      .body.error.code,
  ).toBe("SCORE_ABOVE_MAX");
  // Clearing a grade reopens the answer for the student.
  await send(
    "put",
    `/api/homework/${hw.id}/grades`,
    { grades: [{ studentId: String(aliceId), score: null, feedback: "" }] },
    teacher,
  );
  expect(
    (
      await send(
        "put",
        `/api/student/homework/${hw.id}/submission`,
        { answer: "Corrected" },
        alice,
      )
    ).status,
  ).toBe(200);
});

it("marks late answers and builds the gradebook with averages", async () => {
  const past = await homework({ dueDate: addDays(localDate(), -3) });
  const late = await send(
    "put",
    `/api/student/homework/${past.id}/submission`,
    { answer: "Kechikdim" },
    alice,
  );
  expect(late.body.submission.late).toBe(true);
  const second = await homework({ title: "Lug‘at", maxScore: 20 });
  await send(
    "put",
    `/api/homework/${past.id}/grades`,
    { grades: [{ studentId: String(aliceId), score: 5, feedback: "" }] },
    teacher,
  );
  await send(
    "put",
    `/api/homework/${second.id}/grades`,
    {
      grades: [
        { studentId: String(aliceId), score: 20, feedback: "" },
        { studentId: String(bobId), score: 10, feedback: "" },
      ],
    },
    teacher,
  );
  const book = await get(`/api/homework/gradebook?groupId=${group.id}`, owner);
  expect(book.status, JSON.stringify(book.body)).toBe(200);
  expect(book.body.homework.map((h: { id: string }) => h.id)).toEqual([
    past.id,
    second.id,
  ]);
  expect(
    book.body.students.map(
      (s: { name: string; scores: unknown[]; averagePercent: number }) => [
        s.name,
        s.scores,
        s.averagePercent,
      ],
    ),
  ).toEqual([
    ["Alisa Sinov", [5, 20], 75],
    ["Bobur Sinov", [null, 10], 50],
  ]);
  expect(
    (await get(`/api/homework/gradebook?groupId=${group.id}`, otherTeacher))
      .status,
  ).toBe(404);
});
