import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/core/config.js";
import { connectDatabase } from "../src/core/db.js";
import { ensureIndexes, Tenant, User } from "../src/core/models.js";
import { createSession } from "../src/auth/security.js";
import { LessonSession } from "../src/attendance/attendance-models.js";
import { Classroom, Schedule } from "../src/schedules/schedule-models.js";
import { addDays, localDate } from "../src/schedules/schedule-time.js";
import { tashkentMinutes } from "../src/teacher-attendance/teacher-attendance.js";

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
let adminId: string, teacherId: string;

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
  await connectDatabase(repl.getUri("softlans_teacher_attendance_test"));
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
  const a = await actor("admin", tenant);
  admin = a.cookie;
  adminId = a.id;
  const t = await actor("teacher", tenant);
  teacher = t.cookie;
  teacherId = t.id;
  other = (await actor("business_owner", otherTenant)).cookie;
});
afterAll(async () => {
  await mongoose.disconnect();
  await repl?.stop();
});

const put = (path: string, body: object, c = owner) =>
  request(app)
    .put("/api" + path)
    .set("Cookie", c)
    .set("Origin", origin)
    .send(body);
const time = (minutes: number) => {
  const m = Math.min(Math.max(minutes, 0), 23 * 60 + 59);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
async function group(extra: object = {}) {
  const r = await send("post", "/groups", groupBody(extra));
  expect(r.status).toBe(201);
  return r.body.group.id as string;
}
// Teachers reach sessions through their schedule; inactive ones add no lessons.
const lesson = async (
  groupId: string,
  extra: {
    teacher?: string;
    lessonDate?: string;
    start?: number;
    end?: number;
    roster?: mongoose.Types.ObjectId[];
    status?: "scheduled" | "cancelled";
  } = {},
) =>
  LessonSession.create({
    tenantId: tenant,
    groupId,
    scheduleId: (
      await Schedule.create({
        tenantId: tenant,
        groupId,
        teacherId: extra.teacher ?? teacherId,
        classroomId: (
          await Classroom.create({
            tenantId: tenant,
            name: "Xona",
            nameKey: `xona-${new mongoose.Types.ObjectId()}`,
          })
        )._id,
        dayOfWeek: 1,
        startTime: "08:00",
        endTime: "09:00",
        status: "inactive",
      })
    )._id,
    teacherId: extra.teacher ?? teacherId,
    lessonDate: extra.lessonDate ?? localDate(),
    startTime: time(extra.start ?? 9 * 60),
    endTime: time(extra.end ?? 10 * 60),
    groupName: "A1 guruh",
    roster: extra.roster ?? [new mongoose.Types.ObjectId()],
    status: extra.status ?? "scheduled",
  });
const yesterday = () => addDays(localDate(), -1);

it("lets a teacher check in to their own lesson and works out lateness", async () => {
  const now = tashkentMinutes();
  // Too close to midnight for a lesson window around now.
  if (now < 40 || now > 23 * 60 - 10) return;
  const g = await group();
  const late = await lesson(g, { start: now - 20, end: now + 40 });
  const onTime = await lesson(g, { start: now + 10, end: now + 70 });
  const later = await lesson(g, { start: now + 120, end: now + 180 });
  const checkIn = (id: string, c = teacher) =>
    send("post", `/teacher-attendance/sessions/${id}/check-in`, {}, c);

  const first = await checkIn(late.id);
  expect(first.status).toBe(200);
  expect(first.body.row.status).toBe("late");
  expect(first.body.row.lateMinutes).toBeGreaterThanOrEqual(19);
  expect(first.body.row.lateMinutes).toBeLessThanOrEqual(21);
  expect(first.body.row.source).toBe("check_in");
  // A second tap keeps the first check-in.
  expect((await checkIn(late.id)).body.row.checkedInAt).toBe(
    first.body.row.checkedInAt,
  );
  const second = await checkIn(onTime.id);
  expect(second.body.row).toMatchObject({
    status: "conducted",
    lateMinutes: 0,
  });
  expect((await checkIn(later.id)).body.error.code).toBe("CHECK_IN_CLOSED");
  expect((await checkIn(late.id, owner)).status).toBe(403);

  const colleague = await actor("teacher", tenant);
  expect((await checkIn(late.id, colleague.cookie)).status).toBe(404);
  const past = await lesson(g, { lessonDate: yesterday() });
  expect((await checkIn(past.id)).body.error.code).toBe("CHECK_IN_CLOSED");
  const marked = await lesson(g, { start: now - 5, end: now + 55 });
  await put(`/teacher-attendance/sessions/${marked.id}`, { status: "absent" });
  expect((await checkIn(marked.id)).body.error.code).toBe(
    "TEACHER_ALREADY_MARKED",
  );
});

it("marks the teacher present when they take their class register", async () => {
  const g = await group();
  const pupil = new mongoose.Types.ObjectId();
  const s = await lesson(g, { roster: [pupil] });
  const saved = await send(
    "post",
    `/attendance/sessions/${s.id}/attendance`,
    {
      revision: 0,
      records: [{ studentId: pupil.toString(), status: "present" }],
    },
    teacher,
  );
  expect(saved.status).toBe(200);
  const list = await get("/teacher-attendance");
  expect(list.body.rows[0]).toMatchObject({
    sessionId: s.id,
    status: "conducted",
    source: "attendance",
  });
  // An admin taking the register says nothing about the teacher.
  const other = await lesson(g, {
    roster: [pupil],
    start: 11 * 60,
    end: 12 * 60,
  });
  await send(
    "post",
    `/attendance/sessions/${other.id}/attendance`,
    {
      revision: 0,
      records: [{ studentId: pupil.toString(), status: "present" }],
    },
    admin,
  );
  expect(
    (await get("/teacher-attendance?status=unmarked")).body.rows.map(
      (r: { sessionId: string }) => r.sessionId,
    ),
  ).toEqual([other.id]);
});

it("lets owners and admins record, correct and clear a teacher's attendance", async () => {
  const g = await group();
  const s = await lesson(g, { lessonDate: yesterday() });
  const mark = (body: object, c = owner) =>
    put(`/teacher-attendance/sessions/${s.id}`, body, c);
  expect((await mark({ status: "late" })).status).toBe(400);
  expect((await mark({ status: "substituted" })).status).toBe(400);
  expect(
    (await mark({ status: "substituted", substituteTeacherId: teacherId })).body
      .error.code,
  ).toBe("INVALID_SUBSTITUTE");
  expect(
    (await mark({ status: "substituted", substituteTeacherId: adminId }))
      .status,
  ).toBe(404);
  expect((await mark({ status: "absent" }, teacher)).status).toBe(403);
  const substitute = await actor("teacher", tenant);
  const r = await mark(
    {
      status: "substituted",
      substituteTeacherId: substitute.id,
      note: "Kasal",
    },
    admin,
  );
  expect(r.status).toBe(200);
  expect(r.body.row).toMatchObject({
    status: "substituted",
    substituteTeacherId: substitute.id,
    substituteTeacherName: "Synthetic Test",
    source: "manual",
    note: "Kasal",
  });
  const corrected = await mark({ status: "late", lateMinutes: 15 });
  expect(corrected.body.row).toMatchObject({
    status: "late",
    lateMinutes: 15,
    substituteTeacherId: null,
  });
  const cleared = await request(app)
    .delete(`/api/teacher-attendance/sessions/${s.id}`)
    .set("Cookie", owner)
    .set("Origin", origin)
    .send({});
  expect(cleared.body.row.status).toBeNull();

  const cancelled = await lesson(g, {
    lessonDate: yesterday(),
    status: "cancelled",
  });
  expect(
    (
      await put(`/teacher-attendance/sessions/${cancelled.id}`, {
        status: "absent",
      })
    ).body.error.code,
  ).toBe("LESSON_CANCELLED");
  const future = await lesson(g, { lessonDate: addDays(localDate(), 2) });
  expect(
    (
      await put(`/teacher-attendance/sessions/${future.id}`, {
        status: "absent",
      })
    ).body.error.code,
  ).toBe("LESSON_NOT_STARTED");
  expect(
    (
      await put(
        `/teacher-attendance/sessions/${s.id}`,
        { status: "absent" },
        other,
      )
    ).status,
  ).toBe(404);
});

it("reports each teacher's month and shows teachers only their own", async () => {
  const day = yesterday();
  const month = day.slice(0, 7);
  const g = await group();
  const colleague = await actor("teacher", tenant);
  const lessons = await Promise.all(
    [8, 9, 10, 11, 12].map((h) =>
      lesson(g, { lessonDate: day, start: h * 60, end: h * 60 + 50 }),
    ),
  );
  await lesson(g, {
    lessonDate: day,
    start: 14 * 60,
    end: 15 * 60,
    status: "cancelled",
  });
  const colleagueLesson = await lesson(g, {
    lessonDate: day,
    teacher: colleague.id,
    start: 16 * 60,
    end: 17 * 60,
  });
  const mark = (id: string, body: object) =>
    put(`/teacher-attendance/sessions/${id}`, body);
  await mark(lessons[0]!.id, { status: "conducted" });
  await mark(lessons[1]!.id, { status: "late", lateMinutes: 10 });
  await mark(lessons[2]!.id, { status: "absent" });
  await mark(lessons[3]!.id, {
    status: "substituted",
    substituteTeacherId: colleague.id,
  });
  await mark(colleagueLesson.id, { status: "conducted" });

  const report = await get(`/teacher-attendance/report?month=${month}`);
  expect(report.status).toBe(200);
  const mine = report.body.rows.find(
    (r: { teacherId: string }) => r.teacherId === teacherId,
  );
  expect(mine).toMatchObject({
    lessons: 5,
    conducted: 1,
    late: 1,
    absent: 1,
    substituted: 1,
    unmarked: 1,
    lateMinutes: 10,
    coveredForOthers: 0,
    presencePercentage: 50,
  });
  expect(
    report.body.rows.find(
      (r: { teacherId: string }) => r.teacherId === colleague.id,
    ),
  ).toMatchObject({ lessons: 1, conducted: 1, coveredForOthers: 1 });

  const own = await get(`/teacher-attendance/report?month=${month}`, teacher);
  expect(own.body.rows.map((r: { teacherId: string }) => r.teacherId)).toEqual([
    teacherId,
  ]);
  const list = await get(
    `/teacher-attendance?start=${day}&end=${day}&teacherId=${colleague.id}`,
    teacher,
  );
  expect(list.body.total).toBe(6);
  expect(
    list.body.rows.every(
      (r: { teacherId: string }) => r.teacherId === teacherId,
    ),
  ).toBe(true);
  expect(
    (await get(`/teacher-attendance/report?month=${month}`, other)).body.rows,
  ).toEqual([]);
  expect((await get("/teacher-attendance/report?month=2026-13")).status).toBe(
    400,
  );
});

it("keeps a branch manager to their branch lessons", async () => {
  const mine = await branch("Chilonzor");
  const theirs = await branch("Yunusobod");
  await send("patch", `/team/${adminId}/branch`, { branchId: mine });
  const own = await lesson(await group({ name: "Mening", branchId: mine }), {
    lessonDate: yesterday(),
  });
  const foreign = await lesson(
    await group({ name: "Begona", branchId: theirs }),
    {
      lessonDate: yesterday(),
    },
  );
  const list = await get(
    `/teacher-attendance?start=${yesterday()}&end=${yesterday()}`,
    admin,
  );
  expect(list.body.rows.map((r: { sessionId: string }) => r.sessionId)).toEqual(
    [own.id],
  );
  expect(
    (
      await put(
        `/teacher-attendance/sessions/${foreign.id}`,
        { status: "absent" },
        admin,
      )
    ).status,
  ).toBe(404);
  expect(
    (
      await put(
        `/teacher-attendance/sessions/${own.id}`,
        { status: "absent" },
        admin,
      )
    ).status,
  ).toBe(200);
  const report = await get(
    `/teacher-attendance/report?month=${yesterday().slice(0, 7)}`,
    admin,
  );
  expect(report.body.rows).toHaveLength(1);
  expect(report.body.rows[0]).toMatchObject({ lessons: 1, absent: 1 });
});
