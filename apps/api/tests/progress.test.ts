import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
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
import {
  AttendanceRecord,
  LessonSession,
} from "../src/attendance/attendance-models.js";
import {
  Homework,
  HomeworkSubmission,
} from "../src/homework/homework-models.js";
import { Exam, ExamResult } from "../src/exams/exam-models.js";
import {
  GuardianLink,
  NotificationJob,
  NotificationSettings,
} from "../src/notifications/notification-models.js";
import { TelegramDispatch } from "../src/notifications/telegram-models.js";
import {
  planNotifications,
  processNotification,
} from "../src/notifications/notifications.js";
import { createSession } from "../src/auth/security.js";

const origin = "http://localhost:5173";
const config = parseConfig({
  NODE_ENV: "test",
  APP_ORIGIN: origin,
  MONGODB_URI: "mongodb://localhost:27017/test",
  JWT_SECRET: randomBytes(48).toString("hex"),
  TELEGRAM_BOT_TOKEN: "123:test",
  TELEGRAM_BOT_USERNAME: "softlans_test_bot",
  TELEGRAM_WEBHOOK_SECRET: "s".repeat(32),
});
const app = createApp(config);
const oid = () => new mongoose.Types.ObjectId();
let repl: MongoMemoryReplSet;
let tenant: mongoose.Types.ObjectId;
let owner: string, teacher: string, otherTeacher: string, foreign: string;
let teacherId: mongoose.Types.ObjectId;
let alice: mongoose.Types.ObjectId, bob: mongoose.Types.ObjectId;
let group: InstanceType<typeof Group>;
let seq = 0;

const get = (path: string, cookie: string) =>
  request(app).get(path).set("Cookie", cookie);
const hook = (text: string, tg = 12345) =>
  request(app)
    .post("/api/integrations/telegram/webhook")
    .set("X-Telegram-Bot-Api-Secret-Token", config.TELEGRAM_WEBHOOK_SECRET!)
    .send({
      update_id: ++seq,
      message: {
        message_id: 1,
        date: Math.floor(Date.now() / 1000),
        text,
        from: { id: tg, is_bot: false },
        chat: { id: tg, type: "private" },
      },
    });
async function actor(role: Role, tenantId: mongoose.Types.ObjectId) {
  const user = await User.create({
    role,
    tenantId,
    name: "Sun’iy hisob",
    email: `${oid()}@synthetic.test`,
    passwordHash: "x",
  });
  return {
    user,
    cookie: `softlans_session=${await createSession(user, config)}`,
  };
}
const student = (firstName: string) =>
  Student.create({
    tenantId: tenant,
    firstName,
    lastName: "Sinov",
    createdBy: oid(),
    enrollmentDate: "2020-01-01",
    status: "active",
  });
async function session(
  lessonDate: string,
  roster: mongoose.Types.ObjectId[],
  status = "completed",
) {
  return LessonSession.create({
    tenantId: tenant,
    groupId: group._id,
    scheduleId: oid(),
    teacherId,
    lessonDate,
    startTime: "10:00",
    endTime: "11:30",
    groupName: group.name,
    roster,
    status,
  });
}
const mark = (
  s: { _id: mongoose.Types.ObjectId },
  studentId: mongoose.Types.ObjectId,
  status: string,
) =>
  AttendanceRecord.create({
    tenantId: tenant,
    sessionId: s._id,
    studentId,
    status,
    markedBy: teacherId,
    markedAt: new Date(),
  });

/**
 * November 2026 for group A1: Alice attends 3 of 4 lessons (one late), hands
 * in 2 of 2 homework (one graded 8/10) and passes an exam with 70%; Bob is
 * present at all four and misses the exam. Out-of-month and cancelled
 * lessons, December homework and draft exams must not count.
 */
async function november() {
  const dates = ["2026-11-03", "2026-11-10", "2026-11-17", "2026-11-24"];
  const statuses = ["present", "present", "late", "absent"];
  for (const [i, d] of dates.entries()) {
    const s = await session(d, [alice, bob]);
    await mark(s, alice, statuses[i]!);
    await mark(s, bob, "present");
  }
  await mark(
    await session("2026-11-26", [alice], "cancelled"),
    alice,
    "absent",
  );
  await mark(await session("2026-12-01", [alice]), alice, "absent");
  const [hw1, hw2] = await Homework.create(
    [
      { dueDate: "2026-11-05" },
      { dueDate: "2026-11-20" },
      { dueDate: "2026-12-03" },
    ].map((h, i) => ({
      tenantId: tenant,
      groupId: group._id,
      createdBy: teacherId,
      title: `Vazifa ${i + 1}`,
      maxScore: 10,
      ...h,
    })),
  );
  await HomeworkSubmission.create(
    [
      { homeworkId: hw1!._id, score: 8 },
      { homeworkId: hw2!._id, score: null },
    ].map((s) => ({
      tenantId: tenant,
      groupId: group._id,
      studentId: alice,
      submittedAt: new Date("2026-11-04T10:00:00Z"),
      ...s,
    })),
  );
  const [exam] = await Exam.create(
    [
      { status: "published", title: "Oraliq nazorat" },
      { status: "scheduled", title: "Qoralama" },
    ].map((e) => ({
      tenantId: tenant,
      groupId: group._id,
      createdBy: teacherId,
      examDate: "2026-11-20",
      sections: [
        { name: "Grammatika", maxScore: 50 },
        { name: "Lug‘at", maxScore: 50 },
      ],
      passPercent: 60,
      ...e,
    })),
  );
  await ExamResult.create(
    [
      { studentId: alice, scores: [30, 40] },
      { studentId: bob, absent: true },
    ].map((r) => ({
      tenantId: tenant,
      examId: exam!._id,
      groupId: group._id,
      enteredBy: teacherId,
      enteredAt: new Date(),
      ...r,
    })),
  );
}

beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: "7.0.24" },
  });
  await connectDatabase(repl.getUri("softlans_progress_test"));
  await ensureIndexes();
});
afterAll(async () => {
  await mongoose.disconnect();
  await repl?.stop();
});
beforeEach(async () => {
  for (const model of Object.values(mongoose.models))
    await model.collection.deleteMany({});
  tenant = (await Tenant.create({ name: "Sinov markazi" }))._id;
  const foreignTenant = (await Tenant.create({ name: "Boshqa markaz" }))._id;
  owner = (await actor("business_owner", tenant)).cookie;
  const t = await actor("teacher", tenant);
  teacher = t.cookie;
  teacherId = t.user._id;
  otherTeacher = (await actor("teacher", tenant)).cookie;
  foreign = (await actor("business_owner", foreignTenant)).cookie;
  group = await Group.create({
    tenantId: tenant,
    teacherId,
    name: "A1 guruh",
    courseName: "Ingliz tili",
    capacity: 20,
    monthlyFee: 300000,
    status: "active",
    startDate: "2020-01-01",
    activeMemberCount: 2,
  });
  alice = (await student("Alisa"))._id;
  bob = (await student("Bobur"))._id;
  await Membership.create(
    [alice, bob].map((studentId) => ({
      tenantId: tenant,
      groupId: group._id,
      studentId,
      enrolledAt: new Date("2020-01-01"),
    })),
  );
  await november();
});

it("summarises one month of a group for its teacher only", async () => {
  const res = await get(
    `/api/progress?groupId=${group.id}&month=2026-11`,
    teacher,
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const [a, b] = res.body.students;
  expect(a).toMatchObject({
    name: "Alisa Sinov",
    attendance: { lessons: 4, present: 2, late: 1, absent: 1, percent: 75 },
    homework: { assigned: 2, submitted: 2, graded: 1, averagePercent: 80 },
    exams: { taken: 1, passed: 1, averagePercent: 70 },
  });
  expect(b).toMatchObject({
    name: "Bobur Sinov",
    attendance: { lessons: 4, present: 4, percent: 100 },
    homework: { assigned: 2, submitted: 0, averagePercent: null },
    exams: { taken: 0, passed: 0, averagePercent: null },
  });
  for (const cookie of [otherTeacher, foreign])
    expect(
      (await get(`/api/progress?groupId=${group.id}&month=2026-11`, cookie))
        .status,
    ).toBe(404);
  expect(
    (await get(`/api/progress?groupId=${group.id}&month=2026-13`, owner))
      .status,
  ).toBe(400);
});

it("builds the printable student report from the actor's groups", async () => {
  const res = await get(`/api/progress/students/${alice}?month=2026-11`, owner);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body).toMatchObject({
    centerName: "Sinov markazi",
    student: { name: "Alisa Sinov" },
    groups: [
      {
        groupName: "A1 guruh",
        attendance: { percent: 75 },
        exams: [{ title: "Oraliq nazorat", percent: 70, passed: true }],
      },
    ],
  });
  expect(res.body.groups[0].exams).toHaveLength(1);
  expect(
    (await get(`/api/progress/students/${alice}?month=2026-11`, otherTeacher))
      .status,
  ).toBe(404);
  // December: one lesson (absent), one homework, no exams.
  const dec = await get(
    `/api/progress/students/${alice}?month=2026-12`,
    teacher,
  );
  expect(dec.body.groups[0]).toMatchObject({
    attendance: { lessons: 1, absent: 1, percent: 0 },
    homework: { assigned: 1, submitted: 0 },
    exams: [],
  });
});

it("sends last month's summary to consenting guardians once, early in the month", async () => {
  await NotificationSettings.create({
    tenantId: tenant,
    progress: true,
    quietStart: "00:00",
    quietEnd: "00:00",
  });
  const guardian = (
    studentId: mongoose.Types.ObjectId,
    tg: string,
    progress: boolean,
  ) =>
    GuardianLink.create({
      tenantId: tenant,
      studentId,
      authorizedBy: oid(),
      name: "Ota-ona",
      expectedTelegramId: tg,
      chatId: tg,
      enabled: true,
      verifiedAt: new Date(),
      consentAt: new Date(),
      progress,
    });
  await guardian(alice, "111", true);
  // Consented before the report existed: never opted in.
  await guardian(bob, "222", false);
  const dec2 = new Date("2026-12-02T06:00:00Z");
  await planNotifications(dec2);
  await planNotifications(dec2);
  const jobs = await NotificationJob.find({ kind: "progress" }).select(
    "+reportText",
  );
  expect(jobs).toHaveLength(1);
  expect(jobs[0]!.eventDate).toBe("2026-11");
  const send = vi.fn();
  await TelegramDispatch.deleteMany({});
  // Jobs default to "due now" in real time; the test clock is in the past.
  await NotificationJob.updateMany({}, { nextAttemptAt: new Date(0) });
  // Delivery fences its lease with the wall clock: move only Date, not timers.
  vi.useFakeTimers({ toFake: ["Date"], now: dec2 });
  try {
    await processNotification(config, send, dec2);
  } finally {
    vi.useRealTimers();
  }
  expect(send).toHaveBeenCalledTimes(1);
  const text = send.mock.calls[0]![1] as string;
  expect(text).toContain("2026-yil noyabr");
  expect(text).toContain("O‘quvchi: Alisa");
  expect(text).toContain("Davomat: 75% (4 ta darsdan 3 tasida qatnashdi)");
  expect(text).toContain("2 tadan 2 tasi topshirildi, o‘rtacha baho 80%");
  expect(text).toContain("Imtihonlar: 1 ta, o‘tdi: 1, o‘rtacha natija 70%");
  expect(text).not.toContain("Sinov"); // no surname
  // Not planned outside the 1st–3rd, nor when the center has it off.
  await NotificationJob.deleteMany({});
  await planNotifications(new Date("2026-12-10T06:00:00Z"));
  await NotificationSettings.updateOne(
    { tenantId: tenant },
    { progress: false },
  );
  await planNotifications(dec2);
  expect(await NotificationJob.countDocuments()).toBe(0);
});

it("a late progress job is cancelled instead of sent", async () => {
  await NotificationSettings.create({
    tenantId: tenant,
    progress: true,
    quietStart: "00:00",
    quietEnd: "00:00",
  });
  await GuardianLink.create({
    tenantId: tenant,
    studentId: alice,
    authorizedBy: oid(),
    name: "Ota-ona",
    expectedTelegramId: "111",
    chatId: "111",
    enabled: true,
    verifiedAt: new Date(),
    consentAt: new Date(),
    progress: true,
  });
  await planNotifications(new Date("2026-12-01T06:00:00Z"));
  const send = vi.fn();
  await TelegramDispatch.deleteMany({});
  // Jobs default to "due now" in real time; the test clock is in the past.
  await NotificationJob.updateMany({}, { nextAttemptAt: new Date(0) });
  await processNotification(config, send, new Date("2026-12-07T06:00:00Z"));
  expect(send).not.toHaveBeenCalled();
  expect((await NotificationJob.findOne({ kind: "progress" }))?.status).toBe(
    "cancelled",
  );
});

it("guardians opt in and out of the report in the bot; consent is required", async () => {
  const link = await GuardianLink.create({
    tenantId: tenant,
    studentId: alice,
    authorizedBy: oid(),
    name: "Ota-ona",
    expectedTelegramId: "12345",
    chatId: "12345",
    enabled: false,
    verifiedAt: new Date(),
  });
  expect((await hook("/progress_on")).body.text).toContain("topilmadi");
  expect((await GuardianLink.findById(link._id))?.progress).toBe(false);
  await hook(`/consent ${link._id}`);
  expect((await GuardianLink.findById(link._id))?.progress).toBe(true);
  await hook("/progress_off");
  expect((await GuardianLink.findById(link._id))?.progress).toBe(false);
  expect((await hook("/progress_on")).body.text).toContain("yoqildi");
  expect((await GuardianLink.findById(link._id))?.progress).toBe(true);
});
